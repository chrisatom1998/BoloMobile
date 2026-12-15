import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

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
jest.mock('@/lib/speech', () => ({ clearSpeechCache: jest.fn(async () => undefined) }));
jest.mock('@/lib/practice-widget', () => ({ updatePracticeWidget: jest.fn() }));
jest.mock('@/lib/practice-reminder', () => ({ cancelPracticeReminder: jest.fn() }));

import { showAppAlert } from '../src/lib/app-alert';
import { PRONUNCIATION_PROGRESS_KEY, serializePronunciationProgress } from '../src/lib/pronunciation-progress';
import { getPronunciationProgress, pronunciationForBackup, resetPronunciationProgressStoreForTests } from '../src/lib/pronunciation-progress-store';
import { parseProgressBackup, serializeProgressBackup, type RestorableProgress } from '../src/lib/progress-backup';
import { createAiConsentRecord, dateKey, defaultLearnerProfile, storageKeys } from '../src/lib/storage';
import { AppStateProvider, useAppState } from '../src/state/app-state';

const asyncStorage = jest.requireMock('@react-native-async-storage/async-storage').default as {
  __store: Map<string, string>;
  multiSet: jest.Mock;
};

const today = dateKey();
const deviceReminder = { enabled: true, hour: 9, minute: 0, notificationId: 'device-notification' };

function backupProgress(): RestorableProgress {
  const json = serializeProgressBackup({
    phrases: [{ hi: 'धन्यवाद', latin: 'dhanyavaad', en: 'Thank you' }],
    goal: 5,
    practice: { date: today, chaiDone: true, liveDone: false, seconds: 240 },
    streakDays: ['2026-09-30', today],
    learnerProfile: { ...defaultLearnerProfile(), completed: true, displayName: 'Restored', level: 'intermediate' },
    sceneProgress: { market: { completions: 2, bestScore: 80, bestAccuracy: 90, totalCorrect: 18, totalAnswers: 20, lastPracticedAt: null, lastBeatIndex: 0, weakPhrases: [] } },
    phraseReviews: { 'धन्यवाद': { mastery: 3, intervalDays: 7, dueAt: '2026-10-12', lastReviewedAt: null, correctReviews: 3, totalReviews: 3 } },
    practiceHistory: [{ date: '2026-09-30', seconds: 600, correct: 5, answers: 6, reviews: 1 }],
    reviewStreakDays: ['2026-09-30'],
    motionPreference: 'reduced',
    reminder: { enabled: false, hour: 7, minute: 30, notificationId: null },
  });
  const parsed = parseProgressBackup(json);
  if (!parsed.ok) throw new Error(parsed.error);
  const { reminder: _reminder, ...progress } = parsed.backup.data;
  return progress;
}

function seedDevice() {
  const values: Record<string, string> = {
    [storageKeys.aiConsent]: JSON.stringify(createAiConsentRecord()),
    [storageKeys.chatHistory]: JSON.stringify([{ id: 'asha-old', role: 'asha', text: 'Stored reply.', language: 'en' }]),
    [storageKeys.clientId]: 'client-device-12345',
    [storageKeys.goal]: '15',
    [storageKeys.motionPreference]: 'lively',
    [storageKeys.phrases]: JSON.stringify([{ en: 'Hello', hi: 'नमस्ते', latin: 'namaste' }]),
    [storageKeys.reminder]: JSON.stringify(deviceReminder),
  };
  Object.entries(values).forEach(([key, value]) => asyncStorage.__store.set(key, value));
  return values;
}

function Harness({ progress }: { progress: RestorableProgress }) {
  const state = useAppState();
  const [result, setResult] = useState('');
  if (!state.hydrated) return <Text>Hydrating</Text>;
  const snapshot = {
    aiConsent: state.aiConsent,
    chatHistory: state.chatHistory,
    clientId: state.clientId,
    goal: state.goal,
    learnerProfile: state.learnerProfile,
    motionPreference: state.motionPreference,
    phraseReviews: state.phraseReviews,
    phrases: state.phrases,
    practice: state.practice,
    practiceHistory: state.practiceHistory,
    reminder: state.reminder,
    sceneProgress: state.sceneProgress,
  };
  return (
    <View>
      <Text testID="snapshot">{JSON.stringify(snapshot)}</Text>
      <Text testID="result">{result}</Text>
      <Pressable accessibilityLabel="Restore" onPress={() => void state.restoreProgress(progress).then((saved) => setResult(saved ? 'saved' : 'failed'))} />
      <Pressable accessibilityLabel="Practice" onPress={() => state.addPracticeSeconds(15)} />
      <Pressable accessibilityLabel="Ten minutes" onPress={() => state.setGoal(10)} />
      <Pressable accessibilityLabel="Fifteen minutes" onPress={() => state.setGoal(15)} />
    </View>
  );
}

function readSnapshot(view: Awaited<ReturnType<typeof render>>) {
  return JSON.parse(String(view.getByTestId('snapshot').props.children)) as Record<string, any>;
}

describe('AppStateProvider restoreProgress', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    asyncStorage.__store.clear();
    resetPronunciationProgressStoreForTests();
  });

  it('writes the score store in the same batch, refreshes the scorer and survives a restart', async () => {
    seedDevice();
    const pronunciationProgress = { g1: { best: 80, kind: 'auto' as const, attempts: 3, last: 3500, lastScore: 45 } };
    const view = await render(<AppStateProvider><Harness progress={{ ...backupProgress(), pronunciationProgress }} /></AppStateProvider>);
    await waitFor(() => expect(readSnapshot(view).clientId).toBe('client-device-12345'));
    await fireEvent.press(view.getByLabelText('Restore'));
    await waitFor(() => expect(view.getByTestId('result').props.children).toBe('saved'));
    expect(asyncStorage.multiSet.mock.lastCall?.[0]).toEqual(expect.arrayContaining([
      [storageKeys.goal, '5'],
      [PRONUNCIATION_PROGRESS_KEY, serializePronunciationProgress(pronunciationProgress)],
    ]));
    expect(getPronunciationProgress()).toEqual(pronunciationProgress);
    resetPronunciationProgressStoreForTests();
    await expect(pronunciationForBackup()).resolves.toEqual(pronunciationProgress);
  });

  it('preserves existing score data with legacy backups and after a failed restore', async () => {
    seedDevice();
    const scores = { g2: { best: 75, kind: 'self' as const, attempts: 1, last: 1000, lastScore: 75 } };
    asyncStorage.__store.set(PRONUNCIATION_PROGRESS_KEY, serializePronunciationProgress(scores));
    const progress = backupProgress();
    const view = await render(<AppStateProvider><Harness progress={progress} /></AppStateProvider>);
    await waitFor(() => expect(readSnapshot(view).clientId).toBe('client-device-12345'));
    await fireEvent.press(view.getByLabelText('Restore'));
    await waitFor(() => expect(view.getByTestId('result').props.children).toBe('saved'));
    await expect(pronunciationForBackup()).resolves.toEqual(scores);
    await view.rerender(<AppStateProvider><Harness progress={{ ...progress, goal: 10, pronunciationProgress: {} }} /></AppStateProvider>);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    asyncStorage.multiSet.mockImplementationOnce(async (entries: [string, string][]) => {
      for (const [key, value] of entries.slice(0, 5)) asyncStorage.__store.set(key, value);
      asyncStorage.__store.set(PRONUNCIATION_PROGRESS_KEY, serializePronunciationProgress({}));
      throw new Error('disk full');
    });
    await fireEvent.press(view.getByLabelText('Restore'));
    await waitFor(() => expect(view.getByTestId('result').props.children).toBe('failed'));
    expect(readSnapshot(view).goal).toBe(5);
    expect(asyncStorage.__store.get(storageKeys.goal)).toBe('5');
    expect(getPronunciationProgress()).toEqual(scores);
    expect(asyncStorage.__store.get(PRONUNCIATION_PROGRESS_KEY)).toBe(serializePronunciationProgress(scores));
  });

  it('replaces and persists learning progress without touching identity, consent, chat, or reminders', async () => {
    seedDevice();
    const progress = backupProgress();
    const view = await render(<AppStateProvider><Harness progress={progress} /></AppStateProvider>);
    await waitFor(() => expect(readSnapshot(view).clientId).toBe('client-device-12345'));

    await fireEvent.press(view.getByLabelText('Restore'));
    await waitFor(() => expect(view.getByTestId('result').props.children).toBe('saved'));

    const snapshot = readSnapshot(view);
    expect(snapshot).toEqual(expect.objectContaining({
      aiConsent: true,
      chatHistory: [{ id: 'asha-old', role: 'asha', text: 'Stored reply.', language: 'en' }],
      clientId: 'client-device-12345',
      goal: 5,
      learnerProfile: progress.learnerProfile,
      motionPreference: 'reduced',
      phraseReviews: progress.phraseReviews,
      phrases: progress.phrases,
      reminder: deviceReminder,
      sceneProgress: progress.sceneProgress,
    }));
    expect(asyncStorage.__store.get(storageKeys.goal)).toBe('5');
    expect(asyncStorage.__store.get(storageKeys.motionPreference)).toBe('reduced');
    expect(JSON.parse(asyncStorage.__store.get(storageKeys.phrases) ?? 'null')).toEqual(progress.phrases);
    expect(JSON.parse(asyncStorage.__store.get(storageKeys.sceneProgress) ?? 'null')).toEqual(progress.sceneProgress);
    expect(JSON.parse(asyncStorage.__store.get(storageKeys.practice) ?? 'null')).toEqual(progress.practice);
    expect(JSON.parse(asyncStorage.__store.get(storageKeys.streakDays) ?? 'null')).toEqual(progress.streakDays);
    expect(JSON.parse(asyncStorage.__store.get(storageKeys.practiceHistory) ?? 'null')).toEqual(progress.practiceHistory);
    expect(asyncStorage.__store.get(storageKeys.clientId)).toBe('client-device-12345');
    expect(JSON.parse(asyncStorage.__store.get(storageKeys.reminder) ?? 'null')).toEqual(deviceReminder);

    const written = asyncStorage.multiSet.mock.calls.at(-1)?.[0] as [string, string][];
    const writtenKeys = written.map(([key]) => key);
    for (const excluded of [storageKeys.clientId, storageKeys.aiConsent, storageKeys.chatHistory, storageKeys.reminder]) {
      expect(writtenKeys).not.toContain(excluded);
    }
    await view.unmount();
  });

  it('keeps the restored history when a midnight refresh and new practice overlap the write', async () => {
    jest.useFakeTimers({ now: new Date('2026-10-20T23:59:58') });
    try {
      seedDevice();
      const progress = backupProgress();
      const view = await render(<AppStateProvider><Harness progress={progress} /></AppStateProvider>);
      await waitFor(() => expect(readSnapshot(view).clientId).toBe('client-device-12345'));
      let release!: () => void;
      const pending = new Promise<void>((resolve) => { release = resolve; });
      asyncStorage.multiSet.mockImplementationOnce(async (entries: [string, string][]) => {
        await pending;
        for (const [key, value] of entries) asyncStorage.__store.set(key, value);
      });
      await fireEvent.press(view.getByLabelText('Restore'));
      await waitFor(() => expect(asyncStorage.multiSet).toHaveBeenCalledTimes(1));
      await act(async () => { jest.advanceTimersByTime(4000); });
      await fireEvent.press(view.getByLabelText('Practice'));
      await act(async () => { release(); });
      await waitFor(() => expect(view.getByTestId('result').props.children).toBe('saved'));
      const expected = [...progress.practiceHistory, { date: '2026-10-21', seconds: 15, answers: 0, correct: 0, reviews: 0 }];
      expect(readSnapshot(view).practiceHistory).toEqual(expected);
      expect(readSnapshot(view).practice).toMatchObject({ date: '2026-10-21', seconds: 15 });
      await waitFor(() => expect(JSON.parse(asyncStorage.__store.get(storageKeys.practiceHistory)!)).toEqual(expected));
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('publishes the backup goal after a preceding goal save fails and rolls back', async () => {
    seedDevice();
    const warning = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const view = await render(<AppStateProvider><Harness progress={backupProgress()} /></AppStateProvider>);
    try {
      await waitFor(() => expect(readSnapshot(view).goal).toBe(15));
      let reject!: (error: Error) => void;
      asyncStorage.multiSet.mockImplementationOnce(() => new Promise<void>((_, fail) => { reject = fail; }));
      await fireEvent.press(view.getByLabelText('Ten minutes'));
      expect(readSnapshot(view).goal).toBe(10);
      await fireEvent.press(view.getByLabelText('Restore'));
      await act(async () => { reject(new Error('save interrupted')); });
      await waitFor(() => expect(view.getByTestId('result').props.children).toBe('saved'));
      expect(readSnapshot(view).goal).toBe(5);
      expect(asyncStorage.__store.get(storageKeys.goal)).toBe('5');
    } finally {
      warning.mockRestore();
      await view.unmount();
    }
  });

  it('applies edits in order even when the goal returns to the previous value during restore', async () => {
    seedDevice();
    const view = await render(<AppStateProvider><Harness progress={backupProgress()} /></AppStateProvider>);
    await waitFor(() => expect(readSnapshot(view).goal).toBe(15));
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    asyncStorage.multiSet.mockImplementationOnce(async (entries: [string, string][]) => {
      await pending;
      for (const [key, value] of entries) asyncStorage.__store.set(key, value);
    });
    await fireEvent.press(view.getByLabelText('Restore'));
    await waitFor(() => expect(asyncStorage.multiSet).toHaveBeenCalledTimes(1));
    await fireEvent.press(view.getByLabelText('Ten minutes'));
    await fireEvent.press(view.getByLabelText('Fifteen minutes'));
    await act(async () => { release(); });
    await waitFor(() => expect(asyncStorage.multiSet).toHaveBeenCalledTimes(3));
    expect(readSnapshot(view).goal).toBe(15);
    expect(asyncStorage.__store.get(storageKeys.goal)).toBe('15');
    await view.unmount();
  });

  it('rolls back and reports when the restored progress cannot be saved', async () => {
    const original = seedDevice();
    const warning = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const view = await render(<AppStateProvider><Harness progress={backupProgress()} /></AppStateProvider>);
    await waitFor(() => expect(readSnapshot(view).clientId).toBe('client-device-12345'));
    const before = readSnapshot(view);
    asyncStorage.multiSet.mockRejectedValueOnce(new Error('disk full'));

    await fireEvent.press(view.getByLabelText('Restore'));
    await waitFor(() => expect(view.getByTestId('result').props.children).toBe('failed'));

    expect(readSnapshot(view)).toEqual(before);
    expect(asyncStorage.__store.get(storageKeys.goal)).toBe(original[storageKeys.goal]);
    expect(asyncStorage.__store.get(storageKeys.phrases)).toBe(original[storageKeys.phrases]);
    expect(showAppAlert).toHaveBeenCalledWith('Could not save on this device', expect.stringContaining('previous progress was kept'));
    warning.mockRestore();
    await view.unmount();
  });
});
