import {
  addLiveCorrection,
  attachLiveCorrections,
  liveCorrectionEntries,
  MAX_LIVE_CORRECTIONS,
  noteLiveLearnerRows,
  resetLiveCorrections,
  subscribeLiveCorrections,
} from '../src/lib/live-corrections';
import type { ChatMessage, StructuredCorrection } from '../src/state/app-state-types';

const daalo: StructuredCorrection = { youSaid: { devanagari: 'डालो' }, say: { devanagari: 'डालिए', romanized: 'daaliye' } };
const tum: StructuredCorrection = { youSaid: { romanized: 'tum' }, say: { devanagari: 'आप', romanized: 'aap' } };
const unheard: StructuredCorrection = { youSaid: { romanized: 'jata' }, say: { devanagari: 'जाती', romanized: 'jaati' } };

const rows: ChatMessage[] = [
  { id: 'y1', role: 'you', text: 'tum kaise ho' },
  { id: 'a1', role: 'asha', text: 'Main theek hoon.', language: 'en' },
  { id: 'y2', role: 'you', text: 'चाय में चीनी कम डालो' },
  { id: 'a2', role: 'asha', text: 'Say डालिए.', language: 'en' },
];

describe('live corrections', () => {
  beforeEach(() => resetLiveCorrections());

  it('remembers which learner line was newest when a correction arrived and tells listeners', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeLiveCorrections(listener);
    noteLiveLearnerRows(2);
    expect(addLiveCorrection(daalo)).toBe(true);
    expect(liveCorrectionEntries()).toEqual([{ correction: daalo, anchor: 1 }]);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    addLiveCorrection(tum);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('stops at the per-call limit and clears for a new call', () => {
    for (let index = 0; index < MAX_LIVE_CORRECTIONS; index += 1) expect(addLiveCorrection(daalo)).toBe(true);
    expect(addLiveCorrection(daalo)).toBe(false);
    resetLiveCorrections();
    expect(liveCorrectionEntries()).toEqual([]);
  });

  it('puts each correction on the line that contains its words', () => {
    const attached = attachLiveCorrections(rows, [{ correction: daalo, anchor: 1 }, { correction: tum, anchor: 1 }]);
    expect(attached[2]!.corrections).toEqual([daalo]);
    // "tum" is not in the newest line, so it falls back to the earlier one that has it.
    expect(attached[0]!.corrections).toEqual([tum]);
    expect(attached[1]).toEqual(rows[1]);
  });

  it('finds a line whose transcript landed after the correction did', () => {
    const attached = attachLiveCorrections(rows, [{ correction: daalo, anchor: 0 }]);
    expect(attached[0]!.corrections).toBeUndefined();
    expect(attached[2]!.corrections).toEqual([daalo]);
  });

  it('keeps a correction the transcript did not catch, on the line that was newest', () => {
    expect(attachLiveCorrections(rows, [{ correction: unheard, anchor: 1 }])[2]!.corrections).toEqual([unheard]);
    expect(attachLiveCorrections(rows, [{ correction: unheard, anchor: 9 }])[2]!.corrections).toEqual([unheard]);
  });

  it('does not repeat the same correction on a line, and clears stale ones', () => {
    const attached = attachLiveCorrections(rows, [{ correction: daalo, anchor: 1 }, { correction: daalo, anchor: 1 }]);
    expect(attached[2]!.corrections).toEqual([daalo]);
    expect(attachLiveCorrections(attached, [])[2]!.corrections).toBeUndefined();
    expect(attachLiveCorrections([rows[1]!], [{ correction: daalo, anchor: 0 }])).toEqual([rows[1]]);
  });
});
