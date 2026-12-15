/**
 * Pure scoring for the Pronunciation Scorer, ported from the verified web prototype
 * (pronunciation-prototype/index.html, the PURE-START..PURE-END block).
 *
 * A recognizer transcript is aligned word by word to the target phrase. Each target word is
 * good (1), close (0.5) or missed (0); the score is round(100 * sum / wordCount). Nothing here
 * touches React, storage or native modules, so it is unit-tested directly.
 */

export type WordStatus = 'good' | 'close' | 'missed';

export type TargetWord = { hi: string; ro: string };

export type ScoredWord = TargetWord & {
  /** The recognized word matched to this target word, or '' when nothing matched. */
  heard: string;
  /** Similarity 0..1 between the target and the heard word. */
  sim: number;
  /** null only in the self-score flow, before the learner has marked the word. */
  status: WordStatus | null;
};

export type Alignment = {
  words: ScoredWord[];
  /** Recognized words that matched no target word. Shown, never penalized. */
  extras: string[];
};

export const GOOD_AT = 0.8;
export const CLOSE_AT = 0.5;

const PUNCT = /[।॥.,!?;:"'‘’“”()[\]{}\-–—…/\\|]/g;
const DEVANAGARI = /[ऀ-ॿ]/;

export function tokenize(text: string): string[] {
  return String(text ?? '').replace(PUNCT, ' ').split(/\s+/).filter(Boolean);
}

export function isDevanagari(text: string): boolean {
  return DEVANAGARI.test(text);
}

/** Folds spellings that sound the same: nukta, chandrabindu vs anusvara, nasal+virama vs anusvara. */
export function normalizeDevanagari(word: string): string {
  return String(word).normalize('NFC')
    .replace(/[‌‍़]/g, '')
    .replace(/ँ/g, 'ं')
    .replace(/[ङञणनम]्/g, 'ं');
}

const CONSONANTS: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'v',
  श: 'sh', ष: 'sh', स: 's', ह: 'h',
};
const VOWELS: Record<string, string> = {
  अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o',
};
const MATRAS: Record<string, string> = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o',
};
const VIRAMA = '्';
const ANUSVARA = 'ं';
const VISARGA = 'ः';

/** Rough Devanagari to Latin, used only as a comparison key and never shown to the learner. */
export function transliterate(word: string): string {
  const chars = Array.from(normalizeDevanagari(word));
  let out = '';
  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index] as string;
    const next = chars[index + 1];
    const consonant = CONSONANTS[char];
    if (consonant !== undefined) {
      out += consonant;
      const matra = next === undefined ? undefined : MATRAS[next];
      if (matra !== undefined) {
        out += matra;
        index += 1;
      } else if (next === VIRAMA) {
        index += 1;
      } else if (next === undefined) {
        // A word-final consonant drops its inherent vowel, except in a one-letter word.
        if (chars.length === 1) out += 'a';
      } else {
        out += 'a';
      }
    } else if (VOWELS[char] !== undefined) out += VOWELS[char];
    else if (MATRAS[char] !== undefined) out += MATRAS[char];
    else if (char === ANUSVARA) out += 'n';
    else if (char === VISARGA) out += 'h';
  }
  return out;
}

/** Lowercases, strips diacritics and folds romanization variants (aa/a, ee/i, oo/u, w/v, z/j, f/ph). */
export function foldLatin(text: string): string {
  return String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z]/g, '')
    .replace(/a{2,}/g, 'a').replace(/e{2,}|i{2,}/g, 'i').replace(/o{2,}|u{2,}/g, 'u')
    .replace(/w/g, 'v').replace(/z/g, 'j').replace(/f/g, 'ph');
}

export function levenshtein(left: string, right: string): number {
  const a = Array.from(left);
  const b = Array.from(right);
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        (previous[j] as number) + 1,
        (current[j - 1] as number) + 1,
        (previous[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length] as number;
}

export function similarity(left: string, right: string): number {
  const length = Math.max(Array.from(left).length, Array.from(right).length);
  return length ? 1 - levenshtein(left, right) / length : 0;
}

const NUMBER_WORDS: Record<string, string> = {
  0: 'शून्य', 1: 'एक', 2: 'दो', 3: 'तीन', 4: 'चार', 5: 'पाँच', 6: 'छह', 7: 'सात', 8: 'आठ', 9: 'नौ', 10: 'दस',
};

/** Splits a recognizer transcript into words, spelling out the digits 0-10 a recognizer may emit. */
export function heardTokens(transcript: string): string[] {
  const text = String(transcript ?? '').replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x0966));
  return tokenize(text).map((token) => NUMBER_WORDS[token] ?? token);
}

/** Similarity 0..1 between one target word and one recognized word, in either script. */
export function wordSimilarity(target: TargetWord, heard: string): number {
  if (!heard) return 0;
  // Personal introductions keep the learner's Latin name in both lines.
  // Compare its sound across scripts without giving partial credit for a different name.
  if (target.hi === target.ro && !isDevanagari(target.hi)) {
    const name = foldLatin(target.hi);
    if (!name) return 0;
    if (!isDevanagari(heard)) return Number(name === foldLatin(heard));
    // The Hindi spelling of an initial "Chr" (as in Chris) starts with क्र.
    const spoken = foldLatin(transliterate(heard));
    return Number(spoken === name || spoken === name.replace(/^chr/u, 'kr'));
  }
  const targetKey = foldLatin(transliterate(target.hi));
  if (isDevanagari(heard)) {
    return Math.max(
      similarity(normalizeDevanagari(target.hi), normalizeDevanagari(heard)),
      similarity(targetKey, foldLatin(transliterate(heard))),
    );
  }
  const heardKey = foldLatin(heard);
  if (!heardKey) return 0;
  return Math.max(similarity(foldLatin(target.ro), heardKey), similarity(targetKey, heardKey));
}

export function statusForSimilarity(value: number): WordStatus {
  if (value >= GOOD_AT) return 'good';
  return value >= CLOSE_AT ? 'close' : 'missed';
}

/** Global in-order alignment of target words to heard words, maximising total similarity. */
export function alignWords(targets: readonly TargetWord[], heard: readonly string[]): Alignment {
  const m = targets.length;
  const n = heard.length;
  const sims = targets.map((target) => heard.map((word) => wordSimilarity(target, word)));
  const best: number[][] = Array.from({ length: m + 1 }, () => Array.from({ length: n + 1 }, () => 0));
  const at = (i: number, j: number) => best[i]?.[j] ?? 0;
  const simAt = (i: number, j: number) => sims[i]?.[j] ?? 0;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      (best[i] as number[])[j] = Math.max(at(i - 1, j), at(i, j - 1), at(i - 1, j - 1) + simAt(i - 1, j - 1));
    }
  }
  const words: ScoredWord[] = targets.map((target) => ({ hi: target.hi, ro: target.ro, heard: '', sim: 0, status: 'missed' }));
  const used = new Set<number>();
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    const value = simAt(i - 1, j - 1);
    if (value > 0 && Math.abs(at(i, j) - (at(i - 1, j - 1) + value)) < 1e-9) {
      const word = words[i - 1] as ScoredWord;
      word.heard = heard[j - 1] as string;
      word.sim = value;
      word.status = statusForSimilarity(value);
      used.add(j - 1);
      i -= 1;
      j -= 1;
    } else if (at(i, j) === at(i - 1, j)) i -= 1;
    else j -= 1;
  }
  return { words, extras: heard.filter((_, index) => !used.has(index)) };
}

export type StatusCounts = { good: number; close: number; missed: number; total: number };

export function countStatuses(statuses: readonly (WordStatus | null)[]): StatusCounts {
  const counts: StatusCounts = { good: 0, close: 0, missed: 0, total: statuses.length };
  for (const status of statuses) if (status) counts[status] += 1;
  return counts;
}

/** round(100 * (good + 0.5 * close) / wordCount). Unmarked words count as zero. */
export function scoreFromStatuses(statuses: readonly (WordStatus | null)[]): number {
  const counts = countStatuses(statuses);
  return counts.total ? Math.round((100 * (counts.good + 0.5 * counts.close)) / counts.total) : 0;
}

export function phraseWords(phrase: { hi: string; ro: string }): TargetWord[] {
  const romanized = tokenize(phrase.ro);
  return tokenize(phrase.hi).map((hi, index) => ({ hi, ro: romanized[index] ?? '' }));
}

export type TranscriptScore = Alignment & { score: number; transcript: string };

/**
 * Scores a recognizer transcript against a phrase. Returns null when the transcript has no
 * words: the caller must then offer the self-score flow and never invent an automatic score.
 */
export function scoreTranscript(phrase: { hi: string; ro: string }, transcript: string): TranscriptScore | null {
  const heard = heardTokens(transcript);
  if (!heard.length) return null;
  const alignment = alignWords(phraseWords(phrase), heard);
  return {
    ...alignment,
    score: scoreFromStatuses(alignment.words.map((word) => word.status)),
    transcript: transcript.trim(),
  };
}

/** Words for a self-score attempt: every target word, unmarked. */
export function unmarkedWords(phrase: { hi: string; ro: string }): ScoredWord[] {
  return phraseWords(phrase).map((word) => ({ ...word, heard: '', sim: 0, status: null }));
}

/** Generic articulation reminders derived from the letters in a word. */
export function soundHints(hiWord: string): string[] {
  const word = String(hiWord).normalize('NFC');
  const hints: string[] = [];
  if (/[डढ]़|[ड़ढ़]/.test(word)) hints.push('Retroflex flap (ṛ): curl the tongue back and flick it forward once.');
  if (/[टठढण]|ड(?!़)/.test(word)) hints.push('Retroflex ṭ/ḍ: the tongue tip curls back and touches the roof of the mouth, not the teeth.');
  if (/[खघछझठथधभ]|फ(?!़)|ढ/.test(word)) hints.push('Aspirated consonant: add a clear puff of breath right after it.');
  if (/[ँं]/.test(word)) hints.push('Nasal (ṅ): send the vowel through your nose rather than adding a full “n”.');
  if (/र/.test(word)) hints.push('r: one quick tap of the tongue tip behind the upper teeth.');
  if (/[तद]/.test(word)) hints.push('Dental t/d: tongue tip on the back of the upper teeth, softer than English.');
  if (/[ाीू]/.test(word) && hints.length < 2) hints.push('Hold the long vowel (aa / ee / oo) for its full length.');
  return hints;
}

export type WordTip = { index: number; word: ScoredWord; lines: string[] };

export type AttemptTips = {
  /** 'polish' when every word was good; otherwise the words to work on. */
  kind: 'polish' | 'work';
  words: WordTip[];
  /** The phrase tip, when it was not already attached to one of `words`. */
  phraseTip: string | null;
};

/**
 * Picks what to coach after a fully marked attempt: missed words first, then close ones, at most
 * three, with the word the phrase tip is about listed first and carrying that tip.
 */
export function attemptTips(phrase: { tip: string; tipWord: number }, words: readonly ScoredWord[]): AttemptTips {
  const indexesWith = (status: WordStatus) => words.flatMap((word, index) => (word.status === status ? [index] : []));
  let indexes = indexesWith('missed');
  if (!indexes.length) indexes = indexesWith('close');
  if (!indexes.length) return { kind: 'polish', words: [], phraseTip: phrase.tip };
  indexes.sort((a, b) => (a === phrase.tipWord ? -1 : 0) - (b === phrase.tipWord ? -1 : 0) || a - b);
  let tipShown = false;
  const tips = indexes.slice(0, 3).map((index): WordTip => {
    const word = words[index] as ScoredWord;
    let lines: string[];
    if (index === phrase.tipWord) {
      lines = [phrase.tip];
      tipShown = true;
    } else {
      lines = soundHints(word.hi).slice(0, 2);
    }
    if (!lines.length) lines = ['Listen to the native audio again and copy the rhythm of this word.'];
    return { index, word, lines };
  });
  return { kind: 'work', words: tips, phraseTip: tipShown ? null : phrase.tip };
}
