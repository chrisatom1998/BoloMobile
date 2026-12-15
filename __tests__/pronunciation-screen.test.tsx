import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, AppState, Linking, type AppStateStatus } from 'react-native';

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
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/lib/haptics', () => ({
  hapticSelect: jest.fn(),
  hapticStartRecording: jest.fn(),
  hapticSuccess: jest.fn(),
  hapticTap: jest.fn(),
  hapticWarning: jest.fn(),
}));
jest.mock('@/lib/speech', () => ({ stopSpeaking: jest.fn(async () => undefined) }));
jest.mock('@/lib/voice', () => ({
  endRealtimeVoiceSession: jest.fn(),
  isRealtimeVoiceSessionActive: () => mockVoiceState.liveCall,
  resetVoiceAudioMode: jest.fn(async () => undefined),
  setVoiceAudioMode: jest.fn(async () => undefined),
}));
jest.mock('@/lib/offline-voice-player', () => ({ playBundledAudio: jest.fn(async () => true) }));

type MockCallbacks = { onLevel?: (level: number) => void; onPartial?: (text: string) => void; onStart?: () => void };
type MockOutcome = { transcript: string; confidence: number | null; error: string | null; levels: number[]; durationMs: number };
const mockSession = {
  abort: jest.fn(),
  callbacks: {} as MockCallbacks,
  finish: (_outcome: MockOutcome) => {},
  stop: jest.fn(),
};
const mockVoiceState = { liveCall: false };
const mockRecognizer = {
  available: true,
  hasModule: true,
  permission: 'granted' as 'granted' | 'denied' | 'blocked',
};
jest.mock('@/lib/speech-recognizer', () => {
  const actual = jest.requireActual('@/lib/speech-recognizer');
  return {
    ...actual,
    hasSpeechRecognizerModule: () => mockRecognizer.hasModule,
    isSpeechRecognizerAvailable: () => mockRecognizer.available,
    requestRecognitionPermission: jest.fn(async () => mockRecognizer.permission),
    startRecognition: jest.fn((callbacks: MockCallbacks) => {
      mockSession.callbacks = callbacks;
      const done = new Promise<MockOutcome>((resolve) => { mockSession.finish = resolve; });
      return { abort: mockSession.abort, done, stop: mockSession.stop };
    }),
  };
});

const mockRouter = { push: jest.fn(), replace: jest.fn() };
let mockParams: { phrase?: string | string[] } = {};
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams,
  useRouter: () => mockRouter,
}));

import PronunciationScreen from '@/app/pronunciation';
import { PronunciationList } from '@/components/pronunciation/pronunciation-list';
import { PronunciationPractice } from '@/components/pronunciation/pronunciation-practice';
import { Waveform, waveformPeaks } from '@/components/pronunciation/waveform';
import { getPronunciationPhrase, pronunciationPhrases } from '@/data/pronunciation-phrases';
import { resetPronunciationRecognizerStateForTests, usePronunciationAttempt } from '@/hooks/use-pronunciation-attempt';
import { PRONUNCIATION_PROGRESS_KEY } from '@/lib/pronunciation-progress';
import { getPronunciationProgress, resetPronunciationProgressStoreForTests } from '@/lib/pronunciation-progress-store';

const asyncStorage = jest.requireMock('@react-native-async-storage/async-storage').default as { __store: Map<string, string> };
const { hapticSuccess } = jest.requireMock('@/lib/haptics') as { hapticSuccess: jest.Mock };
const voice = jest.requireMock('@/lib/voice') as { endRealtimeVoiceSession: jest.Mock; resetVoiceAudioMode: jest.Mock; setVoiceAudioMode: jest.Mock };
const speech = jest.requireMock('@/lib/speech') as { stopSpeaking: jest.Mock };
const player = jest.requireMock('@/lib/offline-voice-player') as { playBundledAudio: jest.Mock };
const recognizer = jest.requireMock('@/lib/speech-recognizer') as { requestRecognitionPermission: jest.Mock; startRecognition: jest.Mock };

const water = getPronunciationPhrase('f5')!;
const wife = getPronunciationPhrase('h2')!;

function outcome(overrides: Partial<MockOutcome> = {}): MockOutcome {
  return { transcript: '', confidence: null, error: null, levels: [0.2, 0.8, 0.4], durationMs: 2_400, ...overrides };
}

async function renderPractice(phrase = water, onNext = jest.fn()) {
  const view = await render(<PronunciationPractice onNext={onNext} phrase={phrase} progress={undefined} />);
  return { onNext, view };
}

async function recordAndFinish(view: Awaited<ReturnType<typeof render>>, result: MockOutcome) {
  await fireEvent.press(view.getByTestId('pronunciation-record'));
  await waitFor(() => expect(recognizer.startRecognition).toHaveBeenCalled());
  await act(async () => {
    mockSession.callbacks.onStart?.();
    mockSession.callbacks.onLevel?.(0.6);
    mockSession.callbacks.onPartial?.('पानी');
  });
  expect(view.getByTestId('pronunciation-partial').props.children).toBe('“पानी”');
  await fireEvent.press(view.getByTestId('pronunciation-record'));
  expect(mockSession.stop).toHaveBeenCalledTimes(1);
  await act(async () => {
    mockSession.finish(result);
  });
}

describe('pronunciation practice', () => {
  let announce: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    asyncStorage.__store.clear();
    resetPronunciationProgressStoreForTests();
    resetPronunciationRecognizerStateForTests();
    mockRecognizer.available = true;
    mockRecognizer.hasModule = true;
    mockRecognizer.permission = 'granted';
    mockVoiceState.liveCall = false;
    mockParams = {};
    announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  });

  it.each([
    { mode: 'lesson', options: { saveProgress: false }, buzzes: 0 },
    { mode: 'standalone', options: undefined, buzzes: 1 },
  ])('uses the correct success vibration count for a scored $mode attempt', async ({ options, buzzes }) => {
    const { result } = await renderHook(() => usePronunciationAttempt(water, undefined, options));
    recognizer.startRecognition.mockReturnValueOnce({
      abort: mockSession.abort,
      stop: mockSession.stop,
      done: Promise.resolve(outcome({ transcript: water.hi })),
    });

    await act(async () => { await result.current.start(); });

    expect(result.current.attempt).toMatchObject({ mode: 'auto', score: 100 });
    expect(hapticSuccess).toHaveBeenCalledTimes(buzzes);
  });

  it('scores a recognized attempt, shows the transcript and each word, and saves progress', async () => {
    const { view } = await renderPractice(wife);
    expect(view.getByTestId('pronunciation-progress-line').props.children).toBe('Not practiced yet');

    await recordAndFinish(view, outcome({ transcript: 'मेरी पत्नी गर पर है', confidence: 0.91 }));

    // 4 good + 1 close of 5 words.
    expect(view.getByTestId('pronunciation-score').props.children).toBe('90');
    expect(view.getByText('Auto-score')).toBeTruthy();
    expect(view.getByTestId('pronunciation-transcript').props.children.join('')).toBe('“मेरी पत्नी गर पर है”');
    expect(view.getByText(/Recognizer confidence: 91%/u)).toBeTruthy();
    expect(view.getByText('4 good × 1 + 1 close × ½ + 0 missed × 0 = 4.5 of 5 words → 90 / 100.')).toBeTruthy();
    expect(view.getByTestId('pronunciation-word-2')).toHaveTextContent(/~ 75% close/u);
    // The close word gets a sound hint for the part that was off.
    expect(view.getByText('Work on this word')).toBeTruthy();
    expect(view.getByText(/gh is a breathy/u)).toBeTruthy();
    expect(announce).toHaveBeenCalledWith('Auto-score 90 out of 100.');

    // The recognizer was the only microphone owner, and the audio session was handed back.
    expect(speech.stopSpeaking).toHaveBeenCalled();
    expect(voice.endRealtimeVoiceSession).toHaveBeenCalledTimes(1);
    expect(voice.setVoiceAudioMode).toHaveBeenCalledWith('recording');
    expect(voice.resetVoiceAudioMode).toHaveBeenCalledTimes(1);

    expect(getPronunciationProgress().h2).toMatchObject({ best: 90, kind: 'auto', attempts: 1, lastScore: 90 });
    await waitFor(() => expect(asyncStorage.__store.has(PRONUNCIATION_PROGRESS_KEY)).toBe(true));
  });

  it('lists extra words without penalizing them and keeps polishing after a perfect score', async () => {
    const { onNext, view } = await renderPractice();
    await recordAndFinish(view, outcome({ transcript: 'अच्छा पानी मिलेगा' }));

    expect(view.getByTestId('pronunciation-score').props.children).toBe('100');
    expect(view.getByText(/Extra words not in the phrase \(not penalized\): अच्छा\./u)).toBeTruthy();
    expect(view.getByText('Keep polishing')).toBeTruthy();
    await fireEvent.press(view.getByTestId('pronunciation-next'));
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('never shows an automatic score without a transcript: it offers the self-check instead', async () => {
    const { view } = await renderPractice();
    await recordAndFinish(view, outcome({ error: 'no-speech' }));

    expect(view.getByTestId('pronunciation-score').props.children).toBe('–');
    expect(view.getByText('Self-score')).toBeTruthy();
    expect(view.getByText('No transcript, so no automatic score')).toBeTruthy();
    expect(view.getByText(/The recognizer did not detect any speech\. Nothing was scored\./u)).toBeTruthy();
    expect(view.queryByTestId('pronunciation-transcript')).toBeNull();
    expect(getPronunciationProgress().f5).toBeUndefined();

    await fireEvent.press(view.getByTestId('pronunciation-mark-0-good'));
    expect(view.getByText('1 of 2 words marked. Mark every word to get your self-score.')).toBeTruthy();
    expect(getPronunciationProgress().f5).toBeUndefined();
    await fireEvent.press(view.getByTestId('pronunciation-mark-1-close'));
    expect(view.getByTestId('pronunciation-score').props.children).toBe('75');
    expect(view.getByText(/→ 75 \/ 100, from your own marks\./u)).toBeTruthy();
    expect(getPronunciationProgress().f5).toMatchObject({ best: 75, kind: 'self', attempts: 1 });

    // Re-marking the same attempt changes its score but does not count a second attempt.
    await fireEvent.press(view.getByTestId('pronunciation-mark-1-missed'));
    expect(view.getByTestId('pronunciation-score').props.children).toBe('50');
    expect(getPronunciationProgress().f5).toMatchObject({ best: 50, kind: 'self', attempts: 1 });
    expect(announce).toHaveBeenCalledWith('Self-score 50 out of 100.');
  });

  it('lets the learner set an automatic score aside and score it themselves', async () => {
    const { view } = await renderPractice();
    await recordAndFinish(view, outcome({ transcript: 'पानी मिलेगा' }));
    expect(getPronunciationProgress().f5).toMatchObject({ best: 100, kind: 'auto', attempts: 1 });

    await fireEvent.press(view.getByTestId('pronunciation-switch-self'));
    expect(view.getByText('You chose to self-score this attempt')).toBeTruthy();
    expect(view.getByText(/The recognizer heard “पानी मिलेगा” \(auto-score 100\)/u)).toBeTruthy();
    expect(view.getByTestId('pronunciation-score').props.children).toBe('–');
    // The set-aside score no longer counts as the best, but the attempt still happened.
    expect(getPronunciationProgress().f5).toMatchObject({ best: null, kind: null, attempts: 1 });

    await fireEvent.press(view.getByTestId('pronunciation-mark-0-missed'));
    await fireEvent.press(view.getByTestId('pronunciation-mark-1-missed'));
    expect(getPronunciationProgress().f5).toMatchObject({ best: 0, kind: 'self', attempts: 1 });
  });

  it('goes straight to a clearly labeled self-check when the device has no recognizer', async () => {
    mockRecognizer.available = false;
    const { view } = await renderPractice();
    expect(view.getByText(/Hindi speech recognition is not available on this device/u)).toBeTruthy();

    await fireEvent.press(view.getByTestId('pronunciation-record'));
    expect(recognizer.startRecognition).not.toHaveBeenCalled();
    expect(recognizer.requestRecognitionPermission).not.toHaveBeenCalled();
    expect(view.getByText('No automatic score on this device')).toBeTruthy();
    expect(view.getByTestId('pronunciation-score').props.children).toBe('–');
  });

  it('explains a refused permission and still offers the self-check', async () => {
    mockRecognizer.permission = 'blocked';
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    const { view } = await renderPractice();

    await fireEvent.press(view.getByTestId('pronunciation-record'));
    await waitFor(() => expect(view.getByTestId('pronunciation-permission-notice')).toBeTruthy());
    expect(recognizer.startRecognition).not.toHaveBeenCalled();
    expect(voice.setVoiceAudioMode).not.toHaveBeenCalled();
    expect(view.getByText(/Turn them on in Settings/u)).toBeTruthy();
    await fireEvent.press(view.getByLabelText('Open Settings to allow microphone and speech recognition'));
    expect(openSettings).toHaveBeenCalledTimes(1);

    await fireEvent.press(view.getByTestId('pronunciation-self-check'));
    expect(view.getByText('Self-check without a recording')).toBeTruthy();
    expect(view.queryByTestId('pronunciation-permission-notice')).toBeNull();
  });

  it('asks again after a soft denial', async () => {
    mockRecognizer.permission = 'denied';
    const { view } = await renderPractice();
    await fireEvent.press(view.getByTestId('pronunciation-record'));
    await waitFor(() => expect(view.getByText(/Tap Record to be asked again/u)).toBeTruthy());
    expect(view.queryByLabelText('Open Settings to allow microphone and speech recognition')).toBeNull();
  });

  it('stops retrying a recognizer that keeps refusing to start', async () => {
    const { view } = await renderPractice();
    await recordAndFinish(view, outcome({ error: 'service-not-allowed', durationMs: 0, levels: [] }));
    expect(view.getByText(/Speech recognition is turned off on this device\./u)).toBeTruthy();
    mockSession.stop.mockClear();
    await recordAndFinish(view, outcome({ error: 'service-not-allowed', durationMs: 0, levels: [] }));

    recognizer.startRecognition.mockClear();
    await fireEvent.press(view.getByTestId('pronunciation-record'));
    expect(recognizer.startRecognition).not.toHaveBeenCalled();
    expect(view.getByText('No automatic score for this attempt')).toBeTruthy();
  });

  it('falls back to the self-check when the audio session cannot be prepared', async () => {
    voice.setVoiceAudioMode.mockRejectedValueOnce(new Error('session busy'));
    const { view } = await renderPractice();
    await fireEvent.press(view.getByTestId('pronunciation-record'));
    await waitFor(() => expect(view.getByText(/Speech recognition could not be started\./u)).toBeTruthy());
    expect(recognizer.startRecognition).not.toHaveBeenCalled();
    expect(voice.resetVoiceAudioMode).toHaveBeenCalled();
  });

  it('discards an attempt when the app goes to the background or the screen closes', async () => {
    const listeners: ((state: AppStateStatus) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      listeners.push(listener as (state: AppStateStatus) => void);
      return { remove: jest.fn() } as never;
    });
    const { view } = await renderPractice();
    await fireEvent.press(view.getByTestId('pronunciation-record'));
    await waitFor(() => expect(recognizer.startRecognition).toHaveBeenCalled());
    await act(async () => {
      mockSession.callbacks.onStart?.();
    });
    await act(async () => {
      listeners.forEach((listener) => listener('inactive'));
    });
    expect(mockSession.abort).not.toHaveBeenCalled();
    await act(async () => {
      listeners.forEach((listener) => listener('background'));
    });
    expect(mockSession.abort).toHaveBeenCalledTimes(1);
    expect(voice.resetVoiceAudioMode).toHaveBeenCalled();
    // A late result from the cancelled attempt is ignored.
    await act(async () => {
      mockSession.finish(outcome({ transcript: 'पानी मिलेगा' }));
    });
    expect(view.queryByTestId('pronunciation-feedback')).toBeNull();
    expect(getPronunciationProgress().f5).toBeUndefined();

    await fireEvent.press(view.getByTestId('pronunciation-record'));
    await waitFor(() => expect(recognizer.startRecognition).toHaveBeenCalledTimes(2));
    await view.unmount();
    expect(mockSession.abort).toHaveBeenCalledTimes(2);
  });

  it('cancels a start that is still waiting for permission when the app goes to the background', async () => {
    const listeners: ((state: AppStateStatus) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      listeners.push(listener as (state: AppStateStatus) => void);
      return { remove: jest.fn() } as never;
    });
    let answer: (permission: 'granted') => void = () => {};
    recognizer.requestRecognitionPermission.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    const { view } = await renderPractice();

    await fireEvent.press(view.getByTestId('pronunciation-record'));
    await waitFor(() => expect(recognizer.requestRecognitionPermission).toHaveBeenCalledTimes(1));
    await act(async () => {
      listeners.forEach((listener) => listener('background'));
    });
    await act(async () => {
      answer('granted');
    });

    // The pending start must not go on to take the microphone while the app is in the background.
    expect(view.getByText('Microphone allowed. Tap Record again to start.')).toBeTruthy();
    expect(voice.endRealtimeVoiceSession).not.toHaveBeenCalled();
    expect(voice.setVoiceAudioMode).not.toHaveBeenCalled();
    expect(recognizer.startRecognition).not.toHaveBeenCalled();
    expect(view.getByLabelText('Record')).toBeTruthy();
    expect(view.queryByTestId('pronunciation-feedback')).toBeNull();
  });

  it('still explains a denial if the Android permission sheet briefly backgrounds the activity', async () => {
    const listeners: ((state: AppStateStatus) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      listeners.push(listener as (state: AppStateStatus) => void);
      return { remove: jest.fn() } as never;
    });
    let answer: (permission: 'denied') => void = () => {};
    recognizer.requestRecognitionPermission.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    const { view } = await renderPractice();
    await fireEvent.press(view.getByTestId('pronunciation-record'));
    await waitFor(() => expect(recognizer.requestRecognitionPermission).toHaveBeenCalledTimes(1));
    await act(async () => {
      listeners.forEach((listener) => listener('background'));
      listeners.forEach((listener) => listener('active'));
      answer('denied');
    });
    expect(view.getByTestId('pronunciation-permission-notice')).toBeTruthy();
    expect(view.getByTestId('pronunciation-record').props.accessibilityState.busy).toBe(false);
    expect(recognizer.startRecognition).not.toHaveBeenCalled();
  });

  it('does not open the microphone if the app is already in the background when permission returns', async () => {
    const original = AppState.currentState;
    const { view } = await renderPractice();
    recognizer.requestRecognitionPermission.mockImplementationOnce(async () => {
      AppState.currentState = 'background';
      return 'granted';
    });
    try {
      await fireEvent.press(view.getByTestId('pronunciation-record'));
      await waitFor(() => expect(view.getByLabelText('Record')).toBeTruthy());
      expect(voice.setVoiceAudioMode).not.toHaveBeenCalled();
      expect(recognizer.startRecognition).not.toHaveBeenCalled();
    } finally {
      AppState.currentState = original;
    }
  });

  it('plays inside a minimized live call’s audio session instead of replacing it', async () => {
    const { view } = await renderPractice();
    await fireEvent.press(view.getByTestId('pronunciation-listen'));
    await waitFor(() => expect(player.playBundledAudio).toHaveBeenCalledTimes(1));
    expect(player.playBundledAudio.mock.calls[0]?.[3]).toBe('playback');

    mockVoiceState.liveCall = true;
    await fireEvent.press(view.getByTestId('pronunciation-listen-slow'));
    await waitFor(() => expect(player.playBundledAudio).toHaveBeenCalledTimes(2));
    expect(player.playBundledAudio.mock.calls[1]?.[3]).toBe('realtimePlayback');
  });

  it('plays the bundled native clip at normal and slow speed', async () => {
    const { view } = await renderPractice();
    await fireEvent.press(view.getByTestId('pronunciation-listen'));
    await waitFor(() => expect(player.playBundledAudio).toHaveBeenCalledTimes(1));
    expect(player.playBundledAudio.mock.calls[0]?.[2]).toBe(1);
    await fireEvent.press(view.getByTestId('pronunciation-listen-slow'));
    await waitFor(() => expect(player.playBundledAudio).toHaveBeenCalledTimes(2));
    expect(player.playBundledAudio.mock.calls[1]?.[2]).toBe(0.75);

    player.playBundledAudio.mockRejectedValueOnce(new Error('Offline lesson audio failed: decode'));
    await fireEvent.press(view.getByTestId('pronunciation-listen'));
    await waitFor(() => expect(view.getByText('Offline lesson audio failed: decode')).toBeTruthy());
  });

  it('stops the native clip when recording starts', async () => {
    let clipSignal: AbortSignal | undefined;
    player.playBundledAudio.mockImplementationOnce((_source: number, signal: AbortSignal) => {
      clipSignal = signal;
      return new Promise<boolean>((resolve) => signal.addEventListener('abort', () => resolve(true)));
    });
    const { view } = await renderPractice();
    await fireEvent.press(view.getByTestId('pronunciation-listen'));
    await waitFor(() => expect(clipSignal).toBeDefined());
    await fireEvent.press(view.getByTestId('pronunciation-record'));
    await waitFor(() => expect(clipSignal?.aborted).toBe(true));
  });
});

describe('pronunciation list and route', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    asyncStorage.__store.clear();
    resetPronunciationProgressStoreForTests();
    mockParams = {};
  });

  it('groups all 30 phrases by category with mastery and filters by chip', async () => {
    const onSelect = jest.fn();
    const view = await render(
      <PronunciationList
        onSelect={onSelect}
        progress={{
          g1: { best: 92, kind: 'auto', attempts: 3, last: 1, lastScore: 80 },
          g2: { best: 60, kind: 'self', attempts: 1, last: 1, lastScore: 60 },
        }}
        saveFailed
      />,
    );
    for (const phrase of pronunciationPhrases) expect(view.getByTestId(`pronunciation-row-${phrase.id}`)).toBeTruthy();
    expect(view.getByText('2/30')).toBeTruthy();
    expect(view.getByText('76%')).toBeTruthy();
    expect(view.getByLabelText('Best score 92 percent')).toBeTruthy();
    expect(view.getByLabelText('Best self-score 60 percent')).toBeTruthy();
    expect(view.getAllByLabelText('Not practiced yet')).toHaveLength(28);
    expect(view.getByText(/could not save your latest score/u)).toBeTruthy();

    await fireEvent.press(view.getByLabelText('Category: Date Night'));
    expect(view.queryByTestId('pronunciation-row-g1')).toBeNull();
    expect(view.getByTestId('pronunciation-row-d5')).toBeTruthy();
    await fireEvent.press(view.getByTestId('pronunciation-row-d5'));
    expect(onSelect).toHaveBeenCalledWith(getPronunciationPhrase('d5'));
  });

  it('shows the list, then opens a phrase', async () => {
    const view = await render(<PronunciationScreen />);
    expect(view.getByTestId('pronunciation-list')).toBeTruthy();
    expect(view.getByText('0/30')).toBeTruthy();
    await fireEvent.press(view.getByTestId('pronunciation-row-s3'));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/pronunciation', params: { phrase: 's3' } });
  });

  it('practices the phrase named in the route and moves to the next one', async () => {
    mockParams = { phrase: ['d5'] };
    const view = await render(<PronunciationScreen />);
    expect(view.getByTestId('pronunciation-practice')).toBeTruthy();
    expect(view.getByText('Date Night')).toBeTruthy();
    mockRecognizer.available = false;
    await fireEvent.press(view.getByTestId('pronunciation-record'));
    await fireEvent.press(view.getByTestId('pronunciation-next'));
    // The last phrase wraps around to the first.
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/pronunciation', params: { phrase: 'g1' } });
  });

  it('falls back to the list for an unknown phrase id', async () => {
    mockParams = { phrase: 'zz' };
    const view = await render(<PronunciationScreen />);
    expect(view.getByTestId('pronunciation-list')).toBeTruthy();
  });
});

describe('waveform', () => {
  it('reduces any number of samples to at most 40 peaks', () => {
    expect(waveformPeaks([])).toEqual([]);
    expect(waveformPeaks([0.1, 0.9])).toEqual([0.1, 0.9]);
    const peaks = waveformPeaks(Array.from({ length: 400 }, (_, index) => (index % 10 === 9 ? 1 : 0.1)));
    expect(peaks).toHaveLength(40);
    expect(peaks.every((peak) => peak === 1)).toBe(true);
    expect(waveformPeaks([0.2, 0.8, 0.4, 0.6], 2)).toEqual([0.8, 0.6]);
  });

  it('draws live and still bars', async () => {
    const live = await render(<Waveform label="Live microphone level" levels={[0.5, 2, -1]} live />);
    expect(live.getByLabelText('Live microphone level')).toBeTruthy();
    expect(live.getByTestId('pronunciation-waveform').props.children.flat()).toHaveLength(40);
    const still = await render(<Waveform label="No recording yet" levels={[]} />);
    expect(still.getByLabelText('No recording yet')).toBeTruthy();
  });
});
