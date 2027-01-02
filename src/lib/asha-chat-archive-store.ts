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
import { Platform } from 'react-native';

import {
  ashaChatIdFromKey,
  ashaChatKey,
  createAshaChatRecord,
  isAshaChatKey,
  pruneAshaChats,
  sanitizeAshaChat,
  type AshaChatRecord,
} from '@/lib/asha-chat-archive';
import { canClearBrowserData, canUseBrowserData } from '@/lib/browser-data-deletion';
import { observe } from '@/lib/observability';
import { wrapSensitiveStorage } from '@/lib/sensitive-storage';
import { sanitizeChatHistory, storageKeys } from '@/lib/storage';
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
function storage(onUnavailable?: (key: string) => void, allowDuringDeletion = false): LocalStorage {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const asyncStorage = (require('@react-native-async-storage/async-storage') as { default: LocalStorage }).default;
  return wrapSensitiveStorage(asyncStorage, onUnavailable, allowDuringDeletion);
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

async function removeMany(keys: string[], allowDuringDeletion = false): Promise<void> {
  if (!keys.length) return;
  const store = storage(undefined, allowDuringDeletion);
  if (typeof store.multiRemove === 'function') {
    await store.multiRemove(keys);
    return;
  }
  for (const key of keys) await store.removeItem(key);
}

function containsArchivedMessages(open: readonly ChatMessage[], record: AshaChatRecord) {
  return open[0]?.id === record.id
    && JSON.stringify(record.messages) === JSON.stringify(open.slice(0, record.messages.length));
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

async function hydrate(startedGeneration: number) {
  const isCurrent = () => startedGeneration === generation && canUseBrowserData();
  if (!isCurrent()) return;
  let incomplete = false;
  let interruptedCopy: AshaChatRecord | undefined;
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
    // A staged copy can survive an interruption or a failed cleanup. Keep
    // the durable current chat in its own slot, whatever the archive size.
    if (loaded.length > 0) {
      const open = sanitizeChatHistory(await reader.getItem(storageKeys.chatHistory));
      interruptedCopy = loaded.find((entry) => containsArchivedMessages(open, entry));
    }
  } catch (error) {
    reportFailure('Bolo could not read Asha chat history.', error);
    if (isCurrent()) hydration = null;
    return;
  }
  // Everything was deleted while this read was in flight; nothing read may come back.
  if (!isCurrent()) return;
  // A retry may find a chat saved in the meantime. Prefer the newest
  // in-memory copy.
  const inMemory = new Set(chats.map((chat) => chat.id));
  const kept = pruneAshaChats([...chats, ...loaded.filter((chat) => chat !== interruptedCopy && !inMemory.has(chat.id))]);
  const keptIds = new Set(kept.map((chat) => chat.id));
  replaceChats(kept);
  if (incomplete) {
    hydration = null;
    return;
  }
  // Another browser tab may still be staging this copy before clearing the
  // current chat. Hide it here and leave that tab to finish the transaction.
  const stale = loaded.filter((chat) => !keptIds.has(chat.id) && (chat !== interruptedCopy || Platform.OS !== 'web'));
  if (isCurrent()) {
    await removeMany([...damaged, ...stale.map((chat) => ashaChatKey(chat.id))])
      .catch((error: unknown) => reportFailure('Bolo could not tidy Asha chat history.', error));
  }
}

/** Another visit retries a partial read without deleting inaccessible chats. */
export function ensureAshaChatsLoaded(): Promise<void> {
  const scheduled = generation;
  hydration ??= enqueueWrite(() => hydrate(scheduled));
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

/** Stage a durable backup while the archive queue is held. Publish it only after the switch. */
async function saveBeforeSwitch(record: AshaChatRecord, isCurrent: () => boolean, switchCurrent: () => Promise<boolean>) {
  const key = ashaChatKey(record.id);
  const previous = chats.find((chat) => chat.id === record.id);
  let accepted = false;
  try {
    await storage().setItem(key, JSON.stringify(record));
    accepted = isCurrent() && await switchCurrent();
    return accepted;
  } finally {
    // Bulk deletion owns cleanup once it has invalidated this operation.
    if (!accepted && isCurrent()) {
      // Native storage can reject after changing the current slot. Keep the
      // staged copy unless the original messages are still durable there.
      const stored = await storage().getItem(storageKeys.chatHistory).catch(() => null);
      if (isCurrent() && containsArchivedMessages(sanitizeChatHistory(stored), record)) {
        if (previous) await storage().setItem(key, JSON.stringify(previous));
        else await removeMany([key]);
      }
    }
  }
}

/** Save the open chat, then clear it and publish the archive as one queued operation. */
export async function archiveAshaChat(messages: readonly ChatMessage[], clearCurrent: () => Promise<boolean> = async () => true): Promise<boolean> {
  const record = createAshaChatRecord(messages);
  if (!record || !canUseBrowserData()) return false;
  const scheduled = generation;
  const isCurrent = () => scheduled === generation && canUseBrowserData();
  let archived = false;
  try {
    await ensureAshaChatsLoaded();
    await enqueueWrite(async () => {
      if (!isCurrent() || !await saveBeforeSwitch(record, isCurrent, clearCurrent) || !isCurrent()) return;
      archived = true;
      const candidates = [record, ...chats.filter((chat) => chat.id !== record.id)];
      const next = pruneAshaChats(candidates);
      const kept = new Set(next.map((chat) => chat.id));
      replaceChats(next);
      await removeMany(candidates.filter((chat) => !kept.has(chat.id)).map((chat) => ashaChatKey(chat.id)));
    });
  } catch (error) {
    reportFailure('Bolo could not finish saving this chat to Asha chat history.', error);
  }
  return archived && isCurrent();
}

/**
 * Keep the selected record in its slot until its replacement is durable.
 * In a full archive the normal save would evict a chat before we know if
 * the learner is still on History. Never publish a cancelled switch.
 */
export async function swapAshaChat(selected: AshaChatRecord, current: readonly ChatMessage[], switchCurrent: () => Promise<boolean>) {
  const backup = createAshaChatRecord(current);
  if ((current.length && !backup) || backup?.id === selected.id || !canUseBrowserData()) return false;
  const scheduled = generation;
  const isCurrent = () => scheduled === generation && canUseBrowserData();
  const stillSelected = () => isCurrent() && chats.includes(selected);
  let switched = false;
  try {
    await ensureAshaChatsLoaded();
    await enqueueWrite(async () => {
      if (!stillSelected()) return;
      switched = backup ? await saveBeforeSwitch(backup, stillSelected, switchCurrent) : await switchCurrent();
      if (!switched || !isCurrent()) return;
      const others = chats.filter((row) => row !== selected && row.id !== backup?.id);
      if (backup) others.push(backup);
      replaceChats(pruneAshaChats(others));
      await removeMany([ashaChatKey(selected.id)]);
    });
  } catch (error) {
    // If cleanup failed, the current chat was still saved. A copy in history
    // can be reconciled on the next open without losing the new messages.
    reportFailure('Bolo could not finish switching chats.', error);
  }
  return switched && isCurrent();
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
  if (!(reason === 'reset' ? canClearBrowserData() : canUseBrowserData())) return Promise.resolve();
  const scheduled = ++generation;
  replaceChats(EMPTY);
  // Nothing on disk is worth reading after this; a later load must not bring chats back.
  hydration = Promise.resolve();
  return enqueueWrite(async () => {
    try {
      await removeMany(await allChatKeys(), reason === 'reset');
    } catch (error) {
      // After a failed Clear, let History reload what is still on disk.
      // A full device reset must never reload a previous learner's chats.
      if (reason === 'clearChat' && generation === scheduled) hydration = null;
      throw error;
    }
  });
}
