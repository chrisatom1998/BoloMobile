import { pronunciationPhrases } from '@/data/pronunciation-phrases';
import { scenes } from '@/data/scenes';
import { romanizeDevanagari } from '@/lib/devanagari-romanization';
import type { SavedPhrase } from '@/state/app-state-types';

function normalizedLatin(text: string) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/gu, '')
    .toLowerCase()
    .replace(/aa/gu, 'a')
    .replace(/ee/gu, 'i')
    .replace(/oo/gu, 'u')
    .replace(/ei/gu, 'e')
    .replace(/w/gu, 'v')
    .replace(/[^a-z0-9]/gu, '');
}

function normalizedPhrase(text: string) {
  return normalizedLatin(romanizeDevanagari(text));
}

type PhraseIndexes = {
  phrases: Map<string, SavedPhrase>;
  hindiPhrases: Map<string, SavedPhrase>;
  romanizedWords: Set<string>;
};

let cachedIndexes: PhraseIndexes | null = null;

function phraseIndexes() {
  if (cachedIndexes) return cachedIndexes;
  const phrases = new Map<string, SavedPhrase>();
  const hindiPhrases = new Map<string, SavedPhrase>();

  // Voice captions can contain only Latin letters. Reuse lesson spellings, but
  // filter out shared words like "main", names and English loanwords.
  const romanizedWords = new Set<string>();
  const englishWords = new Set(['band', 'bees', 'cafe', 'gala', 'gale', 'karate', 'kris', 'mere', 'pate', 'rang', 'root', 'speed', 'teen', 'thee']);
  const addWords = (latin: string, english: string) => {
    for (const word of latinWords(latin)) {
      if (word.length >= 4) romanizedWords.add(word);
    }
    for (const word of latinWords(english)) englishWords.add(word);
  };
  const addPhrase = (phrase: SavedPhrase) => {
    addWords(phrase.latin, phrase.en);
    hindiPhrases.set(normalizedHindiDisplay(phrase.hi), phrase);
    hindiPhrases.set(normalizedHindiDisplay(phrase.latin), phrase);
    phrases.set(normalizedPhrase(phrase.hi), phrase);
    phrases.set(normalizedPhrase(phrase.latin), phrase);
    phrases.set(normalizedPhrase(phrase.en), phrase);
  };

  for (const scene of scenes) {
    for (const beat of scene.beats) {
      addPhrase({ hi: beat.npc, latin: romanizeDevanagari(beat.npc), en: beat.translation });
      for (const choice of beat.choices) {
        addPhrase({ hi: choice.hi, latin: choice.latin, en: choice.en });
      }
    }
  }

  for (const phrase of pronunciationPhrases) addWords(phrase.ro, phrase.en);
  for (const word of englishWords) romanizedWords.delete(word);
  cachedIndexes = { phrases, hindiPhrases, romanizedWords };
  return cachedIndexes;
}

export function knownSavedPhrase(text: string) {
  return phraseIndexes().phrases.get(normalizedPhrase(text));
}

function normalizedHindiDisplay(text: string) {
  // These aliases are comparison keys only. Never replace words in free text.
  return normalizedPhrase(text.replace(/\bkripay(?:aa|a)\b/giu, 'kripya'));
}

/** Authoritative complete Hindi phrases only; English-meaning matches are excluded. */
export function knownHindiDisplayPhrase(text: string) {
  return phraseIndexes().hindiPhrases.get(normalizedHindiDisplay(text));
}

function latinWords(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/gu, '').toLowerCase().match(/[a-z]+/gu) ?? [];
}

// Distinctive short words and common voice spellings beyond the lesson vocabulary.
const COMMON_HINDI = new Set([
  'aap', 'aaj', 'accha', 'acha', 'achha', 'aur', 'bhi', 'dhanyavad', 'ghar',
  'hai', 'hanji', 'ji', 'kal', 'kya', 'kyun', 'nahi', 'pani', 'shukriya', 'thik', 'tum', 'yeh',
]);

/** The call's language setting is a preference, so check each caption independently. */
export function containsRomanizedHindi(text: string, taughtPhrases: readonly string[] = []) {
  const words = latinWords(text);
  if (words.some((word) => COMMON_HINDI.has(word) || phraseIndexes().romanizedWords.has(word))) return true;
  // A correction may have moved to the learner's line while Asha still quotes it.
  const prose = ` ${words.join(' ')} `;
  return taughtPhrases.some((phrase) => prose.includes(` ${latinWords(phrase).join(' ')} `));
}
