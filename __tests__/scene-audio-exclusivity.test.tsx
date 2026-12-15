import { fireEvent, render, waitFor } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: 'chai' }),
  useRouter: () => ({ replace: jest.fn() }),
}));

jest.mock('lucide-react-native', () => ({
  Bookmark: () => null,
  Check: () => null,
  ChevronRight: () => null,
  Heart: () => null,
  HelpCircle: () => null,
  Mic: () => null,
  RotateCcw: () => null,
  Sparkles: () => null,
  Star: () => null,
  Volume1: () => null,
  Volume2: () => null,
  ChevronDown: () => null,
  ChevronUp: () => null,
  X: () => null,
  Eye: () => null,
  EyeOff: () => null,
  Flame: () => null,
  Headphones: () => null,
  Keyboard: () => null,
  Languages: () => null,
  MessageCircle: () => null,
  SkipForward: () => null,
  Square: () => null,
}));

// The lesson's speaking turn runs without a speech recognizer here, so the learner confirms it themselves.
jest.mock('@/hooks/use-pronunciation-attempt', () => ({
  usePronunciationAttempt: () => ({
    attempt: null, hasRecognizerModule: false, liveLevels: [], markWord: jest.fn(), microphoneBlock: null, partial: '',
    phase: 'idle', recognizerReady: false, reset: jest.fn(), start: jest.fn(), startSelfCheck: jest.fn(), stop: jest.fn(), switchToSelf: jest.fn(),
  }),
}));

jest.mock('@/components/ai-consent-gate', () => ({
  AiConsentGate: ({ children }: PropsWithChildren) => children,
}));

jest.mock('@/components/pronunciation-recorder', () => {
  const React = require('react') as typeof import('react');
  const { Pressable, Text, View } = require('react-native') as typeof import('react-native');
  return {
    PronunciationRecorder: ({ onActivityChange }: { onActivityChange?: (active: boolean) => void }) => React.createElement(
      View,
      null,
      React.createElement(Pressable, { accessibilityLabel: 'Start pronunciation activity', onPress: () => onActivityChange?.(true) }, React.createElement(Text, null, 'Start pronunciation activity')),
      React.createElement(Pressable, { accessibilityLabel: 'Finish pronunciation activity', onPress: () => onActivityChange?.(false) }, React.createElement(Text, null, 'Finish pronunciation activity')),
    ),
  };
});

jest.mock('@/hooks/use-foreground-timer', () => ({
  useForegroundTimer: () => ({ elapsedSeconds: () => 0, reset: jest.fn() , touch: jest.fn() }),
}));

jest.mock('@/lib/speech', () => ({
  hasOfflineSpeech: jest.fn(() => true),
  speakText: jest.fn(async () => undefined),
  stopSpeaking: jest.fn(async () => undefined),
}));

jest.mock('@/state/app-state', () => ({
  useAppState: () => ({
    aiConsent: true,
    markSceneComplete: jest.fn(),
    phrases: [],
    togglePhrase: jest.fn(),
  }),
}));

import SceneScreen from '../src/app/scene/[id]';
import { speakText } from '../src/lib/speech';

const speakTextMock = speakText as jest.MockedFunction<typeof speakText>;

/** Opens the lesson and taps through its "Before you start" page, when it has one. */
async function openLesson() {
  const view = await render(<SceneScreen />);
  const start = view.queryByTestId('lesson-intro-start');
  if (start) await fireEvent.press(start);
  return view;
}

describe('scene audio exclusivity', () => {
  beforeEach(() => jest.clearAllMocks());

  it('offers pronunciation practice on demand after an answer and blocks scene playback while it runs', async () => {
    const view = await openLesson();

    await waitFor(() => expect(speakTextMock).toHaveBeenCalledTimes(1));
    expect(speakTextMock).toHaveBeenCalledWith('नमस्ते! क्या लेंगे?\nHello! What will you have?');
    expect(view.queryByTestId('scene-speak')).toBeNull();
    expect(view.queryByLabelText('Start pronunciation activity')).toBeNull();
    await fireEvent.press(view.getByLabelText(/^एक चाय दीजिए/u));
    speakTextMock.mockClear();

    await fireEvent.press(view.getByTestId('scene-speak'));
    const listen = view.getByLabelText('Hear Asha');
    await fireEvent.press(view.getByLabelText('Start pronunciation activity'));
    await waitFor(() => expect(listen.props.accessibilityState).toEqual({ disabled: true }));

    await fireEvent.press(listen);
    expect(speakTextMock).not.toHaveBeenCalled();

    await fireEvent.press(view.getByLabelText('Finish pronunciation activity'));
    await waitFor(() => expect(listen.props.accessibilityState).toEqual({ disabled: false }));
    await fireEvent.press(listen);
    expect(speakTextMock).toHaveBeenCalledWith('नमस्ते! क्या लेंगे?\nHello! What will you have?');
    expect(speakTextMock).toHaveBeenCalledTimes(1);
  });
});
