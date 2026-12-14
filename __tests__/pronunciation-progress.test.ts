jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      __store: store,
      getItem: jest.fn(async (key: string) => store.get(key) ?? null),
      removeItem: jest.fn(async (key: string) => {
        store.delete(key);
      }),
      setItem: jest.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
    },
  };
});
jest.mock('@/lib/observability', () => ({ observe: jest.fn() }));

import { act, renderHook, waitFor } from '@testing-library/react-native';

import {
  PRONUNCIATION_PROGRESS_KEY,
  commitAttemptScore,
  emptyPhraseProgress,
  masteryLevel,
  pronunciationStats,
  relativeDay,
  revertAttemptScore,
  sanitizePronunciationProgress,
  serializePronunciationProgress,
} from '@/lib/pronunciation-progress';
import * as store from '@/lib/pronunciation-progress-store';

const asyncStorage = jest.requireMock('@react-native-async-storage/async-storage').default as {
  __store: Map<string, string>;
  getItem: jest.Mock;
  removeItem: jest.Mock;
  setItem: jest.Mock;
};

async function settle() {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

describe('pronunciation progress rules', () => {
  it('counts an attempt once and keeps the best score', () => {
    const first = commitAttemptScore(undefined, 60, 'auto', null, 1_000);
    expect(first.progress).toEqual({ best: 60, kind: 'auto', attempts: 1, last: 1_000, lastScore: 60 });
    expect(first.base).toEqual({ best: null, kind: null });

    const lower = commitAttemptScore(first.progress, 40, 'auto', null, 2_000);
    expect(lower.progress).toEqual({ best: 60, kind: 'auto', attempts: 2, last: 2_000, lastScore: 40 });

    const higher = commitAttemptScore(lower.progress, 90, 'self', null, 3_000);
    expect(higher.progress).toMatchObject({ best: 90, kind: 'self', attempts: 3 });
  });

  it('lets a re-marked self-check change its own score without counting twice', () => {
    const before = commitAttemptScore(undefined, 50, 'auto', null, 1_000).progress;
    const marked = commitAttemptScore(before, 100, 'self', null, 2_000);
    expect(marked.progress).toMatchObject({ best: 100, kind: 'self', attempts: 2 });
    // The learner lowers a mark on the same attempt: the best falls back to the earlier one.
    const remarked = commitAttemptScore(marked.progress, 25, 'self', marked.base, 3_000);
    expect(remarked.progress).toEqual({ best: 50, kind: 'auto', attempts: 2, last: 3_000, lastScore: 25 });
  });

  it('takes a set-aside automatic score back out of the best', () => {
    const auto = commitAttemptScore(undefined, 80, 'auto', null, 1_000);
    expect(revertAttemptScore(auto.progress, auto.base)).toEqual({ best: null, kind: null, attempts: 1, last: 1_000, lastScore: null });
    expect(revertAttemptScore(undefined, { best: 70, kind: 'self' })).toMatchObject({ best: 70, kind: 'self', attempts: 0 });
  });

  it('sanitizes stored progress', () => {
    const raw = JSON.stringify({
      v: 1,
      phrases: {
        g1: { best: 82.4, kind: 'auto', attempts: 3.9, last: 1_700_000_000_000, lastScore: 70 },
        g2: { best: 500, kind: 'robot', attempts: 1, last: -5, lastScore: 'x' },
        g3: { best: null, kind: 'self', attempts: 2 },
        g4: { best: 90, attempts: 0 },
        g5: 'nope',
        unknown: { best: 100, kind: 'auto', attempts: 1 },
      },
    });
    expect(sanitizePronunciationProgress(raw, ['g1', 'g2', 'g3', 'g4', 'g5'])).toEqual({
      g1: { best: 82, kind: 'auto', attempts: 3, last: 1_700_000_000_000, lastScore: 70 },
      g2: { best: 100, kind: null, attempts: 1, last: 0, lastScore: null },
      g3: { best: null, kind: null, attempts: 2, last: 0, lastScore: null },
    });
    expect(sanitizePronunciationProgress(null, ['g1'])).toEqual({});
    expect(sanitizePronunciationProgress('{not json', ['g1'])).toEqual({});
    expect(sanitizePronunciationProgress('[]', ['g1'])).toEqual({});
    expect(sanitizePronunciationProgress('{"phrases":[]}', ['g1'])).toEqual({});
  });

  it('round-trips through its serialized form', () => {
    const progress = { g1: { ...emptyPhraseProgress(), best: 75, kind: 'auto' as const, attempts: 2, last: 5, lastScore: 75 } };
    expect(sanitizePronunciationProgress(serializePronunciationProgress(progress), ['g1'])).toEqual(progress);
  });

  it('summarizes stats and mastery', () => {
    const progress = {
      a: { best: 100, kind: 'auto' as const, attempts: 1, last: 1, lastScore: 100 },
      b: { best: 51, kind: 'self' as const, attempts: 4, last: 1, lastScore: 20 },
      c: { best: null, kind: null, attempts: 1, last: 1, lastScore: null },
    };
    expect(pronunciationStats(progress, ['a', 'b', 'c', 'd'])).toEqual({ practiced: 2, total: 4, averageBest: 76 });
    expect(pronunciationStats({}, ['a'])).toEqual({ practiced: 0, total: 1, averageBest: null });
    expect(masteryLevel(progress.a)).toBe(3);
    expect(masteryLevel(progress.b)).toBe(1);
    expect(masteryLevel({ ...progress.b, best: 75 })).toBe(2);
    expect(masteryLevel({ ...progress.b, best: 49 })).toBe(0);
    expect(masteryLevel(progress.c)).toBe(0);
    expect(masteryLevel(undefined)).toBe(0);
  });

  it('describes the last practice day', () => {
    const now = new Date(2026, 11, 8, 15).getTime();
    expect(relativeDay(0, now)).toBe('');
    expect(relativeDay(new Date(2026, 11, 8, 1).getTime(), now)).toBe('today');
    expect(relativeDay(new Date(2026, 11, 7, 23).getTime(), now)).toBe('yesterday');
    expect(relativeDay(new Date(2026, 11, 1, 12).getTime(), now)).toBe('7 days ago');
    expect(relativeDay(new Date(2026, 5, 1).getTime(), now)).toBe(new Date(2026, 5, 1).toLocaleDateString());
  });
});

describe('pronunciation progress store', () => {
  beforeEach(() => {
    asyncStorage.__store.clear();
    jest.clearAllMocks();
    store.resetPronunciationProgressStoreForTests();
  });

  it('can save and export a new score when the stored phrases have left the catalog', async () => {
    const prior = { best: 62, kind: 'auto' as const, attempts: 1, last: 1, lastScore: 62 };
    asyncStorage.__store.set(PRONUNCIATION_PROGRESS_KEY, serializePronunciationProgress({ retired: prior }));
    await expect(store.pronunciationForBackup()).resolves.toEqual({});
    store.recordPronunciationScore('g1', 80, 'auto', null, 2);
    await settle();
    const saved = await store.pronunciationForBackup();
    expect(saved.g1?.best).toBe(80);
    expect(asyncStorage.__store.get(PRONUNCIATION_PROGRESS_KEY)).toBe(serializePronunciationProgress(saved));
  });

  it('loads stored progress and saves new scores', async () => {
    asyncStorage.__store.set(PRONUNCIATION_PROGRESS_KEY, JSON.stringify({ v: 1, phrases: { g1: { best: 40, kind: 'auto', attempts: 1, last: 9, lastScore: 40 } } }));
    const { result } = await renderHook(() => store.usePronunciationProgress());
    await waitFor(() => expect(result.current.progress.g1?.best).toBe(40));

    let base = { best: null as number | null, kind: null as 'auto' | 'self' | null };
    await act(async () => {
      base = store.recordPronunciationScore('g1', 90, 'auto', null, 20);
    });
    expect(base).toEqual({ best: 40, kind: 'auto' });
    await waitFor(() => expect(result.current.progress.g1).toEqual({ best: 90, kind: 'auto', attempts: 2, last: 20, lastScore: 90 }));
    await settle();
    expect(JSON.parse(asyncStorage.__store.get(PRONUNCIATION_PROGRESS_KEY) ?? '{}')).toEqual({
      v: 1,
      phrases: { g1: { best: 90, kind: 'auto', attempts: 2, last: 20, lastScore: 90 } },
    });

    await act(async () => {
      store.revertPronunciationScore('g1', base);
      await settle();
    });
    expect(store.getPronunciationProgress().g1).toMatchObject({ best: 40, kind: 'auto', attempts: 2 });
  });

  it('keeps a score recorded before hydration finishes', async () => {
    asyncStorage.__store.set(PRONUNCIATION_PROGRESS_KEY, JSON.stringify({ v: 1, phrases: { g2: { best: 55, kind: 'self', attempts: 1, last: 1, lastScore: 55 } } }));
    store.recordPronunciationScore('g1', 70, 'auto', null, 5);
    await store.hydratePronunciationProgress();
    expect(Object.keys(store.getPronunciationProgress()).sort()).toEqual(['g1', 'g2']);
    await settle();
    // The save waited for the stored record, so it was merged instead of overwritten.
    expect(Object.keys(JSON.parse(asyncStorage.__store.get(PRONUNCIATION_PROGRESS_KEY) ?? '{}').phrases).sort()).toEqual(['g1', 'g2']);
  });

  it('keeps a phrase’s saved best and attempt count when a score lands before the load finishes', async () => {
    asyncStorage.__store.set(PRONUNCIATION_PROGRESS_KEY, JSON.stringify({ v: 1, phrases: { g1: { best: 95, kind: 'auto', attempts: 12, last: 1, lastScore: 95 } } }));
    // Recorded against the still-empty in-memory record.
    const base = store.recordPronunciationScore('g1', 50, 'self', null, 20);
    expect(store.getPronunciationProgress().g1).toMatchObject({ best: 50, attempts: 1 });

    await store.hydratePronunciationProgress();
    expect(store.getPronunciationProgress().g1).toEqual({ best: 95, kind: 'auto', attempts: 13, last: 20, lastScore: 50 });
    // The base the caller holds now describes the stored record, so re-marking stays correct.
    expect(base).toEqual({ best: 95, kind: 'auto' });
    store.recordPronunciationScore('g1', 25, 'self', base, 30);
    expect(store.getPronunciationProgress().g1).toEqual({ best: 95, kind: 'auto', attempts: 13, last: 30, lastScore: 25 });
    store.recordPronunciationScore('g1', 100, 'self', base, 40);
    expect(store.getPronunciationProgress().g1).toEqual({ best: 100, kind: 'self', attempts: 13, last: 40, lastScore: 100 });

    await settle();
    expect(JSON.parse(asyncStorage.__store.get(PRONUNCIATION_PROGRESS_KEY) ?? '{}').phrases.g1).toMatchObject({ best: 100, attempts: 13 });
  });

  it('replays an early re-mark and a set-aside score on top of stored progress', async () => {
    asyncStorage.__store.set(PRONUNCIATION_PROGRESS_KEY, JSON.stringify({
      v: 1,
      phrases: {
        g1: { best: 60, kind: 'auto', attempts: 2, last: 1, lastScore: 60 },
        g2: { best: 70, kind: 'self', attempts: 4, last: 1, lastScore: 70 },
      },
    }));
    // g1: an automatic score the learner sets aside. g2: a self-check marked, then re-marked lower.
    const autoBase = store.recordPronunciationScore('g1', 80, 'auto', null, 10);
    store.revertPronunciationScore('g1', autoBase);
    const selfBase = store.recordPronunciationScore('g2', 90, 'self', null, 11);
    store.recordPronunciationScore('g2', 40, 'self', selfBase, 12);

    await store.hydratePronunciationProgress();
    expect(store.getPronunciationProgress()).toEqual({
      g1: { best: 60, kind: 'auto', attempts: 3, last: 10, lastScore: null },
      g2: { best: 70, kind: 'self', attempts: 5, last: 12, lastScore: 40 },
    });
  });

  it('replays a score made during restore and lets deletion win over a delayed restore', async () => {
    let release = () => {};
    const write = () => new Promise<void>((resolve) => { release = resolve; });
    const scores = { g1: { best: 75, kind: 'self' as const, lastScore: 75, attempts: 2, last: 100 } };
    await store.hydratePronunciationProgress();
    const restore = store.restorePronunciationProgress(scores, write);
    // The mark can arrive before the queued write has even started.
    store.recordPronunciationScore('g1', 50, 'auto', null, 200);
    await settle();
    release();
    await restore;
    await settle();
    expect(store.getPronunciationProgress().g1).toMatchObject({ best: 75, attempts: 3, lastScore: 50 });
    const secondRestore = store.restorePronunciationProgress(scores, write);
    await settle();
    const deletion = store.deletePronunciationProgress();
    release();
    await expect(secondRestore).rejects.toThrow('cancelled');
    await deletion;
    expect(store.getPronunciationProgress()).toEqual({});
    expect(asyncStorage.__store.has(PRONUNCIATION_PROGRESS_KEY)).toBe(false);
  });

  it('coalesces several marks into one follow-up write', async () => {
    store.recordPronunciationScore('g1', 50, 'self', null, 1);
    store.recordPronunciationScore('g2', 60, 'self', null, 2);
    store.recordPronunciationScore('g3', 70, 'self', null, 3);
    await settle();
    expect(asyncStorage.setItem).toHaveBeenCalledTimes(1);
    expect(Object.keys(JSON.parse(asyncStorage.__store.get(PRONUNCIATION_PROGRESS_KEY) ?? '{}').phrases)).toEqual(['g1', 'g2', 'g3']);
  });

  it('deletes progress and never lets a queued write bring it back', async () => {
    let releaseWrite: () => void = () => {};
    asyncStorage.setItem.mockImplementationOnce(() => new Promise<void>((resolve) => { releaseWrite = resolve; }));
    store.recordPronunciationScore('g1', 50, 'auto', null, 1);
    await settle();
    store.recordPronunciationScore('g2', 60, 'auto', null, 2);
    const deletion = store.deletePronunciationProgress();
    expect(store.getPronunciationProgress()).toEqual({});
    releaseWrite();
    await deletion;
    await settle();
    expect(asyncStorage.__store.has(PRONUNCIATION_PROGRESS_KEY)).toBe(false);
    expect(asyncStorage.removeItem).toHaveBeenCalledWith(PRONUNCIATION_PROGRESS_KEY);
    await store.hydratePronunciationProgress();
    expect(store.getPronunciationProgress()).toEqual({});
  });

  it('reports a failed save and clears the warning once a save works', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    asyncStorage.setItem.mockRejectedValueOnce(new Error('disk full'));
    const { result } = await renderHook(() => store.usePronunciationProgress());
    await act(async () => {
      store.recordPronunciationScore('g1', 50, 'auto', null, 1);
      await settle();
    });
    await waitFor(() => expect(result.current.saveFailed).toBe(true));
    await act(async () => {
      store.recordPronunciationScore('g1', 60, 'auto', null, 2);
      await settle();
    });
    await waitFor(() => expect(result.current.saveFailed).toBe(false));
    expect(warn).toHaveBeenCalled();
  });

  it('retries failed hydration and merges new scores instead of overwriting unread records', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    asyncStorage.getItem.mockRejectedValueOnce(new Error('locked')).mockRejectedValueOnce(new Error('still locked'));
    await expect(store.pronunciationForBackup()).rejects.toThrow('unavailable');
    expect(store.getPronunciationProgress()).toEqual({});
    store.recordPronunciationScore('g1', 60, 'auto', null, 100);
    await settle();
    expect(asyncStorage.setItem).not.toHaveBeenCalled();
    asyncStorage.__store.set(PRONUNCIATION_PROGRESS_KEY, serializePronunciationProgress({
      g1: { best: 80, kind: 'self', attempts: 2, last: 90, lastScore: 75 },
    }));
    const saved = await store.pronunciationForBackup();
    expect(saved.g1).toMatchObject({ best: 80, attempts: 3, lastScore: 60 });
    await settle();
    expect(asyncStorage.setItem).toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
  });

  it('refuses to turn a damaged score store into a valid empty backup', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    asyncStorage.__store.set(PRONUNCIATION_PROGRESS_KEY, 'broken JSON');
    await expect(store.pronunciationForBackup()).rejects.toThrow('unavailable');
  });
});
