import { act, fireEvent, render, renderHook, within } from '@testing-library/react-native';
import { requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const mockAsyncStore = new Map<string, string>();
let mockIsDevice = true;

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockAsyncStore.get(key) ?? null),
    removeItem: jest.fn(async (key: string) => { mockAsyncStore.delete(key); }),
    setItem: jest.fn(async (key: string, value: string) => { mockAsyncStore.set(key, value); }),
  },
}));
jest.mock('expo-audio', () => ({ getRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })), requestRecordingPermissionsAsync: jest.fn(), setAudioModeAsync: jest.fn() }));
jest.mock('@/lib/voice-session', () => ({ activateVoiceChatSession: jest.fn(), releaseAudioSessionBeforeCall: jest.fn(), restoreDefaultAudioSessionMode: jest.fn() }));
jest.mock('expo-device', () => ({ get isDevice() { return mockIsDevice; } }));
jest.mock('@/lib/realtime-peer', () => ({ createRealtimePeerSession: jest.fn() }));
jest.mock('@/lib/speech', () => ({ preloadSpeech: jest.fn(), speakText: jest.fn(), stopSpeaking: jest.fn(async () => undefined) }));
jest.mock('@/services/bolo-api', () => ({
  createLiveCall: jest.fn(),
  getContextualWordDefinition: jest.fn(),
  prepareSavedPhraseFromText: jest.fn(),
  reportGeneratedMessage: jest.fn(),
  sendMobileChat: jest.fn(),
}));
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
jest.mock('@/components/live/ask-asha-section', () => ({ AskAshaSection: () => null }));
jest.mock('@/components/live/featured-phrase', () => ({ FeaturedPhrase: () => null }));

import { createLiveStyles } from '../src/app/(tabs)/live';
import { LiveChatList } from '../src/components/live/live-chat-list';
import { welcome } from '../src/components/live/live-helpers';
import type { LiveScreenViewProps } from '../src/components/live/live-screen-types';
import { useRealtimeConversation, type LiveTranscriptRow } from '../src/hooks/use-realtime-conversation';
import {
  addLiveCorrection,
  createLiveSnapshotReplay,
  resetLiveCorrections,
  subscribeLiveCorrections,
  withLiveCorrections,
} from '../src/lib/live-corrections';
import type { LiveToolEnvironment } from '../src/lib/live-tools';
import { clearObservability, getObservabilitySnapshot } from '../src/lib/observability';
import { createRealtimePeerSession } from '../src/lib/realtime-peer';
import type { RealtimePeerOptions, RealtimePeerSession } from '../src/lib/realtime-peer.types';
import { stopSpeaking } from '../src/lib/speech';
import { defaultLearnerProfile, replaceChatHistorySnapshot } from '../src/lib/storage';
import { activateVoiceChatSession, releaseAudioSessionBeforeCall, restoreDefaultAudioSessionMode } from '../src/lib/voice-session';
import { createLiveCall } from '../src/services/bolo-api';
import type { ChatMessage, ScriptPreference } from '../src/state/app-state-types';
import { lightColors } from '../src/theme';

const createPeerMock = jest.mocked(createRealtimePeerSession);
const styles = createLiveStyles(lightColors);
const safeAreaMetrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, right: 0, bottom: 0, left: 0 } };

let peer: RealtimePeerSession;
let peerOptions: RealtimePeerOptions;

async function flush() {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function makeToolEnvironment(): LiveToolEnvironment {
  return {
    getSnapshot: () => ({
      profile: defaultLearnerProfile(),
      phrases: [],
      sceneProgress: {},
      streak: 0,
      practiceSecondsToday: 0,
      liveDoneToday: false,
      duePhraseCount: 0,
    }),
    preparePhrase: jest.fn(),
    confirmSave: jest.fn(async () => false),
    savePhrase: jest.fn(async () => false),
    recordLessonPractice: jest.fn(),
    showCorrection: addLiveCorrection,
  };
}

function buildListProps(visibleMessages: ChatMessage[], scriptPreference: ScriptPreference): LiveScreenViewProps {
  return {
    aiConsent: true,
    animatedFollowRef: { current: false },
    busy: false,
    clearingChat: false,
    discardReport: jest.fn(),
    followTail: jest.fn(),
    forgetSelectedChatText: jest.fn(),
    hasSelectedChatText: jest.fn(() => false),
    learnerProfile: { ...defaultLearnerProfile(), scriptPreference },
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
    visibleMessages,
  } as unknown as LiveScreenViewProps;
}

describe('live voice correction pipeline & observability counters', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockAsyncStore.clear();
    resetLiveCorrections();
    await clearObservability();
    mockIsDevice = true;
    Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
    jest.mocked(requestRecordingPermissionsAsync).mockResolvedValue({ granted: true } as Awaited<ReturnType<typeof requestRecordingPermissionsAsync>>);
    jest.mocked(setAudioModeAsync).mockResolvedValue(undefined);
    jest.mocked(stopSpeaking).mockResolvedValue(undefined);
    jest.mocked(activateVoiceChatSession).mockResolvedValue('PlayAndRecord/VoiceChat active');
    jest.mocked(restoreDefaultAudioSessionMode).mockResolvedValue(undefined);
    jest.mocked(releaseAudioSessionBeforeCall).mockResolvedValue('ok');
    jest.mocked(createLiveCall).mockResolvedValue({ answerSdp: 'live-answer', sessionId: 'live-session' });
    peer = { close: jest.fn(), send: jest.fn(), setMicrophoneEnabled: jest.fn() };
    createPeerMock.mockImplementation(async (options) => {
      peerOptions = options;
      options.onMessage(JSON.stringify({ type: 'session.started', session: { id: 'session-one' } }));
      return peer;
    });
  });

  it('records observability counters and renders a 3-word Devanagari correction in both Devanagari and Latin modes', async () => {
    const replay = createLiveSnapshotReplay<LiveTranscriptRow[]>();
    let chatHistory: ChatMessage[] = [];
    let snapshotIds: string[] = [];

    const recordSnapshot = (rows: LiveTranscriptRow[]) => {
      const messages = withLiveCorrections(rows.filter((row) => row.text.trim()).map((row): ChatMessage => ({
        id: row.id,
        role: row.speaker,
        text: row.text,
        ...(row.speaker === 'asha' ? { language: 'en' } : {}),
      })));
      chatHistory = replaceChatHistorySnapshot(chatHistory, snapshotIds, messages);
      snapshotIds = messages.map((message) => message.id);
    };

    const unsubscribe = subscribeLiveCorrections(() => {
      const rows = replay.current();
      if (rows) recordSnapshot(rows);
    });

    const { result, unmount } = await renderHook(() => useRealtimeConversation({
      clientId: 'client-12345678',
      onError: jest.fn(),
      liveSession: () => {
        resetLiveCorrections();
        return { mode: 'conversation', toolEnvironment: makeToolEnvironment() };
      },
      onTranscriptSnapshot: (rows) => {
        replay.remember(rows);
        recordSnapshot(rows);
      },
    }));

    await act(async () => { await result.current.connect(); });

    // Learner speaks a Hindi phrase with a grammar mistake.
    await act(async () => {
      peerOptions.onMessage(JSON.stringify({
        type: 'session.input_transcript.delta',
        delta: 'मैंने दो किताब खरीदा',
        start_ms: 0,
        end_ms: 800,
      }));
      peerOptions.onMessage(JSON.stringify({ type: 'session.delegation.created', delegation_id: 'del-1' }));
      // Streaming response.event deltas must not flood live_response_event_received.
      peerOptions.onMessage(JSON.stringify({ type: 'response.event', delegation_id: 'del-1', event: { type: 'response.function_call_arguments.delta', delta: '{"youSaid":' } }));
      peerOptions.onMessage(JSON.stringify({ type: 'response.event', delegation_id: 'del-1', event: { type: 'response.output_text.delta', delta: 'Great try!' } }));
      peerOptions.onMessage(JSON.stringify({
        type: 'response.event',
        delegation_id: 'del-1',
        event: {
          type: 'response.output_item.done',
          item: {
            type: 'function_call',
            call_id: 'call-1',
            name: 'show_learner_correction',
            arguments: JSON.stringify({
              youSaid: 'दो किताब खरीदा',
              sayDevanagari: 'दो किताबें खरीदीं',
              sayRomanized: 'do kitaabein khareedeen',
              sayEnglish: 'bought two books',
              note: 'Kitaab is feminine, so plural uses kitaabein and khareedeen.',
            }),
          },
        },
      }));
      await flush();
    });

    const snapshot = await getObservabilitySnapshot();
    const today = Object.values(snapshot.days)[0]!;
    expect(today.live_tools_declared?.count).toBe(1);
    expect(today.live_delegation_received?.count).toBe(1);
    expect(today.live_response_event_received?.count).toBe(1);
    expect(today.live_tool_call_received?.count).toBe(1);
    expect(today.live_correction_tool_executed?.count).toBe(1);
    expect(today.live_correction_tool_rejected).toBeUndefined();
    expect(today.live_correction_stored?.count).toBe(1);

    // The correction survives storage normalization on the learner row.
    expect(chatHistory).toHaveLength(1);
    const learnerRow = chatHistory[0]!;
    expect(learnerRow.role).toBe('you');
    expect(learnerRow.corrections).toHaveLength(1);
    expect(learnerRow.corrections![0]!.say.devanagari).toBe('दो किताबें खरीदीं');

    // Renders inline underline in 'both' mode and expands card on tap.
    const bothView = await render(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <LiveChatList {...buildListProps([welcome, ...chatHistory], 'both')} />
      </SafeAreaProvider>,
    );
    await fireEvent.press(bothView.getByTestId(`chat-corrected-word-${learnerRow.id}-0`));
    expect(within(bothView.getByTestId(`chat-inline-correction-${learnerRow.id}-0`)).getByText('do kitaabein khareedeen')).toBeTruthy();

    // Renders fallback link when transcript text does not contain the exact words (e.g. ASR mismatch in Latin mode).
    const mismatchedRow: ChatMessage = { ...learnerRow, text: 'maine do kitaabein le li' };
    const latinView = await render(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <LiveChatList {...buildListProps([welcome, mismatchedRow], 'latin')} />
      </SafeAreaProvider>,
    );
    await fireEvent.press(latinView.getByTestId(`chat-correction-link-${learnerRow.id}-0`));
    expect(within(latinView.getByTestId(`chat-inline-correction-${learnerRow.id}-0`)).getByText('do kitaabein khareedeen')).toBeTruthy();

    unsubscribe();
    await unmount();
  });

  it('records live_correction_tool_rejected when show_learner_correction fails validation', async () => {
    const { result, unmount } = await renderHook(() => useRealtimeConversation({
      clientId: 'client-12345678',
      onError: jest.fn(),
      liveSession: () => {
        resetLiveCorrections();
        return { mode: 'conversation', toolEnvironment: makeToolEnvironment() };
      },
    }));

    await act(async () => { await result.current.connect(); });
    await act(async () => {
      peerOptions.onMessage(JSON.stringify({
        type: 'response.event',
        delegation_id: 'del-2',
        event: {
          type: 'response.output_item.done',
          item: {
            type: 'function_call',
            call_id: 'call-bad',
            name: 'show_learner_correction',
            arguments: JSON.stringify({
              youSaid: 'do kitaab',
              sayDevanagari: 'not-devanagari',
              sayRomanized: 'do kitaabein',
            }),
          },
        },
      }));
      await flush();
    });

    const snapshot = await getObservabilitySnapshot();
    const today = Object.values(snapshot.days)[0]!;
    expect(today.live_response_event_received?.count).toBe(1);
    expect(today.live_tool_call_received?.count).toBe(1);
    expect(today.live_correction_tool_rejected?.count).toBe(1);
    expect(today.live_correction_tool_executed).toBeUndefined();
    expect(today.live_correction_stored).toBeUndefined();

    await unmount();
  });
});
