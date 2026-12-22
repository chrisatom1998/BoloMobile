/**
 * Encrypted persistence for the Asha session log. Each session has its own
 * key plus a small index of ids, so a save during a call rewrites only the
 * active session. Values are AES-GCM ciphertext; the key names stay stable so
 * a save still touches one record. One serialized write queue coalesces
 * transcript writes in the style of `replaceLiveChatSnapshot`. Hydration
 * happens once, repairs partial writes, migrates leftover plaintext, applies
 * retention, and turns a record left `active` by a killed app into
 * `interrupted`; callers await it before a new call can start.
 *
 * A capture generation guards deletion: Delete Bolo data and the learner's
 * Clear bump it, so late rows, finalization, tool callbacks, and queued writes
 * from before the bump cannot recreate removed content.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { canClearBrowserData, canUseBrowserData } from '@/lib/browser-data-deletion';

import { showAppAlert } from '@/lib/app-alert';
import { isVoiceChatMessage } from '@/lib/asha-chat-archive';
import {
  ASHA_SESSION_INDEX_KEY,
  ashaSessionIdForRow,
  ashaSessionIndexEntries,
  ashaSessionKey,
  ashaSessionLogEnabled,
  clearAshaSessionContent as clearRecordContent,
  connectAshaSession,
  createAshaSessionRecord,
  finishAshaSession,
  isAshaSessionKey,
  isAshaSessionStorable,
  mergeAshaSessionRows,
  pruneAshaSessions,
  recordAshaSessionTool,
  recoverActiveAshaSession,
  sanitizeAshaSession,
  sanitizeAshaSessionIndex,
  sortAshaSessions,
  type AshaSessionEndReason,
  type AshaSessionEvent,
  type AshaSessionRecord,
  type AshaSnapshotRow,
} from '@/lib/asha-session-log';
import { observe } from '@/lib/observability';
import { wrapSensitiveStorage } from '@/lib/sensitive-storage';
import { createLocalId } from '@/lib/storage';
import type { AshaResponseLanguage } from '@/state/app-state-types';

type LocalStorage = {
  getItem(key: string): Promise<string | null>;
  removeItem(key: string): Promise<void>;
  setItem(key: string, value: string): Promise<void>;
  getAllKeys?(): Promise<readonly string[]>;
  multiGet?(keys: readonly string[]): Promise<readonly [string, string | null][]>;
  multiRemove?(keys: readonly string[]): Promise<void>;
};

// Lazy like observability: pure UI tests import the capture hooks without a native bridge.
function storage(onUnavailable?: (key: string, sealedValue: string) => void, allowDuringDeletion = false): LocalStorage {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const asyncStorage = (require('@react-native-async-storage/async-storage') as { default: LocalStorage }).default;
  return wrapSensitiveStorage(asyncStorage, onUnavailable, allowDuringDeletion);
}

async function allSessionKeys(): Promise<string[]> {
  const store = storage();
  const keys = typeof store.getAllKeys === 'function' ? await store.getAllKeys() : [];
  return keys.filter(isAshaSessionKey);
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

const EMPTY: AshaSessionRecord[] = [];
/** Stored sessions, oldest first. Includes the active session once it has a row. */
let sessions: AshaSessionRecord[] = EMPTY;
/** The active session before its first row; it has no key and no index entry yet. */
let pendingActive: AshaSessionRecord | null = null;
let activeId: string | null = null;
/**
 * Sessions inserted in memory whose first record write has not succeeded yet.
 * They are neither indexed nor counted toward eviction until it does, so a
 * failed insertion can never cost an older durable session.
 */
const unpublished = new Set<string>();
let hydration: Promise<void> | null = null;
let hydrated = false;
// A general storage failure only permits retry. If specific records can't be
// opened, the learner can also choose to remove just those encrypted copies.
type ReadIssue = { removeUnavailable?: () => Promise<void> };
let incompleteRead: ReadIssue | null = null;
let generation = 0;
let writeTail: Promise<void> = Promise.resolve();
const queuedRecordWrites = new Set<string>();
let indexWriteQueued = false;
let writeFailureReported = false;
let pendingOps: { generation: number; run: () => void }[] = [];
let liveCallEnder: ((reason: AshaSessionEndReason) => void) | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

function replaceSessions(next: AshaSessionRecord[]) {
  if (next === sessions) return;
  sessions = next.length ? next : EMPTY;
  notify();
}

/** The sessions that are durable: on disk with an index entry (or about to get one). */
function publishedSessions() {
  return unpublished.size ? sessions.filter((session) => !unpublished.has(session.id)) : sessions;
}

function reportWriteFailure(error: unknown) {
  console.warn('Bolo could not save the Asha session log.', error);
  observe('runtime_error');
  if (writeFailureReported) return;
  writeFailureReported = true;
  showAppAlert('Could not save on this device', 'Bolo could not save this Asha session on the device. The conversation stays on screen until you leave. Check available storage.');
}

/** Runs a storage step after everything already queued, keeping the queue alive on failure. */
function enqueueWrite(step: () => Promise<void>): Promise<void> {
  const result = writeTail.then(step);
  writeTail = result.then(() => undefined, () => undefined);
  return result;
}

// A slow device can receive many captions during one storage write. Queue at
// most one follow-up write per record, reading the newest record when it begins.
function scheduleRecordWrite(id: string) {
  if (queuedRecordWrites.has(id)) return;
  queuedRecordWrites.add(id);
  const scheduled = generation;
  void enqueueWrite(async () => {
    queuedRecordWrites.delete(id);
    const record = sessions.find((session) => session.id === id);
    // Deleted or cleared since this was queued: the deletion wrote what it wanted.
    if (!record || scheduled !== generation || !canUseBrowserData()) return;
    await storage().setItem(ashaSessionKey(id), JSON.stringify(record));
    writeFailureReported = false;
    // The first durable write of a new session: publish its index entry, then make room.
    if (scheduled === generation && canUseBrowserData() && unpublished.delete(id)) {
      scheduleIndexWrite();
      enforceRetention();
    }
  }).catch(reportWriteFailure);
}

function scheduleIndexWrite() {
  // Keep the last complete index until every encrypted record can be read.
  if (indexWriteQueued || incompleteRead) return;
  indexWriteQueued = true;
  const scheduled = generation;
  void enqueueWrite(async () => {
    indexWriteQueued = false;
    if (scheduled !== generation || !canUseBrowserData()) return;
    await storage().setItem(ASHA_SESSION_INDEX_KEY, JSON.stringify(ashaSessionIndexEntries(publishedSessions())));
    writeFailureReported = false;
  }).catch(reportWriteFailure);
}

function scheduleRemoval(ids: string[]) {
  if (!ids.length || !canUseBrowserData()) return;
  void enqueueWrite(() => removeMany(ids.map(ashaSessionKey))).catch(reportWriteFailure);
}

/** Drops durable sessions past the retention limits, removes their keys, and republishes the index. */
function enforceRetention(now = new Date()) {
  const published = publishedSessions();
  const kept = pruneAshaSessions(published, now);
  const keptIds = new Set(kept.map((session) => session.id));
  const evicted = new Set(published.filter((session) => !keptIds.has(session.id)).map((session) => session.id));
  if (!evicted.size) return false;
  replaceSessions(sessions.filter((session) => !evicted.has(session.id)));
  scheduleRemoval([...evicted]);
  scheduleIndexWrite();
  return true;
}

function updateStoredRecord(id: string, update: (record: AshaSessionRecord) => AshaSessionRecord | null) {
  const index = sessions.findIndex((session) => session.id === id);
  if (index < 0) return;
  const current = sessions[index]!;
  const next = update(current);
  if (next === current) return;
  if (next) {
    replaceSessions(sessions.map((session, position) => (position === index ? next : session)));
    scheduleRecordWrite(id);
    return;
  }
  replaceSessions(sessions.filter((session) => session.id !== id));
  unpublished.delete(id);
  scheduleRemoval([id]);
  scheduleIndexWrite();
}

/** Applies an update to the active session, wherever it currently lives. */
function updateActive(update: (record: AshaSessionRecord) => AshaSessionRecord | null) {
  if (pendingActive) {
    const next = update(pendingActive);
    if (next === pendingActive) return;
    if (!next) {
      pendingActive = null;
      activeId = null;
      return;
    }
    if (!isAshaSessionStorable(next)) {
      pendingActive = next;
      return;
    }
    // First transcript row: write the record. Its index entry and any eviction of an
    // older session wait until that write has succeeded (see scheduleRecordWrite).
    pendingActive = null;
    unpublished.add(next.id);
    replaceSessions(sortAshaSessions([...sessions, next]));
    scheduleRecordWrite(next.id);
    return;
  }
  if (!activeId) return;
  const id = activeId;
  updateStoredRecord(id, update);
}

function apply(run: () => void) {
  if (!canUseBrowserData()) return;
  if (hydrated) {
    run();
    return;
  }
  pendingOps.push({ generation, run });
  void ensureAshaSessionLogLoaded();
}

async function hydrate() {
  const startedGeneration = generation;
  const current = () => generation === startedGeneration && canUseBrowserData();
  const loaded: AshaSessionRecord[] = [];
  const unavailable = new Map<string, string>();
  let indexedIds: string[] = [];
  const toRemove: string[] = [];
  try {
    const reader = storage((key, sealed) => unavailable.set(key, sealed));
    const [indexRaw, orphanKeys] = await Promise.all([reader.getItem(ASHA_SESSION_INDEX_KEY), allSessionKeys()]);
    if (!current()) return;
    const entries = sanitizeAshaSessionIndex(indexRaw);
    indexedIds = entries.map((entry) => entry.id);
    // Orphans are records written before their index entry could be published; adopt the valid ones.
    const ids = [...new Set([...indexedIds, ...orphanKeys.map((key) => key.slice(ashaSessionKey('').length))])];
    const values = ids.length ? await readMany(ids.map(ashaSessionKey), reader) : [];
    if (!current()) return;
    for (const [key, value] of values) {
      // A missing or temporarily locked value is never a reason to delete a key.
      if (value === null) continue;
      const record = sanitizeAshaSession(value);
      const id = key.slice(ashaSessionKey('').length);
      if (record && record.id === id) loaded.push(record);
      else toRemove.push(id);
    }
  } catch (error) {
    console.warn('Bolo could not read the Asha session log.', error);
    observe('runtime_error');
    if (current()) {
      incompleteRead = {};
      notify();
    }
    return;
  }
  if (!current()) return;
  const previousIssue = incompleteRead;
  incompleteRead = unavailable.size ? {
    removeUnavailable: async () => {
      // Recheck each value behind earlier writes. Unlocking the phone, a
      // replacement record or a full reset must make a stale confirmation safe.
      await enqueueWrite(async () => {
        if (!current() || activeId) return;
        const confirmed: string[] = [];
        const reader = storage((key, sealed) => {
          if (sealed === unavailable.get(key)) confirmed.push(key);
        });
        await readMany([...unavailable.keys()], reader);
        if (current() && !activeId) await removeMany(confirmed);
      });
      await ensureAshaSessionLogLoaded();
    },
  } : null;
  if (previousIssue !== incompleteRead) notify();
  const changed: string[] = [];
  const inMemory = new Set(sessions.map((record) => record.id));
  const recovered = loaded.flatMap((record) => {
    // A call may have started since a failed read. Never mark that call as crashed.
    if (inMemory.has(record.id)) return [];
    const next = recoverActiveAshaSession(record);
    if (!next) {
      toRemove.push(record.id);
      return [];
    }
    if (next !== record) changed.push(next.id);
    return [next];
  });
  const available = [...publishedSessions(), ...recovered];
  const kept = pruneAshaSessions(available, new Date());
  const keptIds = new Set(kept.map((session) => session.id));
  available.filter((session) => !keptIds.has(session.id)).forEach((session) => toRemove.push(session.id));
  replaceSessions(sortAshaSessions([...kept, ...sessions.filter((session) => unpublished.has(session.id))]));
  const indexChanged = JSON.stringify(indexedIds) !== JSON.stringify(kept.map((session) => session.id));
  const writes: Promise<void>[] = [];
  for (const id of changed.filter((candidate) => keptIds.has(candidate))) {
    scheduleRecordWrite(id);
    writes.push(writeTail);
  }
  if (!incompleteRead && toRemove.length) {
    scheduleRemoval([...new Set(toRemove)]);
    writes.push(writeTail);
  }
  if (!incompleteRead && indexChanged) {
    scheduleIndexWrite();
    writes.push(writeTail);
  }
  // Recovery must be on disk before a new call can create another active record.
  await Promise.all(writes);
}

/** Retry a partial read on the next visit, without blocking new calls. */
export function ensureAshaSessionLogLoaded(): Promise<void> {
  if (!canUseBrowserData()) return Promise.resolve();
  if (hydration) return hydration;
  hydration = hydrate().finally(() => {
    hydrated = true;
    if (incompleteRead) hydration = null;
    const ops = pendingOps;
    pendingOps = [];
    ops.forEach((op) => {
      if (op.generation === generation && canUseBrowserData()) op.run();
    });
  });
  return hydration;
}

export function getAshaSessions(): AshaSessionRecord[] {
  return sessions;
}

export function getAshaSessionReadIssue() {
  return incompleteRead;
}

export function useAshaSessionReadIssue() {
  return useSyncExternalStore(subscribeAshaSessionLog, getAshaSessionReadIssue, getAshaSessionReadIssue);
}

export function subscribeAshaSessionLog(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The current log for screens; triggers hydration on first use and re-applies retention on each open. */
export function useAshaSessionLog(): AshaSessionRecord[] {
  useEffect(() => {
    refreshAshaSessionRetention();
  }, []);
  return useSyncExternalStore(subscribeAshaSessionLog, getAshaSessions, getAshaSessions);
}

/**
 * Re-applies the 30-day / 3-session limits to the loaded log. Hydration prunes
 * once; a long-running app needs this again when it returns to the foreground
 * and when Last session opens, or an expired record stays visible.
 */
function refreshAshaSessionRetention() {
  if (!ashaSessionLogEnabled) return;
  if (incompleteRead) {
    void ensureAshaSessionLogLoaded();
    return;
  }
  apply(() => {
    enforceRetention();
  });
}

/** Expires stored sessions whenever the app returns to the foreground. Returns the unsubscribe. */
export function startAshaSessionRetention(): () => void {
  const subscription = AppState.addEventListener('change', (state) => {
    if (state === 'active') refreshAshaSessionRetention();
  });
  return () => subscription.remove();
}

/** The stored session whose transcript holds this live row, for associating a report locally. */
export function findAshaSessionIdForRow(rowId: string): string | undefined {
  return ashaSessionIdForRow(sessions, rowId);
}

type SessionEventDetails = { id?: string; at?: string };

export function logAshaSessionEvent(event: AshaSessionEvent, responseLanguage: AshaResponseLanguage, details: SessionEventDetails = {}) {
  if (!ashaSessionLogEnabled) return;
  const at = details.at ?? new Date().toISOString();
  apply(() => {
    switch (event.type) {
      case 'starting': {
        // A record still active here was never finalized; treat it like a crash.
        updateActive(recoverActiveAshaSession);
        const record = createAshaSessionRecord({
          id: details.id ?? createLocalId(),
          startedAt: at,
          responseLanguage,
          ...(event.mode ? { mode: event.mode } : {}),
          ...(event.lessonId ? { lessonId: event.lessonId } : {}),
        });
        pendingActive = record;
        activeId = record.id;
        return;
      }
      case 'ready':
        updateActive((record) => connectAshaSession(record, { connectedAt: at, ...(event.serverSessionId ? { serverSessionId: event.serverSessionId } : {}) }));
        return;
      case 'ended':
        updateActive((record) => finishAshaSession(record, { endedAt: at, endReason: event.reason }));
        activeId = null;
        pendingActive = null;
        return;
      default: {
        const unreachable: never = event;
        return unreachable;
      }
    }
  });
}

export function logAshaSessionSnapshot(rows: AshaSnapshotRow[]) {
  if (!ashaSessionLogEnabled) return;
  apply(() => updateActive((record) => mergeAshaSessionRows(record, rows)));
}

export function logAshaSessionTool(outcome: { savedPhrase?: string; lessonId?: string }) {
  if (!ashaSessionLogEnabled) return;
  apply(() => updateActive((record) => recordAshaSessionTool(record, outcome)));
}

export class UnavailableCallError extends Error {}

/** Run inside the write queue. A call can finish while an earlier write is pending. */
async function clearStoredSessions(ids: readonly string[], clearedAt: string, stillSelected?: () => boolean) {
  for (const id of ids) {
    if (stillSelected && !stillSelected()) throw new Error('The selected chat changed.');
    const current = sessions.find((session) => session.id === id);
    if (!current) continue; // Already removed by retention or a full reset.
    if (id === activeId) throw new Error('End the call before clearing its transcript.');
    const cleared = clearRecordContent(current, clearedAt);
    // Keep the original row ids available for a retry until this write succeeds.
    await storage().setItem(ashaSessionKey(id), JSON.stringify(cleared));
    if (!sessions.includes(current)) continue; // Never put a removed call back.
    replaceSessions(sessions.map((session) => session === current ? cleared : session));
    if (unpublished.delete(id)) scheduleIndexWrite();
  }
}

/**
 * The learner's explicit Clear chat: removes transcript rows and tool content
 * from every saved session while keeping minimal metadata, and persists each
 * cleared record. Rejects when the cleared records could not be written.
 */
export async function clearAshaSessionContent(): Promise<void> {
  await ensureAshaSessionLogLoaded();
  if (!canUseBrowserData()) return;
  if (incompleteRead) throw new UnavailableCallError('Bolo could not read every saved session. Try clearing the chat again.');
  const clearedAt = new Date().toISOString();
  // Invalidate queued capture writes so nothing from before the clear lands afterwards.
  generation += 1;
  queuedRecordWrites.clear();
  indexWriteQueued = false;
  const ids = sessions.map((session) => session.id);
  await enqueueWrite(() => clearStoredSessions(ids, clearedAt));
}

/**
 * Deleting one past chat: clears the transcript and tool content of each saved
 * session that holds any of these transcript rows, so a deleted voice chat does
 * not stay readable on Last session. Other sessions are untouched, and a call
 * in progress is never cleared this way. Rejects when a cleared record could
 * not be written.
 */
export async function clearAshaSessionContentForRows(
  rowIds: readonly string[],
  { readableOnly, stillSelected }: { readableOnly?: boolean; stillSelected?: () => boolean } = {},
): Promise<void> {
  const voiceIds = rowIds.filter((id) => isVoiceChatMessage({ id }));
  if (!ashaSessionLogEnabled || voiceIds.length === 0) return;
  await ensureAshaSessionLogLoaded();
  if (!canUseBrowserData()) return;
  if (stillSelected && !stillSelected()) throw new Error('The selected chat changed.');
  // A failed directory read tells us nothing about which calls are accessible.
  // Even explicit partial deletion must wait until the store can list them.
  if (incompleteRead && !incompleteRead.removeUnavailable) {
    throw new Error('Bolo could not load the call history. Please try again.');
  }
  // Row ids and session keys are generated independently. A missing row may
  // belong to an expired call or a locked one. Only a second, explicit choice
  // can leave the unreadable copy in place.
  if (!readableOnly && incompleteRead && voiceIds.some((id) => !findAshaSessionIdForRow(id))) {
    throw new UnavailableCallError('Bolo could not read every saved session. Try deleting the chat again.');
  }
  const ids = new Set(voiceIds);
  const clearedAt = new Date().toISOString();
  const matching = sessions.filter((session) => session.id !== activeId && session.rows.some((row) => ids.has(row.id)));
  if (!matching.length) return;
  await enqueueWrite(() => clearStoredSessions(matching.map((session) => session.id), clearedAt, stillSelected));
}

/**
 * Delete Bolo data: forgets every session now, before any await, and then
 * removes the index and every per-session key (including orphans) behind the
 * pending writes. The session in progress is never written again.
 */
export function deleteAllAshaSessions(): Promise<void> {
  if (!canClearBrowserData()) return Promise.resolve();
  generation += 1;
  incompleteRead = null;
  pendingOps = [];
  pendingActive = null;
  activeId = null;
  unpublished.clear();
  queuedRecordWrites.clear();
  indexWriteQueued = false;
  replaceSessions(EMPTY);
  // Nothing on disk is worth reading after this; a later load must not resurrect records.
  hydrated = true;
  hydration = Promise.resolve();
  return enqueueWrite(async () => {
    const keys = await allSessionKeys();
    await removeMany([ASHA_SESSION_INDEX_KEY, ...keys], true);
  });
}

/** The host that owns the live voice hook registers how to end its call. */
export function registerLiveCallEnder(end: (reason: AshaSessionEndReason) => void): () => void {
  liveCallEnder = end;
  return () => {
    if (liveCallEnder === end) liveCallEnder = null;
  };
}

/** Ends any running live call because the learner is deleting Bolo data. */
export function endLiveCallForDataDeletion() {
  liveCallEnder?.('data_deleted');
}
