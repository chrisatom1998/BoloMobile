import { inlineCorrectionKey, learnerLineCorrections } from '../src/lib/inline-corrections';
import type { StructuredCorrection } from '../src/state/app-state-types';

const daalo: StructuredCorrection = { youSaid: { devanagari: 'डालो', romanized: 'daalo' }, say: { devanagari: 'डालिए', romanized: 'daaliye', english: 'please put' }, note: 'With a waiter, use the polite ending.' };
const tum: StructuredCorrection = { youSaid: { romanized: 'tum' }, say: { devanagari: 'आप', romanized: 'aap', english: 'you (polite)' } };

describe('learnerLineCorrections', () => {
  it('marks the corrected word inside a romanized learner line', () => {
    const result = learnerLineCorrections('chai mein cheeni kam daalo', [daalo], 'both');
    expect(result.matched).toEqual([0]);
    expect(result.pieces).toEqual([
      { text: 'chai mein cheeni kam ', script: 'latin' },
      { text: 'daalo', script: 'latin', correction: 0 },
    ]);
    expect(result.pieces.map((piece) => piece.text).join('')).toBe('chai mein cheeni kam daalo');
  });

  it('ignores letter case and marks several corrections independently', () => {
    const result = learnerLineCorrections('Tum chai mein cheeni kam Daalo.', [daalo, tum], 'latin');
    expect(result.matched).toEqual([0, 1]);
    expect(result.pieces).toEqual([
      { text: 'Tum', script: 'latin', correction: 1 },
      { text: ' chai mein cheeni kam ', script: 'latin' },
      { text: 'Daalo', script: 'latin', correction: 0 },
      { text: '.', script: 'latin' },
    ]);
  });

  it('matches Devanagari the learner typed, in the Hindi script', () => {
    const result = learnerLineCorrections('चाय में चीनी कम डालो', [daalo], 'devanagari');
    expect(result.matched).toEqual([0]);
    expect(result.pieces[result.pieces.length - 1]).toEqual({ text: 'डालो', script: 'devanagari', correction: 0 });
  });

  it('only matches whole words, and each correction at most once', () => {
    expect(learnerLineCorrections('tumhara naam kya hai', [tum], 'latin').matched).toEqual([]);
    const repeated = learnerLineCorrections('tum aur tum', [tum], 'latin');
    expect(repeated.pieces.filter((piece) => piece.correction === 0)).toHaveLength(1);
  });

  it('leaves the line whole when nothing matches or there are no corrections', () => {
    expect(learnerLineCorrections('namaste', [daalo], 'latin')).toEqual({ matched: [], pieces: [{ text: 'namaste', script: 'latin' }] });
    expect(learnerLineCorrections('namaste', undefined, 'latin').matched).toEqual([]);
  });

  it('builds a key per message and correction', () => {
    expect(inlineCorrectionKey('m1', 0)).not.toBe(inlineCorrectionKey('m1', 1));
    expect(inlineCorrectionKey('m1', 0)).not.toBe(inlineCorrectionKey('m2', 0));
  });
});

describe('learnerLineCorrections on voice transcripts', () => {
  it('finds a Devanagari correction in a line the learner reads in Latin script', () => {
    const result = learnerLineCorrections('चाय में चीनी कम डालो', [{ youSaid: { devanagari: 'डालो' }, say: { devanagari: 'डालिए', romanized: 'daaliye' } }], 'latin');
    expect(result.matched).toEqual([0]);
    expect(result.pieces.find((piece) => piece.correction === 0)?.script).toBe('latin');
  });
});
