import { learnerLineCorrections } from '@/lib/inline-corrections';
import { MAX_STRUCTURED_CORRECTIONS } from '@/lib/structured-reply';
import type { ChatMessage, StructuredCorrection } from '@/state/app-state-types';

/**
 * Corrections Asha reported during the current voice call, through the
 * `show_learner_correction` tool. Voice transcript rows are rebuilt from scratch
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
};

export const MAX_LIVE_CORRECTIONS = 40;

let entries: LiveCorrectionEntry[] = [];
let learnerRowIds: readonly string[] = [];
/** Bumped for each new call, so rows cached from the call before are never replayed into it. */
let generation = 0;
const listeners = new Set<() => void>();

/** Returns false once the per-call limit is reached. */
export function addLiveCorrection(correction: StructuredCorrection) {
  if (entries.length >= MAX_LIVE_CORRECTIONS) return false;
  entries = [...entries, { correction, anchorId: learnerRowIds[learnerRowIds.length - 1] ?? null }];
  listeners.forEach((listener) => listener());
  return true;
}

/**
 * Called with the learner row ids of each transcript snapshot, oldest first.
 * A correction that arrived before the first learner line takes that line, and a
 * correction whose line has left the retained transcript expires with it.
 */
export function noteLiveLearnerRows(ids: readonly string[]) {
  learnerRowIds = ids;
  if (!entries.length) return;
  const retained = new Set(ids);
  const first = ids[0];
  const next = entries
    .map((entry) => entry.anchorId === null && first !== undefined ? { ...entry, anchorId: first } : entry)
    .filter((entry) => entry.anchorId === null || retained.has(entry.anchorId));
  if (next.length !== entries.length || next.some((entry, index) => entry !== entries[index])) entries = next;
}

/** A new call starts with no corrections. */
export function resetLiveCorrections() {
  entries = [];
  learnerRowIds = [];
  generation += 1;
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
    current(): T | null { return cached && cached.generation === generation ? cached.rows : null; },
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
 */
export function attachLiveCorrections(messages: readonly ChatMessage[], list: readonly LiveCorrectionEntry[] = entries): ChatMessage[] {
  const learnerIndexes = messages.flatMap((message, index) => message.role === 'you' ? [index] : []);
  const byMessage = new Map<number, StructuredCorrection[]>();
  for (const { correction, anchorId } of list) {
    const start = anchorId === null ? -1 : learnerIndexes.findIndex((index) => messages[index]!.id === anchorId);
    if (start < 0) continue;
    const found = [start, start + 1, start - 1].find((position) => {
      const index = learnerIndexes[position];
      return index !== undefined && learnerLineCorrections(messages[index]!.text, [correction], 'both').matched.length > 0;
    });
    const index = learnerIndexes[found ?? start]!;
    const attached = byMessage.get(index) ?? [];
    if (attached.length >= MAX_STRUCTURED_CORRECTIONS || attached.some((existing) => sameCorrection(existing, correction))) continue;
    byMessage.set(index, [...attached, correction]);
  }
  return messages.map(({ corrections: _dropped, ...message }, index) => {
    const attached = byMessage.get(index);
    return attached ? { ...message, corrections: attached } : message;
  });
}

/** One transcript snapshot, as chat messages, with this call's corrections on the lines they belong to. */
export function withLiveCorrections(messages: readonly ChatMessage[]): ChatMessage[] {
  noteLiveLearnerRows(messages.flatMap((message) => message.role === 'you' ? [message.id] : []));
  return attachLiveCorrections(messages);
}
