import { romanizeDevanagari } from '@/lib/devanagari-romanization';

type Phrase = { hi: string; latin: string };

export type GapWord = { hi: string; latin: string };

export type LessonGap = {
  /** The word taken out of the reply. */
  word: GapWord;
  /** One tile per choice, in the same order as the turn's choices, so tile `n` answers as choice `n`. */
  options: GapWord[];
};

const EDGE_PUNCTUATION = /^[\s"'“”‘’(]+|[\s"'“”‘’)।?!,.…:;]+$/gu;
const PLACEHOLDER = /^(?:\.\.\.|…)$/u;

/** A word without the punctuation that leans on it, so `हूँ।` and `हूँ` are the same word. */
export function bareWord(token: string) {
  return token.replace(EDGE_PUNCTUATION, '');
}

function tokens(text: string) {
  return text.split(/\s+/u).filter((token) => token.length > 0);
}

/** Each Hindi word with its romanization: taken from the phrase's own line when the two line up word for word. */
function words({ hi, latin }: Phrase): GapWord[] {
  const hindi = tokens(hi);
  const roman = tokens(latin);
  const aligned = hindi.length === roman.length;
  return hindi
    .map((token, index) => ({ token, latin: aligned ? bareWord(roman[index]!) : '' }))
    .filter(({ token }) => !PLACEHOLDER.test(token) && bareWord(token).length > 0)
    .map(({ token, latin: romanWord }, index) => {
      const word = bareWord(token);
      // A tile stands alone, so the capital a word only had for opening its sentence is dropped.
      const roman = index === 0 && romanWord ? `${romanWord.charAt(0).toLocaleLowerCase()}${romanWord.slice(1)}` : romanWord;
      return { hi: word, latin: roman || romanizeDevanagari(word) };
    });
}

/** Longest first, earliest first among equals: the word that carries the most of the phrase. */
function byWeight(list: readonly GapWord[]) {
  return [...list].sort((a, b) => Array.from(b.hi).length - Array.from(a.hi).length);
}

/**
 * Picks the word to leave out of a reply and one stand-in word from each wrong answer.
 *
 * Returns null when the turn cannot make three different tiles (for example when a wrong answer
 * shares every word with the reply), so the caller can fall back to the plain choice turn.
 */
export function buildLessonGap(choices: readonly (Phrase & { correct: boolean })[], repetition = 0): LessonGap | null {
  const target = choices.find((choice) => choice.correct);
  if (!target) return null;
  const targetWords = words(target);
  // Keep the original longest word on the first pass. Rotate only through
  // distinct words that can actually be hidden in both writing systems.
  const candidates = byWeight(targetWords).filter((candidate, index, ordered) =>
    ordered.findIndex((item) => item.hi === candidate.hi) === index
    && splitAtWord(target.latin, candidate.latin));
  if (!candidates.length) return null;
  const word = candidates[repetition % candidates.length];
  if (!word) return null;
  const taken = new Set(targetWords.map((candidate) => candidate.hi));
  const options: GapWord[] = [];
  for (const choice of choices) {
    if (choice.correct) {
      options.push(word);
      continue;
    }
    const standIn = byWeight(words(choice)).find((candidate) => !taken.has(candidate.hi));
    if (!standIn) return null;
    taken.add(standIn.hi);
    options.push(standIn);
  }
  return { word, options };
}

export type GappedLine = { before: string; after: string };

/**
 * Splits a line around the first word that matches, keeping the punctuation that followed it.
 * Returns null when the word is not there, so the caller never shows the answer by accident.
 */
export function splitAtWord(line: string, word: string): GappedLine | null {
  const parts = tokens(line);
  const fold = (value: string) => bareWord(value).toLocaleLowerCase();
  const index = parts.findIndex((part) => fold(part) === fold(word));
  if (index < 0 || !fold(word)) return null;
  const token = parts[index]!;
  const start = token.toLocaleLowerCase().indexOf(fold(word));
  const lead = token.slice(0, Math.max(0, start));
  const tail = token.slice(Math.max(0, start) + bareWord(word).length);
  const before = [...parts.slice(0, index), lead].filter(Boolean).join(' ');
  const after = [tail, ...parts.slice(index + 1)].filter(Boolean).join(tail ? ' ' : ' ');
  return { before: before ? `${before}${lead ? '' : ' '}` : '', after: tail ? after : after ? ` ${after}` : '' };
}
