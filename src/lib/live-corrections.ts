import { learnerLineCorrections } from '@/lib/inline-corrections';
import { getLiveDiagnostics, saveLiveDiagnostics, updateLiveDiagnostics } from '@/lib/live-diagnostics';
import { observe } from '@/lib/observability';
import { MAX_STRUCTURED_CORRECTIONS } from '@/lib/structured-reply';
import type { ChatMessage, StructuredCorrection } from '@/state/app-state-types';

/**
 * Corrections Asha gave during the current voice call: reported by her through
 * the `show_learner_correction` tool, or found by the per-line check when she
 * corrected aloud without reporting it. Voice transcript rows are rebuilt from scratch
 * on every snapshot, so the corrections are kept here and re-attached each time.
 * Module state, because the call may be owned by the floating Asha host or by
 * the Asha screen, and both must see the same list.
 */
export type LiveCorrectionEntry = {
  correction: StructuredCorrection;
  /**
   * Id of the learner line that was newest when the correction arrived. Null
   * until the call has a learner line. Row ids are stable, row positions are not:
   * a long call drops its oldest rows.
   */
  anchorId: string | null;
  /** `tool`: Asha reported it. `line`: the per-line check found it in what she said. */
  source: 'tool' | 'line';
};

/** Told about every transcript snapshot of the call, after its corrections are attached, and about each reset. */
export type LiveSnapshotObserver = {
  onSnapshot: (messages: readonly ChatMessage[]) => void;
  onReset: () => void;
};

export const MAX_LIVE_CORRECTIONS = 40;

let entries: LiveCorrectionEntry[] = [];
let learnerRowIds: readonly string[] = [];
/** Bumped for each new call, so rows cached from the call before are never replayed into it. */
let generation = 0;
const listeners = new Set<() => void>();
let snapshotObserver: LiveSnapshotObserver | null = null;

/** One observer at a time; it outlives resets, so it is set once per call owner and replaced by the next. */
export function setLiveSnapshotObserver(observer: LiveSnapshotObserver | null) {
  snapshotObserver = observer;
}

/** Changes whenever a call's corrections are reset, so late work for an earlier call can be recognised and dropped. */
export function liveCorrectionGeneration() {
  return generation;
}

/**
 * Returns false once the per-call limit is reached. A tool correction takes the
 * newest learner line. The per-line check names the exact line it was made for,
 * and is refused when that line is no longer in the transcript.
 */
export function addLiveCorrection(correction: StructuredCorrection, line?: { anchorId: string }) {
  if (entries.length >= MAX_LIVE_CORRECTIONS) return false;
  if (line && !learnerRowIds.includes(line.anchorId)) return false;
  entries = [...entries, line
    ? { correction, anchorId: line.anchorId, source: 'line' }
    : { correction, anchorId: learnerRowIds[learnerRowIds.length - 1] ?? null, source: 'tool' }];
  observe('live_correction_stored');
  listeners.forEach((listener) => listener());
  return true;
}

/**
 * Called with the learner row ids of each transcript snapshot, oldest first.
 * A correction that arrived before the first learner line takes that line, and a
 * correction whose line has left the retained transcript expires with it.
 */
export function noteLiveLearnerRows(ids: readonly string[]) {
  const previousIds = learnerRowIds;
  learnerRowIds = ids;
  if (!entries.length) return;
  const retained = new Set(ids);
  const first = ids[0];
  const next: LiveCorrectionEntry[] = [];
  for (const entry of entries) {
    if (entry.anchorId === null) {
      next.push(first !== undefined ? { ...entry, anchorId: first } : entry);
      continue;
    }
    if (retained.has(entry.anchorId)) {
      next.push(entry);
      continue;
    }
    // If a row disappeared while an earlier learner row is still retained, the
    // transcript store merged it into a preceding row rather than evicting from
    // the front of the window. Re-anchor to the nearest surviving predecessor.
    const priorIndex = previousIds.indexOf(entry.anchorId);
    let predecessor: string | undefined;
    for (let index = priorIndex - 1; index >= 0; index -= 1) {
      const candidate = previousIds[index]!;
      if (retained.has(candidate)) {
        predecessor = candidate;
        break;
      }
    }
    if (predecessor !== undefined) next.push({ ...entry, anchorId: predecessor });
  }
  if (next.length !== entries.length || next.some((entry, index) => entry !== entries[index])) entries = next;
}

/** A new call starts with no corrections. */
export function resetLiveCorrections() {
  entries = [];
  learnerRowIds = [];
  generation += 1;
  snapshotObserver?.onReset();
}

export function liveCorrectionEntries(): readonly LiveCorrectionEntry[] {
  return entries;
}

export function subscribeLiveCorrections(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * Holds the latest transcript snapshot of the current call so it can be drawn
 * again when a correction arrives. Rows remembered during an earlier call are
 * never handed back once a new call has started.
 */
export function createLiveSnapshotReplay<T>() {
  let cached: { rows: T; generation: number } | null = null;
  return {
    remember(rows: T) { cached = { rows, generation }; },
    current(): T | null {
      if (!cached) return null;
      if (cached.generation !== generation) {
        cached = null;
        return null;
      }
      return cached.rows;
    },
    clear() { cached = null; },
  };
}

function sameCorrection(a: StructuredCorrection, b: StructuredCorrection) {
  return a.say.devanagari === b.say.devanagari
    && a.youSaid.devanagari === b.youSaid.devanagari
    && a.youSaid.romanized === b.youSaid.romanized;
}

/**
 * Puts each correction on the learner line it belongs to. The line that was
 * newest when the correction arrived is tried first, then the one after it (its
 * transcript can land late), then the one before. A correction whose words are
 * in none of them stays on its own line. A correction whose line is no longer in
 * the transcript is left off rather than moved to a line Asha never corrected.
 * A correction from the per-line check stays on the one line it was made for,
 * and gives way when Asha reported a correction for that line herself.
 */
export function attachLiveCorrections(messages: readonly ChatMessage[], list: readonly LiveCorrectionEntry[] = entries): ChatMessage[] {
  const learnerIndexes = messages.flatMap((message, index) => message.role === 'you' ? [index] : []);
  const byMessage = new Map<number, LiveCorrectionEntry[]>();
  const reanchored = list === entries ? new Map<LiveCorrectionEntry, string>() : null;
  for (const entry of list) {
    const { correction, anchorId } = entry;
    const start = anchorId === null ? -1 : learnerIndexes.findIndex((index) => messages[index]!.id === anchorId);
    if (start < 0) continue;
    const found = (entry.source === 'line' ? [start] : [start, start + 1, start - 1]).find((position) => {
      const index = learnerIndexes[position];
      return index !== undefined && learnerLineCorrections(messages[index]!.text, [correction], 'both').matched.length > 0;
    });
    const index = learnerIndexes[found ?? start]!;
    const attached = byMessage.get(index) ?? [];
    if (attached.length >= MAX_STRUCTURED_CORRECTIONS || attached.some((existing) => sameCorrection(existing.correction, correction))) continue;
    if (reanchored && found === start + 1) reanchored.set(entry, messages[index]!.id);
    byMessage.set(index, [...attached, entry]);
  }
  if (reanchored && reanchored.size > 0) {
    entries = entries.map((entry) => {
      const nextAnchorId = reanchored.get(entry);
      return nextAnchorId ? { ...entry, anchorId: nextAnchorId } : entry;
    });
  }
  return messages.map(({ corrections: _dropped, ...message }, index) => {
    const attached = byMessage.get(index);
    if (!attached) return message;
    const reported = attached.filter((entry) => entry.source === 'tool');
    return { ...message, corrections: (reported.length ? reported : attached).map((entry) => entry.correction) };
  });
}

/** One transcript snapshot, as chat messages, with this call's corrections on the lines they belong to. */
export function withLiveCorrections(messages: readonly ChatMessage[]): ChatMessage[] {
  noteLiveLearnerRows(messages.flatMap((message) => message.role === 'you' ? [message.id] : []));
  const attached = attachLiveCorrections(messages);
  const shown = attached.filter((message) => message.corrections?.length).length;
  const before = getLiveDiagnostics();
  if (before.correctionsStored !== entries.length || before.correctionsShown !== shown) {
    updateLiveDiagnostics({ correctionsStored: entries.length, correctionsShown: shown });
    saveLiveDiagnostics();
  }
  snapshotObserver?.onSnapshot(attached);
  return attached;
}
