import { romanizeDevanagari } from '@/lib/devanagari-romanization';
import { legacyTranscriptDisplay } from '@/lib/learner-phrase-display';
import type { ScriptPreference, StructuredCorrection } from '@/state/app-state-types';

/** One visible run of a learner's line. `correction` indexes into the corrections Asha sent back. */
export type InlineCorrectionPiece = {
  text: string;
  script: 'latin' | 'devanagari';
  correction?: number;
};

export type LearnerLineCorrections = {
  pieces: InlineCorrectionPiece[];
  /** Indexes of the corrections that were found in the line, in ascending order. */
  matched: number[];
};

type Range = { span: number; start: number; end: number; correction: number };

const LETTER = /[\p{L}\p{M}]/u;

function isWordEdge(text: string, index: number) {
  if (index < 0 || index >= text.length) return true;
  return !LETTER.test(text[index]!);
}

/** First whole-word occurrence of `needle` in `text` that does not overlap a taken range. */
function findWholeWord(text: string, needle: string, taken: readonly Range[], span: number, caseInsensitive: boolean) {
  const haystack = caseInsensitive ? text.toLocaleLowerCase() : text;
  const target = caseInsensitive ? needle.toLocaleLowerCase() : needle;
  // Lower-casing can change a string's length in rare scripts; offsets would no longer line up.
  if (!target || haystack.length !== text.length || target.length !== needle.length) return -1;
  let from = 0;
  while (from <= haystack.length - target.length) {
    const start = haystack.indexOf(target, from);
    if (start < 0) return -1;
    const end = start + target.length;
    const free = taken.every((range) => range.span !== span || end <= range.start || start >= range.end);
    if (free && isWordEdge(text, start - 1) && isWordEdge(text, end)) return start;
    from = start + 1;
  }
  return -1;
}

/**
 * Finds each correction's "you said" words inside the learner's own line, as it
 * is displayed. A correction matches at most once and only on whole words, so a
 * correction that the line does not literally contain stays unmatched and keeps
 * showing in Asha's reply instead.
 */
export function learnerLineCorrections(
  text: string,
  corrections: readonly StructuredCorrection[] | undefined,
  scriptPreference: ScriptPreference,
): LearnerLineCorrections {
  const spans = legacyTranscriptDisplay(text, { normalizeKnown: false, scriptPreference }).spans.map((span) => ({
    ...span,
    text: span.text.normalize('NFC'),
  }));
  const ranges: Range[] = [];
  (corrections ?? []).forEach((correction, index) => {
    const needles: { script: 'latin' | 'devanagari'; value: string }[] = [];
    const devanagari = correction.youSaid.devanagari?.trim().normalize('NFC');
    const romanized = correction.youSaid.romanized?.trim().normalize('NFC');
    if (devanagari) needles.push({ script: 'devanagari', value: devanagari });
    if (romanized) needles.push({ script: 'latin', value: romanized });
    // A Latin-script learner sees Devanagari speech romanized by the app, so try the app's own spelling too.
    const derived = devanagari ? romanizeDevanagari(devanagari).trim().normalize('NFC') : '';
    if (derived && derived !== romanized) needles.push({ script: 'latin', value: derived });
    for (const needle of needles) {
      for (let span = 0; span < spans.length; span += 1) {
        if (spans[span]!.script !== needle.script) continue;
        const start = findWholeWord(spans[span]!.text, needle.value, ranges, span, needle.script === 'latin');
        if (start < 0) continue;
        ranges.push({ span, start, end: start + needle.value.length, correction: index });
        return;
      }
    }
  });

  const pieces: InlineCorrectionPiece[] = [];
  spans.forEach((span, spanIndex) => {
    let cursor = 0;
    const inSpan = ranges.filter((range) => range.span === spanIndex).sort((a, b) => a.start - b.start);
    for (const range of inSpan) {
      if (range.start > cursor) pieces.push({ text: span.text.slice(cursor, range.start), script: span.script });
      pieces.push({ text: span.text.slice(range.start, range.end), script: span.script, correction: range.correction });
      cursor = range.end;
    }
    if (cursor < span.text.length) pieces.push({ text: span.text.slice(cursor), script: span.script });
  });

  return { pieces, matched: ranges.map((range) => range.correction).sort((a, b) => a - b) };
}

/**
 * Whether the line itself holds the correction's "you said" words. Unlike
 * `learnerLineCorrections` this does not depend on how the line is displayed:
 * a phrase that crosses scripts ("office जाता है") sits in two display runs, so
 * it can never be underlined, yet the learner did say it. Both sides are
 * compared in the app's own Latin spelling, on whole words.
 */
export function learnerLineHasCorrection(text: string, correction: StructuredCorrection) {
  if (learnerLineCorrections(text, [correction], 'both').matched.length > 0) return true;
  const latin = (value: string) => romanizeDevanagari(value.normalize('NFC')).replace(/\s+/gu, ' ').trim();
  const source = latin(text);
  return [correction.youSaid.romanized, correction.youSaid.devanagari].some((value) => {
    const needle = value ? latin(value) : '';
    return needle !== '' && findWholeWord(source, needle, [], 0, true) >= 0;
  });
}

export function inlineCorrectionKey(messageId: string, index: number) {
  return `${messageId}\u0000${index}`;
}
