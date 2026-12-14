import { fireEvent, render, waitFor } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';

const mockRouterPush = jest.fn();

jest.mock('expo-router', () => {
  const React = require('react') as typeof import('react');
  return {
    useFocusEffect: (effect: () => void | (() => void)) => React.useEffect(effect, [effect]),
    useRouter: () => ({ push: mockRouterPush }),
  };
});

const mockRemovePhrase = jest.fn();
const mockUpdateLearnerProfile = jest.fn();
const mockPhrase = { en: 'Hello', hi: 'नमस्ते', latin: 'namaste' };
// A phrase with no review record is due immediately; schedule this one for
// tomorrow so the header's "everything reviewed" branch stays reachable.
const reviewedTomorrow = () => {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const key = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
  return { [mockPhrase.hi]: { mastery: 0, intervalDays: 1, dueAt: key, lastReviewedAt: null, correctReviews: 1, totalReviews: 1 } };
};
const mockAppState = {
  aiConsent: true,
  learnerProfile: { scriptPreference: 'both' as 'both' | 'devanagari' | 'latin', phrasePlaybackRate: 1 },
  updateLearnerProfile: mockUpdateLearnerProfile,
  phraseReviews: {} as ReturnType<typeof reviewedTomorrow>,
  phrases: [] as (typeof mockPhrase)[],
  removePhrase: mockRemovePhrase,
  sceneProgress: {} as Record<string, { completions: number; lastBeatIndex: number; lastPracticedAt: string | null }>,
};

jest.mock('lucide-react-native', () => ({
  BookOpen: () => null,
  ChevronRight: () => null,
  Leaf: () => null,
  Mic: () => null,
  Search: () => null,
  Trash2: () => null,
  Volume2: () => null,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

jest.mock('@/components/ai-consent-gate', () => ({
  AiConsentGate: ({ children }: PropsWithChildren) => children,
}));

jest.mock('@/lib/app-alert', () => ({
  showAppAlert: jest.fn(),
}));

jest.mock('@/lib/speech', () => ({
  hasOfflineSpeech: jest.fn(() => false),
  speakText: jest.fn(async () => undefined),
  stopSpeaking: jest.fn(async () => undefined),
}));

jest.mock('@/state/app-state', () => ({
  useAppState: () => mockAppState,
}));

import { learnerPhraseLatin } from '../src/lib/learner-phrase-display';
import PhrasesScreen from '../src/app/(tabs)/phrases';
import { showAppAlert } from '../src/lib/app-alert';
import { speakText, stopSpeaking } from '../src/lib/speech';

const showAppAlertMock = showAppAlert as jest.MockedFunction<typeof showAppAlert>;
const speakTextMock = speakText as jest.MockedFunction<typeof speakText>;
const stopSpeakingMock = stopSpeaking as jest.MockedFunction<typeof stopSpeaking>;

function expectDefined<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Expected the value to be defined.');
  return value;
}

describe('PhrasesScreen primary journey', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAppState.aiConsent = true;
    mockAppState.learnerProfile.scriptPreference = 'both';
    mockAppState.learnerProfile.phrasePlaybackRate = 1;
    mockAppState.phraseReviews = reviewedTomorrow();
    mockAppState.phrases = [];
    mockAppState.sceneProgress = {};
    speakTextMock.mockResolvedValue(true);
  });

  it('replaces empty review tools with one next-lesson action', async () => {
    const view = await render(<PhrasesScreen />);

    expect(view.getByText('Practice a lesson, then save any useful phrase you want to keep.')).toBeTruthy();
    expect(view.queryByLabelText('Search saved phrases')).toBeNull();
    expect(view.queryByLabelText('Phrase category')).toBeNull();
    expect(view.queryByText('Ready for review')).toBeNull();
    expect(view.queryByText('Saved for practice')).toBeNull();

    await fireEvent.press(view.getByLabelText('Start next lesson'));
    expect(mockRouterPush).toHaveBeenCalledWith({
      pathname: '/scene/[id]',
      params: { id: 'plan-essentials-01' },
    });
  });

  it('opens pronunciation practice from the Phrases header, with or without saved phrases', async () => {
    const view = await render(<PhrasesScreen />);

    await fireEvent.press(view.getByTestId('phrases-pronunciation-link'));
    expect(mockRouterPush).toHaveBeenCalledWith('/pronunciation');
  });

  it('continues the learner’s in-progress lesson from the empty state', async () => {
    mockAppState.sceneProgress = {
      'plan-essentials-03': {
        completions: 0,
        lastBeatIndex: 2,
        lastPracticedAt: '2026-07-28T18:00:00.000Z',
      },
    };
    const view = await render(<PhrasesScreen />);

    await fireEvent.press(view.getByLabelText('Continue lesson'));
    expect(mockRouterPush).toHaveBeenCalledWith({
      pathname: '/scene/[id]',
      params: { id: 'plan-essentials-03' },
    });
  });

  it('labels every due phrase, not just the first five', async () => {
    mockAppState.phrases = Array.from({ length: 8 }, (_, index) => ({ en: `English ${index}`, hi: `हिन्दी-${index}`, latin: `latin-${index}` }));
    mockAppState.phraseReviews = {};
    const view = await render(<PhrasesScreen />);

    expect(view.getByText('8 phrases due today')).toBeTruthy();
    expect(view.getAllByText(/Due now/u)).toHaveLength(8);
  });

  it('always renders the Romanized phrase and English meaning on each saved card', async () => {
    mockAppState.phrases = [mockPhrase];
    const view = await render(<PhrasesScreen />);

    expect(view.getByText('No phrases due today.')).toBeTruthy();
    expect(view.getByText('नमस्ते')).toBeTruthy();
    expect(view.getByText(learnerPhraseLatin(mockPhrase.hi, mockPhrase.latin))).toBeTruthy();
    expect(view.getByText('Hello')).toBeTruthy();
    await fireEvent.press(view.getByLabelText('Hear नमस्ते'));
    expect(speakTextMock).toHaveBeenCalledWith('नमस्ते', undefined, 1);

    await view.unmount();
    expect(stopSpeakingMock).toHaveBeenCalled();
  });

  it('sets one shared playback speed that Listen then uses', async () => {
    mockAppState.phrases = [mockPhrase];
    const view = await render(<PhrasesScreen />);

    // One header button cycles Normal -> Slower -> Slow -> Normal.
    await fireEvent.press(view.getByLabelText('Playback speed: Normal'));
    expect(mockUpdateLearnerProfile).toHaveBeenLastCalledWith({ phrasePlaybackRate: 0.5 });
    expect(speakTextMock).not.toHaveBeenCalled();
    // Speeds below half were unintelligible, so they are no longer offered.
    expect(view.queryByLabelText('Playback speed: 0.1×')).toBeNull();
  });

  it('reports the number of search matches in the saved-phrase library and resets it when cleared', async () => {
    mockAppState.phrases = [mockPhrase, { en: 'One tea, please.', hi: 'एक चाय दीजिए।', latin: 'Ek chai dijiye.' }];
    const view = await render(<PhrasesScreen />);

    expect(view.getByText('2 saved')).toBeTruthy();
    await fireEvent.changeText(view.getByLabelText('Search saved phrases'), 'chai');
    expect(view.getByText('1 of 2 saved')).toBeTruthy();
    expect(view.getByText('One tea, please.')).toBeTruthy();
    expect(view.queryByText('Hello')).toBeNull();

    await fireEvent.changeText(view.getByLabelText('Search saved phrases'), 'missing');
    expect(view.getByText('0 of 2 saved').props.accessibilityLiveRegion).toBe('polite');
    await fireEvent.press(view.getByRole('button', { name: 'Show all phrases' }));
    expect(view.getByText('2 saved')).toBeTruthy();
    expect(view.getByText('Hello')).toBeTruthy();
  });

  it('removes a phrase only after destructive confirmation', async () => {
    mockAppState.phrases = [mockPhrase];
    const view = await render(<PhrasesScreen />);

    await fireEvent.press(view.getByLabelText('Remove नमस्ते'));
    expect(showAppAlertMock).toHaveBeenCalledWith(
      'Remove saved phrase?',
      'नमस्ते',
      expect.arrayContaining([
        expect.objectContaining({ text: 'Cancel', style: 'cancel' }),
        expect.objectContaining({ text: 'Remove', style: 'destructive' }),
      ]),
    );
    expect(mockRemovePhrase).not.toHaveBeenCalled();

    const actions = expectDefined(showAppAlertMock.mock.calls[0])[2] as { onPress?: () => void; text: string }[];
    actions.find(({ text }) => text === 'Remove')?.onPress?.();
    expect(mockRemovePhrase).toHaveBeenCalledWith('नमस्ते');
  });

  it('renders playback failures as accessible alerts', async () => {
    mockAppState.phrases = [mockPhrase];
    speakTextMock.mockRejectedValueOnce(new Error('AI voice playback failed.'));
    const view = await render(<PhrasesScreen />);

    await fireEvent.press(view.getByLabelText('Hear नमस्ते'));
    await waitFor(() => expect(view.getByRole('alert').props.children).toBe('AI voice playback failed.'));
  });

  it('respects devanagari-only and latin-only script preferences on saved phrase cards', async () => {
    mockAppState.phrases = [
      mockPhrase,
      { en: 'Just Latin', hi: 'Chai please', latin: 'Chai please' },
    ];
    mockAppState.learnerProfile.scriptPreference = 'devanagari';
    const devanagariView = await render(<PhrasesScreen />);

    expect(devanagariView.getByText('नमस्ते')).toBeTruthy();
    expect(devanagariView.queryByText(learnerPhraseLatin(mockPhrase.hi, mockPhrase.latin))).toBeNull();
    expect(devanagariView.getByText('Hello')).toBeTruthy();
    // Pure-Latin saved phrases still render instead of turning blank.
    expect(devanagariView.getByText('Chai please')).toBeTruthy();
    await devanagariView.unmount();

    mockAppState.learnerProfile.scriptPreference = 'latin';
    const latinView = await render(<PhrasesScreen />);
    expect(latinView.queryByText('नमस्ते')).toBeNull();
    expect(latinView.getByText(learnerPhraseLatin(mockPhrase.hi, mockPhrase.latin))).toBeTruthy();
    expect(latinView.getByText('Hello')).toBeTruthy();
  });

  it('resets the active category filter to All when category count drops from 2 to 1', async () => {
    const foodPhrase = { hi: 'एक चाय दीजिए।', latin: 'Ek chai dijiye.', en: 'One tea, please.' };
    const travelPhrase = { hi: 'स्टेशन जाना है।', latin: 'Station jaana hai.', en: 'I want to go to the station.' };
    const uncategorizedPhrase = { hi: 'सब ठीक है।', latin: 'Sab theek hai.', en: 'Everything is fine.' };
    mockAppState.phrases = [foodPhrase, travelPhrase, uncategorizedPhrase];

    const view = await render(<PhrasesScreen />);
    // Chip bar appears when 2+ categories are present.
    await fireEvent.press(view.getByLabelText('Phrase category: Food'));
    expect(view.getByText('One tea, please.')).toBeTruthy();
    expect(view.queryByText('I want to go to the station.')).toBeNull();
    expect(view.queryByText('Everything is fine.')).toBeNull();

    // Unsaving the last Travel phrase drops categories from 2 -> 1 and hides the chip bar;
    // the filter must reset to All so uncategorized phrases are not stuck hidden.
    mockAppState.phrases = [foodPhrase, uncategorizedPhrase];
    await view.rerender(<PhrasesScreen />);
    expect(view.queryByLabelText('Phrase category: Food')).toBeNull();
    expect(view.getByText('One tea, please.')).toBeTruthy();
    expect(view.getByText('Everything is fine.')).toBeTruthy();
  });
});


it('uses the remembered playback speed for Listen and highlights it', async () => {
  mockAppState.aiConsent = true;
  mockAppState.phrases = [mockPhrase];
  mockAppState.learnerProfile.phrasePlaybackRate = 0.75;
  const view = await render(<PhrasesScreen />);
  expect(view.getByLabelText('Playback speed: Slow')).toBeTruthy();
  await fireEvent.press(view.getByLabelText(`Hear ${mockPhrase.hi}`));
  await waitFor(() => expect(speakTextMock).toHaveBeenLastCalledWith(mockPhrase.hi, undefined, 0.75));
  mockAppState.learnerProfile.phrasePlaybackRate = 1;
});


it('shows the saved audit spelling while sending canonical Hindi to speech', async () => {
  const phrase = { hi: 'कृपया पानी दीजिए।', latin: 'Kripayaa paanee dijiye.', en: 'Please give me water.' };
  mockAppState.aiConsent = true;
  mockAppState.learnerProfile.scriptPreference = 'both';
  mockAppState.phrases = [phrase];
  const view = await render(<PhrasesScreen />);
  expect(view.getByText(phrase.latin)).toBeTruthy();
  await fireEvent.press(view.getByLabelText(`Hear ${phrase.hi}`));
  expect(speakTextMock).toHaveBeenLastCalledWith(phrase.hi, undefined, 1);
});
