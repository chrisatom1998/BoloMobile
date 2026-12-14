/**
 * Encrypted persistence for Asha chat history (past chats). Each chat has its
 * own AES-GCM sealed key, so saving one never rewrites the others. There is no
 * index: hydration lists the keys, drops damaged values, and applies the cap.
 * One serialized write queue keeps saves, removals, and deletion in order.
 *
 * A generation guards deletion: Clear chat and Delete Bolo data bump it, so a
 * save that was still waiting when the learner deleted everything is dropped
 * instead of bringing a chat back.
 */
import { useEffect, useSyncExternalStore } from 'react';

import {
  ashaChatIdFromKey,
  ashaChatKey,
  createAshaChatRecord,
  isAshaChatKey,
  pruneAshaChats,
  sanitizeAshaChat,
  type AshaChatRecord,
} from '@/lib/asha-chat-archive';
import { observe } from '@/lib/observability';
import { wrapSensitiveStorage } from '@/lib/sensitive-storage';
import type { ChatMessage } from '@/state/app-state-types';

type LocalStorage = {
  getItem(key: string): Promise<string | null>;
  removeItem(key: string): Promise<void>;
  setItem(key: string, value: string): Promise<void>;
  getAllKeys?(): Promise<readonly string[]>;
  multiGet?(keys: readonly string[]): Promise<readonly [string, string | null][]>;
  multiRemove?(keys: readonly string[]): Promise<void>;
};

// Lazy like the session log: pure UI tests import this without a native bridge.
function storage(onUnavailable?: (key: string) => void): LocalStorage {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const asyncStorage = (require('@react-native-async-storage/async-storage') as { default: LocalStorage }).default;
  return wrapSensitiveStorage(asyncStorage, onUnavailable);
}

async function allChatKeys(): Promise<string[]> {
  const store = storage();
  const keys = typeof store.getAllKeys === 'function' ? await store.getAllKeys() : [];
  return keys.filter(isAshaChatKey);
}

async function readMany(keys: string[], store: LocalStorage): Promise<[string, string | null][]> {
  if (typeof store.multiGet === 'function') return (await store.multiGet(keys)).map(([key, value]) => [key, value]);
  return Promise.all(keys.map(async (key): Promise<[string, string | null]> => [key, await store.getItem(key)]));
}

async function removeMany(keys: string[]): Promise<void> {
  if (!keys.length) return;
  const store = storage();
  if (typeof store.multiRemove === 'function') {
    await store.multiRemove(keys);
    return;
  }
  for (const key of keys) await store.removeItem(key);
}

const EMPTY: AshaChatRecord[] = [];
/** Past chats, newest first. */
let chats: AshaChatRecord[] = EMPTY;
let hydration: Promise<void> | null = null;
let generation = 0;
let writeTail: Promise<void> = Promise.resolve();
const listeners = new Set<() => void>();

function replaceChats(next: AshaChatRecord[]) {
  chats = next.length ? next : EMPTY;
  listeners.forEach((listener) => listener());
}

function reportFailure(message: string, error: unknown) {
  console.warn(message, error);
  observe('runtime_error');
}

/** Runs a storage step after everything already queued, keeping the queue alive on failure. */
function enqueueWrite(step: () => Promise<void>): Promise<void> {
  const result = writeTail.then(step);
  writeTail = result.then(() => undefined, () => undefined);
  return result;
}

async function hydrate() {
  const startedGeneration = generation;
  let incomplete = false;
  const loaded: AshaChatRecord[] = [];
  const damaged: string[] = [];
  try {
    const keys = await allChatKeys();
    const reader = storage(() => { incomplete = true; });
    const values = keys.length ? await readMany(keys, reader) : [];
    for (const [key, value] of values) {
      // No readable value is not proof of damage. Leave the original in place.
      if (value === null) continue;
      const record = sanitizeAshaChat(value);
      if (record && record.id === ashaChatIdFromKey(key)) loaded.push(record);
      else damaged.push(key);
    }
  } catch (error) {
    reportFailure('Bolo could not read Asha chat history.', error);
    if (generation === startedGeneration) hydration = null;
    return;
  }
  // Everything was deleted while this read was in flight; nothing read may come back.
  if (generation !== startedGeneration) return;
  // A retry may find a chat saved in the meantime. Prefer the newest
  // in-memory copy, including a conversation whose write is still queued.
  const inMemory = new Set(chats.map((chat) => chat.id));
  const kept = pruneAshaChats([...chats, ...loaded.filter((chat) => !inMemory.has(chat.id))]);
  const keptIds = new Set(kept.map((chat) => chat.id));
  replaceChats(kept);
  if (incomplete) {
    hydration = null;
    return;
  }
  const stale = [...damaged, ...loaded.filter((chat) => !keptIds.has(chat.id)).map((chat) => ashaChatKey(chat.id))];
  if (stale.length) void enqueueWrite(() => removeMany(stale)).catch((error: unknown) => reportFailure('Bolo could not tidy Asha chat history.', error));
}

/** Another visit retries a partial read without deleting inaccessible chats. */
export function ensureAshaChatsLoaded(): Promise<void> {
  hydration ??= hydrate();
  return hydration;
}

export function getAshaChats(): AshaChatRecord[] {
  return chats;
}

export function subscribeAshaChats(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Past chats for screens, newest first. Starts loading them on first use. */
export function useAshaChats(): AshaChatRecord[] {
  useEffect(() => {
    void ensureAshaChatsLoaded();
  }, []);
  return useSyncExternalStore(subscribeAshaChats, getAshaChats, getAshaChats);
}

/**
 * Saves the chat that is about to leave the Asha screen. The record is built
 * from `messages` right away. Callers wait for a successful write before
 * replacing a non-empty chat. Resolves false when empty or on write failure.
 * A failed write still leaves the chat listed until the app closes.
 */
export async function archiveAshaChat(messages: readonly ChatMessage[]): Promise<boolean> {
  const record = createAshaChatRecord(messages);
  if (!record) return false;
  const scheduled = generation;
  // The cap is applied against the stored chats, so they have to be known first.
  await ensureAshaChatsLoaded();
  if (scheduled !== generation) return false;
  const next = pruneAshaChats([record, ...chats.filter((chat) => chat.id !== record.id)]);
  const keptIds = new Set(next.map((chat) => chat.id));
  const evicted = chats.filter((chat) => !keptIds.has(chat.id)).map((chat) => ashaChatKey(chat.id));
  replaceChats(next);
  try {
    await enqueueWrite(async () => {
      // Deleted since this was queued: the deletion decides what stays on disk.
      if (scheduled !== generation) return;
      await storage().setItem(ashaChatKey(record.id), JSON.stringify(record));
      // Make room only after the new chat is safely stored.
      await removeMany(evicted);
    });
    return scheduled === generation;
  } catch (error) {
    reportFailure('Bolo could not save this chat to Asha chat history.', error);
    return false;
  }
}

type ChatDestination = 'current' | 'replacement' | 'voice';
const switchListeners = new Set<(destination: ChatDestination) => void>();

/**
 * The Asha screen listens for another screen replacing the current chat, so a
 * typed reply still on its way cannot land in the chat that took its place.
 */
export function subscribeAshaChatSwitch(listener: (destination: ChatDestination) => void): () => void {
  switchListeners.add(listener);
  return () => {
    switchListeners.delete(listener);
  };
}

/** Select the requested mode. Only replacing the conversation should cancel a pending reply. */
export function announceAshaChatSwitch(destination: ChatDestination = 'replacement') {
  switchListeners.forEach((listener) => listener(destination));
}

/** Removes one past chat: the learner deleted it, or reopened it as the current chat. */
export async function removeAshaChat(id: string): Promise<void> {
  const scheduled = generation;
  // A bulk delete can fail. Superseded single deletes must not claim success.
  const ensureCurrent = () => {
    if (scheduled !== generation) throw new Error('A different chat deletion interrupted this one.');
  };
  await ensureAshaChatsLoaded();
  ensureCurrent();
  const target = chats.find((chat) => chat.id === id);
  await enqueueWrite(async () => {
    ensureCurrent();
    await removeMany([ashaChatKey(id)]);
    // A failed deletion must stay visible for retry. A newer copy of the
    // same chat may also have been queued while the old one was being removed.
    if (target && chats.includes(target)) replaceChats(chats.filter((chat) => chat !== target));
  });
}

/**
 * Clear chat and Delete Bolo data: forgets every past chat now, before any
 * await, and then removes every stored chat behind the pending writes.
 */
export function deleteAllAshaChats(reason: 'clearChat' | 'reset' = 'reset'): Promise<void> {
  const scheduled = ++generation;
  replaceChats(EMPTY);
  // Nothing on disk is worth reading after this; a later load must not bring chats back.
  hydration = Promise.resolve();
  return enqueueWrite(async () => {
    try {
      await removeMany(await allChatKeys());
    } catch (error) {
      // After a failed Clear, let History reload what is still on disk.
      // A full device reset must never reload a previous learner's chats.
      if (reason === 'clearChat' && generation === scheduled) hydration = null;
      throw error;
    }
  });
}
