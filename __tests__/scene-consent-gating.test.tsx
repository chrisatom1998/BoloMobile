import { fireEvent, render } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';

const mockAppState = {
  aiConsent: false,
  checkpointScene: jest.fn(),
  clientId: 'client-12345678',
  learnerProfile: { scriptPreference: 'both' },
  markSceneComplete: jest.fn(),
  phrases: [] as { en: string; hi: string; latin: string }[],
  sceneProgress: {} as Record<string, unknown>,
  togglePhrase: jest.fn(),
};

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
  const { createElement } = jest.requireActual('react') as typeof import('react');
  const { Text } = jest.requireActual('react-native') as typeof import('react-native');
  return {
    PronunciationRecorder: () => createElement(Text, { testID: 'pronunciation-recorder' }, 'Pronunciation practice'),
  };
});

jest.mock('@/hooks/use-foreground-timer', () => ({
  useForegroundTimer: () => ({ elapsedSeconds: () => 42, reset: jest.fn() , touch: jest.fn() }),
}));

jest.mock('@/lib/speech', () => ({
  hasOfflineSpeech: jest.fn(() => true),
  speakText: jest.fn(async () => undefined),
  stopSpeaking: jest.fn(async () => undefined),
}));

jest.mock('@/state/app-state', () => ({
  useAppState: () => mockAppState,
}));

import SceneScreen from '../src/app/scene/[id]';

/** Opens the lesson and taps through its "Before you start" page, when it has one. */
async function openLesson() {
  const view = await render(<SceneScreen />);
  const start = view.queryByTestId('lesson-intro-start');
  if (start) await fireEvent.press(start);
  return view;
}

describe('scene pronunciation consent gating', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAppState.aiConsent = false;
    mockAppState.phrases = [];
  });

  it('mounts pronunciation practice only after connected AI processing is agreed to, the turn is answered, and Speak is opened', async () => {
    const view = await openLesson();
    await fireEvent.press(view.getByLabelText(/^एक चाय दीजिए/u));

    expect(view.queryByTestId('scene-speak')).toBeNull();
    expect(view.queryByTestId('pronunciation-recorder')).toBeNull();

    mockAppState.aiConsent = true;
    await view.rerender(<SceneScreen />);

    expect(view.getByTestId('scene-speak')).toBeTruthy();
    expect(view.queryByTestId('pronunciation-recorder')).toBeNull();

    await fireEvent.press(view.getByTestId('scene-speak'));
    expect(view.getByTestId('pronunciation-recorder')).toBeTruthy();
  });
});
