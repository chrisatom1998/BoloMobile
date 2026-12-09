/**
 * AsyncStorage persistence for Pronunciation Scorer progress. One key holds every phrase's
 * record. Like the Asha session log, it lives outside `AppStateProvider`: writes go through one
 * serialized queue, and a generation counter guards Delete Bolo data so a write queued before the
 * deletion can never bring removed progress back.
 */
import { useEffect, useSyncExternalStore } from 'react';

import { pronunciationPhrases } from '@/data/pronunciation-phrases';
import { observe } from '@/lib/observability';
import {
  PRONUNCIATION_PROGRESS_KEY,
  commitAttemptScore,
  revertAttemptScore,
  sanitizePronunciationProgress,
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
let pendingChanges: PendingChange[] = [];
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
    if (scheduled !== generation) return;
    await storage().setItem(PRONUNCIATION_PROGRESS_KEY, serializePronunciationProgress(progress));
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
function replayPendingChanges(stored: PronunciationProgress): PronunciationProgress {
  const next: PronunciationProgress = { ...stored };
  for (const change of pendingChanges) {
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
  if (hydration) return hydration;
  const started = generation;
  hydration = (async () => {
    try {
      const stored = sanitizePronunciationProgress(await storage().getItem(PRONUNCIATION_PROGRESS_KEY), knownIds);
      if (started !== generation) return;
      replaceProgress(replayPendingChanges(stored));
    } catch (error) {
      console.warn('Bolo could not load pronunciation progress.', error);
    } finally {
      if (started === generation) {
        hydrated = true;
        pendingChanges = [];
      }
    }
  })();
  return hydration;
}

/** Records one attempt's score and returns the base to pass back if the attempt is re-marked. */
export function recordPronunciationScore(phraseId: string, score: number, kind: ScoreKind, base: AttemptBase | null, now = Date.now()): AttemptBase {
  const result = commitAttemptScore(progress[phraseId], score, kind, base, now);
  if (!hydrated) pendingChanges.push({ type: 'record', phraseId, score, kind, given: base, returned: result.base, now });
  replaceProgress({ ...progress, [phraseId]: result.progress });
  scheduleWrite();
  return result.base;
}

/** Sets aside a counted automatic score when the learner switches the attempt to self-check. */
export function revertPronunciationScore(phraseId: string, base: AttemptBase) {
  if (!hydrated) pendingChanges.push({ type: 'revert', phraseId, base });
  replaceProgress({ ...progress, [phraseId]: revertAttemptScore(progress[phraseId], base) });
  scheduleWrite();
}

/** Removes all pronunciation progress. Part of Delete Bolo data. */
export function deletePronunciationProgress(): Promise<void> {
  generation += 1;
  replaceProgress(EMPTY);
  // Nothing is left to load, and a read racing the removal must not bring old progress back.
  hydration = Promise.resolve();
  hydrated = true;
  pendingChanges = [];
  return enqueueWrite(async () => {
    await storage().removeItem(PRONUNCIATION_PROGRESS_KEY);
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
  progress = EMPTY;
  hydration = null;
  hydrated = false;
  pendingChanges = [];
  writeQueued = false;
  saveFailed = false;
  writeTail = Promise.resolve();
}
