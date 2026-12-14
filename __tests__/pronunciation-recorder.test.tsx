import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { AppState } from 'react-native';

jest.mock('expo-audio', () => {
  const recorder = {
    isRecording: false,
    prepareToRecordAsync: jest.fn(async () => undefined),
    record: jest.fn(() => {
      recorder.isRecording = true;
    }),
    stop: jest.fn(async () => {
      recorder.isRecording = false;
    }),
    uri: 'file:///cache/pronunciation.m4a',
  };

  return {
    RecordingPresets: { HIGH_QUALITY: {} },
    requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
    setAudioModeAsync: jest.fn(async () => undefined),
    useAudioRecorder: jest.fn(() => recorder),
    useAudioRecorderState: jest.fn(() => ({
      durationMillis: 0,
      isRecording: recorder.isRecording,
    })),
    __mockRecorder: recorder,
  };
});

jest.mock('expo-file-system', () => ({
  __deleteMock: jest.fn(),
  File: jest.fn().mockImplementation((uri: string) => {
    const fileSystem = jest.requireMock('expo-file-system') as { __deleteMock: jest.Mock };
    return {
      base64: jest.fn(async () => 'YXVkaW8='),
      delete: fileSystem.__deleteMock,
      exists: true,
      // Android 15 reports this even for the recorder's .m4a files.
      type: 'audio/mpeg',
      uri,
    };
  }),
}));

jest.mock('lucide-react-native', () => ({
  Flag: () => null,
  Mic: () => null,
  Sparkles: () => null,
  Square: () => null,
}));

jest.mock('@/components/ai-consent-gate', () => ({
  AiConsentGate: ({ children }: PropsWithChildren) => children,
}));

jest.mock('@/lib/speech', () => ({
  speakText: jest.fn(),
  stopSpeaking: jest.fn(async () => undefined),
}));

jest.mock('@/services/bolo-api', () => ({
  checkPronunciation: jest.fn(),
  reportGeneratedMessage: jest.fn(),
}));

jest.mock('@/state/app-state', () => ({
  useAppState: () => ({ clientId: 'client-12345678' }),
}));

import { PronunciationRecorder } from '../src/components/pronunciation-recorder';
import { speakText } from '../src/lib/speech';
import { checkPronunciation } from '../src/services/bolo-api';

const speakTextMock = speakText as jest.MockedFunction<typeof speakText>;
const checkPronunciationMock = checkPronunciation as jest.MockedFunction<typeof checkPronunciation>;
const expoAudio = jest.requireMock('expo-audio') as {
  __mockRecorder: { isRecording: boolean };
};

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

async function recordAndSubmit(view: Awaited<ReturnType<typeof render>>) {
  await fireEvent.press(view.getByLabelText('Record pronunciation'));
  await waitFor(() => expect(view.getByLabelText('Stop recording')).toBeTruthy());
  await fireEvent.press(view.getByLabelText('Stop recording'));
}

describe('PronunciationRecorder (#39 AbortController lifetime)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    expoAudio.__mockRecorder.isRecording = false;
    jest.spyOn(AppState, 'addEventListener').mockImplementation(() => ({ remove: jest.fn() }));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('aborts in-flight feedback speech on unmount while keeping the recorder interactive during playback', async () => {
    const speech = deferred<boolean>();
    let speechSignal: AbortSignal | undefined;
    checkPronunciationMock.mockResolvedValueOnce({
      outcome: 'speech',
      transcript: 'Namaste',
      feedback: 'Clear vowel length.',
    });
    speakTextMock.mockImplementationOnce((_text, signal) => {
      speechSignal = signal;
      return speech.promise;
    });

    const view = await render(
      <PronunciationRecorder
        lessonTitle="Greeting"
        target={{ hi: 'नमस्ते', latin: 'Namaste', en: 'Hello' }}
      />,
    );

    await recordAndSubmit(view);
    expect(checkPronunciationMock).toHaveBeenCalledWith(
      expect.objectContaining({ audioBase64: 'YXVkaW8=', mimeType: 'audio/mp4' }),
      expect.any(AbortSignal),
    );
    await waitFor(() => expect(view.getByText('Clear vowel length.')).toBeTruthy());

    // Feedback card is shown and recorder is immediately ready again while speech is still running.
    expect(view.getByLabelText('Record pronunciation').props.accessibilityState.disabled).toBe(false);
    expect(speakTextMock).toHaveBeenCalledWith('Clear vowel length.', expect.any(AbortSignal));
    expect(speechSignal?.aborted).toBe(false);

    // Unmounting cancels the still-in-flight feedback speech via its AbortController.
    await view.unmount();
    expect(speechSignal?.aborted).toBe(true);

    // Settling the aborted speech promise afterward does not throw or leak.
    await act(async () => {
      speech.resolve(false);
      await Promise.resolve();
    });
  });

  it('aborts prior feedback speech when a second pronunciation check starts and cleans up when settled', async () => {
    const firstSpeech = deferred<boolean>();
    const secondSpeech = deferred<boolean>();
    const signals: (AbortSignal | undefined)[] = [];

    checkPronunciationMock
      .mockResolvedValueOnce({ outcome: 'speech', transcript: 'Namaste', feedback: 'First tip.' })
      .mockResolvedValueOnce({ outcome: 'speech', transcript: 'Namaste', feedback: 'Second tip.' });

    speakTextMock
      .mockImplementationOnce((_text, signal) => {
        signals.push(signal);
        return firstSpeech.promise;
      })
      .mockImplementationOnce((_text, signal) => {
        signals.push(signal);
        return secondSpeech.promise;
      });

    const view = await render(
      <PronunciationRecorder
        lessonTitle="Greeting"
        target={{ hi: 'नमस्ते', latin: 'Namaste', en: 'Hello' }}
      />,
    );

    await recordAndSubmit(view);
    await waitFor(() => expect(view.getByText('First tip.')).toBeTruthy());
    expect(signals[0]?.aborted).toBe(false);

    // Start a second recording while the first speech playback has not settled yet.
    await recordAndSubmit(view);
    await waitFor(() => expect(view.getByText('Second tip.')).toBeTruthy());
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);

    // Resolving the first (superseded) speech must not clear the second speech's AbortController.
    await act(async () => {
      firstSpeech.resolve(false);
      await Promise.resolve();
    });
    expect(signals[1]?.aborted).toBe(false);

    // Unmounting must still abort the active second speech.
    await view.unmount();
    expect(signals[1]?.aborted).toBe(true);

    await act(async () => {
      secondSpeech.resolve(false);
      await Promise.resolve();
    });
  });
});
