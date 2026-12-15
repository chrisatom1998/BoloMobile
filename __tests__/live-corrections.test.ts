import {
  addLiveCorrection,
  attachLiveCorrections,
  createLiveSnapshotReplay,
  liveCorrectionEntries,
  MAX_LIVE_CORRECTIONS,
  noteLiveLearnerRows,
  liveCorrectionGeneration,
  resetLiveCorrections,
  setLiveSnapshotObserver,
  subscribeLiveCorrections,
  withLiveCorrections,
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

  it('anchors a correction to the newest learner line by id and tells listeners', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeLiveCorrections(listener);
    noteLiveLearnerRows(['y1', 'y2']);
    expect(addLiveCorrection(daalo)).toBe(true);
    expect(liveCorrectionEntries()).toEqual([{ correction: daalo, anchorId: 'y2', source: 'tool' }]);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    addLiveCorrection(tum);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('gives a correction that arrived before any learner line the first line of the call', () => {
    addLiveCorrection(tum);
    expect(liveCorrectionEntries()).toEqual([{ correction: tum, anchorId: null, source: 'tool' }]);
    expect(attachLiveCorrections(rows)[0]!.corrections).toBeUndefined();
    expect(withLiveCorrections(rows)[0]!.corrections).toEqual([tum]);
    expect(liveCorrectionEntries()).toEqual([{ correction: tum, anchorId: 'y1', source: 'tool' }]);
  });

  it('stops at the per-call limit and clears for a new call', () => {
    for (let index = 0; index < MAX_LIVE_CORRECTIONS; index += 1) expect(addLiveCorrection(daalo)).toBe(true);
    expect(addLiveCorrection(daalo)).toBe(false);
    resetLiveCorrections();
    expect(liveCorrectionEntries()).toEqual([]);
  });

  it('puts each correction on the nearby line that contains its words', () => {
    const attached = attachLiveCorrections(rows, [{ correction: daalo, anchorId: 'y2', source: 'tool' }, { correction: tum, anchorId: 'y2', source: 'tool' }]);
    expect(attached[2]!.corrections).toEqual([daalo]);
    // "tum" is not in the anchored line, so it goes to the line before, which has it.
    expect(attached[0]!.corrections).toEqual([tum]);
    expect(attached[1]).toEqual(rows[1]);
  });

  it('finds a line whose transcript landed after the correction did', () => {
    const attached = attachLiveCorrections(rows, [{ correction: daalo, anchorId: 'y1', source: 'tool' }]);
    expect(attached[0]!.corrections).toBeUndefined();
    expect(attached[2]!.corrections).toEqual([daalo]);
  });

  it('keeps a correction the transcript did not catch on its own line', () => {
    expect(attachLiveCorrections(rows, [{ correction: unheard, anchorId: 'y2', source: 'tool' }])[2]!.corrections).toEqual([unheard]);
  });

  it('expires a correction once its line leaves the retained transcript, instead of moving it', () => {
    noteLiveLearnerRows(['y1']);
    addLiveCorrection(unheard);
    // A long call dropped y1; only later lines remain.
    const later = withLiveCorrections(rows.slice(2));
    expect(later.every((message) => message.corrections === undefined)).toBe(true);
    expect(liveCorrectionEntries()).toEqual([]);
    expect(attachLiveCorrections(rows.slice(2), [{ correction: unheard, anchorId: 'y1', source: 'tool' }]).every((message) => message.corrections === undefined)).toBe(true);
  });

  it('does not repeat the same correction on a line, and clears stale ones', () => {
    const attached = attachLiveCorrections(rows, [{ correction: daalo, anchorId: 'y2', source: 'tool' }, { correction: daalo, anchorId: 'y2', source: 'tool' }]);
    expect(attached[2]!.corrections).toEqual([daalo]);
    expect(attachLiveCorrections(attached, [])[2]!.corrections).toBeUndefined();
  });

  it('re-anchors a correction to its surviving predecessor when a merged transcript row disappears', () => {
    noteLiveLearnerRows(['y1', 'y2']);
    addLiveCorrection(daalo);
    expect(liveCorrectionEntries()).toEqual([{ correction: daalo, anchorId: 'y2', source: 'tool' }]);

    // The transcript store merged y2 into y1, leaving y1 intact.
    noteLiveLearnerRows(['y1']);
    expect(liveCorrectionEntries()).toEqual([{ correction: daalo, anchorId: 'y1', source: 'tool' }]);
    const merged: ChatMessage[] = [{ id: 'y1', role: 'you', text: 'tum kaise ho चाय में चीनी कम डालो' }];
    expect(withLiveCorrections(merged)[0]!.corrections).toEqual([daalo]);
  });

  it('persists the resolved anchorId for a late Turn N+1 match so evicting Turn N keeps the correction', () => {
    noteLiveLearnerRows(['y1']);
    addLiveCorrection(daalo);
    expect(liveCorrectionEntries()).toEqual([{ correction: daalo, anchorId: 'y1', source: 'tool' }]);

    // Turn N+1 (y2) lands after the correction and matches "डालो".
    const matched = withLiveCorrections(rows);
    expect(matched[2]!.corrections).toEqual([daalo]);
    expect(liveCorrectionEntries()).toEqual([{ correction: daalo, anchorId: 'y2', source: 'tool' }]);

    // Later, Turn N (y1) is evicted from the retained transcript window.
    const afterEviction = withLiveCorrections(rows.slice(2));
    expect(afterEviction[0]!.corrections).toEqual([daalo]);
    expect(liveCorrectionEntries()).toEqual([{ correction: daalo, anchorId: 'y2', source: 'tool' }]);
  });

  it('never replays rows cached during an earlier call and releases stale rows after reset', () => {
    const replay = createLiveSnapshotReplay<string[]>();
    expect(replay.current()).toBeNull();
    replay.remember(['old call']);
    expect(replay.current()).toEqual(['old call']);
    resetLiveCorrections();
    expect(replay.current()).toBeNull();
    expect(replay.current()).toBeNull();
    replay.remember(['new call']);
    expect(replay.current()).toEqual(['new call']);
    replay.clear();
    expect(replay.current()).toBeNull();
  });

  it('keeps a per-line check correction on the exact line it was made for', () => {
    noteLiveLearnerRows(['y1', 'y2']);
    expect(addLiveCorrection(tum, { anchorId: 'gone' })).toBe(false);
    expect(addLiveCorrection(tum, { anchorId: 'y1' })).toBe(true);
    expect(liveCorrectionEntries()).toEqual([{ correction: tum, anchorId: 'y1', source: 'line' }]);
    expect(withLiveCorrections(rows)[0]!.corrections).toEqual([tum]);
    // Unlike a tool correction, it never moves to a neighbouring line that happens to hold its words.
    const moved = attachLiveCorrections(rows, [{ correction: daalo, anchorId: 'y1', source: 'line' }]);
    expect(moved[0]!.corrections).toEqual([daalo]);
    expect(moved[2]!.corrections).toBeUndefined();
  });

  it('shows only the correction Asha reported when a line has both kinds', () => {
    const both = attachLiveCorrections(rows, [{ correction: unheard, anchorId: 'y2', source: 'line' }, { correction: daalo, anchorId: 'y2', source: 'tool' }]);
    expect(both[2]!.corrections).toEqual([daalo]);
    expect(attachLiveCorrections(rows, [{ correction: unheard, anchorId: 'y2', source: 'line' }])[2]!.corrections).toEqual([unheard]);
  });

  it('tells the snapshot observer about each snapshot with its corrections attached, and about each reset', () => {
    const observer = { onSnapshot: jest.fn(), onReset: jest.fn() };
    setLiveSnapshotObserver(observer);
    try {
      noteLiveLearnerRows(['y1', 'y2']);
      addLiveCorrection(daalo);
      const attached = withLiveCorrections(rows);
      expect(observer.onSnapshot).toHaveBeenCalledWith(attached);
      expect(attached[2]!.corrections).toEqual([daalo]);
      const before = liveCorrectionGeneration();
      resetLiveCorrections();
      expect(observer.onReset).toHaveBeenCalledTimes(1);
      expect(liveCorrectionGeneration()).toBe(before + 1);
    } finally {
      setLiveSnapshotObserver(null);
    }
  });
});
