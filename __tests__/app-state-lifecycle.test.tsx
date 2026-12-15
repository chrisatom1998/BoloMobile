import { act, render, waitFor } from '@testing-library/react-native';
import { useEffect } from 'react';
import { AppState, type AppStateStatus, Text, View } from 'react-native';

jest.mock('@/lib/speech', () => ({ clearSpeechCache: jest.fn(async () => undefined) }));
jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      __store: store,
      getItem: jest.fn(async (key: string) => store.get(key) ?? null),
      multiGet: jest.fn(async (keys: string[]) => keys.map((key) => [key, store.get(key) ?? null])),
      multiSet: jest.fn(async (entries: [string, string][]) => {
        entries.forEach(([key, value]) => store.set(key, value));
      }),
      removeItem: jest.fn(async (key: string) => {
        store.delete(key);
      }),
      setItem: jest.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
    },
  };
});

jest.mock('@/lib/app-alert', () => ({ showAppAlert: jest.fn() }));
jest.mock('@/lib/observability', () => ({ clearObservability: jest.fn(async () => undefined), observe: jest.fn() }));

import { showAppAlert } from '../src/lib/app-alert';
import { observe } from '../src/lib/observability';
import { SYNC_OUTBOX_KEY, syncOutbox } from '../src/lib/sync-outbox';
import { AI_CONSENT_VERSION, createAiConsentRecord, dateKey, nextDate, storageKeys } from '../src/lib/storage';
import { AppStateProvider, useAppState, useAppStateValue } from '../src/state/app-state';

const asyncStorage = jest.requireMock('@react-native-async-storage/async-storage').default as {
  __store: Map<string, string>;
  multiGet: jest.Mock;
  multiSet: jest.Mock;
  removeItem: jest.Mock;
};
const showAppAlertMock = showAppAlert as jest.MockedFunction<typeof showAppAlert>;
const observeMock = observe as jest.MockedFunction<typeof observe>;

let latestState: ReturnType<typeof useAppState>;

function StateProbe() {
  const state = useAppStateValue();
  const fullState = useAppState();
  useEffect(() => { latestState = fullState; }, [fullState]);
  if (!state.hydrated) return <Text testID="status">Hydrating</Text>;
  return (
    <View>
      <Text testID="status">Ready</Text>
      <Text testID="snapshot">{JSON.stringify({
        aiConsent: state.aiConsent,
        clientId: state.clientId,
        goal: state.goal,
        phrases: state.phrases.length,
        practice: state.practice,
      })}</Text>
    </View>
  );
}

function readSnapshot(view: Awaited<ReturnType<typeof render>>) {
  return JSON.parse(String(view.getByTestId('snapshot').props.children)) as {
    aiConsent: boolean;
    clientId: string;
    goal: number;
    phrases: number;
    practice: { chaiDone: boolean; date: string; liveDone: boolean; seconds: number };
  };
}

describe('AppStateProvider hydration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    asyncStorage.__store.clear();
  });

  it('preserves progress and queued reports during a failed read and reloads the real profile on retry', async () => {
    const warning = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const clear = jest.spyOn(syncOutbox, 'clear');
    asyncStorage.__store.set(storageKeys.goal, '15');
    asyncStorage.__store.set(storageKeys.aiConsent, JSON.stringify(createAiConsentRecord()));
    asyncStorage.__store.set(storageKeys.clientId, 'client-original-234');
    asyncStorage.__store.set(SYNC_OUTBOX_KEY, '[]');
    asyncStorage.multiGet.mockRejectedValueOnce(new Error('storage unavailable'));

    const view = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(latestState.loadFailure).toBe('progress'));
    expect(latestState.hydrated).toBe(false);
    expect(asyncStorage.multiSet).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledWith('Bolo could not load local progress.', expect.any(Error));
    expect(observeMock).toHaveBeenCalledWith('runtime_error');
    await act(async () => latestState.retryLoad());
    await waitFor(() => expect(latestState.hydrated).toBe(true));
    expect(readSnapshot(view)).toMatchObject({ goal: 15, aiConsent: true, clientId: 'client-original-234' });
    expect(latestState.loadFailure).toBeNull();
    clear.mockRestore();
    await view.unmount();
    warning.mockRestore();
  });

  it('leaves encrypted chat intact on a failed read and never removes a replacement copy', async () => {
    const warning = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const locked = 'bolo-enc-v1:unreadable';
    asyncStorage.__store.set(storageKeys.chatHistory, locked);
    const view = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(latestState.loadFailure).toBe('chat'));
    expect(latestState.hydrated).toBe(false);
    expect(asyncStorage.__store.get(storageKeys.chatHistory)).toBe(locked);
    const recovered = [{ id: 'reply', role: 'asha', text: 'Saved', language: 'en' }];
    asyncStorage.__store.set(storageKeys.chatHistory, JSON.stringify(recovered));
    await act(async () => latestState.removeUnreadableChat());
    await waitFor(() => expect(latestState.hydrated).toBe(true));
    expect(latestState.chatHistory).toMatchObject(recovered);
    expect(asyncStorage.removeItem).not.toHaveBeenCalledWith(storageKeys.chatHistory);
    await view.unmount();
    warning.mockRestore();
  });

  it('can recover from a permanently unreadable chat without removing lesson data', async () => {
    const warning = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    asyncStorage.__store.set(storageKeys.chatHistory, 'bolo-enc-v1:damaged');
    asyncStorage.__store.set(storageKeys.goal, '5');
    const view = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(latestState.loadFailure).toBe('chat'));
    await act(async () => latestState.removeUnreadableChat());
    await waitFor(() => expect(latestState.hydrated).toBe(true));
    expect(latestState.chatHistory).toEqual([]);
    expect(latestState.goal).toBe(5);
    expect(asyncStorage.removeItem).toHaveBeenCalledWith(storageKeys.chatHistory);
    await view.unmount();
    warning.mockRestore();
  });

  it('deletes a stale consent record that no longer matches the current privacy version', async () => {
    asyncStorage.__store.set(storageKeys.aiConsent, JSON.stringify({
      version: AI_CONSENT_VERSION - 1,
      acceptedAt: new Date().toISOString(),
    }));

    const view = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(view.getByTestId('status').props.children).toBe('Ready'));

    expect(readSnapshot(view).aiConsent).toBe(false);
    await waitFor(() => expect(asyncStorage.removeItem).toHaveBeenCalledWith(storageKeys.aiConsent));
    expect(asyncStorage.__store.has(storageKeys.aiConsent)).toBe(false);
    await view.unmount();
  });

  it('keeps a current consent record and persists a rotated client identifier', async () => {
    asyncStorage.__store.set(storageKeys.aiConsent, JSON.stringify(createAiConsentRecord()));

    const view = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(view.getByTestId('status').props.children).toBe('Ready'));

    expect(readSnapshot(view).aiConsent).toBe(true);
    expect(asyncStorage.removeItem).not.toHaveBeenCalled();
    await waitFor(() => expect(asyncStorage.__store.get(storageKeys.clientId)).toBe(readSnapshot(view).clientId));
    await view.unmount();
  });
});

describe('AppStateProvider day rollover', () => {
  let stateListener: ((status: AppStateStatus) => void) | undefined;
  let removeListener: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    asyncStorage.__store.clear();
    stateListener = undefined;
    removeListener = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      stateListener = listener;
      return { remove: removeListener };
    });
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 6, 20, 23, 59, 50));
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function seedYesterdayPractice() {
    asyncStorage.__store.set(storageKeys.practice, JSON.stringify({
      date: dateKey(),
      chaiDone: true,
      liveDone: true,
      seconds: 420,
    }));
  }

  it('resets the practice day when the scheduled midnight timer fires', async () => {
    seedYesterdayPractice();
    const view = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(view.getByTestId('status').props.children).toBe('Ready'));
    expect(readSnapshot(view).practice).toEqual({ date: '2026-07-20', chaiDone: true, liveDone: true, seconds: 420 });

    const historyBefore = latestState.practiceHistory;
    jest.setSystemTime(new Date(2026, 6, 21, 0, 0, 5));
    await act(async () => { jest.advanceTimersByTime(30_000); });

    await waitFor(() => expect(readSnapshot(view).practice)
      .toEqual({ date: '2026-07-21', chaiDone: false, liveDone: false, seconds: 0 }));
    expect(latestState.practiceHistory).not.toBe(historyBefore);
    expect(latestState.practiceHistory).toEqual(historyBefore);
    await waitFor(() => expect(JSON.parse(asyncStorage.__store.get(storageKeys.practice) ?? 'null').date).toBe('2026-07-21'));

    await view.unmount();
    expect(removeListener).toHaveBeenCalled();
  });

  it('refreshes the day when the app returns to the foreground after midnight', async () => {
    seedYesterdayPractice();
    const view = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(view.getByTestId('status').props.children).toBe('Ready'));
    expect(stateListener).toBeDefined();

    await act(async () => { stateListener?.('background'); });
    expect(readSnapshot(view).practice.date).toBe('2026-07-20');

    jest.setSystemTime(new Date(2026, 6, 21, 7, 30, 0));
    await act(async () => { stateListener?.('active'); });

    await waitFor(() => expect(readSnapshot(view).practice)
      .toEqual({ date: '2026-07-21', chaiDone: false, liveDone: false, seconds: 0 }));
    await view.unmount();
  });

  it('leaves the practice day untouched when the app resumes on the same day', async () => {
    seedYesterdayPractice();
    const view = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(view.getByTestId('status').props.children).toBe('Ready'));
    asyncStorage.multiSet.mockClear();

    await act(async () => { stateListener?.('active'); });

    expect(readSnapshot(view).practice).toEqual({ date: '2026-07-20', chaiDone: true, liveDone: true, seconds: 420 });
    expect(asyncStorage.multiSet).not.toHaveBeenCalled();
    await view.unmount();
  });
});


describe('unfinished lesson persistence', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    asyncStorage.__store.clear();
  });

  it('prioritizes a missed phrase without bookmarking it, spaces recall and retires it after two successes', async () => {
    const hi = 'एक चाय दीजिए।';
    const other = { hi: 'नमस्ते', en: 'Hello', latin: 'Namaste' };
    asyncStorage.__store.set(storageKeys.phrases, JSON.stringify([other]));
    const first = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(first.getByTestId('status').props.children).toBe('Ready'));
    const completion = { attemptId: 'one', score: 50, total: 2, correct: 1, weakPhrases: [hi] };
    await act(async () => latestState.markSceneComplete('chai', 60, completion));
    expect(latestState.duePhrases.map((phrase) => phrase.hi)).toEqual([hi, other.hi]);
    expect(latestState.phrases).toEqual([other]);
    await act(async () => latestState.reviewPhrase(hi, false));
    expect(latestState.duePhrases[0]?.hi).toBe(hi);
    await act(async () => latestState.reviewPhrase(hi, true));
    expect(latestState.duePhrases).toEqual([other]);
    expect(latestState.phraseReviews[hi]).toMatchObject({ mastery: 1, dueAt: nextDate(dateKey()), totalReviews: 2 });
    expect(latestState.practiceHistory.at(-1)).toMatchObject({ reviews: 2, correct: 2, answers: 4 });
    await first.unmount();

    // Reopen the next day. A second unassisted recall retires the temporary card.
    jest.useFakeTimers({ now: new Date(nextDate(dateKey()) + 'T12:00:00') });
    try {
      const view = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
      await waitFor(() => expect(view.getByTestId('status').props.children).toBe('Ready'));
      expect(latestState.duePhrases.map((phrase) => phrase.hi)).toEqual([hi, other.hi]);
      await act(async () => latestState.reviewPhrase(hi, true));
      expect(latestState.sceneProgress.chai?.weakPhrases).toEqual([]);
      expect(latestState.phraseReviews[hi]).toBeUndefined();
      expect(latestState.duePhrases).toEqual([other]);
      await act(async () => latestState.markSceneComplete('chai', 60, { ...completion, attemptId: 'two' }));
      expect(latestState.duePhrases[0]?.hi).toBe(hi);
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps one schedule when bookmarked, fixed in the lesson, and unbookmarked again', async () => {
    const hi = 'एक चाय दीजिए।';
    const view = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(view.getByTestId('status').props.children).toBe('Ready'));
    await act(async () => { await latestState.togglePhrase({ hi, latin: 'Ek chai dijiye.', en: 'One tea, please.' }); });
    expect(latestState.duePhrases).toEqual([]);
    await act(async () => latestState.markSceneComplete('chai', 60, { score: 50, total: 2, correct: 1, weakPhrases: [hi] }));
    expect(latestState.duePhrases).toHaveLength(1);
    await act(async () => latestState.fixLessonPhrase(hi));
    await act(async () => latestState.removePhrase(hi));
    expect(latestState.duePhrases).toEqual([]);
    expect(latestState.phraseReviews[hi]?.dueAt).toBe(nextDate(dateKey()));
    expect(latestState.practiceHistory.at(-1)).toMatchObject({ answers: 2, correct: 1, reviews: 0, seconds: 60 });
    await act(async () => latestState.reviewPhrase('unknown', true));
    expect(latestState.phraseReviews.unknown).toBeUndefined();
  });

  it('requires a later recall to retire a fixed miss and keeps a bookmark on its normal schedule', async () => {
    const hi = 'एक चाय दीजिए।';
    jest.useFakeTimers({ now: new Date('2026-07-20T12:00:00') });
    try {
      const view = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
      await waitFor(() => expect(view.getByTestId('status').props.children).toBe('Ready'));
      await act(async () => { await latestState.togglePhrase({ hi, latin: 'Ek chai dijiye.', en: 'One tea, please.' }); });
      await act(async () => latestState.markSceneComplete('chai', 60, { score: 50, total: 2, correct: 1, weakPhrases: [hi] }));
      await act(async () => latestState.fixLessonPhrase(hi));
      await act(async () => latestState.reviewPhrase(hi, true));
      expect(latestState.sceneProgress.chai?.weakPhrases).toEqual([hi]);
      expect(latestState.phraseReviews[hi]?.mastery).toBe(1);
      jest.setSystemTime(new Date('2026-07-21T12:00:00'));
      await act(async () => latestState.markSceneComplete('chai', 60, { score: 100, total: 2, correct: 2, weakPhrases: [] }));
      expect(latestState.sceneProgress.chai?.weakPhrases).toEqual([]);
      expect(latestState.phraseReviews[hi]).toMatchObject({ mastery: 2, intervalDays: 3, dueAt: '2026-07-24' });
      expect(latestState.duePhrases).toEqual([]);
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it.each(['successful', 'failed'])('keeps the introduction schedule across a checkpoint after a %s migration write', async (outcome) => {
    const id = 'plan-essentials-02';
    const name = 'मेरा नाम Priya है।';
    const template = 'मेरा नाम ... है।';
    asyncStorage.__store.set(storageKeys.sceneProgress, JSON.stringify({ [id]: { completions: 1, weakPhrases: [name] } }));
    asyncStorage.__store.set(storageKeys.phraseReviews, JSON.stringify({ [name]: { mastery: 1, dueAt: dateKey(), totalReviews: 2 } }));
    if (outcome === 'failed') {
      asyncStorage.multiSet.mockImplementationOnce(async (entries: [string, string][]) => {
        // Native storage may have written one key before reporting failure.
        const [key, value] = entries[0]!;
        asyncStorage.__store.set(key, value);
        throw new Error('storage unavailable');
      });
    }
    const view = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(view.getByTestId('status').props.children).toBe('Ready'));
    expect(latestState.duePhrases.map((phrase) => phrase.hi)).toEqual([template]);
    expect(latestState.phraseReviews[template]).toMatchObject({ mastery: 1, totalReviews: 2 });
    expect(latestState.phraseReviews[name]).toBeUndefined();
    if (outcome === 'failed') {
      await waitFor(() => expect(observeMock).toHaveBeenCalledWith('runtime_error'));
      expect(JSON.parse(asyncStorage.__store.get(storageKeys.phraseReviews)!)[name]).toMatchObject({ totalReviews: 2 });
    }
    // An unrelated checkpoint normally writes only scene progress. It must
    // retry a failed migration without losing the new checkpoint or schedule.
    await act(async () => latestState.checkpointScene('chai', 1));
    await waitFor(() => expect(JSON.parse(asyncStorage.__store.get(storageKeys.sceneProgress)!).chai.lastBeatIndex).toBe(1));
    await view.unmount();
    const resumed = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(resumed.getByTestId('status').props.children).toBe('Ready'));
    expect(latestState.sceneProgress.chai?.lastBeatIndex).toBe(1);
    expect(latestState.phraseReviews[template]).toMatchObject({ mastery: 1, totalReviews: 2 });
    expect(latestState.phraseReviews[name]).toBeUndefined();
    await act(async () => latestState.reviewPhrase(template, true));
    expect(latestState.sceneProgress[id]?.weakPhrases).toEqual([]);
    expect(latestState.phraseReviews).toEqual({});
    await waitFor(() => expect(JSON.parse(asyncStorage.__store.get(storageKeys.sceneProgress)!)[id].weakPhrases).toEqual([]));
    await resumed.unmount();
    const reopened = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(reopened.getByTestId('status').props.children).toBe('Ready'));
    expect(latestState.duePhrases).toEqual([]);
  });

  it('preserves an optional skip on restart and stores accuracy from only the two graded turns', async () => {
    const id = 'plan-essentials-01';
    const attempt = { id: 'skip-one', score: 50, correct: 1, total: 1, seconds: 21, weakPhrases: [], skippedBeats: [1], answeredBeatIndex: null, turns: 3 };
    const first = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(first.getByTestId('status').props.children).toBe('Ready'));
    await act(async () => latestState.checkpointScene(id, 2, attempt));
    await waitFor(() => expect(JSON.parse(asyncStorage.__store.get(storageKeys.sceneProgress)!)[id].attempt).toEqual(attempt));
    await first.unmount();
    const resumed = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(resumed.getByTestId('status').props.children).toBe('Ready'));
    expect(latestState.sceneProgress[id]?.attempt).toEqual(attempt);
    await act(async () => latestState.markSceneComplete(id, 42, { attemptId: attempt.id, score: 100, total: 2, correct: 2, weakPhrases: [] }));
    await waitFor(() => expect(JSON.parse(asyncStorage.__store.get(storageKeys.sceneProgress)!)[id].completions).toBe(1));
    await resumed.unmount();
    const reopened = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(reopened.getByTestId('status').props.children).toBe('Ready'));
    expect(latestState.sceneProgress[id]).toMatchObject({ bestAccuracy: 100, totalCorrect: 2, totalAnswers: 2, weakPhrases: [] });
    expect(latestState.practiceHistory.at(-1)).toMatchObject({ correct: 2, answers: 2 });
    expect(latestState.duePhrases).toEqual([]);
  });

  it('rehydrates the whole attempt, completes it once and ignores a late checkpoint or repeated completion', async () => {
    const attempt = { id: 'attempt-one', score: 50, correct: 1, total: 2, seconds: 27, weakPhrases: ['एक चाय दीजिए।'], answeredBeatIndex: 1 };
    const first = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(latestState.hydrated).toBe(true));
    await act(async () => latestState.checkpointScene('chai', 1, attempt));
    await waitFor(() => expect(JSON.parse(asyncStorage.__store.get(storageKeys.sceneProgress)!).chai.attempt).toEqual(attempt));
    await first.unmount();
    const resumed = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(latestState.hydrated).toBe(true));
    expect(latestState.sceneProgress.chai?.attempt).toEqual(attempt);
    const completion = { attemptId: attempt.id, correct: attempt.correct, score: attempt.score, total: attempt.total, weakPhrases: attempt.weakPhrases };
    await act(async () => {
      latestState.markSceneComplete('chai', attempt.seconds, completion);
      latestState.markSceneComplete('chai', attempt.seconds, completion);
      latestState.checkpointScene('chai', 1, attempt);
    });
    expect(latestState.sceneProgress.chai).toMatchObject({ completions: 1, totalAnswers: 2, totalCorrect: 1, bestAccuracy: 50, lastBeatIndex: 0, lastCompletedAttemptId: 'attempt-one' });
    expect(latestState.sceneProgress.chai?.attempt).toBeUndefined();
    expect(latestState.practice.seconds).toBe(27);
    await waitFor(() => expect(JSON.parse(asyncStorage.__store.get(storageKeys.sceneProgress)!).chai.completions).toBe(1));
    await resumed.unmount();
    const completed = await render(<AppStateProvider><StateProbe /></AppStateProvider>);
    await waitFor(() => expect(latestState.hydrated).toBe(true));
    await act(async () => latestState.markSceneComplete('chai', attempt.seconds, completion));
    expect(latestState.sceneProgress.chai?.completions).toBe(1);
    expect(latestState.practice.seconds).toBe(27);
    await completed.unmount();
  });
});
