/**
 * Pure rules for Pronunciation Scorer progress: one record per phrase with the best score,
 * whether that best was an automatic or a self score, the attempt count, and when it was last
 * practiced. Mirrors the prototype's `commitScore` / `switchToSelf` bookkeeping.
 */

export type ScoreKind = 'auto' | 'self';

export type PhraseProgress = {
  best: number | null;
  kind: ScoreKind | null;
  attempts: number;
  /** Epoch milliseconds of the last scored attempt; 0 when never practiced. */
  last: number;
  lastScore: number | null;
};

export type PronunciationProgress = Record<string, PhraseProgress>;

/** What the saved best was before the current attempt first counted. */
export type AttemptBase = { best: number | null; kind: ScoreKind | null };

export const PRONUNCIATION_PROGRESS_KEY = 'bolo-pronunciation-progress-v1';
export const PRONUNCIATION_PROGRESS_VERSION = 1 as const;
const MAX_ATTEMPTS = 100_000;

export function emptyPhraseProgress(): PhraseProgress {
  return { best: null, kind: null, attempts: 0, last: 0, lastScore: null };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeScore(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(100, Math.max(0, Math.round(value)));
}

function sanitizePhraseProgress(value: unknown): PhraseProgress | null {
  if (!isRecord(value)) return null;
  const attempts = typeof value.attempts === 'number' && Number.isFinite(value.attempts)
    ? Math.min(MAX_ATTEMPTS, Math.max(0, Math.floor(value.attempts)))
    : 0;
  if (attempts === 0) return null;
  const best = sanitizeScore(value.best);
  const kind = value.kind === 'auto' || value.kind === 'self' ? value.kind : null;
  const last = typeof value.last === 'number' && value.last > 0 && value.last <= 8.64e15 ? Math.floor(value.last) : 0;
  return { best, kind: best === null ? null : kind, attempts, last, lastScore: sanitizeScore(value.lastScore) };
}

/** Parses stored progress, keeping only well-formed records for known phrase ids. */
export function sanitizePronunciationProgress(raw: string | null, knownIds: readonly string[]): PronunciationProgress {
  return parsePronunciationProgress(raw, knownIds) ?? {};
}

/** Distinguish a genuinely empty store from damaged data before replacing or backing it up. */
export function parsePronunciationProgress(raw: string | null, knownIds: readonly string[]): PronunciationProgress | null {
  if (raw === null) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !isRecord(parsed.phrases)) return null;
  const { phrases } = parsed;
  const records = sanitizePronunciationRecords(phrases, knownIds);
  // A previous catalog may contain only retired ids. That is still a readable
  // store, so it must not permanently block new marks or progress exports.
  const hasKnownPhrase = knownIds.some((id) => Object.hasOwn(phrases, id));
  return hasKnownPhrase && !Object.keys(records).length ? null : records;
}

/** Allow only the score fields for phrases this build knows how to practice. */
export function sanitizePronunciationRecords(phrases: unknown, knownIds: readonly string[]): PronunciationProgress {
  if (!isRecord(phrases)) return {};
  const progress: PronunciationProgress = {};
  for (const id of knownIds) {
    const record = sanitizePhraseProgress(phrases[id]);
    if (record) progress[id] = record;
  }
  return progress;
}

export function serializePronunciationProgress(progress: PronunciationProgress): string {
  return JSON.stringify({ v: PRONUNCIATION_PROGRESS_VERSION, phrases: progress });
}

/**
 * Records a score for one attempt. The first call for an attempt passes `base: null`, counts the
 * attempt and returns the base to pass back; re-marking a self-check passes that base so one
 * attempt never counts twice and a lowered mark can lower the best it had set.
 */
export function commitAttemptScore(
  current: PhraseProgress | undefined,
  score: number,
  kind: ScoreKind,
  base: AttemptBase | null,
  now: number,
): { progress: PhraseProgress; base: AttemptBase } {
  const previous = current ?? emptyPhraseProgress();
  const attemptBase = base ?? { best: previous.best, kind: previous.kind };
  const improved = attemptBase.best === null || score > attemptBase.best;
  return {
    base: attemptBase,
    progress: {
      best: improved ? score : attemptBase.best,
      kind: improved ? kind : attemptBase.kind,
      attempts: previous.attempts + (base ? 0 : 1),
      last: now,
      lastScore: score,
    },
  };
}

/** Takes a set-aside automatic score back out of the saved best. The attempt stays counted. */
export function revertAttemptScore(current: PhraseProgress | undefined, base: AttemptBase): PhraseProgress {
  const previous = current ?? emptyPhraseProgress();
  return { ...previous, best: base.best, kind: base.kind, lastScore: null };
}

export type PronunciationStats = { practiced: number; total: number; averageBest: number | null };

export function pronunciationStats(progress: PronunciationProgress, ids: readonly string[]): PronunciationStats {
  let practiced = 0;
  let sum = 0;
  for (const id of ids) {
    const record = progress[id];
    if (record && record.attempts > 0 && record.best !== null) {
      practiced += 1;
      sum += record.best;
    }
  }
  return { practiced, total: ids.length, averageBest: practiced ? Math.round(sum / practiced) : null };
}

/** Mastery dots light at best scores of 50, 75 and 90, as in the prototype. */
export const MASTERY_THRESHOLDS = [50, 75, 90] as const;

export function masteryLevel(record: PhraseProgress | undefined): number {
  if (!record || record.attempts === 0 || record.best === null) return 0;
  const best = record.best;
  return MASTERY_THRESHOLDS.filter((threshold) => best >= threshold).length;
}

export function relativeDay(timestamp: number, now = Date.now()): string {
  if (!timestamp) return '';
  const then = new Date(timestamp);
  const today = new Date(now);
  const startOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((startOf(today) - startOf(then)) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  return then.toLocaleDateString();
}
