import { pronunciationCategories, pronunciationPhrases } from '@/data/pronunciation-phrases';
import { pronunciationAudio } from '@/data/pronunciation-audio';
import {
  alignWords,
  attemptTips,
  countStatuses,
  foldLatin,
  heardTokens,
  levenshtein,
  normalizeDevanagari,
  phraseWords,
  scoreFromStatuses,
  scoreTranscript,
  similarity,
  soundHints,
  statusForSimilarity,
  tokenize,
  transliterate,
  unmarkedWords,
  wordSimilarity,
  type ScoredWord,
} from '@/lib/pronunciation-score';

function phrase(id: string) {
  const found = pronunciationPhrases.find((item) => item.id === id);
  if (!found) throw new Error(`Missing phrase ${id}`);
  return found;
}

describe('pronunciation phrase data', () => {
  it('has 30 phrases, five in each of the six categories', () => {
    expect(pronunciationPhrases).toHaveLength(30);
    expect(pronunciationCategories.map((category) => category.name)).toEqual([
      'Greetings', 'Home & Family', 'Food & Dining', 'Shopping', 'Travel', 'Date Night',
    ]);
    for (const category of pronunciationCategories) {
      expect(pronunciationPhrases.filter((item) => item.cat === category.id)).toHaveLength(5);
    }
    expect(new Set(pronunciationPhrases.map((item) => item.id)).size).toBe(30);
  });

  it('keeps Devanagari and romanized word counts aligned, with the tip on a real word', () => {
    for (const item of pronunciationPhrases) {
      const hi = tokenize(item.hi);
      const ro = tokenize(item.ro);
      expect(ro).toHaveLength(hi.length);
      expect(item.tipWord).toBeGreaterThanOrEqual(0);
      expect(item.tipWord).toBeLessThan(hi.length);
      // Every tip opens with the romanized word it is about.
      expect(item.tip.startsWith(`${ro[item.tipWord]} — `)).toBe(true);
    }
  });

  it('bundles one audio clip per phrase', () => {
    expect(Object.keys(pronunciationAudio).sort()).toEqual(pronunciationPhrases.map((item) => item.id).sort());
  });
});

describe('text normalization', () => {
  it('strips Hindi and Latin punctuation when tokenizing', () => {
    expect(tokenize('नमस्ते, आप कैसे हैं?')).toEqual(['नमस्ते', 'आप', 'कैसे', 'हैं']);
    expect(tokenize('खाना तैयार है।')).toEqual(['खाना', 'तैयार', 'है']);
    expect(tokenize('  ')).toEqual([]);
  });

  it('folds nukta, chandrabindu and nasal conjunct spellings', () => {
    expect(normalizeDevanagari('दरवाज़ा')).toBe('दरवाजा');
    expect(normalizeDevanagari('हूँ')).toBe(normalizeDevanagari('हूं'));
    expect(normalizeDevanagari('सुन्दर')).toBe(normalizeDevanagari('सुंदर'));
    expect(normalizeDevanagari('हिन्दी')).toBe('हिंदी');
  });

  it('transliterates Devanagari into a rough comparison key', () => {
    expect(transliterate('नमस्ते')).toBe('namaste');
    expect(transliterate('घर')).toBe('ghar');
    expect(transliterate('आप')).toBe('aap');
    expect(transliterate('हैं')).toBe('hain');
    expect(transliterate('न')).toBe('na');
    expect(transliterate('दुःख')).toBe('duhkh');
  });

  it('folds romanization variants', () => {
    expect(foldLatin('Aap')).toBe('ap');
    expect(foldLatin('khushee')).toBe('khushi');
    expect(foldLatin('hooṅ')).toBe('hun');
    expect(foldLatin('ṭheek')).toBe('thik');
    expect(foldLatin('darwaza')).toBe(foldLatin('darvaajaa'));
    expect(foldLatin('fir')).toBe(foldLatin('phir'));
  });

  it('measures edit distance and similarity', () => {
    expect(levenshtein('', 'abc')).toBe(3);
    expect(levenshtein('abc', '')).toBe(3);
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(similarity('abc', 'abc')).toBe(1);
    expect(similarity('', '')).toBe(0);
    expect(similarity('abcd', 'abcx')).toBeCloseTo(0.75);
  });

  it('spells out digits a recognizer may emit', () => {
    expect(heardTokens('1 चाय दीजिए')).toEqual(['एक', 'चाय', 'दीजिए']);
    expect(heardTokens('२ चाय')).toEqual(['दो', 'चाय']);
    expect(heardTokens('')).toEqual([]);
  });
});

describe('word similarity', () => {
  const ghar = { hi: 'घर', ro: 'ghar' };

  it('matches the same word in either script', () => {
    expect(wordSimilarity(ghar, 'घर')).toBe(1);
    expect(wordSimilarity(ghar, 'ghar')).toBe(1);
    expect(wordSimilarity({ hi: 'हूँ', ro: 'hooṅ' }, 'हूं')).toBe(1);
    expect(wordSimilarity({ hi: 'दरवाज़ा', ro: 'darvaazaa' }, 'दरवाजा')).toBe(1);
  });

  it('returns zero for nothing heard or a token with no letters', () => {
    expect(wordSimilarity(ghar, '')).toBe(0);
    expect(wordSimilarity(ghar, '123')).toBe(0);
  });

  it('matches a Latin name in a Hindi transcript without crediting a different name', () => {
    const priya = { hi: 'Priya', ro: 'Priya' };
    expect(wordSimilarity(priya, 'प्रिया')).toBe(1);
    expect(wordSimilarity(priya, 'priya')).toBe(1);
    expect(wordSimilarity({ hi: 'Chris', ro: 'Chris' }, 'क्रिस')).toBe(1);
    expect(wordSimilarity(priya, 'पिया')).toBe(0);
    expect(wordSimilarity(priya, 'Piya')).toBe(0);
  });

  it('classifies similarity at the prototype thresholds', () => {
    expect(statusForSimilarity(1)).toBe('good');
    expect(statusForSimilarity(0.8)).toBe('good');
    expect(statusForSimilarity(0.79)).toBe('close');
    expect(statusForSimilarity(0.5)).toBe('close');
    expect(statusForSimilarity(0.49)).toBe('missed');
  });
});

describe('alignment and scoring', () => {
  it('scores a perfect transcript 100 with every word good', () => {
    for (const item of pronunciationPhrases) {
      const result = scoreTranscript(item, item.hi);
      expect(result?.score).toBe(100);
      expect(result?.words.every((word) => word.status === 'good')).toBe(true);
      expect(result?.extras).toEqual([]);
    }
  });

  it('scores a perfect romanized transcript 100', () => {
    for (const item of pronunciationPhrases) {
      expect(scoreTranscript(item, item.ro)?.score).toBe(100);
    }
  });

  it('marks a skipped word missed and keeps the rest aligned in order', () => {
    const result = scoreTranscript(phrase('h2'), 'मेरी पत्नी पर है');
    expect(result?.words.map((word) => word.status)).toEqual(['good', 'good', 'missed', 'good', 'good']);
    expect(result?.words[2]?.heard).toBe('');
    expect(result?.score).toBe(80);
  });

  it('marks a near miss close and applies the half-point formula', () => {
    // "गर" for "घर": the aspirate is lost, so the word is close, not good.
    const result = scoreTranscript(phrase('h2'), 'मेरी पत्नी गर पर है');
    expect(result?.words[2]).toMatchObject({ heard: 'गर', status: 'close' });
    expect(result?.score).toBe(90);
  });

  it('reports extra words without penalizing them', () => {
    const result = scoreTranscript(phrase('f5'), 'अच्छा पानी मिलेगा जी');
    expect(result?.score).toBe(100);
    expect(result?.extras).toEqual(['अच्छा', 'जी']);
  });

  it('scores an unrelated transcript low and never matches out of order', () => {
    const reversed = scoreTranscript(phrase('f5'), 'मिलेगा पानी');
    expect(reversed?.words.filter((word) => word.status === 'good')).toHaveLength(1);
    expect(reversed?.score).toBe(50);
    const unrelated = scoreTranscript(phrase('g1'), 'क');
    expect(unrelated?.score).toBe(0);
  });

  it('returns null instead of a score when nothing was recognized', () => {
    expect(scoreTranscript(phrase('g1'), '')).toBeNull();
    expect(scoreTranscript(phrase('g1'), ' ?! ')).toBeNull();
  });

  it('aligns against an empty target or empty heard list', () => {
    expect(alignWords([], ['घर'])).toEqual({ words: [], extras: ['घर'] });
    expect(alignWords([{ hi: 'घर', ro: 'ghar' }], []).words[0]?.status).toBe('missed');
  });

  it('rounds 100 * (good + close / 2) / words', () => {
    expect(scoreFromStatuses(['good', 'good', 'good'])).toBe(100);
    expect(scoreFromStatuses(['good', 'close', 'missed'])).toBe(50);
    expect(scoreFromStatuses(['good', 'good', 'close'])).toBe(83);
    expect(scoreFromStatuses(['close', 'missed', 'missed'])).toBe(17);
    expect(scoreFromStatuses(['good', null, null])).toBe(33);
    expect(scoreFromStatuses([])).toBe(0);
    expect(countStatuses(['good', 'close', null, 'missed', 'good'])).toEqual({ good: 2, close: 1, missed: 1, total: 5 });
  });

  it('builds unmarked words for the self-score flow', () => {
    const words = unmarkedWords(phrase('f5'));
    expect(words).toEqual([
      { hi: 'पानी', ro: 'paanee', heard: '', sim: 0, status: null },
      { hi: 'मिलेगा', ro: 'milegaa', heard: '', sim: 0, status: null },
    ]);
    expect(phraseWords({ hi: 'एक दो', ro: 'ek' })).toEqual([{ hi: 'एक', ro: 'ek' }, { hi: 'दो', ro: '' }]);
  });
});

describe('coaching tips', () => {
  function marked(id: string, statuses: ScoredWord['status'][]): ScoredWord[] {
    return unmarkedWords(phrase(id)).map((word, index) => ({ ...word, status: statuses[index] ?? null }));
  }

  it('derives articulation hints from the letters in a word', () => {
    expect(soundHints('गाड़ी')[0]).toContain('Retroflex flap');
    expect(soundHints('ठीक').join(' ')).toContain('Aspirated');
    expect(soundHints('हूँ')[0]).toContain('Nasal');
    expect(soundHints('पानी')).toEqual(['Hold the long vowel (aa / ee / oo) for its full length.']);
    expect(soundHints('कम')).toEqual([]);
  });

  it('surfaces the phrase tip on its own word when that word was missed', () => {
    const item = phrase('h2');
    const tips = attemptTips(item, marked('h2', ['good', 'good', 'missed', 'good', 'good']));
    expect(tips.kind).toBe('work');
    expect(tips.words).toHaveLength(1);
    expect(tips.words[0]).toMatchObject({ index: 2, lines: [item.tip] });
    expect(tips.phraseTip).toBeNull();
  });

  it('lists the tip word first, caps at three words, and prefers missed over close', () => {
    const item = phrase('d4');
    const tips = attemptTips(item, marked('d4', ['missed', 'missed', 'missed', 'close', 'missed', 'missed']));
    expect(tips.words.map((tip) => tip.index)).toEqual([4, 0, 1]);
    expect(tips.words[0]?.lines).toEqual([item.tip]);
  });

  it('falls back to close words, generic hints, and a separate phrase tip', () => {
    const item = phrase('f4');
    const tips = attemptTips(item, marked('f4', ['good', 'close', 'good', 'good']));
    expect(tips.words.map((tip) => tip.index)).toEqual([1]);
    // "कम" has no letter-specific hint, so the generic line is used.
    expect(tips.words[0]?.lines).toEqual(['Listen to the native audio again and copy the rhythm of this word.']);
    expect(tips.phraseTip).toBe(item.tip);
  });

  it('keeps polishing with the phrase tip when every word was good', () => {
    const item = phrase('f5');
    expect(attemptTips(item, marked('f5', ['good', 'good']))).toEqual({ kind: 'polish', words: [], phraseTip: item.tip });
  });
});
