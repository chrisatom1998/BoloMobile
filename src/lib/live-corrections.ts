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
  /** Position, among the learner's lines, of the newest line when the correction arrived. */
  anchor: number;
};

export const MAX_LIVE_CORRECTIONS = 40;

let entries: LiveCorrectionEntry[] = [];
let learnerRows = 0;
const listeners = new Set<() => void>();

/** Returns false once the per-call limit is reached. */
export function addLiveCorrection(correction: StructuredCorrection) {
  if (entries.length >= MAX_LIVE_CORRECTIONS) return false;
  entries = [...entries, { correction, anchor: Math.max(0, learnerRows - 1) }];
  listeners.forEach((listener) => listener());
  return true;
}

/** Called with each transcript snapshot so a new correction knows which line was newest. */
export function noteLiveLearnerRows(count: number) {
  learnerRows = Math.max(0, count);
}

/** A new call starts with no corrections. */
export function resetLiveCorrections() {
  entries = [];
  learnerRows = 0;
}

export function liveCorrectionEntries(): readonly LiveCorrectionEntry[] {
  return entries;
}

export function subscribeLiveCorrections(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function sameCorrection(a: StructuredCorrection, b: StructuredCorrection) {
  return a.say.devanagari === b.say.devanagari
    && a.youSaid.devanagari === b.youSaid.devanagari
    && a.youSaid.romanized === b.youSaid.romanized;
}

/**
 * Puts each correction on the learner line it belongs to. The line that was
 * newest when the correction arrived is tried first, then the one after it (its
 * transcript can land late), then earlier lines. A correction whose words are in
 * none of them still goes on the newest line, so it is never lost.
 */
export function attachLiveCorrections(messages: readonly ChatMessage[], list: readonly LiveCorrectionEntry[] = entries): ChatMessage[] {
  const learnerIndexes = messages.flatMap((message, index) => message.role === 'you' ? [index] : []);
  if (!list.length || !learnerIndexes.length) return messages.map(({ corrections: _dropped, ...message }) => message);
  const byMessage = new Map<number, StructuredCorrection[]>();
  for (const { correction, anchor } of list) {
    const start = Math.min(anchor, learnerIndexes.length - 1);
    const order = [start, start + 1];
    for (let earlier = start - 1; earlier >= 0; earlier -= 1) order.push(earlier);
    const found = order.find((position) => {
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
