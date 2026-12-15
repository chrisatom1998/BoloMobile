/**
 * AsyncStorage persistence for Pronunciation Scorer progress. One key holds every phrase's
 * record. Like the Asha session log, it lives outside `AppStateProvider`: writes go through one
 * serialized queue, and a generation counter guards Delete Bolo data so a write queued before the
 * deletion can never bring removed progress back.
 */
import { useEffect, useSyncExternalStore } from 'react';

import { canClearBrowserData, canUseBrowserData, runWithBrowserData } from '@/lib/browser-data-deletion';

import { pronunciationPhrases } from '@/data/pronunciation-phrases';
import { observe } from '@/lib/observability';
import {
  PRONUNCIATION_PROGRESS_KEY,
  commitAttemptScore,
  revertAttemptScore,
  parsePronunciationProgress,
  serializePronunciationProgress,
  type AttemptBase,
  type PronunciationProgress,
  type ScoreKind,
} from '@/lib/pronunciation-progress';

type LocalStorage = {
  getItem(key: string): Promise<string | null>;
  removeItem(key: string): Promise<void>;
  setItem(key: string, value: string): Promise<void>;
};

// Lazy like the session log: pure UI tests import the store without a native bridge.
function storage(): LocalStorage {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('@react-native-async-storage/async-storage') as { default: LocalStorage }).default;
}

const EMPTY: PronunciationProgress = {};
const knownIds = pronunciationPhrases.map((phrase) => phrase.id);

/**
 * A score recorded or set aside before stored progress has loaded. It was applied to an empty
 * in-memory record, so it is replayed on top of the stored record once that arrives.
 */
type PendingChange =
  | { type: 'record'; phraseId: string; score: number; kind: ScoreKind; given: AttemptBase | null; returned: AttemptBase; now: number }
  | { type: 'revert'; phraseId: string; base: AttemptBase };

let progress: PronunciationProgress = EMPTY;
let hydration: Promise<void> | null = null;
let hydrated = false;
let loadFailed = false;
let pendingChanges: PendingChange[] = [];
let restoreChanges: PendingChange[] | null = null;
let generation = 0;
let writeTail: Promise<void> = Promise.resolve();
let writeQueued = false;
let saveFailed = false;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

function replaceProgress(next: PronunciationProgress) {
  progress = next;
  notify();
}

function setSaveFailed(failed: boolean) {
  if (saveFailed === failed) return;
  saveFailed = failed;
  notify();
}

function enqueueWrite(step: () => Promise<void>): Promise<void> {
  const result = writeTail.then(step);
  writeTail = result.then(() => undefined, () => undefined);
  return result;
}

// Several marks can land during one storage write. Queue at most one follow-up write, which
// serializes whatever is newest when it starts.
function scheduleWrite() {
  if (writeQueued) return;
  writeQueued = true;
  const scheduled = generation;
  void enqueueWrite(async () => {
    // Never write before stored progress has been merged in: a score recorded during
    // start-up would otherwise overwrite everything saved earlier.
    await hydratePronunciationProgress();
    writeQueued = false;
    if (scheduled !== generation || !canUseBrowserData()) return;
    if (loadFailed) throw new Error('Cannot overwrite unread pronunciation scores');
    await runWithBrowserData(() => storage().setItem(PRONUNCIATION_PROGRESS_KEY, serializePronunciationProgress(progress)));
    setSaveFailed(false);
  }).catch((error: unknown) => {
    console.warn('Bolo could not save pronunciation progress.', error);
    observe('runtime_error');
    setSaveFailed(true);
  });
}

/**
 * Replays early changes on top of what was stored, so a phrase's saved best and attempt count
 * survive a score that arrived before the load finished. The base handed to the caller for an
 * early attempt was taken from an empty record; it is corrected in place, because the caller
 * passes that same object back when the attempt is re-marked or set aside.
 */
function replayPendingChanges(stored: PronunciationProgress, changes: PendingChange[]): PronunciationProgress {
  const next: PronunciationProgress = { ...stored };
  for (const change of changes) {
    if (change.type === 'revert') {
      next[change.phraseId] = revertAttemptScore(next[change.phraseId], change.base);
      continue;
    }
    const result = commitAttemptScore(next[change.phraseId], change.score, change.kind, change.given, change.now);
    if (!change.given) Object.assign(change.returned, result.base);
    next[change.phraseId] = result.progress;
  }
  return next;
}

/** Loads stored progress once. Scores recorded before it finishes are replayed on top of it. */
export function hydratePronunciationProgress(): Promise<void> {
  if (!canUseBrowserData()) return Promise.resolve();
  if (hydration) return hydration;
  const started = generation;
  hydration = (async () => {
    try {
      const stored = parsePronunciationProgress(await storage().getItem(PRONUNCIATION_PROGRESS_KEY), knownIds);
      if (started !== generation || !canUseBrowserData()) return;
      if (!stored) throw new Error('Unreadable pronunciation progress');
      const changed = pendingChanges.length > 0;
      replaceProgress(replayPendingChanges(stored, pendingChanges));
      loadFailed = false;
      hydrated = true;
      pendingChanges = [];
      if (changed) scheduleWrite();
    } catch (error) {
      if (started === generation) loadFailed = true;
      console.warn('Bolo could not load pronunciation progress.', error);
    } finally {
      // Keep any newly recorded attempts for the next successful read.
      if (started === generation && loadFailed) hydration = null;
    }
  })();
  return hydration;
}

/** Records one attempt's score and returns the base to pass back if the attempt is re-marked. */
export function recordPronunciationScore(phraseId: string, score: number, kind: ScoreKind, base: AttemptBase | null, now = Date.now()): AttemptBase {
  const result = commitAttemptScore(progress[phraseId], score, kind, base, now);
  if (!canUseBrowserData()) return result.base;
  const change: PendingChange = { type: 'record', phraseId, score, kind, given: base, returned: result.base, now };
  if (!hydrated) pendingChanges.push(change);
  restoreChanges?.push(change);
  replaceProgress({ ...progress, [phraseId]: result.progress });
  scheduleWrite();
  return result.base;
}

/** Sets aside a counted automatic score when the learner switches the attempt to self-check. */
export function revertPronunciationScore(phraseId: string, base: AttemptBase) {
  if (!canUseBrowserData()) return;
  const change: PendingChange = { type: 'revert', phraseId, base };
  if (!hydrated) pendingChanges.push(change);
  restoreChanges?.push(change);
  replaceProgress({ ...progress, [phraseId]: revertAttemptScore(progress[phraseId], base) });
  scheduleWrite();
}

/** Settings can be opened before the scorer has ever mounted. Never export an unread empty store. */
export async function pronunciationForBackup(): Promise<PronunciationProgress> {
  const started = generation;
  await writeTail;
  await hydratePronunciationProgress();
  if (started !== generation || loadFailed || !canUseBrowserData()) throw new Error('Pronunciation progress unavailable');
  return progress;
}

/** Serialize the joint backup write behind prior score writes. Publish the new scores only
 * after it succeeds, replaying any attempts made while that write was in flight. */
export function restorePronunciationProgress(next: PronunciationProgress, persist: (entry: [string, string]) => Promise<void>) {
  if (restoreChanges) return Promise.reject(new Error('A restore is already running'));
  const started = generation;
  const changes: PendingChange[] = [];
  restoreChanges = changes;
  return enqueueWrite(async () => {
    try {
      await hydratePronunciationProgress();
      if (started !== generation || !canUseBrowserData()) throw new Error('Restore cancelled by data deletion');
      await persist([PRONUNCIATION_PROGRESS_KEY, serializePronunciationProgress(next)]);
      if (started !== generation || !canUseBrowserData()) throw new Error('Restore cancelled by data deletion');
      loadFailed = false;
      hydrated = true;
      hydration = Promise.resolve();
      pendingChanges = [];
      replaceProgress(replayPendingChanges(next, changes));
      if (changes.length) scheduleWrite();
      setSaveFailed(false);
    } finally {
      if (restoreChanges === changes) restoreChanges = null;
    }
  });
}

/** Removes all pronunciation progress. Part of Delete Bolo data. */
export function deletePronunciationProgress(): Promise<void> {
  if (!canClearBrowserData()) return Promise.resolve();
  generation += 1;
  restoreChanges = null;
  loadFailed = false;
  replaceProgress(EMPTY);
  // Nothing is left to load, and a read racing the removal must not bring old progress back.
  hydration = Promise.resolve();
  hydrated = true;
  pendingChanges = [];
  return enqueueWrite(async () => {
    await runWithBrowserData(() => storage().removeItem(PRONUNCIATION_PROGRESS_KEY), true);
    setSaveFailed(false);
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPronunciationProgress(): PronunciationProgress {
  return progress;
}

export function usePronunciationProgress(): { progress: PronunciationProgress; saveFailed: boolean } {
  useEffect(() => {
    void hydratePronunciationProgress();
  }, []);
  const current = useSyncExternalStore(subscribe, getPronunciationProgress, getPronunciationProgress);
  const failed = useSyncExternalStore(subscribe, () => saveFailed, () => saveFailed);
  return { progress: current, saveFailed: failed };
}

/** Test seam: forget in-memory state so each test starts from storage. */
export function resetPronunciationProgressStoreForTests() {
  generation += 1;
  restoreChanges = null;
  loadFailed = false;
  progress = EMPTY;
  hydration = null;
  hydrated = false;
  pendingChanges = [];
  writeQueued = false;
  saveFailed = false;
  writeTail = Promise.resolve();
}
