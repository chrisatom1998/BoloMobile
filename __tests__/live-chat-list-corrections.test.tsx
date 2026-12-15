import { fireEvent, render, within } from '@testing-library/react-native';
import * as mockReact from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { createLiveStyles } from '../src/app/(tabs)/live';
import { LiveChatList } from '../src/components/live/live-chat-list';
import { welcome } from '../src/components/live/live-helpers';
import type { LiveScreenViewProps } from '../src/components/live/live-screen-types';
import { defaultLearnerProfile } from '../src/lib/storage';
import type { ChatMessage } from '../src/state/app-state-types';
import { lightColors } from '../src/theme';

jest.mock('lucide-react-native', () => ({
  AlertCircle: () => null,
  BookmarkPlus: () => null,
  Ellipsis: () => null,
  Flag: () => null,
  Lock: () => null,
  MessageCircle: () => null,
  Mic: () => null,
  MicOff: () => null,
  Sprout: () => null,
  Trash2: () => null,
  Volume2: () => null,
}));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn(), useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/state/app-state', () => ({ useAppState: jest.fn() }));
jest.mock('@/state/asha-voice-session', () => ({ isFloatingAshaMinimized: () => false, useAshaVoiceSession: jest.fn() }));
jest.mock('@/components/realtime-voice-button', () => ({ RealtimeVoiceButton: () => null }));
jest.mock('@/hooks/use-asha-live-session', () => ({ useAshaLiveSession: jest.fn() }));
jest.mock('@/lib/speech', () => ({ preloadSpeech: jest.fn(), speakText: jest.fn(), stopSpeaking: jest.fn() }));
jest.mock('@/services/bolo-api', () => ({ reportGeneratedMessage: jest.fn(), sendMobileChat: jest.fn(), prepareSavedPhraseFromText: jest.fn(), getContextualWordDefinition: jest.fn() }));
jest.mock('@/components/live/ask-asha-section', () => ({ AskAshaSection: () => null }));
jest.mock('@/components/live/featured-phrase', () => ({ FeaturedPhrase: () => null }));

const styles = createLiveStyles(lightColors);
const safeAreaMetrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, right: 0, bottom: 0, left: 0 } };

const daaloCorrection = {
  youSaid: { romanized: 'daalo' },
  say: { devanagari: 'डालिए', romanized: 'daaliye', english: 'please put' },
  note: 'Use the polite ending with a waiter.',
};

const tumCorrection = {
  youSaid: { romanized: 'tum' },
  say: { devanagari: 'आप', romanized: 'aap', english: 'you (polite)' },
};

function buildProps(overrides: Partial<LiveScreenViewProps> = {}): LiveScreenViewProps {
  return {
    aiConsent: true,
    animatedFollowRef: { current: false },
    busy: false,
    clearingChat: false,
    discardReport: jest.fn(),
    followTail: jest.fn(),
    forgetSelectedChatText: jest.fn(),
    hasSelectedChatText: jest.fn(() => false),
    learnerProfile: { ...defaultLearnerProfile(), scriptPreference: 'both' },
    listRef: { current: null },
    nearBottomRef: { current: true },
    openPhrasePicker: jest.fn(),
    pendingReports: new Set(),
    pendingUserMessage: null,
    playPhrase: jest.fn(),
    playReply: jest.fn(),
    playingPhrase: null,
    queuedReports: new Map(),
    reducedMotion: false,
    releaseAnimatedFollow: jest.fn(),
    rememberSelectedChatText: jest.fn(),
    replyPlaybackLocked: false,
    report: jest.fn(),
    reported: new Set(),
    retryReport: jest.fn(),
    setScrolledCompact: jest.fn(),
    setWordDefinitionPhrase: jest.fn(),
    setWordSheetVisible: jest.fn(),
    styles,
    visibleMessages: [welcome],
    ...overrides,
  } as LiveScreenViewProps;
}

function renderList(props: LiveScreenViewProps) {
  return render(
    <SafeAreaProvider initialMetrics={safeAreaMetrics}>
      <LiveChatList {...props} />
    </SafeAreaProvider>,
  );
}

describe('LiveChatList inline correction regressions', () => {
  it('collapses expanded correction cards when clearing or switching chat', async () => {
    const originalMessages: ChatMessage[] = [
      welcome,
      { id: 'you-1', role: 'you', text: 'chai mein cheeni kam daalo' },
      {
        id: 'asha-1',
        role: 'asha',
        language: 'en',
        text: 'With a waiter, say daaliye.',
        structured: { version: 1, intro: 'With a waiter, say daaliye.', corrections: [daaloCorrection] },
      },
    ];
    const switchedMessages: ChatMessage[] = [
      welcome,
      { id: 'you-2', role: 'you', text: 'namaste' },
    ];

    const view = await renderList(buildProps({ visibleMessages: originalMessages }));

    await fireEvent.press(view.getByTestId('chat-corrected-word-you-1-0'));
    expect(within(view.getByTestId('chat-inline-correction-you-1-0')).getByText('daaliye')).toBeTruthy();

    // Clearing chat collapses expanded cards even if the same message id renders again.
    await view.rerender(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <LiveChatList {...buildProps({ clearingChat: true, visibleMessages: originalMessages })} />
      </SafeAreaProvider>,
    );
    expect(view.queryByTestId('chat-inline-correction-you-1-0')).toBeNull();

    // Re-open, then switch to another chat and back: the card stays collapsed.
    await view.rerender(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <LiveChatList {...buildProps({ clearingChat: false, visibleMessages: originalMessages })} />
      </SafeAreaProvider>,
    );
    await fireEvent.press(view.getByTestId('chat-corrected-word-you-1-0'));
    expect(view.getByTestId('chat-inline-correction-you-1-0')).toBeTruthy();

    await view.rerender(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <LiveChatList {...buildProps({ visibleMessages: switchedMessages })} />
      </SafeAreaProvider>,
    );
    await view.rerender(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <LiveChatList {...buildProps({ visibleMessages: originalMessages })} />
      </SafeAreaProvider>,
    );
    expect(view.queryByTestId('chat-inline-correction-you-1-0')).toBeNull();
  });

  it('does not let empty learner corrections: [] shadow Asha\u2019s structured.corrections', async () => {
    const messages: ChatMessage[] = [
      welcome,
      { id: 'you-empty', role: 'you', text: 'chai mein cheeni kam daalo', corrections: [] },
      {
        id: 'asha-1',
        role: 'asha',
        language: 'en',
        text: 'With a waiter, say daaliye.',
        structured: { version: 1, intro: 'With a waiter, say daaliye.', corrections: [daaloCorrection] },
      },
    ];

    const view = await renderList(buildProps({ visibleMessages: messages }));
    expect(view.getByTestId('chat-corrected-word-you-empty-0')).toBeTruthy();
    // Because the correction renders inline on the learner line, Asha's reply drops the duplicate card.
    expect(view.queryByTestId('chat-correction-asha-1-0')).toBeNull();
  });

  it('does not hide Asha\u2019s structured.corrections when the preceding learner line has its own voice corrections', async () => {
    const messages: ChatMessage[] = [
      welcome,
      { id: 'you-voice', role: 'you', text: 'tum chai mein cheeni kam daalo', corrections: [tumCorrection] },
      {
        id: 'asha-1',
        role: 'asha',
        language: 'en',
        text: 'With a waiter, say daaliye.',
        structured: { version: 1, intro: 'With a waiter, say daaliye.', corrections: [daaloCorrection] },
      },
    ];

    const view = await renderList(buildProps({ visibleMessages: messages }));
    // The learner line renders its own voice correction ("tum").
    expect(view.getByTestId('chat-corrected-word-you-voice-0')).toBeTruthy();
    // Asha's following row keeps its own structured correction ("daalo" -> "daaliye") visible.
    expect(view.getByTestId('chat-correction-asha-1-0')).toBeTruthy();
  });
});
