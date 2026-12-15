import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import * as mockReact from 'react';

import * as liveCorrections from '../src/lib/live-corrections';
import { Alert, Animated, AppState, Dimensions, FlatList, Keyboard, Linking, Platform, Pressable as MockPressable, StyleSheet, Text as MockText, TextInput, View as MockView, type StyleProp, type TextStyle } from 'react-native';

import LiveScreen, { createLiveStyles, visibleChipRowWidth } from '../src/app/(tabs)/live';
import { SHEET_EXIT_FALLBACK_MS } from '../src/components/sheet-exit';
import { cancelPendingChatRequests } from '../src/lib/chat-requests';
import { romanizeDevanagari } from '../src/lib/devanagari-romanization';
import { displayFont, layout, lightColors, spacing, type as typeScale } from '../src/theme';

function expectDefined<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Expected the value to be defined.');
  return value;
}

function collectTestIds(node: unknown, ids: string[] = []) {
  if (!node || typeof node === 'string' || typeof node === 'number') return ids;
  if (Array.isArray(node)) {
    node.forEach((child) => collectTestIds(child, ids));
    return ids;
  }
  const testNode = node as { children?: unknown[]; props?: { testID?: string } };
  if (testNode.props?.testID) ids.push(testNode.props.testID);
  testNode.children?.forEach((child) => collectTestIds(child, ids));
  return ids;
}

const mockRouterPush = jest.fn();
const mockSearchParams = jest.fn((): { mode?: string } => ({}));
const longDevanagariReply = 'आप कैसे हैं? धन्यवाद, आशा। ज़रूर। आप कैसे हैं? धन्यवाद, आशा। ज़रूर।';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockRouterPush }),
  useLocalSearchParams: () => mockSearchParams(),
  useFocusEffect: (effect: () => void | (() => void)) => mockReact.useEffect(() => {
    const cleanup = effect();
    mockBlurScreen = cleanup ?? (() => {});
    return cleanup;
  }, [effect]),
}));

let mockBlurScreen = () => {};

jest.mock('expo-status-bar', () => ({ StatusBar: () => null, setStatusBarStyle: jest.fn() }));

jest.mock('expo-image', () => ({
  Image: ({
    accessibilityLabel,
    accessibilityState,
    accessible,
    alt,
    style,
    testID,
  }: {
    accessibilityLabel?: string;
    accessibilityState?: { disabled?: boolean };
    accessible?: boolean;
    alt?: string;
    style?: StyleProp<TextStyle>;
    testID?: string;
  }) => mockReact.createElement(MockText, { accessibilityLabel, accessibilityState, accessible, style, testID, ...({ alt } as object) }, 'Asha portrait'),
}));

jest.mock('lucide-react-native', () => ({
  AlertCircle: () => null,
  ArrowDown: () => null,
  BookmarkPlus: () => null,
  ChevronDown: () => null,
  Ellipsis: () => null,
  Flag: () => null,
  History: () => null,
  Lock: () => null,
  SquarePen: () => null,
  Square: () => null,
  MessageCircle: () => null,
  ChevronRight: () => null,
  Languages: () => null,
  Mic: () => null,
  MicOff: () => null,
  Send: () => null,
  Settings: (props: Record<string, unknown>) => mockReact.createElement(MockView, { ...props, testID: 'asha-settings-icon' }),
  Sparkles: () => null,
  Sprout: () => null,
  Trash2: () => null,
  Volume2: () => null,
  X: () => null,
}));

jest.mock('@/components/ai-consent-gate', () => {
  return {
    AiConsentGate: ({
      actionLabel = 'I agree and want to continue',
      children,
      presentation = 'card',
      sheetVisible = false,
      title = 'Before using Asha',
    }: {
      actionLabel?: string;
      children?: import('react').ReactNode;
      presentation?: 'card' | 'sheet';
      sheetVisible?: boolean;
      title?: string;
    }) => {
      if (mockAiConsent) return children ?? null;
      if (presentation === 'sheet' && !sheetVisible) return null;
      return mockReact.createElement(
        mockReact.Fragment,
        null,
        mockReact.createElement(MockText, { testID: 'mock-ai-consent-gate' }, title),
        mockReact.createElement(MockText, null, actionLabel),
      );
    },
  };
});

const mockVoiceButtonProps: {
  compact?: boolean;
  getHistory?: () => unknown;
  history?: unknown;
  onConnectionStart?: (signal: AbortSignal) => void | Promise<void>;
} = {};

const mockVoiceDisconnect = jest.fn();

jest.mock('@/components/realtime-voice-button', () => {
  return {
    RealtimeVoiceButton: ({
      children,
      compact,
      disabled,
      unavailable,
      getHistory,
      history,
      onConnectionStart,
      onDisconnectReady,
      onError,
      onMicrophonePhase,
      onSessionEvent,
      onStatusChange,
      onTranscriptChange,
      onTurnActionReady,
      onTranscriptSnapshot,
      responseLanguage,
    }: {
      children?: import('react').ReactNode;
      compact?: boolean;
      disabled?: boolean;
      unavailable?: boolean;
      getHistory?: () => unknown;
      history?: unknown;
      onConnectionStart?: (signal: AbortSignal) => void | Promise<void>;
      onDisconnectReady?: (disconnect: ((reason?: string) => void) | null) => void;
      onError: (message: string, details?: { kind?: string }) => void;
      onMicrophonePhase?: (phase: 'idle' | 'explaining' | 'denied') => void;
      onSessionEvent?: (event: { type: 'starting' | 'ready' | 'ended'; reason?: string }) => void;
      onStatusChange?: (status: 'disconnected' | 'connecting' | 'ready' | 'recording' | 'responding') => void;
      onTranscriptChange?: (update: { speaker: 'you' | 'asha'; text: string }) => void;
      onTurnActionReady?: (action: (() => void) | null) => void;
      onTranscriptSnapshot?: (rows: { id: string; speaker: 'you' | 'asha'; text: string; startMs: number; endMs: number; fragments: never[] }[]) => void;
      responseLanguage: 'en' | 'hi';
    }) => {
      mockVoiceButtonProps.compact = compact;
      mockVoiceButtonProps.getHistory = getHistory;
      mockVoiceButtonProps.history = history;
      mockVoiceButtonProps.onConnectionStart = onConnectionStart;
      const onTurnComplete = (turn: { transcript: string; reply: string; language: 'en' | 'hi' }) => onTranscriptSnapshot?.([
        { id: 'live-user', speaker: 'you', text: turn.transcript, startMs: 0, endMs: 1000, fragments: [] },
        { id: 'live-asha', speaker: 'asha', text: turn.reply, startMs: 500, endMs: 1500, fragments: [] },
      ]);
      mockReact.useEffect(() => {
        onTurnActionReady?.(() => onStatusChange?.('recording'));
        return () => onTurnActionReady?.(null);
      }, [onStatusChange, onTurnActionReady]);
      mockReact.useEffect(() => {
        onDisconnectReady?.((reason) => {
          mockVoiceDisconnect(reason);
          onStatusChange?.('disconnected');
        });
        return () => onDisconnectReady?.(null);
      }, [onDisconnectReady, onStatusChange]);
      return mockReact.createElement(
      mockReact.Fragment,
      null,
      children,
      mockReact.createElement(MockText, { testID: 'mock-realtime-language' }, responseLanguage),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: unavailable ? 'Asha voice, unavailable' : 'Create Asha reply',
          accessibilityState: { disabled: Boolean(disabled || unavailable) },
          disabled: Boolean(disabled || unavailable),
          style: disabled || unavailable ? { opacity: 0.5 } : undefined,
          onPress: () => {
            onTurnComplete({ transcript: 'Namaste', reply: 'Hello there.', language: 'en' });
          },
        },
        mockReact.createElement(MockText, null, 'Create reply'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Create long Devanagari Asha reply',
          onPress: () => {
            onTurnComplete({
              transcript: 'मेरा नाम क्रिस है।',
              reply: longDevanagariReply,
              language: 'hi',
            });
          },
        },
        mockReact.createElement(MockText, null, 'Create long Devanagari reply'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Mock realtime error',
          onPress: () => onError('I didn’t receive enough audio.'),
        },
        mockReact.createElement(MockText, null, 'Mock realtime error'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Mock realtime connecting',
          onPress: async () => {
            onStatusChange?.('connecting');
            await onConnectionStart?.(new AbortController().signal);
          },
        },
        mockReact.createElement(MockText, null, 'Mock connecting'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Mock realtime ready',
          onPress: () => onStatusChange?.('ready'),
        },
        mockReact.createElement(MockText, null, 'Mock ready'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Mock realtime recording',
          onPress: () => onStatusChange?.('recording'),
        },
        mockReact.createElement(MockText, null, 'Mock recording'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Mock realtime responding',
          onPress: () => onStatusChange?.('responding'),
        },
        mockReact.createElement(MockText, null, 'Mock responding'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Mock completed realtime reply',
          onPress: () => {
            onTurnComplete({ transcript: 'Namaste', reply: 'A completed voice reply.', language: 'en' });
            onStatusChange?.('ready');
          },
        },
        mockReact.createElement(MockText, null, 'Mock completed reply'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Mock learner transcript',
          onPress: () => onTranscriptChange?.({ speaker: 'you', text: 'नमस्ते, मेरा नाम Chris है।' }),
        },
        mockReact.createElement(MockText, null, 'Mock learner transcript'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Mock Hindi followed by English coaching',
          onPress: () => onTranscriptSnapshot?.([
            { id: 'first', speaker: 'asha', text: 'नमस्ते!', startMs: 0, endMs: 500, fragments: [] },
            { id: 'learner', speaker: 'you', text: 'Namaste!', startMs: 600, endMs: 900, fragments: [] },
            { id: 'packing', speaker: 'asha', text: 'The way you say it is "paiking kaise chal rahee hai?"', startMs: 1000, endMs: 3000, fragments: [] },
            { id: 'prompt', speaker: 'asha', text: 'You can try that, and I’ll listen.', startMs: 4000, endMs: 5000, fragments: [] },
          ]),
        },
        mockReact.createElement(MockText, null, 'Mock Hindi and coaching'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Mock overlapping captions',
          onPress: () => {
            const you = { id: 'you-overlap', speaker: 'you' as const, startMs: 0, endMs: 400, fragments: [] as never[] };
            const asha = { id: 'asha-overlap', speaker: 'asha' as const, startMs: 50, endMs: 200, fragments: [] as never[] };
            onTranscriptChange?.({ speaker: 'you', text: 'I' });
            onTranscriptSnapshot?.([{ ...you, text: 'I', endMs: 100 }]);
            onTranscriptChange?.({ speaker: 'asha', text: 'Yes?' });
            onTranscriptSnapshot?.([{ ...you, text: 'I', endMs: 100 }, { ...asha, text: 'Yes?' }]);
            onTranscriptChange?.({ speaker: 'you', text: 'I speak Hindi' });
            onTranscriptSnapshot?.([{ ...you, text: 'I speak Hindi' }, { ...asha, text: 'Yes?' }]);
          },
        },
        mockReact.createElement(MockText, null, 'Mock overlapping captions'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Mock Asha transcript',
          onPress: () => onTranscriptChange?.({ speaker: 'asha', text: 'नमस्ते Chris, आप कैसे हैं?' }),
        },
        mockReact.createElement(MockText, null, 'Mock Asha transcript'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Mock realtime disconnected',
          onPress: () => onStatusChange?.('disconnected'),
        },
        mockReact.createElement(MockText, null, 'Mock disconnected'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Show microphone explainer',
          onPress: () => onMicrophonePhase?.('explaining'),
        },
        mockReact.createElement(MockText, null, 'Show explainer'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Show microphone denied',
          onPress: () => onMicrophonePhase?.('denied'),
        },
        mockReact.createElement(MockText, null, 'Show denied'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Mock realtime offline',
          onPress: () => onError('Bolo is unavailable right now. Check your connection and try again.', { kind: 'network' }),
        },
        mockReact.createElement(MockText, null, 'Mock offline'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Mock realtime timeout',
          onPress: () => onError('The request timed out. Check your connection and try again.', { kind: 'timeout' }),
        },
        mockReact.createElement(MockText, null, 'Mock timeout'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Mock realtime unconfigured',
          onPress: () => onError('Live voice isn’t available right now. You can still type to Asha.', { kind: 'config' }),
        },
        mockReact.createElement(MockText, null, 'Mock unconfigured'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Mock realtime offline wording',
          onPress: () => onError('Bolo is unavailable right now. Check your connection and try again.', { kind: 'invalid_payload' }),
        },
        mockReact.createElement(MockText, null, 'Mock offline wording'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Mock session interrupted',
          onPress: () => {
            onSessionEvent?.({ type: 'ended', reason: 'connection_lost' });
            onStatusChange?.('disconnected');
          },
        },
        mockReact.createElement(MockText, null, 'Mock interrupted'),
      ),
      mockReact.createElement(
        MockPressable,
        {
          accessibilityLabel: 'Mock session starting',
          onPress: () => onSessionEvent?.({ type: 'starting' }),
        },
        mockReact.createElement(MockText, null, 'Mock starting'),
      ),
      );
    },
  };
});

const mockElapsedSeconds = jest.fn(() => 42);
const mockResetPracticeTimer = jest.fn();

jest.mock('@/hooks/use-foreground-timer', () => ({
  useForegroundTimer: () => ({ elapsedSeconds: mockElapsedSeconds, reset: mockResetPracticeTimer , touch: jest.fn() }),
}));

let mockReducedMotion = false;

jest.mock('@/hooks/use-motion-preference', () => ({
  useMotionPreference: () => ({
    mode: mockReducedMotion ? 'reduced' : 'gentle',
    reducedMotion: mockReducedMotion,
  }),
}));

jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return {
    SafeAreaView: View,
    useSafeAreaInsets: () => ({ bottom: mockSafeAreaBottom, left: 0, right: 0, top: 0 }),
  };
});

let mockSafeAreaBottom = 0;

/** A keyboard event whose frame ends `height` points above the bottom edge, or floats `gap` points above it. */
function keyboardEvent(height: number, gap = 0) {
  const screenHeight = Dimensions.get('window').height;
  return { endCoordinates: { height, screenX: 0, screenY: screenHeight - height - gap, width: Dimensions.get('window').width } };
}

let mockAiConsent = true;
let mockClientId = 'client-12345678';
let mockFloatingAvailable = false;
let mockFloatingVoice: Record<string, unknown> | null = null;

jest.mock('@/state/asha-voice-session', () => {
  const actual = jest.requireActual('@/state/asha-voice-session') as Record<string, unknown>;
  return {
    ...actual,
    useAshaVoiceSession: () => ({
      available: mockFloatingAvailable,
      minimized: false,
      status: 'disconnected' as const,
      isPlaying: false,
      voice: mockFloatingVoice,
      snapshotIds: { current: [] as string[] },
      minimize: () => undefined,
      expand: () => undefined,
      endSession: () => undefined,
      setListeners: () => undefined,
    }),
  };
});

jest.mock('@/state/app-state', () => ({
  __appendChatMessagesMock: jest.fn(),
  __addPracticeSecondsMock: jest.fn(),
  __clearChatHistoryMock: jest.fn(),
  __markLiveTurnMock: jest.fn(),
  __togglePhraseMock: jest.fn(async () => 'saved'),
  useAppState: () => {
    const appState = jest.requireMock('@/state/app-state') as {
      __appendChatMessagesMock: jest.Mock;
      __addPracticeSecondsMock: jest.Mock;
      __clearChatHistoryMock: jest.Mock;
      __markLiveTurnMock: jest.Mock;
      __togglePhraseMock: jest.Mock;
    };
    const [chatHistory, setChatHistory] = mockReact.useState<
      { id: string; role: 'you' | 'asha'; text: string; language?: 'en' | 'hi' }[]
    >([]);
    const [learnerProfile, setLearnerProfile] = mockReact.useState<{
      completed: boolean;
      level: 'new' | 'beginner' | 'intermediate';
      microphoneTested: boolean;
      primaryGoal: 'conversation' | 'travel' | 'family' | 'work';
      responseLanguage: 'en' | 'hi';
      scriptPreference: 'both' | 'devanagari' | 'latin';
    }>({
      completed: true,
      level: 'new',
      microphoneTested: false,
      primaryGoal: 'conversation',
      responseLanguage: 'en',
      scriptPreference: 'both',
    });
    const appendChatMessages = mockReact.useCallback((messages: typeof chatHistory) => {
      appState.__appendChatMessagesMock(messages);
      setChatHistory((current) => [...current, ...messages].slice(-100));
    }, []);
    const replaceLiveChatSnapshot = mockReact.useCallback((previousIds: string[], messages: typeof chatHistory) => {
      appState.__appendChatMessagesMock(messages);
      setChatHistory((current) => [...current.filter((row) => !previousIds.includes(row.id)), ...messages].slice(-100));
    }, []);
    const clearChatHistory = mockReact.useCallback(async () => {
      const result = appState.__clearChatHistoryMock();
      setChatHistory([]);
      return (await result) !== false;
    }, []);
    return {
      addPracticeSeconds: appState.__addPracticeSecondsMock,
      aiConsent: mockAiConsent,
      appendChatMessages,
      replaceLiveChatSnapshot,
      chatHistory,
      clearChatHistory,
      clientId: mockClientId,
      markLiveTurn: appState.__markLiveTurnMock,
      learnerProfile,
      phraseReviews: {},
      phrases: [],
      togglePhrase: appState.__togglePhraseMock,
      updateLearnerProfile: (update: Partial<typeof learnerProfile>) => setLearnerProfile((current) => ({ ...current, ...update })),
    };
  },
}));

jest.mock('@/lib/speech', () => ({
  preloadSpeech: jest.fn(async () => undefined),
  speakText: jest.fn(async () => undefined),
  stopSpeaking: jest.fn(async () => undefined),
}));

const mockChatSwitchListeners = new Set<(destination?: 'current' | 'replacement' | 'voice') => void>();

jest.mock('@/lib/asha-chat-archive-store', () => ({
  archiveAshaChat: jest.fn(async (_messages: unknown, clearCurrent: () => Promise<boolean>) => clearCurrent()),
  deleteAllAshaChats: jest.fn(async () => undefined),
  subscribeAshaChatSwitch: jest.fn((listener: () => void) => {
    mockChatSwitchListeners.add(listener);
    return () => mockChatSwitchListeners.delete(listener);
  }),
}));

const chatArchive = jest.requireMock('@/lib/asha-chat-archive-store') as {
  archiveAshaChat: jest.Mock;
  deleteAllAshaChats: jest.Mock;
};

let mockRecoveryPending: Promise<void> | null = null;

jest.mock('@/lib/asha-session-log-store', () => ({
  clearAshaSessionContent: jest.fn(async () => undefined),
  getAshaSessionReadIssue: jest.fn(() => null),
  ensureAshaSessionLogLoaded: jest.fn(() => mockRecoveryPending ?? Promise.resolve()),
  findAshaSessionIdForRow: jest.fn(() => undefined),
  logAshaSessionEvent: jest.fn(),
  logAshaSessionSnapshot: jest.fn(),
  registerLiveCallEnder: jest.fn(() => jest.fn()),
}));

const sessionLog = jest.requireMock('@/lib/asha-session-log-store') as {
  clearAshaSessionContent: jest.Mock;
  getAshaSessionReadIssue: jest.Mock;
  ensureAshaSessionLogLoaded: jest.Mock;
  findAshaSessionIdForRow: jest.Mock;
  logAshaSessionEvent: jest.Mock;
  logAshaSessionSnapshot: jest.Mock;
  registerLiveCallEnder: jest.Mock;
};

jest.mock('@/services/bolo-api', () => ({
  getContextualWordDefinition: jest.fn(),
  liveVoiceConfigError: jest.fn(() => null),
  prepareSavedPhraseFromText: jest.fn(),
  reportGeneratedMessage: jest.fn(),
  sendMobileChat: jest.fn(),
}));

let mockOutboxEntries: { id: string; kind: 'report_message'; sessionId?: string; payload: { message: string; reason: string; messageId?: string }; createdAt: string; attempts: number; nextAttemptAt: string; state: 'pending' | 'in_flight' | 'failed'; lastError?: string }[] = [];
const queuedEntry = (overrides: Partial<(typeof mockOutboxEntries)[number]> = {}): (typeof mockOutboxEntries)[number] => ({
  id: 'entry-1',
  kind: 'report_message',
  payload: { message: 'Hello there.', reason: 'incorrect_or_misleading', messageId: 'live-asha' },
  createdAt: '2026-10-31T10:00:00.000Z',
  attempts: 1,
  nextAttemptAt: '2026-10-31T10:00:02.000Z',
  state: 'pending',
  ...overrides,
});
let mockOutboxClassification: 'transient' | 'permanent' = 'permanent';
const mockDeliveredListeners = new Set<(entry: (typeof mockOutboxEntries)[number]) => void>();
const mockOutboxGeneration = 7;

jest.mock('@/lib/sync-outbox', () => ({
  classifyOutboxError: () => mockOutboxClassification,
  outboxRetryAfterMs: (error: unknown) => (error as { retryAfterMs?: number } | null)?.retryAfterMs,
  syncOutbox: {
    discard: jest.fn(async () => undefined),
    enqueue: jest.fn(async (op: unknown) => ({ ...(op as object), id: 'entry-1', state: 'pending' })),
    generation: () => mockOutboxGeneration,
    retry: jest.fn(async () => undefined),
    subscribeDelivered: (listener: (entry: (typeof mockOutboxEntries)[number]) => void) => {
      mockDeliveredListeners.add(listener);
      return () => mockDeliveredListeners.delete(listener);
    },
  },
  useSyncOutbox: () => mockOutboxEntries,
}));

const outbox = jest.requireMock('@/lib/sync-outbox') as {
  syncOutbox: { discard: jest.Mock; enqueue: jest.Mock; retry: jest.Mock };
};

const boloApi = jest.requireMock('@/services/bolo-api') as {
  getContextualWordDefinition: jest.Mock;
  liveVoiceConfigError: jest.Mock;
  prepareSavedPhraseFromText: jest.Mock;
  reportGeneratedMessage: jest.Mock;
  sendMobileChat: jest.Mock;
};
const speech = jest.requireMock('@/lib/speech') as {
  preloadSpeech: jest.Mock;
  speakText: jest.Mock;
  stopSpeaking: jest.Mock;
};
const appState = jest.requireMock('@/state/app-state') as {
  __appendChatMessagesMock: jest.Mock;
  __addPracticeSecondsMock: jest.Mock;
  __clearChatHistoryMock: jest.Mock;
  __markLiveTurnMock: jest.Mock;
  __togglePhraseMock: jest.Mock;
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

async function flushMicrotasks() {
  await act(async () => {
    for (let index = 0; index < 12; index += 1) await Promise.resolve();
  });
}

async function scrollLiveChat(view: { getByTestId: (id: string) => { props: Record<string, unknown> } }, offsetY: number, options?: { drag?: boolean }) {
  const list = view.getByTestId('live-chat-list');
  const beginDrag = options?.drag !== false ? list.props.onScrollBeginDrag : undefined;
  const onScroll = list.props.onScroll;
  if (typeof onScroll !== 'function') throw new Error('Expected the live chat list to handle scroll.');
  await act(async () => {
    if (typeof beginDrag === 'function') beginDrag();
    onScroll({
      nativeEvent: {
        contentOffset: { x: 0, y: offsetY },
        contentSize: { height: 2000, width: 390 },
        layoutMeasurement: { height: 800, width: 390 },
      },
    });
  });
}

async function flushScrollFrames() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

type Rendered = Awaited<ReturnType<typeof render>>;

async function openChat(view: Rendered) {
  await fireEvent.press(view.getByTestId('asha-mode-chat'));
  return view;
}

async function renderChat() {
  return openChat(await render(<LiveScreen />));
}

/** Triggers a mock RealtimeVoiceButton control even while VoiceHero is kept mounted inside hiddenStage in Chat mode. */
async function fireVoiceMock(view: Rendered, label: string) {
  await fireEvent.press(view.getByLabelText(label, { includeHiddenElements: true }));
}

/** Secondary bubble actions (Words, Listen, Report) live behind each bubble's "More actions" button. */
async function openMoreMenu(view: Rendered, excerpt?: RegExp) {
  const buttons = view.getAllByLabelText(/^More actions:/u);
  const target = excerpt ? buttons.find((button) => excerpt.test(String(button.props.accessibilityLabel))) : buttons[buttons.length - 1];
  if (!target) throw new Error('The More actions button was not rendered.');
  await fireEvent.press(target);
}

async function pressReplyAction(view: Rendered, action: RegExp, excerpt?: RegExp) {
  await openMoreMenu(view, excerpt);
  await fireEvent.press(view.getByLabelText(action));
  // ChatMessageMenu waits until its Modal finishes dismissing before running the action;
  // in Jest NativeModalManager does not emit modalDismissed, so the sheet-exit fallback fires it.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, SHEET_EXIT_FALLBACK_MS + 20));
  });
}

/** The chat line is a read-only TextInput: flat `value` for Latin text, nested spans once Devanagari is shown. */
function lineText(node: { props: { children?: unknown; value?: string } }): string {
  if (typeof node.props.value === 'string') return node.props.value;
  const flatten = (child: unknown): string => {
    if (child === null || child === undefined || typeof child === 'boolean') return '';
    if (typeof child === 'string' || typeof child === 'number') return String(child);
    if (Array.isArray(child)) return child.map(flatten).join('');
    return flatten((child as { props?: { children?: unknown } }).props?.children);
  };
  return flatten(node.props.children);
}

type FiberNode = {
  memoizedProps?: Record<string, unknown>;
  return: FiberNode | null;
};

function getOnPress(instance: unknown) {
  let fiber: FiberNode | null | undefined = (instance as { unstable_fiber?: FiberNode }).unstable_fiber;
  while (fiber) {
    const onPress = fiber.memoizedProps?.onPress;
    if (typeof onPress === 'function') return onPress as () => void;
    fiber = fiber.return;
  }
  throw new Error('The rendered element does not have an onPress callback.');
}

beforeEach(async () => {
  boloApi.liveVoiceConfigError.mockReturnValue(null);
  const window = Dimensions.get('window');
  const screen = Dimensions.get('screen');
  await act(async () => {
    Dimensions.set({
      screen: { ...screen, fontScale: 1 },
      window: { ...window, fontScale: 1 },
    });
    await Promise.resolve();
  });
});

describe('live consent layout', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAiConsent = false;
  });

  afterEach(() => {
    mockAiConsent = true;
    jest.restoreAllMocks();
  });

  it('leads with Asha and keeps a live session closed until the consent sheet is accepted', async () => {
    const scrollToEnd = jest.spyOn(FlatList.prototype, 'scrollToEnd');
    mockVoiceButtonProps.onConnectionStart = undefined;
    const view = await render(<LiveScreen />);

    expect(view.getByTestId('asha-header-portrait')).toBeTruthy();
    expect(view.getByText('Greet me like a neighbor and tell me your name')).toBeTruthy();
    expect(view.getByText(/Choose voice or text/u)).toBeTruthy();
    expect(view.getByRole('button', { name: 'Type to Asha' })).toBeTruthy();
    expect(view.getByRole('button', { name: 'Talk with Asha' })).toBeTruthy();
    expect(view.queryByTestId('mock-ai-consent-gate')).toBeNull();
    expect(view.queryByText('WebRTC')).toBeNull();
    expect(view.queryByText(/GPT-Live/u)).toBeNull();
    const testIds = collectTestIds(view.toJSON());
    expect(testIds.indexOf('asha-header-portrait')).toBeLessThan(testIds.indexOf('talk-with-asha'));
    // The mode and language controls only appear once Asha is turned on.
    expect(view.queryByTestId('asha-mode-toggle')).toBeNull();
    expect(view.queryByTestId('asha-language-pill')).toBeNull();
    expect(view.queryByLabelText('Create Asha reply')).toBeNull();
    expect(mockVoiceButtonProps.onConnectionStart).toBeUndefined();
    expect(view.queryByTestId('live-input-caption')).toBeNull();
    expect(view.queryByTestId('live-output-caption')).toBeNull();
    expect(view.queryByLabelText('Open transcript')).toBeNull();
    expect(view.queryByTestId('live-chat-list')).toBeNull();
    expect(view.queryByLabelText('Message Asha')).toBeNull();
    expect(view.queryByTestId('composer-mic-toggle')).toBeNull();
    expect(view.queryByTestId('featured-phrase-section')).toBeNull();
    expect(scrollToEnd).not.toHaveBeenCalled();

    await fireEvent.press(view.getByRole('button', { name: 'Talk with Asha' }));
    expect(view.getByTestId('mock-ai-consent-gate')).toBeTruthy();
    expect(view.getByText('Before your first live conversation')).toBeTruthy();
    expect(view.getByText('Enable live practice')).toBeTruthy();
    expect(view.queryByLabelText('Mock realtime connecting')).toBeNull();

    mockAiConsent = true;
    await view.rerender(<LiveScreen />);
    expect(view.queryByTestId('mock-ai-consent-gate')).toBeNull();
    expect(view.getByLabelText('Mock realtime connecting')).toBeTruthy();
    await view.unmount();
  }, 20_000);

  it('opens the keyboard chat from a cold history link', async () => {
    mockAiConsent = true;
    mockSearchParams.mockReturnValueOnce({ mode: 'chat' });
    const view = await render(<LiveScreen />);
    expect(view.getByLabelText('Message Asha')).toBeTruthy();
  });

  it('keeps the Last session entry reachable while consent is off, outside the consent-only section', async () => {
    const view = await render(<LiveScreen />);
    expect(view.queryByTestId('ask-asha-sheet')).toBeNull();
    const entry = view.getByLabelText('Open Asha chat history');
    expect(entry.props.accessibilityRole).toBe('button');
    await fireEvent.press(entry);
    expect(mockRouterPush).toHaveBeenCalledWith('/chat-history');
    await view.unmount();
  });

  it('keeps the invite when consent is off and chat history is already stored', async () => {
    mockAiConsent = true;
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    expect(view.getByLabelText('Asha: Hello there.')).toBeTruthy();

    mockAiConsent = false;
    await act(async () => {
      view.rerender(<LiveScreen />);
      await Promise.resolve();
    });

    expect(view.getByText('Greet me like a neighbor and tell me your name')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Talk with Asha' })).toBeTruthy();
    expect(view.queryByText('Ready when you are')).toBeNull();
    expect(view.queryByTestId('composer-mic-toggle')).toBeNull();
    await view.unmount();
    await flushMicrotasks();
  });
});

describe('live microphone denial', () => {
  beforeEach(() => {
    mockAiConsent = true;
  });

  it('shows an Open Settings action when the microphone is denied', async () => {
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined as never);
    const view = await render(<LiveScreen />);

    await fireEvent.press(view.getByLabelText('Show microphone denied'));

    expect(view.getByText('The microphone is off')).toBeTruthy();
    expect(view.getByText('Microphone access is required for live voice practice.')).toBeTruthy();
    await fireEvent.press(view.getByTestId('mic-open-settings'));
    expect(openSettings).toHaveBeenCalledTimes(1);

    await fireEvent.press(view.getByLabelText('Show microphone explainer'));
    expect(view.getByText('Asha needs the microphone to hear you.')).toBeTruthy();
    expect(view.queryByTestId('mic-open-settings')).toBeNull();
    await view.unmount();
  });

  it('keeps the microphone guidance and Open Settings at the largest text size', async () => {
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined as never);
    const originalWindow = Dimensions.get('window');
    const originalScreen = Dimensions.get('screen');
    const largest = { fontScale: 3.12, height: 852, scale: 3, width: 393 };
    await act(async () => {
      Dimensions.set({ screen: largest, window: largest });
      await Promise.resolve();
    });
    const view = await render(<LiveScreen />);
    try {
      expect(view.queryByTestId('mic-denied')).toBeNull();
      await fireEvent.press(view.getByLabelText('Show microphone denied'));
      expect(view.getByText('The microphone is off')).toBeTruthy();
      await fireEvent.press(view.getByTestId('mic-open-settings'));
      expect(openSettings).toHaveBeenCalledTimes(1);

      await fireEvent.press(view.getByLabelText('Show microphone explainer'));
      expect(view.getByText('Asha needs the microphone to hear you.')).toBeTruthy();
    } finally {
      openSettings.mockRestore();
      await view.unmount();
      await flushMicrotasks();
      await act(async () => {
        Dimensions.set({ screen: originalScreen, window: originalWindow });
        await Promise.resolve();
      });
    }
  });
});

describe('live composer bottom inset', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterEach(() => {
    mockSafeAreaBottom = 0;
  });

  it('measures the tab bar inset natively on iOS and drops it while the keyboard is open', async () => {
    mockSafeAreaBottom = 83;
    const listeners = new Map<string, (event?: unknown) => void>();
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, listener: (event?: unknown) => void) => {
      listeners.set(event, listener);
      return { remove: jest.fn() };
    }) as unknown as typeof Keyboard.addListener);
    const view = await renderChat();
    const composerArea = () => view.getByTestId('live-composer-area');

    expect(composerArea().props.edges).toEqual({ bottom: 'additive' });
    expect(StyleSheet.flatten(composerArea().props.style).paddingBottom).toBe(spacing.sm);

    await act(async () => { expectDefined(listeners.get('keyboardWillShow'))(keyboardEvent(336)); });
    expect(composerArea().props.edges).toEqual({});

    await act(async () => { expectDefined(listeners.get('keyboardWillHide'))(); });
    expect(composerArea().props.edges).toEqual({ bottom: 'additive' });
    await view.unmount();
  }, 20_000);

  it.each([
    ['a hardware-keyboard shortcut bar', keyboardEvent(55)],
    ['a floating keyboard', keyboardEvent(260, 120)],
  ])('keeps the tab bar inset for %s', async (_label, keyboard) => {
    mockSafeAreaBottom = 83;
    const listeners = new Map<string, (event?: unknown) => void>();
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, listener: (event?: unknown) => void) => {
      listeners.set(event, listener);
      return { remove: jest.fn() };
    }) as unknown as typeof Keyboard.addListener);
    const view = await renderChat();

    await act(async () => { expectDefined(listeners.get('keyboardWillShow'))(keyboard); });
    expect(view.getByTestId('live-composer-area').props.edges).toEqual({ bottom: 'additive' });
    await view.unmount();
  }, 20_000);
});

describe('suggestion chip row width', () => {
  it('keeps a short peek of the next chip inside the inset', () => {
    expect(visibleChipRowWidth([100, 100, 100, 100], 360, layout.chipPeek, spacing.sm)).toBe(348);
    expect(visibleChipRowWidth([80, 80], 300, layout.chipPeek, spacing.sm)).toBe(168);
    expect(visibleChipRowWidth([0, 0, 0, 0], 300, layout.chipPeek, spacing.sm)).toBe(300);
  });
});

describe('live theme styles', () => {
  it('paints the chat list, bubbles, and composer from Bolo’s warm light editorial palette', () => {
    const styles = createLiveStyles(lightColors);

    expect(styles.list.backgroundColor).toBe(lightColors.background);
    expect(styles.ashaMessage.backgroundColor).toBe(lightColors.paperRaised);
    expect(styles.messageText.color).toBe(lightColors.ink);
    expect(styles.userMessage.backgroundColor).toBe(lightColors.brand);
    expect(styles.composer.backgroundColor).toBe(lightColors.paper);
    expect(styles.input.backgroundColor).toBe(lightColors.paperRaised);
    expect(styles.liveVoiceText.lineHeight).toBeGreaterThan(styles.liveVoiceText.fontSize);
    expect(styles.captionLabelBadge.minHeight).toBeGreaterThanOrEqual(30);
    expect(styles.captionLabelBadge.paddingVertical).toBeGreaterThanOrEqual(5);
    expect(styles.captionLabelBadge.overflow).toBe('visible');
    expect(styles.captionLabel.fontSize).toBeGreaterThanOrEqual(12);
    expect(styles.captionLabel.lineHeight).toBeGreaterThanOrEqual(18);
    expect(styles.captionLabel.fontWeight).toBe('700');
    expect(styles.captionLabel.letterSpacing).toBeLessThanOrEqual(0.25);
    expect('textTransform' in styles.captionLabel).toBe(false);
    expect('minHeight' in styles.voiceHero).toBe(false);
    expect('minHeight' in styles.voiceHeroCompact).toBe(false);
    expect('flexWrap' in styles.examples).toBe(false);
    expect(styles.examples.flexDirection).toBe('row');
    expect(styles.examples.paddingRight).toBe(layout.chipScrollInset);
    expect(styles.composer.paddingHorizontal).toBe(spacing.gutter);
    expect(styles.exampleClip.overflow).toBe('hidden');
    expect(styles.exampleClip.marginHorizontal).toBe(layout.chipScrollInset - spacing.gutter);
    expect(styles.exampleScroller.flexGrow).toBe(0);
    expect(layout.chipEndInset).toBe(spacing.gutter);
    expect(layout.chipScrollInset).toBe(spacing.lg);
    expect(layout.chipPeek).toBe(spacing.xl);
    expect(styles.voiceHeroResting.paddingBottom).toBe(spacing.sm);
    expect(styles.headerSettings.minHeight).toBe(layout.touchTarget);
    expect(styles.clearChatButton.borderWidth).toBe(styles.chatHistoryButton.borderWidth);
    expect(styles.clearChatButton.backgroundColor).toBe('transparent');
    expect(styles.chatHistoryButton.backgroundColor).toBe('transparent');
    expect(styles.clearChatButton.borderColor).toBe(styles.chatHistoryButton.borderColor);
    expect(layout.touchTarget).toBe(44);
    expect(styles.askHeading.flexDirection).toBe('column');
    expect(styles.askTitle.alignSelf).toBe('stretch');
    expect(styles.askTitle.textAlign).toBe('left');
    expect('fontFamily' in styles.askTitle).toBe(false);
    expect(styles.headerTitle.fontFamily).toBe(displayFont);
    expect(styles.headerTitle.textAlign).toBe('left');
    expect('maxWidth' in styles.headerTitle).toBe(false);
    expect('maxWidth' in styles.heroTitle).toBe(false);
    expect('maxWidth' in styles.heroBody).toBe(false);
    expect('borderWidth' in styles.privateBadge).toBe(false);
    expect(styles.privateBadge.flexShrink).toBe(0);
    expect(styles.secondaryActionText.flexShrink).toBe(0);
    expect(styles.messageLabel.flexShrink).toBe(0);
    expect(styles.example.paddingVertical).toBe(spacing.sm);
    expect(styles.voiceHero.overflow).toBe('visible');
    expect(layout.headerStackBelow).toBe(360);
    expect(styles.ashaPortraitCollapsed.height).toBe(layout.touchTarget);
    expect(styles.askHeadingActions.flexDirection).toBe('row');
    expect(styles.askHeadingActions.flexWrap).toBe('wrap');
    expect(styles.askHeadingActions.justifyContent).toBe('space-between');
    expect(styles.chatHistorySlot.marginLeft).toBe('auto');
    expect(styles.clearChatButton.minHeight).toBe(layout.touchTarget);
    expect(styles.clearChatButton.flexShrink).toBe(0);
    expect(styles.chatHistoryButton.minHeight).toBe(layout.touchTarget);
    expect(styles.chatHistoryButton.flexShrink).toBe(0);
    expect(styles.example.minHeight).toBe(layout.touchTarget);
    expect(styles.example.flexShrink).toBe(0);
  });

  it.each([1, 1.12, 2])('keeps the chat title off the History row in Chat mode at font scale %s', async (fontScale) => {
    const originalWindow = Dimensions.get('window');
    const originalScreen = Dimensions.get('screen');
    const size = { fontScale, height: 852, scale: 3, width: 393 };
    await act(async () => {
      Dimensions.set({ screen: size, window: size });
      await Promise.resolve();
    });
    try {
      const view = await renderChat();
      const actions = view.getByTestId('ask-asha-actions');
      const accessibilityCompact = fontScale >= layout.accessibilityFontScale;

      expect(StyleSheet.flatten(view.getByTestId('ask-asha-heading-block').props.style).flexDirection).toBe('column');
      if (accessibilityCompact) {
        expect(view.queryByTestId('ask-asha-heading')).toBeNull();
        expect(view.queryByTestId('live-example-chips')).toBeNull();
        await fireEvent.press(view.getByLabelText('Suggestions'));
      } else {
        const heading = view.getByTestId('ask-asha-heading');
        expect(within(heading).getByText('How do I say…?')).toBeTruthy();
        expect(within(heading).queryByText('History')).toBeNull();
      }
      const chips = view.getByTestId('live-example-chips');
      expect(within(actions).getByText('History')).toBeTruthy();
      expect(StyleSheet.flatten(actions.props.style)).toMatchObject({
        flexWrap: 'wrap',
        justifyContent: 'space-between',
      });
      expect(chips.props.horizontal).toBe(true);
      expect(StyleSheet.flatten(chips.props.contentContainerStyle)).toMatchObject({
        flexDirection: 'row',
        paddingRight: layout.chipScrollInset,
      });
      expect(view.getByLabelText('Settings')).toBeTruthy();
      expect(view.queryByLabelText('Clear Asha chat history')).toBeNull();
      expect(StyleSheet.flatten(chips.props.contentContainerStyle).flexWrap).toBeUndefined();
      expect(view.getByRole('button', { name: 'Correct my Hindi' })).toBeTruthy();
      await view.unmount();
      await flushMicrotasks();
    } finally {
      await act(async () => {
        Dimensions.set({ screen: originalScreen, window: originalWindow });
        await Promise.resolve();
      });
    }
  });
});

describe('immersive live conversation design', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockReducedMotion = false;
  });

  it('ignores a keyboard opened on another tab', async () => {
    const listeners = new Map<string, (event?: unknown) => void>();
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, listener: (event?: unknown) => void) => {
      listeners.set(event, listener);
      return { remove: jest.fn() };
    }) as unknown as typeof Keyboard.addListener);
    const scrollToEnd = jest.spyOn(FlatList.prototype, 'scrollToEnd');
    const view = await render(<LiveScreen />);
    try {
      await act(async () => { mockBlurScreen(); });
      scrollToEnd.mockClear();
      await act(async () => {
        expectDefined(listeners.get('keyboardWillShow'))(keyboardEvent(336));
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(scrollToEnd).not.toHaveBeenCalled();
    } finally {
      jest.restoreAllMocks();
      await view.unmount();
      await flushMicrotasks();
    }
  });

  it('auto-scrolls growing live captions in Chat mode when near bottom and respects scroll-up', async () => {
    const scrollToEnd = jest.spyOn(FlatList.prototype, 'scrollToEnd');
    const view = await renderChat();
    const scrollList = (offsetY: number) => {
      view.getByTestId('live-chat-list').props.onScroll({
        nativeEvent: {
          contentOffset: { x: 0, y: offsetY },
          contentSize: { height: 2000, width: 390 },
          layoutMeasurement: { height: 800, width: 390 },
        },
      });
    };
    try {
      await fireVoiceMock(view, 'Create Asha reply');
      // The tail follow retries once on the next frame (16ms, then two frames).
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 80));
      });
      expect(scrollToEnd).toHaveBeenNthCalledWith(1, { animated: false });
      expect(scrollToEnd).toHaveBeenNthCalledWith(2, { animated: false });
      scrollToEnd.mockClear();

      // Near the bottom during an active voice call: growing live captions follow the tail.
      await fireVoiceMock(view, 'Mock realtime ready');
      await act(async () => {
        view.getByTestId('live-chat-list').props.onContentSizeChange();
      });
      expect(scrollToEnd).toHaveBeenCalledWith({ animated: false });
      scrollToEnd.mockClear();

      // Once the reader scrolls up during a live call, live caption growth stays put.
      await act(async () => { scrollList(0); });
      await act(async () => {
        view.getByTestId('live-chat-list').props.onContentSizeChange();
      });
      expect(scrollToEnd).not.toHaveBeenCalled();

      await fireVoiceMock(view, 'Mock realtime disconnected');
      scrollToEnd.mockClear();
      await act(async () => {
        view.getByTestId('live-chat-list').props.onContentSizeChange();
      });
      expect(scrollToEnd).not.toHaveBeenCalled();

      await act(async () => { scrollList(1160); });
      await act(async () => {
        view.getByTestId('live-chat-list').props.onContentSizeChange();
      });
      expect(scrollToEnd).toHaveBeenCalled();
    } finally {
      scrollToEnd.mockRestore();
      await view.unmount();
      await flushMicrotasks();
    }
  });

  it('follows a typed send only after the new message and typing row have rendered', async () => {
    const request = deferred<{ transcript: string; reply: string; language: 'en' }>();
    boloApi.sendMobileChat.mockReturnValue(request.promise);
    const view = await renderChat();
    const tailHadNewTurn: boolean[] = [];
    const scrollToEnd = jest.spyOn(FlatList.prototype, 'scrollToEnd').mockImplementation(() => {
      const list = within(view.getByTestId('live-chat-list'));
      tailHadNewTurn.push(list.queryByLabelText('You: Show this turn.') != null && list.queryByTestId('asha-typing-indicator') != null);
    });
    try {
      await scrollLiveChat(view, 0);
      scrollToEnd.mockClear();
      await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Show this turn.');
      await fireEvent.press(view.getByLabelText('Send message'));

      const list = within(view.getByTestId('live-chat-list'));
      expect(list.getByLabelText('You: Show this turn.')).toBeTruthy();
      expect(list.getByTestId('asha-typing-indicator')).toBeTruthy();
      expect(scrollToEnd).not.toHaveBeenCalled();

      // The two frames also include a tree query in the scroll spy. Wait for
      // both callbacks instead of assuming they run within 50 ms on a busy Mac.
      await waitFor(() => expect(scrollToEnd).toHaveBeenCalledTimes(2));
      expect(scrollToEnd).toHaveBeenNthCalledWith(1, { animated: true });
      expect(scrollToEnd).toHaveBeenNthCalledWith(2, { animated: true });
      expect(tailHadNewTurn).toEqual([true, true]);
    } finally {
      await act(async () => {
        request.resolve({ transcript: '', reply: 'Shown at the tail.', language: 'en' });
        for (let index = 0; index < 12; index += 1) await Promise.resolve();
      });
      scrollToEnd.mockRestore();
      await view.unmount();
      await flushMicrotasks();
    }
  });

  it('ignores a non-drag scroll during the send animation, then honors one after the scroll ends', async () => {
    const request = deferred<{ transcript: string; reply: string; language: 'en' }>();
    boloApi.sendMobileChat.mockReturnValue(request.promise);
    const view = await renderChat();
    const scrollToEnd = jest.spyOn(FlatList.prototype, 'scrollToEnd').mockImplementation(() => undefined);
    try {
      await scrollLiveChat(view, 0);
      scrollToEnd.mockClear();
      await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Watch the animation.');
      await fireEvent.press(view.getByLabelText('Send message'));
      await flushScrollFrames();
      scrollToEnd.mockClear();

      await scrollLiveChat(view, 0, { drag: false });
      await act(async () => {
        request.resolve({ transcript: '', reply: 'Still following.', language: 'en' });
        for (let index = 0; index < 12; index += 1) await Promise.resolve();
      });
      await flushScrollFrames();
      expect(within(view.getByTestId('live-chat-list')).getByLabelText('Asha: Still following.')).toBeTruthy();
      expect(scrollToEnd).toHaveBeenCalled();

      scrollToEnd.mockClear();
      const end = view.getByTestId('live-chat-list').props.onMomentumScrollEnd;
      if (typeof end !== 'function') throw new Error('Expected the live chat list to end momentum.');
      end();
      await scrollLiveChat(view, 0, { drag: false });
      await act(async () => {
        view.getByTestId('live-chat-list').props.onContentSizeChange();
      });
      expect(scrollToEnd).not.toHaveBeenCalled();
    } finally {
      scrollToEnd.mockRestore();
      await view.unmount();
      await flushMicrotasks();
    }
  });

  it('jumps a typed send when motion is reduced', async () => {
    mockReducedMotion = true;
    const request = deferred<{ transcript: string; reply: string; language: 'en' }>();
    boloApi.sendMobileChat.mockReturnValue(request.promise);
    const view = await renderChat();
    const rowVisibleAtScroll: boolean[] = [];
    const scrollToEnd = jest.spyOn(FlatList.prototype, 'scrollToEnd').mockImplementation(() => {
      rowVisibleAtScroll.push(within(view.getByTestId('live-chat-list')).queryByLabelText('You: Quiet send.') != null);
    });
    try {
      await scrollLiveChat(view, 0);
      scrollToEnd.mockClear();
      await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Quiet send.');
      await fireEvent.press(view.getByLabelText('Send message'));
      await flushScrollFrames();

      expect(within(view.getByTestId('live-chat-list')).getByLabelText('You: Quiet send.')).toBeTruthy();
      expect(scrollToEnd).toHaveBeenNthCalledWith(1, { animated: false });
      expect(scrollToEnd).toHaveBeenNthCalledWith(2, { animated: false });
      expect(rowVisibleAtScroll).toEqual([true, true]);
    } finally {
      mockReducedMotion = false;
      await act(async () => {
        request.resolve({ transcript: '', reply: 'Quiet reply.', language: 'en' });
        for (let index = 0; index < 12; index += 1) await Promise.resolve();
      });
      scrollToEnd.mockRestore();
      await view.unmount();
      await flushMicrotasks();
    }
  });

  it('follows an example chip only after its message has rendered', async () => {
    const request = deferred<{ transcript: string; reply: string; language: 'en' }>();
    boloApi.sendMobileChat.mockReturnValue(request.promise);
    const view = await renderChat();
    const chipVisibleAtScroll: boolean[] = [];
    const scrollToEnd = jest.spyOn(FlatList.prototype, 'scrollToEnd').mockImplementation(() => {
      chipVisibleAtScroll.push(within(view.getByTestId('live-chat-list')).queryByLabelText('You: Order tea') != null);
    });
    try {
      await scrollLiveChat(view, 0);
      scrollToEnd.mockClear();
      await fireEvent.press(view.getByRole('button', { name: 'Order tea' }));

      expect(within(view.getByTestId('live-chat-list')).getByLabelText('You: Order tea')).toBeTruthy();
      expect(scrollToEnd).not.toHaveBeenCalled();

      await flushScrollFrames();
      expect(scrollToEnd).toHaveBeenNthCalledWith(1, { animated: true });
      expect(scrollToEnd).toHaveBeenNthCalledWith(2, { animated: true });
      expect(chipVisibleAtScroll).toEqual([true, true]);
    } finally {
      await act(async () => {
        request.resolve({ transcript: '', reply: 'Chai, kripya.', language: 'en' });
        for (let index = 0; index < 12; index += 1) await Promise.resolve();
      });
      scrollToEnd.mockRestore();
      await view.unmount();
      await flushMicrotasks();
    }
  });

  it('does not follow an assistant reply that arrives after the reader scrolls back up', async () => {
    const request = deferred<{ transcript: string; reply: string; language: 'en' }>();
    boloApi.sendMobileChat.mockReturnValue(request.promise);
    const view = await renderChat();
    const scrollToEnd = jest.spyOn(FlatList.prototype, 'scrollToEnd');
    try {
      await scrollLiveChat(view, 0);
      await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Ask from the top.');
      await fireEvent.press(view.getByLabelText('Send message'));
      await flushScrollFrames();
      scrollToEnd.mockClear();

      await scrollLiveChat(view, 0);
      await act(async () => {
        request.resolve({ transcript: '', reply: 'Reply below the fold.', language: 'en' });
        await new Promise((resolve) => setTimeout(resolve, 50));
      });

      expect(within(view.getByTestId('live-chat-list')).getByLabelText('Asha: Reply below the fold.')).toBeTruthy();
      expect(scrollToEnd).not.toHaveBeenCalled();
    } finally {
      scrollToEnd.mockRestore();
      await view.unmount();
      await flushMicrotasks();
    }
  });

  it('does not follow a realtime voice turn while the reader is away from the tail', async () => {
    const scrollToEnd = jest.spyOn(FlatList.prototype, 'scrollToEnd');
    const view = await renderChat();
    try {
      await scrollLiveChat(view, 0);
      scrollToEnd.mockClear();
      await fireVoiceMock(view, 'Create Asha reply');
      await flushScrollFrames();

      const list = within(view.getByTestId('live-chat-list'));
      expect(list.getByLabelText('You: Namaste')).toBeTruthy();
      expect(list.getByLabelText('Asha: Hello there.')).toBeTruthy();
      expect(scrollToEnd).not.toHaveBeenCalled();
    } finally {
      scrollToEnd.mockRestore();
      await view.unmount();
      await flushMicrotasks();
    }
  });

  it('does not follow an unrelated voice turn after a failed send while scrolled up', async () => {
    boloApi.sendMobileChat.mockRejectedValueOnce(new Error('Asha is unavailable.'));
    const view = await renderChat();
    const scrollToEnd = jest.spyOn(FlatList.prototype, 'scrollToEnd');
    try {
      await scrollLiveChat(view, 0);
      scrollToEnd.mockClear();
      await fireEvent.changeText(view.getByLabelText('Message Asha'), 'This send fails.');
      await fireEvent.press(view.getByLabelText('Send message'));
      await flushScrollFrames();

      const list = within(view.getByTestId('live-chat-list'));
      expect(list.queryByLabelText('You: This send fails.')).toBeNull();
      expect(view.getByText('Asha is unavailable.')).toBeTruthy();
      scrollToEnd.mockClear();
      await scrollLiveChat(view, 0);

      await fireVoiceMock(view, 'Create Asha reply');
      await flushScrollFrames();
      expect(list.getByLabelText('You: Namaste')).toBeTruthy();
      expect(list.getByLabelText('Asha: Hello there.')).toBeTruthy();
      expect(scrollToEnd).not.toHaveBeenCalled();
    } finally {
      scrollToEnd.mockRestore();
      await view.unmount();
      await flushMicrotasks();
    }
  });

  it('does not follow the tail when a send is rejected', async () => {
    const scrollToEnd = jest.spyOn(FlatList.prototype, 'scrollToEnd');
    const view = await renderChat();
    try {
      await fireVoiceMock(view, 'Mock realtime ready');
      await scrollLiveChat(view, 0);
      scrollToEnd.mockClear();
      await act(async () => {
        getOnPress(view.getByRole('button', { name: 'Order tea' }))();
        await new Promise((resolve) => setTimeout(resolve, 50));
      });

      expect(boloApi.sendMobileChat).not.toHaveBeenCalled();
      expect(within(view.getByTestId('live-chat-list')).queryByLabelText('You: Order tea')).toBeNull();
      expect(scrollToEnd).not.toHaveBeenCalled();
    } finally {
      scrollToEnd.mockRestore();
      await view.unmount();
      await flushMicrotasks();
    }
  });

  it('uses the Warm Editorial Studio voice-first hierarchy and cleanly switches to Chat mode', async () => {
    const originalWindow = Dimensions.get('window');
    const originalScreen = Dimensions.get('screen');
    const phone = { ...originalWindow, fontScale: 1, height: 852, width: 393 };
    await act(async () => {
      Dimensions.set({ screen: { ...originalScreen, ...phone }, window: phone });
      await Promise.resolve();
    });
    const view = await render(<LiveScreen />);
    try {
      expect(view.getByText('Asha')).toBeTruthy();
      expect(view.getByTestId('asha-mode-toggle')).toBeTruthy();
      expect(view.getByTestId('asha-voice-dock')).toBeTruthy();
      expect(view.getByTestId('open-live-translate')).toBeTruthy();
      expect(view.getByTestId('asha-voice-orb').props.accessibilityLabel).toBe('Start a voice conversation');
      expect(view.getByLabelText('Open transcript')).toBeTruthy();
      expect(view.getByText('Ready when you are')).toBeTruthy();
      expect(view.getByText('Tap Asha to start talking with her.')).toBeTruthy();
      expect(view.queryByTestId('live-caption-label-badge')).toBeNull();
      expect(view.queryByTestId('live-input-caption')).toBeNull();
      expect(view.queryByTestId('live-output-caption')).toBeNull();
      // In Voice mode, chat list and composer stay tucked away until Chat mode is opened.
      expect(view.queryByTestId('live-chat-list')).toBeNull();
      expect(view.queryByLabelText('Message Asha')).toBeNull();

      await fireEvent.press(view.getByLabelText('Mock realtime connecting'));
      expect(view.getByText('Connecting to Asha')).toBeTruthy();
      expect(view.getByText('Connecting… · Cancel on right')).toBeTruthy();
      await fireEvent.press(view.getByLabelText('Mock realtime recording'));
      expect(view.getByText('Your microphone is on')).toBeTruthy();
      expect(view.getByText('Tap mic to mute · End call on right')).toBeTruthy();
      expect(view.getByTestId('asha-end-call')).toBeTruthy();
      await fireEvent.press(view.getByLabelText('Mock realtime ready'));
      expect(view.getByText('Tap mic to unmute · End call on right')).toBeTruthy();
      await fireEvent.press(view.getByLabelText('Mock realtime responding'));
      expect(view.getByText('Asha is speaking')).toBeTruthy();
      expect(view.getByText('Tap mic to unmute · End call on right')).toBeTruthy();
      await fireEvent.press(view.getByLabelText('Mock realtime disconnected'));
      expect(view.queryByTestId('asha-end-call')).toBeNull();

      await fireEvent.press(view.getByLabelText('Create Asha reply'));
      // Switch to Chat mode to read the saved voice reply and access typed coaching.
      await openChat(view);
      expect(view.getByLabelText('Asha: Hello there.')).toBeTruthy();
      expect(view.getByTestId('composer-mic-toggle').props.accessibilityLabel).toBe('Start a voice conversation');
      expect(view.getByLabelText('Message Asha')).toBeTruthy();
      // Suggestion chips collapse behind a compact Suggestions button once a conversation exists.
      expect(view.queryByTestId('live-example-chips')).toBeNull();
      await fireEvent.press(view.getByTestId('asha-suggestions'));
      expect(view.getByTestId('live-example-chips')).toBeTruthy();
      expect(view.getByRole('button', { name: 'Order tea' })).toBeTruthy();
      expect(view.getByRole('button', { name: 'Correct my Hindi' })).toBeTruthy();
      await fireEvent.press(view.getByTestId('asha-suggestions-hide'));
      expect(view.queryByTestId('live-example-chips')).toBeNull();
    } finally {
      await view.unmount();
      await flushMicrotasks();
      await act(async () => {
        Dimensions.set({ screen: originalScreen, window: originalWindow });
        await Promise.resolve();
      });
    }
  });

  it('keeps History, Minimize, large-text scrolling, and active voice calls intact across Voice and Chat modes', async () => {
    const originalWindow = Dimensions.get('window');
    const originalScreen = Dimensions.get('screen');
    const large = { ...originalWindow, fontScale: 2, height: 852, width: 393 };
    mockFloatingAvailable = true;
    mockFloatingVoice = {
      disconnect: jest.fn(),
      finishTurn: jest.fn(),
      microphoneEnabled: false,
      startTurn: jest.fn(),
      status: 'disconnected',
    };
    await act(async () => {
      Dimensions.set({ screen: { ...originalScreen, ...large }, window: large });
      await Promise.resolve();
    });
    const view = await render(<LiveScreen />);
    try {
      // Voice stage renders inside a ScrollView so large accessibility text scrolls vertically.
      const voiceStage = view.getByTestId('live-voice-controls');
      expect(voiceStage.props.showsVerticalScrollIndicator).toBe(false);
      // History is directly reachable from Voice mode too.
      const voiceHistory = view.getByLabelText('Open Asha chat history');
      await fireEvent.press(voiceHistory);
      expect(mockRouterPush).toHaveBeenCalledWith('/chat-history');

      // Start a live call and verify Minimize stays reachable at large text in both Voice and Chat modes.
      await fireEvent.press(view.getByLabelText('Mock realtime recording'));
      expect(view.getByTestId('asha-end-call')).toBeTruthy();
      expect(view.getByLabelText('Minimize Asha')).toBeTruthy();

      // Switching Voice -> Chat -> Voice mid-call never drops the live session.
      await openChat(view);
      expect(view.getByLabelText('Minimize Asha')).toBeTruthy();
      expect(view.getByTestId('composer-mic-toggle').props.accessibilityLabel).toBe('Mute microphone');
      await fireEvent.press(view.getByTestId('asha-mode-voice'));
      expect(view.getByTestId('asha-end-call')).toBeTruthy();
      expect(view.getByText('Your microphone is on')).toBeTruthy();
    } finally {
      mockFloatingAvailable = false;
      mockFloatingVoice = null;
      await view.unmount();
      await flushMicrotasks();
      await act(async () => {
        Dimensions.set({ screen: originalScreen, window: originalWindow });
        await Promise.resolve();
      });
    }
  });

  it('hides caption cards until speech starts, then shows the latest line', async () => {
    const view = await render(<LiveScreen />);

    await fireEvent.press(view.getByLabelText('Mock realtime connecting'));
    expect(view.queryByTestId('live-output-caption')).toBeNull();
    expect(view.queryByTestId('live-input-caption')).toBeNull();
    await fireEvent.press(view.getByLabelText('Mock realtime ready'));
    expect(view.queryByText('Your words appear here as you speak.')).toBeNull();
    expect(view.queryByText('Asha’s words appear here as she speaks.')).toBeNull();
    await fireEvent.press(view.getByLabelText('Mock learner transcript'));
    expect(view.getByTestId('live-input-caption').props.children).toBe('Namaste, meraa naam Chris hai.');
    expect(view.queryByTestId('live-output-caption')).toBeNull();
    await fireEvent.press(view.getByLabelText('Mock realtime disconnected'));
    expect(view.queryByText('Live Asha caption')).toBeNull();

    await view.unmount();
    await flushMicrotasks();
  });

  it('keeps both replay speeds on every Hindi Asha bubble after an English follow-up', async () => {
    const view = await render(<LiveScreen />);
    await fireEvent.press(view.getByLabelText('Mock realtime recording'));
    await fireEvent.press(view.getByLabelText('Mock Hindi followed by English coaching'));
    await fireEvent.press(view.getByLabelText('Mock realtime disconnected'));
    await openChat(view);

    for (const control of ['repeat', 'slower']) {
      expect(view.getByTestId(`chat-${control}-first`)).toBeTruthy();
      expect(view.getByTestId(`chat-${control}-packing`)).toBeTruthy();
      expect(view.queryByTestId(`chat-${control}-learner`)).toBeNull();
      expect(view.queryByTestId(`chat-${control}-prompt`)).toBeNull();
    }
    await fireEvent.press(view.getByTestId('chat-slower-packing'));
    expect(speech.speakText).toHaveBeenLastCalledWith('The way you say it is "paiking kaise chal rahee hai?"', expect.any(AbortSignal), 0.72, undefined, 'playback', true);
    await view.unmount();
  });

  it('shows each line once after a call ends: in the chat, not again as a caption', async () => {
    const view = await render(<LiveScreen />);

    await fireEvent.press(view.getByLabelText('Mock realtime recording'));
    await fireEvent.press(view.getByLabelText('Mock overlapping captions'));
    expect(view.getByTestId('live-input-caption').props.children).toBe('I speak Hindi');
    await fireEvent.press(view.getByLabelText('Mock realtime disconnected'));
    expect(view.queryByTestId('live-input-caption')).toBeNull();
    expect(view.queryByTestId('live-output-caption')).toBeNull();
    await openChat(view);
    expect(view.getByLabelText('You: I speak Hindi')).toBeTruthy();

    await view.unmount();
    await flushMicrotasks();
  });

  it('underlines a word Asha corrected during a live call, in the learner\u2019s own voice line', async () => {
    const view = await render(<LiveScreen />);
    await fireEvent.press(view.getByLabelText('Mock realtime recording'));
    await fireEvent.press(view.getByLabelText('Mock overlapping captions'));
    // The correction tool reports after the learner's line is already in the transcript.
    await act(async () => {
      liveCorrections.addLiveCorrection({ youSaid: { romanized: 'speak' }, say: { devanagari: 'बोलता', romanized: 'bolta', english: 'speak' } });
    });
    expect(appState.__appendChatMessagesMock).toHaveBeenLastCalledWith(expect.arrayContaining([
      expect.objectContaining({ id: 'you-overlap', role: 'you', text: 'I speak Hindi', corrections: [expect.objectContaining({ youSaid: { romanized: 'speak' } })] }),
    ]));
    // Still on the call: the chat transcript is usable and the word opens its card.
    await openChat(view);
    await fireEvent.press(view.getByTestId('chat-corrected-word-you-overlap-0'));
    expect(within(view.getByTestId('chat-inline-correction-you-overlap-0')).getByText('bolta')).toBeTruthy();
    liveCorrections.resetLiveCorrections();
    await view.unmount();
    await flushMicrotasks();
  });

  it('keeps the latest speaker when a snapshot still ends on the other person', async () => {
    const view = await render(<LiveScreen />);

    await fireEvent.press(view.getByLabelText('Mock realtime recording'));
    await fireEvent.press(view.getByLabelText('Mock overlapping captions'));

    expect(view.getByTestId('live-input-caption').props.children).toBe('I speak Hindi');
    expect(view.queryByTestId('live-output-caption')).toBeNull();

    await view.unmount();
    await flushMicrotasks();
  });

  it('shows learner transcription and then Asha captions while the voice turn is in progress', async () => {
    const view = await render(<LiveScreen />);

    await fireEvent.press(view.getByLabelText('Mock realtime recording'));
    await fireEvent.press(view.getByLabelText('Mock learner transcript'));
    expect(view.getByTestId('live-input-caption')).toBeTruthy();
    expect(view.getByText('Namaste, meraa naam Chris hai.')).toBeTruthy();

    await fireEvent.press(view.getByLabelText('Mock realtime responding'));
    await fireEvent.press(view.getByLabelText('Mock Asha transcript'));
    expect(view.queryByTestId('live-input-caption')).toBeNull();
    expect(view.getByTestId('live-output-caption')).toBeTruthy();
    expect(view.getByText('Namaste Chris, aap kaise hain?')).toBeTruthy();

    await view.unmount();
    await flushMicrotasks();
  });

  it('keeps a compact mute control beside the composer after messages exist and keeps the voice session mounted across Voice/Chat switches', async () => {
    const view = await render(<LiveScreen />);

    const portrait = view.getByTestId('asha-header-portrait');
    expect(StyleSheet.flatten(portrait.props.style)).toEqual(expect.objectContaining({ height: 148, width: 148 }));
    expect(view.getAllByText('Asha portrait')).toHaveLength(1);
    expect(view.getByTestId('asha-voice-orb').props.accessibilityLabel).toBe('Start a voice conversation');

    await fireEvent.press(view.getByLabelText('Create Asha reply'));
    await fireEvent.press(view.getByLabelText('Mock realtime ready'));
    expect(within(view.getByTestId('asha-voice-status')).getByText('MUTED · PRIVATE')).toBeTruthy();

    await openChat(view);
    const unmute = view.getByTestId('composer-mic-toggle');
    expect(unmute.props.accessibilityLabel).toBe('Unmute microphone');
    expect(unmute.props.accessibilityHint).toBe('Mutes or unmutes your microphone.');
    expect(within(view.getByTestId('live-chat-list')).queryByTestId('composer-mic-toggle')).toBeNull();
    await fireEvent.press(unmute);
    expect(view.getByTestId('composer-mic-toggle').props.accessibilityLabel).toBe('Mute microphone');

    await view.unmount();
    await flushMicrotasks();
  });

  it('hides the composer mic when a floating session has no voice controls', async () => {
    mockFloatingAvailable = true;
    try {
      const view = await renderChat();
      boloApi.sendMobileChat.mockResolvedValueOnce({ transcript: '', reply: 'Hello there.', language: 'en' });
      await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Need a conversation first.');
      await fireEvent.press(view.getByLabelText('Send message'));
      await flushMicrotasks();

      expect(view.getByLabelText('Asha: Hello there.')).toBeTruthy();
      expect(view.queryByTestId('asha-header-portrait', { includeHiddenElements: true })).toBeTruthy();
      expect(view.queryByLabelText('Create Asha reply', { includeHiddenElements: true })).toBeNull();
      expect(view.queryByTestId('composer-mic-toggle')).toBeNull();
      expect(view.queryByLabelText('Connect with Asha')).toBeNull();
      expect(view.queryByText('Live microphone')).toBeNull();
      await view.unmount();
      await flushMicrotasks();
    } finally {
      mockFloatingAvailable = false;
      boloApi.sendMobileChat.mockReset();
    }
  });

  it('clears a stale voice error when the next recording actually starts', async () => {
    const view = await render(<LiveScreen />);

    await fireEvent.press(view.getByLabelText('Mock realtime error'));
    expect(view.getByText('I didn’t receive enough audio.').props.accessibilityRole).toBe('alert');

    await fireEvent.press(view.getByLabelText('Mock realtime ready'));
    expect(view.getByText('I didn’t receive enough audio.')).toBeTruthy();

    await fireEvent.press(view.getByLabelText('Mock realtime recording'));
    expect(view.queryByText('I didn’t receive enough audio.')).toBeNull();

    await view.unmount();
    await flushMicrotasks();
  });

  it('shows Devanagari voice turns with one romanization each while announcing Romanized text', async () => {
    const displayReply = romanizeDevanagari(longDevanagariReply);
    const view = await render(<LiveScreen />);

    await fireEvent.press(view.getByLabelText('Create long Devanagari Asha reply'));
    await openChat(view);

    // The default script preference is "both": Devanagari in Tiro, then exactly one romanization per run.
    const message = view.getByLabelText(`Asha: ${displayReply}`);
    expect(lineText(message)).toBe('आप कैसे हैं (Aap kaise hain)? धन्यवाद, आशा (Dhanyavaad, Asha)। ज़रूर (Zaroor)। आप कैसे हैं (Aap kaise hain)? धन्यवाद, आशा (Dhanyavaad, Asha)। ज़रूर (Zaroor)।');
    expect(lineText(message).match(/Zaroor/gu)).toHaveLength(2);
    expect(view.getAllByText('ज़रूर')[0]?.props.accessibilityLanguage).toBe('hi-IN');
    expect(view.queryByDisplayValue(longDevanagariReply)).toBeNull();
    const learnerLine = expectDefined(view.getAllByLabelText(/^You: /u).find((candidate) => lineText(candidate).includes('क्रिस')));
    expect(lineText(learnerLine)).toMatch(/^मेरा नाम क्रिस है \([A-Za-z ]+\)।$/u);
    expect(String(learnerLine.props.accessibilityLabel)).not.toMatch(/[\u0900-\u097F]/u);
    // The bubble is sized by a hidden Text twin, never by a pinned input height
    // that can go stale after a narrow first layout.
    const inputStyle = StyleSheet.flatten(message.props.style);
    expect(inputStyle.height).toBeUndefined();
    expect(inputStyle.position).toBe('absolute');
    expect(message.props.onContentSizeChange).toBeUndefined();
    // The sizer itself must exist, stay invisible, and stay out of the
    // accessibility tree, so removing it fails this test.
    // The nested Devanagari span is what the query matches; the sizer is its hidden parent Text.
    const sizer = view.getAllByText(/आप कैसे हैं/u, { includeHiddenElements: true })
      .map((span) => {
        let node = span.parent;
        while (node && StyleSheet.flatten(node.props.style)?.opacity !== 0) node = node.parent;
        return node;
      })
      .find(Boolean);
    if (!sizer) throw new Error('The hidden sizer Text for the Asha message was not rendered.');
    expect(sizer.props.accessibilityElementsHidden).toBe(true);
    expect(sizer.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(speech.preloadSpeech).not.toHaveBeenCalled();

    await view.unmount();
    await flushMicrotasks();
  });

  it('stops an active caption animation before applying reduced motion', async () => {
    const stopAnimation = jest.spyOn(Animated.Value.prototype, 'stopAnimation');
    const view = await render(<LiveScreen />);

    await fireEvent.press(view.getByLabelText('Mock realtime recording'));
    await fireEvent.press(view.getByLabelText('Mock learner transcript'));
    mockReducedMotion = true;
    await act(async () => {
      view.rerender(<LiveScreen />);
      await Promise.resolve();
    });

    expect(stopAnimation).toHaveBeenCalled();
    await view.unmount();
    await flushMicrotasks();
  });

  it('compresses the Chat header on short iPhones so the transcript remains above the composer', async () => {
    const originalWindow = Dimensions.get('window');
    const originalScreen = Dimensions.get('screen');
    const compactSize = { fontScale: 1, height: 667, scale: 1, width: 375 };
    await act(async () => {
      Dimensions.set({ screen: compactSize, window: compactSize });
      await Promise.resolve();
    });
    try {
      const view = await renderChat();
      const sheetStyle = StyleSheet.flatten(view.getByTestId('ask-asha-sheet').props.style);
      const headingStyle = StyleSheet.flatten(view.getByTestId('ask-asha-heading').props.style);

      expect(sheetStyle.gap).toBe(4);
      expect(sheetStyle.paddingTop).toBe(4);
      expect(headingStyle.gap).toBe(0);
      await view.unmount();
      await flushMicrotasks();
    } finally {
      await act(async () => {
        Dimensions.set({ screen: originalScreen, window: originalWindow });
        await Promise.resolve();
      });
    }
  });

  it('reflows the Asha header before medium Dynamic Type can clip it on a narrow iPhone', async () => {
    const originalWindow = Dimensions.get('window');
    const originalScreen = Dimensions.get('screen');
    const enlargedNarrowSize = { fontScale: 1.25, height: 844, scale: 1, width: 320 };
    await act(async () => {
      Dimensions.set({ screen: enlargedNarrowSize, window: enlargedNarrowSize });
      await Promise.resolve();
    });
    try {
      const view = await render(<LiveScreen />);
      const topbar = view.getByTestId('asha-header-topbar');
      const topbarStyle = StyleSheet.flatten(topbar.props.style);
      const header = within(topbar);

      expect(topbarStyle.flexDirection).toBe('column');
      expect(topbarStyle.paddingRight).toBe(0);
      expect(header.getByText('Asha').props.numberOfLines).toBeUndefined();
      await view.unmount();
      await flushMicrotasks();
    } finally {
      await act(async () => {
        Dimensions.set({ screen: originalScreen, window: originalWindow });
        await Promise.resolve();
      });
    }
  });

  it.each([320, 393])('keeps a row layout on a %ipt phone at the default text size', async (width) => {
    const originalWindow = Dimensions.get('window');
    const originalScreen = Dimensions.get('screen');
    const phone = { fontScale: 1, height: 852, scale: 3, width };
    await act(async () => {
      Dimensions.set({ screen: phone, window: phone });
      await Promise.resolve();
    });
    try {
      const view = await render(<LiveScreen />);
      const topbarStyle = StyleSheet.flatten(view.getByTestId('asha-header-topbar').props.style);
      const titleStyle = StyleSheet.flatten(view.getByText('Asha').props.style);

      expect(topbarStyle.flexDirection).toBe('row');
      expect(topbarStyle.flexWrap).toBe(width === 320 ? 'wrap' : undefined);
      expect(titleStyle.textAlign).toBe('left');
      expect(titleStyle.fontFamily).toBe(displayFont);
      expect(view.getByTestId('asha-mode-voice')).toBeTruthy();
      expect(view.getByTestId('asha-mode-chat')).toBeTruthy();
      expect(view.getByTestId('asha-language-pill')).toBeTruthy();
      await view.unmount();
      await flushMicrotasks();
    } finally {
      await act(async () => {
        Dimensions.set({ screen: originalScreen, window: originalWindow });
        await Promise.resolve();
      });
    }
  });

  it('keeps only the title in the fixed header while typing at the largest text size', async () => {
    const originalWindow = Dimensions.get('window');
    const originalScreen = Dimensions.get('screen');
    const largest = { fontScale: 3.12, height: 852, scale: 3, width: 393 };
    const listeners = new Map<string, (event?: unknown) => void>();
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, listener: (event?: unknown) => void) => {
      listeners.set(event, listener);
      return { remove: jest.fn() };
    }) as unknown as typeof Keyboard.addListener);
    await act(async () => {
      Dimensions.set({ screen: largest, window: largest });
      await Promise.resolve();
    });
    try {
      const view = await renderChat();
      expect(view.getByLabelText('Settings')).toBeTruthy();
      expect(view.getByTestId('asha-language-pill')).toBeTruthy();

      await act(async () => { expectDefined(listeners.get('keyboardWillShow'))(keyboardEvent(336)); });
      expect(within(view.getByTestId('asha-header-topbar')).getByText('Asha')).toBeTruthy();
      expect(view.queryByLabelText('Settings')).toBeNull();
      expect(view.queryByTestId('asha-language-pill')).toBeNull();
      expect(view.queryByTestId('asha-mode-toggle')).toBeNull();

      await act(async () => { expectDefined(listeners.get('keyboardWillHide'))(); });
      expect(view.getByLabelText('Settings')).toBeTruthy();
      expect(view.getByTestId('asha-language-pill')).toBeTruthy();
      await view.unmount();
      await flushMicrotasks();
    } finally {
      await act(async () => {
        Dimensions.set({ screen: originalScreen, window: originalWindow });
        await Promise.resolve();
      });
    }
  });

  it('wraps header labels at the largest text size and keeps Chat composer reachable', async () => {
    const originalWindow = Dimensions.get('window');
    const originalScreen = Dimensions.get('screen');
    const largest = { fontScale: 3.12, height: 852, scale: 3, width: 393 };
    await act(async () => {
      Dimensions.set({ screen: largest, window: largest });
      await Promise.resolve();
    });
    try {
      const view = await renderChat();
      const topbar = view.getByTestId('asha-header-topbar');
      const topbarStyle = StyleSheet.flatten(topbar.props.style);
      const title = within(topbar).getByText('Asha');

      expect(topbarStyle.flexDirection).toBe('row');
      expect(topbarStyle.flexWrap).toBe('wrap');
      expect(title.props.maxFontSizeMultiplier).toBe(layout.headerFontScaleCap);
      expect(view.queryByText('How do I say…?')).toBeNull();
      expect(view.getByLabelText('Asha: Hi! Tell me what you would like to practice. Choose English or Hindi for my replies above.')).toBeTruthy();
      expect(view.getByLabelText('Suggestions')).toBeTruthy();
      expect(view.queryByTestId('live-example-chips')).toBeNull();
      expect(StyleSheet.flatten(view.getByLabelText('Message Asha').props.style).minHeight).toBe(
        (typeScale.body.lineHeight ?? 0) * Math.min(3.12, layout.composerFontScaleCap) * layout.composerLines + spacing.lg * 2 + layout.composerLineSlack,
      );
      expect(view.getByLabelText('Message Asha').props.maxFontSizeMultiplier).toBe(layout.composerFontScaleCap);
      expect(StyleSheet.flatten(view.getByTestId('composer-mic-toggle').props.style).alignSelf).toBe('flex-end');
      expect(StyleSheet.flatten(view.getByLabelText('Send message').props.style).alignSelf).toBe('flex-end');

      await fireVoiceMock(view, 'Create Asha reply');
      expect(view.getByText('Clear chat')).toBeTruthy();
      expect(view.getByText('History')).toBeTruthy();
      expect(view.getByLabelText('Settings')).toBeTruthy();
      await view.unmount();
      await flushMicrotasks();
    } finally {
      await act(async () => {
        Dimensions.set({ screen: originalScreen, window: originalWindow });
        await Promise.resolve();
      });
    }
  });

  it('collapses the Ask Asha heading while the chat thread is scrolled and restores it at the top', async () => {
    const originalWindow = Dimensions.get('window');
    const originalScreen = Dimensions.get('screen');
    const phone = { ...originalWindow, fontScale: 1, height: 852, width: 393 };
    await act(async () => {
      Dimensions.set({ screen: { ...originalScreen, ...phone }, window: phone });
      await Promise.resolve();
    });
    const view = await renderChat();
    const scrollList = (offsetY: number) => {
      view.getByTestId('live-chat-list').props.onScroll({
        nativeEvent: {
          contentOffset: { x: 0, y: offsetY },
          contentSize: { height: 1600, width: 393 },
          layoutMeasurement: { height: 700, width: 393 },
        },
      });
    };

    try {
      expect(view.getByText('How do I say…?')).toBeTruthy();
      await act(async () => { scrollList(layout.headerCollapseOffset + 8); });
      expect(view.queryByText('How do I say…?')).toBeNull();
      await act(async () => { scrollList(0); });
      expect(view.getByText('How do I say…?')).toBeTruthy();
    } finally {
      await view.unmount();
      await flushMicrotasks();
      await act(async () => {
        Dimensions.set({ screen: originalScreen, window: originalWindow });
        await Promise.resolve();
      });
    }
  });

  it('expands a scrolled header in the same update that clears the chat', async () => {
    const originalWindow = Dimensions.get('window');
    const originalScreen = Dimensions.get('screen');
    const phone = { ...originalWindow, fontScale: 1, height: 852, width: 393 };
    await act(async () => {
      Dimensions.set({ screen: { ...originalScreen, ...phone }, window: phone });
      await Promise.resolve();
    });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await renderChat();
    try {
      await fireVoiceMock(view, 'Create Asha reply');
      await act(async () => {
        view.getByTestId('live-chat-list').props.onScroll({
          nativeEvent: {
            contentOffset: { x: 0, y: layout.headerCollapseOffset + 8 },
            contentSize: { height: 1600, width: 393 },
            layoutMeasurement: { height: 700, width: 393 },
          },
        });
      });
      expect(view.queryByText('How do I say…?')).toBeNull();
      await fireEvent.press(view.getByLabelText('Clear Asha chat history'));
      const confirmPrompt = alert.mock.calls.findLast(([title]) => title === 'Clear Asha chat?');
      const clearAction = (confirmPrompt?.[2] as { text?: string; onPress?: () => void }[] | undefined)
        ?.find(({ text }) => text === 'Clear chat');
      await act(async () => {
        clearAction?.onPress?.();
        await Promise.resolve();
      });
      expect(view.getByText('How do I say…?')).toBeTruthy();
      expect(view.queryByLabelText('Clear Asha chat history')).toBeNull();
    } finally {
      alert.mockRestore();
      await view.unmount();
      await flushMicrotasks();
      await act(async () => {
        Dimensions.set({ screen: originalScreen, window: originalWindow });
        await Promise.resolve();
      });
    }
  });
});

describe('generated-message reporting', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('deduplicates an in-flight report and permits a retry after failure', async () => {
    const firstRequest = deferred<{ reported: true }>();
    boloApi.reportGeneratedMessage
      .mockImplementationOnce(() => firstRequest.promise)
      .mockResolvedValueOnce({ reported: true });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    await pressReplyAction(view, /Report reply:/u);

    const firstReason = (alert.mock.calls[0]?.[2] as { onPress?: () => void }[] | undefined)?.[0]?.onPress;
    await act(async () => {
      firstReason?.();
      firstReason?.();
      await Promise.resolve();
    });

    expect(boloApi.reportGeneratedMessage).toHaveBeenCalledTimes(1);
    expect(view.getByText('Reporting\u2026')).toBeTruthy();

    await act(async () => {
      firstRequest.reject(new Error('Network unavailable.'));
      await firstRequest.promise.catch(() => undefined);
    });
    expect(view.queryByText('Reporting\u2026')).toBeNull();
    expect(alert).toHaveBeenCalledWith('Could not send report', 'Network unavailable.');

    await openMoreMenu(view);
    expect(view.getByLabelText(/Report reply:/u).props.accessibilityState).toEqual({ disabled: false });
    await fireEvent.press(view.getByLabelText(/Report reply:/u));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, SHEET_EXIT_FALLBACK_MS + 20));
    });
    const retryPrompt = alert.mock.calls.findLast(([title]) => title === 'Report Asha\u2019s reply');
    const retryReason = (retryPrompt?.[2] as { onPress?: () => void }[] | undefined)?.[0]?.onPress;
    await act(async () => {
      retryReason?.();
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });

    expect(boloApi.reportGeneratedMessage).toHaveBeenCalledTimes(2);
    expect(view.getByText('Reported')).toBeTruthy();
    await view.unmount();
    await flushMicrotasks();
    alert.mockRestore();
  }, 20_000);

  it('aborts an in-flight report when the screen unmounts', async () => {
    const request = deferred<{ reported: true }>();
    let reportSignal: AbortSignal | undefined;
    boloApi.reportGeneratedMessage.mockImplementation((_input: unknown, signal: AbortSignal) => {
      reportSignal = signal;
      return request.promise;
    });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    await pressReplyAction(view, /Report reply:/u);
    const reason = (alert.mock.calls[0]?.[2] as { onPress?: () => void }[] | undefined)?.[0]?.onPress;
    await act(async () => {
      reason?.();
      await Promise.resolve();
    });

    await view.unmount();
    expect(reportSignal?.aborted).toBe(true);
    request.resolve({ reported: true });
    await flushMicrotasks();
    expect(alert).not.toHaveBeenCalledWith('Report received', expect.any(String));
    alert.mockRestore();
  });
});

describe('offline capture and queued reports', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockOutboxEntries = [];
    mockOutboxClassification = 'permanent';
  });

  it('shows a setup error on the Asha screen when the live URL is missing, and switches to typing via Type to Asha', async () => {
    boloApi.liveVoiceConfigError.mockReturnValue('Live voice isn’t available right now. You can still type to Asha.');
    const view = await render(<LiveScreen />);
    const card = view.getByTestId('live-voice-config-error');
    expect(card.props.accessibilityRole).toBe('alert');
    const cardStyle = StyleSheet.flatten(card.props.style);
    expect(cardStyle.backgroundColor).toBe(lightColors.paper);
    expect(cardStyle.borderColor).toBe(lightColors.brand);
    const title = view.getByText('Voice isn’t set up');
    expect(StyleSheet.flatten(title.props.style).fontFamily).toBe(displayFont);
    expect(title.props.maxFontSizeMultiplier).toBe(layout.headerFontScaleCap);
    const body = view.getByText('Live voice isn’t available right now. You can still type to Asha.');
    expect(body.props.maxFontSizeMultiplier).toBe(layout.headerFontScaleCap);
    const hindi = view.getByText('आवाज़ तैयार नहीं');
    expect(hindi.props.accessibilityLanguage).toBe('hi-IN');
    expect(StyleSheet.flatten(hindi.props.style).fontFamily).toBe('Tiro Devanagari Hindi');
    expect(hindi.props.maxFontSizeMultiplier).toBe(layout.headerFontScaleCap);
    expect(StyleSheet.flatten(hindi.props.style).fontSize).toBe(typeScale.body.fontSize);
    const voice = view.getByLabelText('Asha voice, unavailable');
    expect(voice.props.accessibilityState).toEqual({ disabled: true });
    expect(StyleSheet.flatten(voice.props.style).opacity).toBe(layout.voiceUnavailableOpacity);
    expect(view.getByText('VOICE OFF')).toBeTruthy();
    expect(view.queryByText('Tap Asha to start talking with her.')).toBeNull();
    expect(view.queryByRole('button', { name: 'Talk with Asha' })).toBeNull();
    const voiceOrb = view.getByTestId('asha-voice-orb');
    expect(voiceOrb.props.accessibilityState).toEqual({ disabled: true });
    const focus = jest.spyOn(TextInput.prototype, 'focus').mockImplementation(() => undefined);
    await fireEvent.press(view.getByTestId('type-to-asha'));
    expect(view.getByLabelText('Message Asha')).toBeTruthy();
    const composerMic = view.getByTestId('composer-mic-toggle');
    expect(composerMic.props.accessibilityState).toEqual({ disabled: true });
    expect(StyleSheet.flatten(composerMic.props.style).opacity).toBe(layout.voiceUnavailableOpacity);
    expect(focus).toHaveBeenCalled();
    focus.mockRestore();
    await view.unmount();
  });

  it('hides Talk with Asha when voice is off and opens consent from Type to Asha', async () => {
    mockAiConsent = false;
    boloApi.liveVoiceConfigError.mockReturnValue('Live voice isn’t available right now. You can still type to Asha.');
    const view = await render(<LiveScreen />);
    expect(view.queryByRole('button', { name: 'Talk with Asha' })).toBeNull();
    const portrait = view.getByLabelText('Asha voice, unavailable');
    expect(portrait.props.accessibilityState).toEqual({ disabled: true });
    expect(StyleSheet.flatten(portrait.props.style).opacity).toBe(layout.voiceUnavailableOpacity);
    expect(portrait.props.accessibilityRole).toBeUndefined();
    expect(view.queryByTestId('mock-ai-consent-gate')).toBeNull();
    await fireEvent.press(view.getByRole('button', { name: 'Type to Asha' }));
    expect(view.getByTestId('mock-ai-consent-gate')).toBeTruthy();
    expect(view.getByText('Before chatting with Asha')).toBeTruthy();
    expect(view.getByText('Enable Asha coaching')).toBeTruthy();
    mockAiConsent = true;
    await view.rerender(<LiveScreen />);
    expect(view.getByTestId('message-asha-input')).toBeTruthy();
    expect(view.queryByLabelText('Mock realtime recording')).toBeNull();
    await view.unmount();
  });

  it('explains that live voice needs a connection only when a transport failure or timeout stops a call from starting', async () => {
    const view = await render(<LiveScreen />);
    await fireEvent.press(view.getByLabelText('Mock realtime offline'));
    expect(view.getByText('Bolo is unavailable right now. Check your connection and try again.')).toBeTruthy();
    expect(view.queryByLabelText('Go to today’s lesson')).toBeNull();

    await fireEvent.press(view.getByLabelText('Mock realtime connecting'));
    await fireEvent.press(view.getByLabelText('Mock realtime offline'));
    const notice = view.getByText('Asha couldn’t connect just now. Check your connection and try again. Lessons and saved phrases work offline.');
    expect(notice.props.accessibilityRole).toBe('alert');
    const link = view.getByLabelText('Go to today’s lesson');
    expect(link.props.accessibilityRole).toBe('link');
    await fireEvent.press(link);
    expect(mockRouterPush).toHaveBeenCalledWith('/');

    await fireEvent.press(view.getByLabelText('Mock realtime timeout'));
    expect(view.getByText('Asha couldn’t connect just now. Check your connection and try again. Lessons and saved phrases work offline.')).toBeTruthy();

    // A missing Live URL, a rejected payload, and offline-sounding wording with another kind keep their own copy.
    await fireEvent.press(view.getByLabelText('Mock realtime unconfigured'));
    expect(view.getByText('Live voice isn’t available right now. You can still type to Asha.')).toBeTruthy();
    expect(view.queryByLabelText('Go to today’s lesson')).toBeNull();
    await fireEvent.press(view.getByLabelText('Mock realtime offline wording'));
    expect(view.getByText('Bolo is unavailable right now. Check your connection and try again.')).toBeTruthy();
    expect(view.queryByLabelText('Go to today’s lesson')).toBeNull();
    await view.unmount();
  });

  it('saves the chat on screen to Chat history before a new call clears it', async () => {
    chatArchive.archiveAshaChat.mockClear();
    const view = await render(<LiveScreen />);
    await fireEvent.press(view.getByLabelText('Create Asha reply'));
    await act(async () => {
      await mockVoiceButtonProps.onConnectionStart?.(new AbortController().signal);
    });
    expect(chatArchive.archiveAshaChat).toHaveBeenCalledTimes(1);
    expect(chatArchive.archiveAshaChat.mock.calls[0]?.[0]).toEqual(expect.arrayContaining([expect.objectContaining({ role: 'asha', text: 'Hello there.' })]));
    expect(chatArchive.archiveAshaChat.mock.invocationCallOrder[0]).toBeLessThan(appState.__clearChatHistoryMock.mock.invocationCallOrder.at(-1) ?? 0);
    await view.unmount();
  });

  it('continues the chat on screen when a call starts from the Chat mic, and sends it as context', async () => {
    chatArchive.archiveAshaChat.mockClear();
    appState.__clearChatHistoryMock.mockClear();
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    await fireEvent.press(view.getByTestId('composer-mic-toggle'));
    await act(async () => {
      await mockVoiceButtonProps.onConnectionStart?.(new AbortController().signal);
    });
    expect(chatArchive.archiveAshaChat).not.toHaveBeenCalled();
    expect(appState.__clearChatHistoryMock).not.toHaveBeenCalled();
    expect(view.getByLabelText('Asha: Hello there.')).toBeTruthy();
    expect(mockVoiceButtonProps.getHistory?.()).toEqual(expect.arrayContaining([{ role: 'asha', text: 'Hello there.' }]));

    // A later call started some other way (the Voice tab) still begins fresh.
    await act(async () => {
      await mockVoiceButtonProps.onConnectionStart?.(new AbortController().signal);
    });
    expect(chatArchive.archiveAshaChat).toHaveBeenCalledTimes(1);
    expect(mockVoiceButtonProps.getHistory?.()).toBeUndefined();
    await view.unmount();
  });

  it('drops the Chat mic continuation when the microphone is denied, so a later Voice call starts fresh', async () => {
    chatArchive.archiveAshaChat.mockClear();
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    await fireEvent.press(view.getByTestId('composer-mic-toggle'));
    await fireVoiceMock(view, 'Show microphone denied');
    await act(async () => {
      await mockVoiceButtonProps.onConnectionStart?.(new AbortController().signal);
    });
    expect(chatArchive.archiveAshaChat).toHaveBeenCalledTimes(1);
    expect(mockVoiceButtonProps.getHistory?.()).toBeUndefined();
    await view.unmount();
  });

  it('New chat saves the chat to Chat history, empties the screen, and keeps saved chats', async () => {
    chatArchive.archiveAshaChat.mockClear();
    chatArchive.deleteAllAshaChats.mockClear();
    appState.__clearChatHistoryMock.mockClear();
    const view = await renderChat();
    expect(view.queryByLabelText('Start a new chat with Asha')).toBeNull();
    await fireVoiceMock(view, 'Create Asha reply');
    await fireEvent.press(view.getByLabelText('Start a new chat with Asha'));
    await flushMicrotasks();
    expect(chatArchive.archiveAshaChat).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ text: 'Hello there.' })]),
      expect.any(Function),
    );
    expect(appState.__clearChatHistoryMock).toHaveBeenCalledTimes(1);
    expect(chatArchive.deleteAllAshaChats).not.toHaveBeenCalled();
    expect(sessionLog.clearAshaSessionContent).not.toHaveBeenCalled();
    expect(view.queryByLabelText('Asha: Hello there.')).toBeNull();
    await view.unmount();
  });

  it('opens Voice from a voice shortcut without losing the current chat or draft', async () => {
    const view = await renderChat();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'one more question');
    await act(async () => { mockChatSwitchListeners.forEach((listener) => listener('voice')); });
    expect(view.getByTestId('asha-voice-orb')).toBeTruthy();
    expect(appState.__clearChatHistoryMock).not.toHaveBeenCalled();
    await fireEvent.press(view.getByTestId('asha-mode-chat'));
    expect(view.getByLabelText('Message Asha').props.value).toBe('one more question');
    await view.unmount();
  });

  it('keeps a failed suggestion ready to resend without overwriting a different draft', async () => {
    const view = await renderChat();
    boloApi.sendMobileChat.mockRejectedValueOnce(new Error('Offline'));
    await fireEvent.press(view.getByRole('button', { name: 'Order tea' }));
    await flushMicrotasks();
    expect(view.getByLabelText('Message Asha').props.value).toBe('Order tea');
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'My own question');
    boloApi.sendMobileChat.mockRejectedValueOnce(new Error('Offline'));
    await fireEvent.press(view.getByRole('button', { name: 'Be polite' }));
    await flushMicrotasks();
    expect(view.getByLabelText('Message Asha').props.value).toBe('My own question');
    await view.unmount();
  });

  it('keeps the current chat if New chat cannot save it to history', async () => {
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    appState.__clearChatHistoryMock.mockClear();
    chatArchive.archiveAshaChat.mockResolvedValueOnce(false);
    await fireEvent.press(view.getByLabelText('Start a new chat with Asha'));
    await flushMicrotasks();
    expect(appState.__clearChatHistoryMock).not.toHaveBeenCalled();
    expect(view.getByLabelText('Asha: Hello there.')).toBeTruthy();
    expect(view.getByText('A new chat could not be started. Please try again.')).toBeTruthy();
    await view.unmount();
  });

  it('drops a typed reply still on its way when Chat history swaps in a past chat', async () => {
    let finish!: (value: { reply: string; language: 'en' }) => void;
    boloApi.sendMobileChat.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const view = await renderChat();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'An old question');
    await fireEvent.press(view.getByLabelText('Send message'));
    await flushMicrotasks();
    const signal = boloApi.sendMobileChat.mock.calls.at(-1)?.[1] as AbortSignal;
    expect(signal.aborted).toBe(false);
    await act(async () => { mockChatSwitchListeners.forEach((listener) => listener()); });
    expect(signal.aborted).toBe(true);
    await act(async () => { finish({ reply: 'A late answer', language: 'en' }); });
    await flushMicrotasks();
    expect(view.queryByLabelText('Asha: A late answer')).toBeNull();
    expect(view.queryByLabelText(/An old question/u)).toBeNull();
    expect(view.getByLabelText('Message Asha').props.editable).toBe(true);
    await view.unmount();
    expect(mockChatSwitchListeners.size).toBe(0);
  });

  it('spaces Clear chat, New chat and History evenly, and keeps History on the right when it is alone', async () => {
    const view = await renderChat();
    // Empty chat: History is the only button and stays at the right edge.
    expect(StyleSheet.flatten(view.getByTestId('ask-asha-history-slot').props.style).marginLeft).toBe('auto');
    await fireVoiceMock(view, 'Create Asha reply');
    // Three buttons: no auto margin, so the row's space-between gives equal gaps.
    expect(StyleSheet.flatten(view.getByTestId('ask-asha-actions').props.style).justifyContent).toBe('space-between');
    expect(StyleSheet.flatten(view.getByTestId('ask-asha-history-slot').props.style).marginLeft).toBe(0);
    await view.unmount();
  });

  it('waits for session log recovery before resetting chat for a new conversation', async () => {
    let finishRecovery!: () => void;
    mockRecoveryPending = new Promise<void>((resolve) => { finishRecovery = resolve; });
    const view = await render(<LiveScreen />);
    await fireEvent.press(view.getByLabelText('Create Asha reply'));
    let settled = false;
    let connection!: Promise<void> | void;
    await act(async () => {
      connection = mockVoiceButtonProps.onConnectionStart?.(new AbortController().signal);
      void Promise.resolve(connection).then(() => { settled = true; });
      await flushMicrotasks();
    });
    expect(sessionLog.ensureAshaSessionLogLoaded).toHaveBeenCalled();
    expect(appState.__clearChatHistoryMock).not.toHaveBeenCalled();
    expect(settled).toBe(false);
    await act(async () => {
      finishRecovery();
      await connection;
    });
    expect(appState.__clearChatHistoryMock).toHaveBeenCalledTimes(1);
    mockRecoveryPending = null;
    await view.unmount();
  });

  it('keeps the transcript and shows an interrupted banner after a lost connection until the next session starts', async () => {
    const view = await renderChat();
    await fireVoiceMock(view, 'Mock realtime connecting');
    await flushMicrotasks();
    await fireVoiceMock(view, 'Mock realtime ready');
    await fireVoiceMock(view, 'Create Asha reply');
    expect(view.queryByTestId('live-interrupted-banner')).toBeNull();

    await fireVoiceMock(view, 'Mock session interrupted');
    const banner = view.getByTestId('live-interrupted-banner');
    expect(within(banner).getByText('Connection lost. This conversation is saved on your device.')).toBeTruthy();
    expect(banner.props.accessibilityLiveRegion).toBe('polite');
    expect(view.getByLabelText('Asha: Hello there.')).toBeTruthy();

    await fireVoiceMock(view, 'Mock session starting');
    expect(view.queryByTestId('live-interrupted-banner')).toBeNull();
    await view.unmount();
  });

  it('queues a report that fails without a connection and shows its progress on the reply', async () => {
    mockOutboxClassification = 'transient';
    boloApi.reportGeneratedMessage.mockRejectedValueOnce(new Error('Bolo is unavailable right now. Check your connection and try again.'));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    await pressReplyAction(view, /Report reply:/u);
    const reason = (alert.mock.calls[0]?.[2] as { onPress?: () => void }[] | undefined)?.[1]?.onPress;
    await act(async () => {
      reason?.();
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    // The clear generation captured before the first attempt travels with the enqueue.
    expect(outbox.syncOutbox.enqueue).toHaveBeenCalledWith({ kind: 'report_message', payload: { message: 'Hello there.', reason: 'incorrect_or_misleading', messageId: 'live-asha' } }, { generation: mockOutboxGeneration });
    expect(alert).toHaveBeenCalledWith('Report saved', 'It will be sent when you’re back online.');
    expect(alert).not.toHaveBeenCalledWith('Could not send report', expect.any(String));

    mockOutboxEntries = [queuedEntry()];
    await act(async () => { view.rerender(<LiveScreen />); });
    const waiting = view.getByLabelText(/Report queued:/u);
    expect(within(waiting).getByText('Waiting to send')).toBeTruthy();
    expect(waiting.props.accessibilityState).toEqual({ disabled: true });

    mockOutboxEntries = [{ ...mockOutboxEntries[0]!, state: 'failed', lastError: 'Bolo stopped retrying after too many attempts.' }];
    await act(async () => { view.rerender(<LiveScreen />); });
    expect(view.getByText('Couldn’t send')).toBeTruthy();
    await pressReplyAction(view, /Retry report:/u);
    expect(outbox.syncOutbox.retry).toHaveBeenCalledWith('entry-1');
    await pressReplyAction(view, /Discard report:/u);
    expect(outbox.syncOutbox.discard).toHaveBeenCalledWith('entry-1');

    mockOutboxEntries = [];
    await act(async () => { view.rerender(<LiveScreen />); });
    await openMoreMenu(view);
    expect(view.getByLabelText(/Report reply:/u).props.accessibilityState).toMatchObject({ disabled: false });
    expect(alert).not.toHaveBeenCalledWith('Report received', expect.any(String));
    await view.unmount();
    alert.mockRestore();
  });

  it('carries the Retry-After of the first attempt into the queued report', async () => {
    mockOutboxClassification = 'transient';
    boloApi.reportGeneratedMessage.mockRejectedValueOnce(Object.assign(new Error('Slow down'), { retryAfterMs: 60 * 60 * 1000 }));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    await pressReplyAction(view, /Report reply:/u);
    const reason = (alert.mock.calls[0]?.[2] as { onPress?: () => void }[] | undefined)?.[1]?.onPress;
    await act(async () => {
      reason?.();
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    // A 429 cooldown from the screen's own attempt must hold for the outbox's first retry too.
    expect(outbox.syncOutbox.enqueue).toHaveBeenCalledWith(expect.objectContaining({ kind: 'report_message' }), { generation: mockOutboxGeneration, retryAfterMs: 60 * 60 * 1000 });
    expect(alert).toHaveBeenCalledWith('Report saved', 'It will be sent when you’re back online.');
    await view.unmount();
    alert.mockRestore();
  });

  it('associates a queued report with the saved session that holds the reply', async () => {
    mockOutboxClassification = 'transient';
    sessionLog.findAshaSessionIdForRow.mockReturnValueOnce('session-7');
    boloApi.reportGeneratedMessage.mockRejectedValueOnce(new Error('offline'));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    await pressReplyAction(view, /Report reply:/u);
    const reason = (alert.mock.calls[0]?.[2] as { onPress?: () => void }[] | undefined)?.[1]?.onPress;
    await act(async () => {
      reason?.();
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    expect(sessionLog.findAshaSessionIdForRow).toHaveBeenCalledWith('live-asha');
    expect(outbox.syncOutbox.enqueue).toHaveBeenCalledWith({ kind: 'report_message', sessionId: 'session-7', payload: { message: 'Hello there.', reason: 'incorrect_or_misleading', messageId: 'live-asha' } }, { generation: mockOutboxGeneration });
    await view.unmount();
    alert.mockRestore();
  });

  it('lists queued reports whose reply is no longer on screen, with Retry and Discard', async () => {
    mockOutboxEntries = [
      queuedEntry({ id: 'orphan-failed', state: 'failed', lastError: 'Bolo stopped retrying after too many attempts.', payload: { message: 'An earlier reply that was cleared.', reason: 'incorrect_or_misleading', messageId: 'gone-row' } }),
      queuedEntry({ id: 'typed', payload: { message: 'A typed reply without a row id.', reason: 'unsafe_or_inappropriate' } }),
    ];
    const view = await renderChat();
    const list = view.getByTestId('queued-reports');
    expect(within(list).getByRole('header', { name: 'Reports waiting to send' })).toBeTruthy();
    expect(within(list).getAllByTestId('queued-report-row')).toHaveLength(2);
    expect(within(list).getByText(/Couldn’t send\. Bolo stopped retrying/u)).toBeTruthy();
    expect(within(list).getByText(/Waiting to send\./u)).toBeTruthy();
    await fireEvent.press(view.getByLabelText(/^Retry report: An earlier reply/u));
    expect(outbox.syncOutbox.retry).toHaveBeenCalledWith('orphan-failed');
    await fireEvent.press(view.getByLabelText(/^Discard report: A typed reply/u));
    expect(outbox.syncOutbox.discard).toHaveBeenCalledWith('typed');

    // Once the reply is on screen again, its report shows on the row instead of in the list.
    mockOutboxEntries = [queuedEntry()];
    await act(async () => { view.rerender(<LiveScreen />); });
    expect(view.queryByTestId('queued-reports')).toBeTruthy();
    await fireVoiceMock(view, 'Create Asha reply');
    expect(view.queryByTestId('queued-reports')).toBeNull();
    expect(view.getByLabelText(/Report queued:/u)).toBeTruthy();
    await view.unmount();
  });

  it('marks a queued report as received only when the outbox reports its delivery, not when it merely disappears', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const entry = queuedEntry();
    mockOutboxEntries = [entry];
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    expect(view.getByText('Waiting to send')).toBeTruthy();
    // Removed without a delivery (consent withdrawn, data deleted, or discarded elsewhere): not received.
    mockOutboxEntries = [];
    await act(async () => { view.rerender(<LiveScreen />); });
    expect(view.queryByText('Reported')).toBeNull();
    expect(alert).not.toHaveBeenCalledWith('Report received', expect.any(String));
    // An explicit delivery is.
    await act(async () => {
      mockDeliveredListeners.forEach((listener) => listener(entry));
    });
    expect(view.getByText('Reported')).toBeTruthy();
    // The provider announces a delivery once for the whole app; a screen must not repeat it.
    expect(alert).not.toHaveBeenCalledWith('Report received', expect.any(String));
    await view.unmount();
    expect(mockDeliveredListeners.size).toBe(0);
    alert.mockRestore();
  });

  it('still reports a permanent failure immediately', async () => {
    boloApi.reportGeneratedMessage.mockRejectedValueOnce(new Error('Bad request'));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    await pressReplyAction(view, /Report reply:/u);
    const reason = (alert.mock.calls[0]?.[2] as { onPress?: () => void }[] | undefined)?.[0]?.onPress;
    await act(async () => {
      reason?.();
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    expect(outbox.syncOutbox.enqueue).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith('Could not send report', 'Bad request');
    await view.unmount();
    alert.mockRestore();
  });

  it('links to the last saved session from the Asha screen', async () => {
    const view = await renderChat();
    const link = view.getByLabelText('Open Asha chat history');
    expect(link.props.accessibilityRole).toBe('button');
    expect(StyleSheet.flatten(link.props.style).minHeight).toBeGreaterThanOrEqual(44);
    await fireEvent.press(link);
    expect(mockRouterPush).toHaveBeenCalledWith('/chat-history');
    await view.unmount();
  });
});

describe('typed live coaching request control', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('keeps an unsent draft when switching conversations without an active send', async () => {
    const view = await renderChat();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'How do I ask for water?');
    await act(async () => { cancelPendingChatRequests(); });
    expect(view.getByLabelText('Message Asha').props.value).toBe('How do I ask for water?');
    expect(boloApi.sendMobileChat).not.toHaveBeenCalled();
    await view.unmount();
  });

  it.each(['withdraw consent', 'rotate identifier', 'clear chat'])('drops a delayed response after %s while away from Asha', async (action) => {
    const request = deferred<{ transcript: string; reply: string; language: 'en' }>();
    boloApi.sendMobileChat.mockReturnValueOnce(request.promise);
    const view = await renderChat();
    try {
      await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Private question');
      await fireEvent.press(view.getByLabelText('Send message'));
      const signal = boloApi.sendMobileChat.mock.calls[0]?.[1] as AbortSignal;
      await act(async () => { mockBlurScreen(); });
      expect(signal.aborted).toBe(false);
      if (action === 'clear chat') {
        await act(async () => { cancelPendingChatRequests(); });
      } else {
        if (action === 'withdraw consent') mockAiConsent = false;
        else mockClientId = 'client-87654321';
        await view.rerender(<LiveScreen />);
      }
      expect(signal.aborted).toBe(true);
      if (action === 'withdraw consent') {
        expect(view.queryByLabelText('Message Asha')).toBeNull();
        mockAiConsent = true;
        await view.rerender(<LiveScreen />);
      }
      expect(view.getByLabelText('Message Asha').props.value).toBe('');
      expect(view.getByLabelText('Message Asha').props.editable).toBe(true);
      await act(async () => { request.resolve({ transcript: '', reply: 'Reply arrived too late', language: 'en' }); });
      expect(appState.__appendChatMessagesMock).not.toHaveBeenCalled();
      expect(appState.__markLiveTurnMock).not.toHaveBeenCalled();
      expect(speech.preloadSpeech).not.toHaveBeenCalled();
      expect(speech.speakText).not.toHaveBeenCalled();
      expect(view.queryByLabelText('You: Private question')).toBeNull();
    } finally {
      mockAiConsent = true;
      mockClientId = 'client-12345678';
      await view.unmount();
    }
  });

  it('opens the current chat from Voice without canceling an answer in that same chat', async () => {
    const request = deferred<{ transcript: string; reply: string; language: 'en' }>();
    boloApi.sendMobileChat.mockReturnValueOnce(request.promise);
    const view = await renderChat();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Is this the same chat?');
    await fireEvent.press(view.getByLabelText('Send message'));
    await fireEvent.press(view.getByTestId('asha-mode-voice'));
    await act(async () => { mockChatSwitchListeners.forEach((listener) => listener('current')); });
    expect(view.getByTestId('live-chat-list')).toBeTruthy();
    expect((boloApi.sendMobileChat.mock.calls[0]?.[1] as AbortSignal).aborted).toBe(false);
    await act(async () => { request.resolve({ transcript: '', reply: 'Yes, same chat.', language: 'en' }); });
    expect(view.getByLabelText('Asha: Yes, same chat.')).toBeTruthy();
    await view.unmount();
  });

  it('announces pending work and the completed Asha reply', async () => {
    const request = deferred<{ transcript: string; reply: string; language: 'en' }>();
    boloApi.sendMobileChat.mockReturnValue(request.promise);
    const view = await renderChat();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Please help with this sentence.');
    await fireEvent.press(view.getByLabelText('Send message'));

    expect(view.getByText('Asha is thinking\u2026').props.accessibilityLiveRegion).toBe('polite');
    await act(async () => {
      request.resolve({ transcript: '', reply: 'Here is an announced correction.', language: 'en' });
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    expect(view.getByLabelText('Asha: Here is an announced correction.').props.accessibilityLiveRegion).toBe('polite');
    await view.unmount();
    await flushMicrotasks();
  });

  it('retains a failed draft for retry without persisting a learner-only turn', async () => {
    boloApi.sendMobileChat.mockRejectedValueOnce(new Error('Asha is unavailable.'));
    const view = await renderChat();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Do not leave this orphaned.');
    await fireEvent.press(view.getByLabelText('Send message'));
    await flushMicrotasks();

    expect(appState.__appendChatMessagesMock).not.toHaveBeenCalled();
    expect(view.queryByText('Do not leave this orphaned.')).toBeNull();
    expect(view.getByText('Asha is unavailable.').props.accessibilityRole).toBe('alert');
    expect(view.getByLabelText('Message Asha').props.value).toBe('Do not leave this orphaned.');
    expect(view.getByLabelText('Send message').props.accessibilityState.disabled).toBe(false);

    boloApi.sendMobileChat.mockResolvedValueOnce({ transcript: '', reply: 'The retry worked.', language: 'en' });
    await fireEvent.press(view.getByLabelText('Send message'));
    await flushMicrotasks();
    expect(boloApi.sendMobileChat).toHaveBeenCalledTimes(2);
    expect(boloApi.sendMobileChat).toHaveBeenLastCalledWith(expect.objectContaining({
      text: 'Do not leave this orphaned.', messages: [],
    }), expect.any(AbortSignal));
    expect(appState.__appendChatMessagesMock).toHaveBeenCalledTimes(1);
    expect(view.getByLabelText('Message Asha').props.value).toBe('');
    expect(view.getByLabelText('Asha: The retry worked.')).toBeTruthy();
    await view.unmount();
    await flushMicrotasks();
  });

  it('allows one request and persists the completed learner/Asha pair atomically', async () => {
    const request = deferred<{ transcript: string; reply: string; language: 'en' }>();
    boloApi.sendMobileChat.mockReturnValue(request.promise);
    const view = await renderChat();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Please correct this.');
    const send = view.getByLabelText('Send message');
    const onPress = getOnPress(send);

    await act(async () => {
      onPress();
      onPress();
      await Promise.resolve();
    });
    expect(boloApi.sendMobileChat).toHaveBeenCalledTimes(1);
    expect(boloApi.sendMobileChat.mock.calls[0][0]).toEqual(expect.objectContaining({ messages: [] }));
    expect(appState.__appendChatMessagesMock).not.toHaveBeenCalled();
    expect(view.getByLabelText('You: Please correct this.')).toBeTruthy();
    expect(view.getByLabelText('Message Asha').props.value).toBe('Please correct this.');

    await act(async () => {
      request.resolve({ transcript: '', reply: 'Here is the correction.', language: 'en' });
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    expect(appState.__appendChatMessagesMock).toHaveBeenCalledTimes(1);
    expect(appState.__appendChatMessagesMock).toHaveBeenCalledWith([
      expect.objectContaining({ role: 'you', text: 'Please correct this.' }),
      expect.objectContaining({ role: 'asha', text: 'Here is the correction.', language: 'en' }),
    ]);
    expect(view.getByLabelText('You: Please correct this.')).toBeTruthy();
    expect(view.getByLabelText('Asha: Here is the correction.')).toBeTruthy();
    expect(view.getByLabelText('Message Asha').props.value).toBe('');
    await view.unmount();
    await flushMicrotasks();
  });

  it('lets the learner type during playback and stop it without losing the next draft', async () => {
    const playback = deferred<void>();
    boloApi.sendMobileChat.mockResolvedValueOnce({ transcript: '', reply: 'A longer reply.', language: 'en' });
    speech.speakText.mockReturnValueOnce(playback.promise);
    const view = await renderChat();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'What is chai?');
    await fireEvent.press(view.getByLabelText('Send message'));
    await flushMicrotasks();
    const signal = speech.speakText.mock.calls.at(-1)?.[1] as AbortSignal;
    expect(signal.aborted).toBe(false);
    expect(view.getByLabelText('Message Asha').props.editable).toBe(true);
    expect(view.getByLabelText('Message Asha').props.value).toBe('');
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'How much?');
    expect(view.getByLabelText('Send message').props.accessibilityState.disabled).toBe(false);
    await fireEvent.press(view.getByTestId('chat-stop-audio'));
    expect(signal.aborted).toBe(true);
    expect(view.getByLabelText('Message Asha').props.value).toBe('How much?');
    expect(view.queryByTestId('chat-stop-audio')).toBeNull();
    playback.resolve();
    await view.unmount();
  });

  it('stops a phrase card without losing the draft or letting an old clip stop a new one', async () => {
    const first = deferred<void>();
    const second = deferred<void>();
    boloApi.sendMobileChat.mockResolvedValueOnce({
      transcript: '', language: 'en', reply: 'You can say Namaste.',
      structured: { version: 1, phrases: [{ devanagari: 'नमस्ते', romanized: 'Namaste', english: 'Hello' }] },
    });
    const view = await renderChat();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'How do I greet someone?');
    await fireEvent.press(view.getByLabelText('Send message'));
    await flushMicrotasks();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'A follow-up');
    const reply = appState.__appendChatMessagesMock.mock.calls[0][0][1].id as string;
    speech.speakText.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await fireEvent.press(view.getByTestId(`chat-phrase-${reply}-0-listen`));
    const phraseSignal = speech.speakText.mock.calls.at(-1)?.[1] as AbortSignal;
    expect(phraseSignal.aborted).toBe(false);
    await fireEvent.press(view.getByTestId(`chat-repeat-${reply}`));
    const replySignal = speech.speakText.mock.calls.at(-1)?.[1] as AbortSignal;
    expect(phraseSignal.aborted).toBe(true);
    first.resolve();
    await flushMicrotasks();
    expect(replySignal.aborted).toBe(false);
    await fireEvent.press(view.getByTestId('chat-stop-audio'));
    expect(replySignal.aborted).toBe(true);
    expect(view.getByLabelText('Message Asha').props.value).toBe('A follow-up');
    second.resolve();
    await view.unmount();
  });

  it('re-enables the next voice turn only after typed-reply playback settles', async () => {
    const playback = deferred<void>();
    boloApi.sendMobileChat.mockResolvedValueOnce({ transcript: '', reply: 'Wait until my reply finishes.', language: 'en' });
    speech.speakText.mockReturnValueOnce(playback.promise);
    const view = await renderChat();

    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Can I speak after this?');
    await fireEvent.press(view.getByLabelText('Send message'));
    await flushMicrotasks();

    expect(view.getByLabelText('Create Asha reply', { includeHiddenElements: true }).props.accessibilityState).toEqual({ disabled: true });
    expect(view.queryByLabelText('Connect with Asha')).toBeNull();

    await act(async () => {
      playback.resolve();
      await flushMicrotasks();
    });

    expect(view.getByLabelText('Create Asha reply', { includeHiddenElements: true }).props.accessibilityState).toEqual({ disabled: false });
    expect(view.queryByLabelText('Connect with Asha')).toBeNull();
    await view.unmount();
    await flushMicrotasks();
  });

  it('aborts without persisting the local learner message when the screen unmounts before a reply', async () => {
    const request = deferred<{ transcript: string; reply: string; language: 'en' }>();
    let requestSignal: AbortSignal | undefined;
    boloApi.sendMobileChat.mockImplementation((_input: unknown, signal: AbortSignal) => {
      requestSignal = signal;
      return request.promise;
    });
    const view = await renderChat();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Pending during unmount.');
    await fireEvent.press(view.getByLabelText('Send message'));
    await view.unmount();
    expect(requestSignal?.aborted).toBe(true);
    expect(appState.__appendChatMessagesMock).not.toHaveBeenCalled();
    request.resolve({ transcript: '', reply: 'Too late after unmount.', language: 'en' });
    await flushMicrotasks();
    expect(appState.__appendChatMessagesMock).not.toHaveBeenCalled();
  });

  it('underlines a corrected word in the learner line, toggles its card, and replays Asha at both speeds', async () => {
    boloApi.sendMobileChat.mockResolvedValueOnce({
      transcript: '',
      reply: 'Nice try. With a waiter say daaliye.',
      language: 'en',
      structured: {
        version: 1,
        intro: 'Nice try. With a waiter say daaliye.',
        corrections: [{ youSaid: { romanized: 'daalo' }, say: { devanagari: 'डालिए', romanized: 'daaliye', english: 'please put' }, note: 'daalo is for friends.' }],
      },
    });
    const view = await renderChat();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'chai mein cheeni kam daalo');
    await fireEvent.press(view.getByLabelText('Send message'));
    await flushMicrotasks();

    const learnerId = appState.__appendChatMessagesMock.mock.calls[0][0][0].id as string;
    const ashaId = appState.__appendChatMessagesMock.mock.calls[0][0][1].id as string;
    // The correction lives in the learner's line, not as a separate table in Asha's reply.
    expect(view.queryByTestId(`chat-correction-${ashaId}-0`)).toBeNull();
    const word = view.getByTestId(`chat-corrected-word-${learnerId}-0`);
    expect(view.queryByTestId(`chat-inline-correction-${learnerId}-0`)).toBeNull();
    await fireEvent.press(word);
    expect(within(view.getByTestId(`chat-inline-correction-${learnerId}-0`)).getByText('daaliye')).toBeTruthy();
    await fireEvent.press(view.getByTestId(`chat-corrected-word-${learnerId}-0`));
    expect(view.queryByTestId(`chat-inline-correction-${learnerId}-0`)).toBeNull();

    speech.speakText.mockClear();
    await fireEvent.press(view.getByTestId(`chat-repeat-${ashaId}`));
    expect(speech.speakText).toHaveBeenLastCalledWith('Nice try. With a waiter say daaliye.', expect.any(AbortSignal), 1, undefined, 'playback', true);
    await fireEvent.press(view.getByTestId(`chat-slower-${ashaId}`));
    expect(speech.speakText).toHaveBeenLastCalledWith('Nice try. With a waiter say daaliye.', expect.any(AbortSignal), 0.72, undefined, 'playback', true);
    await view.unmount();
  });

  it('preserves both messages when only reply playback fails', async () => {
    boloApi.sendMobileChat.mockResolvedValueOnce({ transcript: '', reply: 'The text reply succeeded.', language: 'en' });
    speech.speakText.mockRejectedValueOnce(new Error('Voice playback failed.'));
    const view = await renderChat();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Keep this completed turn.');
    await fireEvent.press(view.getByLabelText('Send message'));
    await flushMicrotasks();

    expect(appState.__appendChatMessagesMock).toHaveBeenCalledTimes(1);
    expect(appState.__appendChatMessagesMock).toHaveBeenCalledWith([
      expect.objectContaining({ role: 'you', text: 'Keep this completed turn.' }),
      expect.objectContaining({ role: 'asha', text: 'The text reply succeeded.', language: 'en' }),
    ]);
    expect(view.getByLabelText('You: Keep this completed turn.')).toBeTruthy();
    expect(view.getByLabelText('Asha: The text reply succeeded.')).toBeTruthy();
    expect(view.getByLabelText('Message Asha').props.value).toBe('');
    expect(view.getByLabelText('Send message').props.accessibilityState.disabled).toBe(true);
    expect(speech.speakText).toHaveBeenCalledWith(
      'The text reply succeeded.',
      expect.any(AbortSignal),
      1,
      undefined,
      'playback',
      true,
    );
    const playbackError = view.getByText('Asha replied, but the voice audio could not play. Voice playback failed.');
    expect(playbackError.props.accessibilityRole).toBe('alert');
    await view.unmount();
    await flushMicrotasks();
  });
});

describe('live coaching state', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('offers Live Translate as its own screen, with no translation controls or captions inside a coaching call', async () => {
    const view = await render(<LiveScreen />);

    // Live Translate is a separate screen reached from one entry on the resting Asha screen.
    expect(view.getAllByText(/Live translate/iu)).toHaveLength(1);
    await fireEvent.press(view.getByTestId('open-live-translate'));
    expect(mockRouterPush).toHaveBeenCalledWith('/live-translate');
    expect(view.queryByText(/English live caption/iu)).toBeNull();
    expect(view.queryByLabelText(/live translation/iu)).toBeNull();
    expect(view.getByLabelText('Open transcript')).toBeTruthy();

    await view.unmount();
    await flushMicrotasks();
  });

  it('selects a transcript excerpt and saves Romanized text with its English meaning', async () => {
    boloApi.prepareSavedPhraseFromText.mockResolvedValueOnce({
      hi: 'आप कैसे हैं?',
      latin: 'Aap kaise hain?',
      en: 'How are you?',
    });
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');

    const message = view.getByLabelText('Asha: Hello there.');
    expect(message.props.readOnly).toBe(true);
    await fireEvent(message, 'selectionChange', { nativeEvent: { selection: { start: 0, end: 5 } } });
    // Losing focus collapses the native selection before the adjacent button
    // receives its press. The last non-empty highlighted range must survive.
    await fireEvent(message, 'selectionChange', { nativeEvent: { selection: { start: 5, end: 5 } } });
    await fireEvent.press(view.getByLabelText('Save phrase: Hello there.'));
    expect(view.getByLabelText('Selected transcript text').props.value).toBe('Hello');
    expect(view.getByText('Only the words you highlighted were copied here. Adjust them if needed, then let Bolo prepare the phrase details.')).toBeTruthy();
    await fireEvent.changeText(view.getByLabelText('Selected transcript text'), 'Aap kaise hain?');
    await fireEvent.press(view.getByRole('button', { name: 'Add Romanized + English' }));
    await flushMicrotasks();

    expect(boloApi.prepareSavedPhraseFromText).toHaveBeenCalledWith({
      clientId: 'client-12345678',
      text: 'Aap kaise hain?',
    }, expect.any(AbortSignal));
    expect(view.getByLabelText('Romanized Hindi phrase').props.value).toBe('Aap kaise hain?');
    expect(view.getByLabelText('Hindi phrase').props.value).toBe('आप कैसे हैं?');
    expect(view.getByLabelText('English phrase meaning').props.value).toBe('How are you?');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const save = view.getByRole('button', { name: 'Save phrase' });
    await fireEvent.press(save);
    await fireEvent.press(save);

    expect(appState.__togglePhraseMock).toHaveBeenCalledWith({
      hi: 'आप कैसे हैं?',
      latin: 'Aap kaise hain?',
      en: 'How are you?',
    });
    expect(appState.__togglePhraseMock).toHaveBeenCalledTimes(1);
    expect(alert).not.toHaveBeenCalled();
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Phrase saved', 'Aap kaise hain? — How are you?'));
    expect(view.queryByLabelText('Selected transcript text')).toBeNull();
    alert.mockRestore();
    await view.unmount();
    await flushMicrotasks();
  });

  it('does not confirm a transcript save when storage fails after the sheet has closed', async () => {
    const result = deferred<'failed'>();
    appState.__togglePhraseMock.mockReturnValueOnce(result.promise);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    await fireEvent.press(view.getByLabelText('Save phrase: Hello there.'));
    await fireEvent.changeText(view.getByLabelText('Hindi phrase'), 'नमस्ते');
    await fireEvent.changeText(view.getByLabelText('Romanized Hindi phrase'), 'Namaste');
    await fireEvent.changeText(view.getByLabelText('English phrase meaning'), 'Hello');
    await fireEvent.press(view.getByRole('button', { name: 'Save phrase' }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    await act(async () => {
      result.resolve('failed');
      await Promise.resolve();
    });
    expect(alert).not.toHaveBeenCalledWith('Phrase saved', expect.anything());
    alert.mockRestore();
    await view.unmount();
    await flushMicrotasks();
  });

  it('does not confirm a transcript save when the phrase could not be stored', async () => {
    appState.__togglePhraseMock.mockResolvedValueOnce('failed');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    await fireEvent.press(view.getByLabelText('Save phrase: Hello there.'));
    await fireEvent.changeText(view.getByLabelText('Hindi phrase'), 'नमस्ते');
    await fireEvent.changeText(view.getByLabelText('Romanized Hindi phrase'), 'Namaste');
    await fireEvent.changeText(view.getByLabelText('English phrase meaning'), 'Hello');
    await fireEvent.press(view.getByRole('button', { name: 'Save phrase' }));

    expect(appState.__togglePhraseMock).toHaveBeenCalledWith({ hi: 'नमस्ते', latin: 'Namaste', en: 'Hello' });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect(alert).not.toHaveBeenCalledWith('Phrase saved', expect.anything());
    alert.mockRestore();
    await view.unmount();
    await flushMicrotasks();
  });

  it('tells the learner the collection is full instead of confirming a transcript save', async () => {
    appState.__togglePhraseMock.mockResolvedValueOnce('full');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    await fireEvent.press(view.getByLabelText('Save phrase: Hello there.'));
    await fireEvent.changeText(view.getByLabelText('Hindi phrase'), 'नमस्ते');
    await fireEvent.changeText(view.getByLabelText('Romanized Hindi phrase'), 'Namaste');
    await fireEvent.changeText(view.getByLabelText('English phrase meaning'), 'Hello');
    await fireEvent.press(view.getByRole('button', { name: 'Save phrase' }));

    expect(appState.__togglePhraseMock).toHaveBeenCalledWith({ hi: 'नमस्ते', latin: 'Namaste', en: 'Hello' });
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Saved phrases full', 'You have 100 saved phrases. Remove one in Phrases to save another.'));
    expect(alert).not.toHaveBeenCalledWith('Phrase saved', expect.anything());
    alert.mockRestore();
    await view.unmount();
    await flushMicrotasks();
  });

  it('keeps a newly opened phrase sheet when the previous close finishes late', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    await fireEvent.press(view.getByLabelText('Save phrase: Hello there.'));
    await fireEvent.changeText(view.getByLabelText('Hindi phrase'), 'नमस्ते');
    await fireEvent.changeText(view.getByLabelText('Romanized Hindi phrase'), 'Namaste');
    await fireEvent.changeText(view.getByLabelText('English phrase meaning'), 'Hello');
    await fireEvent.press(view.getByRole('button', { name: 'Save phrase' }));
    await fireEvent.press(view.getByLabelText('Save phrase: Namaste'));

    expect(view.getByLabelText('Selected transcript text').props.value).toBe('Namaste');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect(view.getByLabelText('Selected transcript text').props.value).toBe('Namaste');
    expect(alert).not.toHaveBeenCalled();
    alert.mockRestore();
    await view.unmount();
    await flushMicrotasks();
  });

  it('retains the original Hindi source behind a selected Romanized chat phrase', async () => {
    boloApi.prepareSavedPhraseFromText.mockResolvedValueOnce({
      hi: 'आप कैसे हैं?',
      latin: 'Aap kaise hain?',
      en: 'How are you?',
    });
    const view = await renderChat();
    await fireVoiceMock(view, 'Create long Devanagari Asha reply');

    const displayReply = romanizeDevanagari(longDevanagariReply);
    const message = view.getByLabelText(`Asha: ${displayReply}`);
    // Highlight the romanization shown beside the first Devanagari sentence.
    const selectedText = 'Aap kaise hain';
    const start = lineText(message).indexOf(selectedText);
    expect(start).toBeGreaterThan(0);
    await fireEvent(message, 'selectionChange', { nativeEvent: { selection: { start, end: start + selectedText.length } } });
    const saveSelection = view.getAllByLabelText(/^Save phrase:/u)
      .find((candidate) => String(candidate.props.accessibilityLabel).includes('Aap kaise hain?'));
    if (!saveSelection) throw new Error('The Asha save action was not rendered.');
    await fireEvent.press(saveSelection);

    expect(view.getByLabelText('Selected transcript text').props.value).toBe(selectedText);
    await fireEvent.press(view.getByRole('button', { name: 'Add Romanized + English' }));
    await flushMicrotasks();

    expect(boloApi.prepareSavedPhraseFromText).toHaveBeenCalledWith({
      clientId: 'client-12345678',
      sourceText: 'आप कैसे हैं',
      text: selectedText,
    }, expect.any(AbortSignal));
    await view.unmount();
    await flushMicrotasks();
  });

  it('opens Hindi-only word analysis from a completed Romanized Asha reply', async () => {
    const view = await renderChat();
    await fireVoiceMock(view, 'Create long Devanagari Asha reply');

    await pressReplyAction(view, /Explore Hindi words:/u, /Dhanyavaad/u);

    expect(view.getByText('Word by word')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Explain आप' })).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Explain Chris' })).toBeNull();
    await view.unmount();
    await flushMicrotasks();
  });

  it('opens Words for a purely Romanized Hindi reply using the structured source service', async () => {
    boloApi.sendMobileChat.mockResolvedValueOnce({ transcript: '', reply: 'Namaste! Main theek hoon.', language: 'hi' });
    boloApi.prepareSavedPhraseFromText.mockResolvedValueOnce({ hi: 'नमस्ते! मैं ठीक हूँ।', latin: 'Namaste! Main theek hoon.', en: 'Hello! I am well.' });
    const view = await renderChat();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Namaste');
    await fireEvent.press(view.getByLabelText('Send message'));
    await flushMicrotasks();
    await pressReplyAction(view, /^Explore Hindi words: Namaste! Main theek hoon\.$/u);
    await waitFor(() => expect(view.getByRole('button', { name: 'Explain मैं' })).toBeTruthy());
    expect(boloApi.prepareSavedPhraseFromText).toHaveBeenCalledWith({ clientId: expect.any(String), text: 'Namaste! Main theek hoon.' }, expect.any(AbortSignal));
    await view.unmount();
  });

  it('preserves unknown Hindi spelling and proper names from native chat into the phrase picker', async () => {
    const latin = 'Kripayaa paanee dijiye.';
    boloApi.sendMobileChat.mockResolvedValueOnce({ transcript: '', reply: latin, language: 'hi' });
    boloApi.prepareSavedPhraseFromText.mockResolvedValueOnce({ hi: 'कृपया पानी दीजिए।', latin, en: 'Please give me water.' });
    const view = await renderChat();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'My friend Paanee is visiting.');
    await fireEvent.press(view.getByLabelText('Send message'));
    await flushMicrotasks();
    expect(view.getByLabelText('You: My friend Paanee is visiting.').props.value).toBe('My friend Paanee is visiting.');
    expect(view.getByLabelText(`Asha: ${latin}`).props.value).toBe(latin);
    await fireEvent.press(view.getByLabelText(`Save phrase: ${latin}`));
    expect(view.getByLabelText('Selected transcript text').props.value).toBe(latin);
    await fireEvent.press(view.getByRole('button', { name: 'Add Romanized + English' }));
    await flushMicrotasks();
    expect(boloApi.prepareSavedPhraseFromText).toHaveBeenCalledWith({ clientId: 'client-12345678', text: latin, sourceText: latin, preserveRomanizedText: true }, expect.any(AbortSignal));
    expect(view.getByLabelText('Romanized Hindi phrase').props.value).toBe(latin);
    expect(view.getByLabelText('Hindi phrase').props.value).toBe('कृपया पानी दीजिए।');
    await view.unmount();
  });

  it('does not turn surrounding English prose into selectable Hindi words', async () => {
    boloApi.sendMobileChat.mockResolvedValueOnce({ transcript: '', reply: 'Say Namaste to greet your friend.', language: 'en' });
    const view = await renderChat();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Teach me a greeting');
    await fireEvent.press(view.getByLabelText('Send message'));
    await flushMicrotasks();
    await openMoreMenu(view);
    expect(view.queryByLabelText('Explore Hindi words: Say Namaste to greet your friend.')).toBeNull();
    expect(view.getByLabelText('Read reply aloud: Say Namaste to greet your friend.')).toBeTruthy();
    await view.unmount();
  });

  it('keeps the full-message trimming fallback when no chat text was highlighted', async () => {
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');

    await fireEvent.press(view.getByLabelText('Save phrase: Hello there.'));

    expect(view.getByLabelText('Selected transcript text').props.value).toBe('Hello there.');
    expect(view.getByText('Highlight words in chat before tapping Save, or trim the transcript here. Bolo will add a Romanized Hindi version and English meaning.')).toBeTruthy();
    await view.unmount();
    await flushMicrotasks();
  });

  it('selects English or Hindi for typed and realtime Asha responses and locks the choice during a live session', async () => {
    boloApi.sendMobileChat.mockResolvedValueOnce({ transcript: '', reply: 'Dhanyavaad.', language: 'hi' });
    const view = await renderChat();
    const langPill = view.getByTestId('asha-language-pill');

    expect(langPill.props.accessibilityLabel).toBe('Asha voice language: English. Switch to Hindi');
    expect(langPill.props.accessibilityState).toEqual({ disabled: false });
    expect(view.getByTestId('mock-realtime-language', { includeHiddenElements: true }).props.children).toBe('en');

    await fireEvent.press(langPill);
    expect(view.getByTestId('asha-language-pill').props.accessibilityLabel).toBe('Asha voice language: Hindi. Switch to English');
    expect(view.getByTestId('mock-realtime-language', { includeHiddenElements: true }).props.children).toBe('hi');

    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'How do I say thank you?');
    await fireEvent.press(view.getByLabelText('Send message'));
    await flushMicrotasks();
    expect(boloApi.sendMobileChat).toHaveBeenCalledWith(expect.objectContaining({
      text: 'How do I say thank you?',
      responseLanguage: 'hi',
    }), expect.any(AbortSignal));
    expect(appState.__appendChatMessagesMock).toHaveBeenCalledWith([
      expect.objectContaining({ role: 'you', text: 'How do I say thank you?' }),
      expect.objectContaining({ role: 'asha', text: 'Dhanyavaad.', language: 'hi' }),
    ]);

    await fireVoiceMock(view, 'Mock realtime ready');
    expect(view.getByTestId('asha-language-pill').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(view.getByTestId('asha-language-pill'));
    expect(view.getByTestId('mock-realtime-language', { includeHiddenElements: true }).props.children).toBe('hi');

    await view.unmount();
    await flushMicrotasks();
  });

  it('clears the previous transcript and captions when a new conversation starts, before connection succeeds', async () => {
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    expect(view.getByLabelText('Asha: Hello there.')).toBeTruthy();
    // The previous chat is neither shown nor sent as context for a new call.
    expect(mockVoiceButtonProps.history).toBeUndefined();
    await fireVoiceMock(view, 'Mock learner transcript');
    await fireVoiceMock(view, 'Mock Asha transcript');
    await fireVoiceMock(view, 'Mock realtime connecting');
    await flushMicrotasks();
    expect(appState.__clearChatHistoryMock).toHaveBeenCalledTimes(1);
    expect(view.queryByLabelText('You: Namaste')).toBeNull();
    expect(view.queryByLabelText('Asha: Hello there.')).toBeNull();
    expect(view.queryByTestId('live-input-caption', { includeHiddenElements: true })).toBeNull();
    expect(view.queryByTestId('live-output-caption', { includeHiddenElements: true })).toBeNull();
    expect(view.queryByText('Your words appear here as you speak.', { includeHiddenElements: true })).toBeNull();

    // A failed connection cannot restore the old transcript.
    await fireVoiceMock(view, 'Mock realtime disconnected');
    expect(view.queryByLabelText('Asha: Hello there.')).toBeNull();
    await fireVoiceMock(view, 'Mock realtime connecting');
    await flushMicrotasks();
    expect(appState.__clearChatHistoryMock).toHaveBeenCalledTimes(2);

    // A greeting arriving before the connected-status effect is not cleared.
    await fireVoiceMock(view, 'Create Asha reply');
    await fireVoiceMock(view, 'Mock realtime ready');
    expect(view.getByLabelText('Asha: Hello there.')).toBeTruthy();
    await fireVoiceMock(view, 'Mock realtime disconnected');
    expect(view.getByLabelText('Asha: Hello there.')).toBeTruthy();
    expect(appState.__clearChatHistoryMock).toHaveBeenCalledTimes(2);
    await view.unmount();
    await flushMicrotasks();
  });

  it('rejects startup if clearing the previous transcript could not be persisted', async () => {
    const view = await render(<LiveScreen />);
    appState.__clearChatHistoryMock.mockResolvedValueOnce(false);
    await act(async () => {
      await expect(mockVoiceButtonProps.onConnectionStart?.(new AbortController().signal))
        .rejects.toThrow(/clear|saved/i);
    });
    await view.unmount();
  });

  it('keeps the current chat available for retry if clearing an archived call fails', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    sessionLog.clearAshaSessionContent.mockRejectedValueOnce(new Error('disk full'));
    await fireEvent.press(view.getByLabelText('Clear Asha chat history'));
    const prompt = alert.mock.calls.findLast(([title]) => title === 'Clear Asha chat?');
    await act(async () => { prompt?.[2]?.find((item) => item.text === 'Clear chat')?.onPress?.(); });
    expect(view.getByText('Bolo couldn’t clear everything. Some messages may already be gone. Please try again.')).toBeTruthy();
    expect(view.getByLabelText('You: Namaste')).toBeTruthy();
    expect(view.getByLabelText('Clear Asha chat history')).toBeEnabled();
    expect(chatArchive.deleteAllAshaChats).not.toHaveBeenCalled();
    expect(appState.__clearChatHistoryMock).not.toHaveBeenCalled();
    await view.unmount();
    alert.mockRestore();
  });

  it('offers a separate, confirmed typed-chat deletion when an unrelated call is unavailable', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await renderChat();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'A typed question');
    await fireEvent.press(view.getByLabelText('Send message'));
    await flushMicrotasks();
    sessionLog.getAshaSessionReadIssue.mockReturnValueOnce({});
    await fireEvent.press(view.getByLabelText('Clear Asha chat history'));
    const prompt = alert.mock.calls.findLast(([title]) => title === 'Clear Asha chat?');
    await act(async () => { prompt?.[2]?.find((item) => item.text === 'Clear chat')?.onPress?.(); });
    expect(view.getByLabelText('You: A typed question')).toBeTruthy();
    const confirmation = alert.mock.calls.findLast(([title]) => title === 'Some calls couldn’t open');
    expect(confirmation?.[2]).toContainEqual(expect.objectContaining({ text: 'Cancel' }));
    await act(async () => { confirmation?.[2]?.find((item) => item.text === 'Delete this chat')?.onPress?.(); });
    expect(appState.__clearChatHistoryMock).toHaveBeenCalledTimes(1);
    expect(sessionLog.clearAshaSessionContent).not.toHaveBeenCalled();
    expect(chatArchive.deleteAllAshaChats).not.toHaveBeenCalled();
    expect(view.queryByLabelText('You: A typed question')).toBeNull();
    await view.unmount();
    alert.mockRestore();
  });

  it('clears saved coaching history only after destructive confirmation', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await renderChat();
    expect(view.queryByLabelText('Clear Asha chat history')).toBeNull();
    await fireVoiceMock(view, 'Create Asha reply');

    const clear = view.getByLabelText('Clear Asha chat history');
    expect(within(clear).getByText('Clear chat')).toBeTruthy();
    expect(clear.props.accessibilityRole).toBe('button');
    expect(StyleSheet.flatten(clear.props.style).minHeight).toBeGreaterThanOrEqual(44);
    await fireEvent.press(clear);
    expect(view.getByLabelText('You: Namaste')).toBeTruthy();
    expect(view.getByLabelText('Asha: Hello there.').props.accessibilityHint).toBe('Read-only message. Highlight words, then use Save phrase below.');

    const firstPrompt = alert.mock.calls.find(([title]) => title === 'Clear Asha chat?');
    const cancelAction = (firstPrompt?.[2] as { text?: string; style?: string; onPress?: () => void }[] | undefined)
      ?.find(({ text }) => text === 'Cancel');
    expect(cancelAction).toMatchObject({ text: 'Cancel', style: 'cancel' });
    await act(async () => {
      cancelAction?.onPress?.();
      await Promise.resolve();
    });
    expect(appState.__clearChatHistoryMock).not.toHaveBeenCalled();
    expect(view.getByLabelText('You: Namaste')).toBeTruthy();
    expect(view.getByLabelText('Asha: Hello there.')).toBeTruthy();

    await fireEvent.press(clear);
    const confirmPrompt = alert.mock.calls.findLast(([title]) => title === 'Clear Asha chat?');
    const clearAction = (confirmPrompt?.[2] as { text?: string; onPress?: () => void }[] | undefined)
      ?.find(({ text }) => text === 'Clear chat');
    await act(async () => {
      clearAction?.onPress?.();
      await Promise.resolve();
    });

    expect(appState.__clearChatHistoryMock).toHaveBeenCalledTimes(1);
    // The learner's explicit Clear removes saved session content too, but keeps queued reports.
    expect(sessionLog.clearAshaSessionContent).toHaveBeenCalledTimes(1);
    expect(confirmPrompt?.[1]).toBe('Clear all saved chat transcripts? Saved phrases and progress will remain. Pending reports will still be sent under your existing AI consent.');
    expect(outbox.syncOutbox.discard).not.toHaveBeenCalled();
    expect(view.queryByLabelText('You: Namaste')).toBeNull();
    expect(view.queryByLabelText('Asha: Hello there.')).toBeNull();
    expect(view.getByDisplayValue('Hi! Tell me what you would like to practice. Choose English or Hindi for my replies above.').props.accessibilityHint).toBe('Read-only message.');
    expect(view.queryByLabelText('Clear Asha chat history')).toBeNull();
    await view.unmount();
    await flushMicrotasks();
    alert.mockRestore();
  });

  it('does not let an old Clear chat confirmation erase a newly started conversation', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    await fireEvent.press(view.getByLabelText('Clear Asha chat history'));
    const prompt = alert.mock.calls.findLast(([title]) => title === 'Clear Asha chat?');
    const clearAction = (prompt?.[2] as { text?: string; onPress?: () => void }[] | undefined)
      ?.find(({ text }) => text === 'Clear chat');
    await fireVoiceMock(view, 'Mock realtime connecting');
    await flushMicrotasks();
    await fireVoiceMock(view, 'Mock realtime ready');
    await fireVoiceMock(view, 'Create Asha reply');
    await act(async () => { clearAction?.onPress?.(); await Promise.resolve(); });
    expect(appState.__clearChatHistoryMock).toHaveBeenCalledTimes(1);
    expect(view.getByLabelText('Asha: Hello there.')).toBeTruthy();
    await view.unmount();
    alert.mockRestore();
  });

  it('does not let a late typed reply repopulate a new voice conversation', async () => {
    const reply = deferred<{ reply: string; language: 'en' }>();
    boloApi.sendMobileChat.mockReturnValueOnce(reply.promise);
    const view = await renderChat();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Old pending question');
    await fireEvent.press(view.getByLabelText('Send message'));
    const signal = boloApi.sendMobileChat.mock.calls.at(-1)?.[1] as AbortSignal;
    expect(signal.aborted).toBe(false);
    await act(async () => {
      await mockVoiceButtonProps.onConnectionStart?.(new AbortController().signal);
    });
    expect(signal.aborted).toBe(true);
    reply.resolve({ reply: 'Obsolete answer', language: 'en' });
    await flushMicrotasks();
    expect(view.queryByLabelText('You: Old pending question')).toBeNull();
    expect(view.queryByLabelText('Asha: Obsolete answer')).toBeNull();
    expect(appState.__appendChatMessagesMock).not.toHaveBeenCalled();
    expect(speech.speakText).not.toHaveBeenCalled();
    await view.unmount();
  });

  it('sends the next typed request without old context after a confirmed clear', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    boloApi.sendMobileChat.mockResolvedValueOnce({ reply: 'Fresh typed answer', language: 'en' });
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    await fireEvent.press(view.getByLabelText('Clear Asha chat history'));
    const prompt = alert.mock.calls.findLast(([title]) => title === 'Clear Asha chat?');
    const clearAction = (prompt?.[2] as { text?: string; onPress?: () => void }[] | undefined)
      ?.find(({ text }) => text === 'Clear chat');
    chatArchive.deleteAllAshaChats.mockClear();
    chatArchive.archiveAshaChat.mockClear();
    await act(async () => { clearAction?.onPress?.(); });
    await flushMicrotasks();
    // An explicit clear deletes Chat history too, and never saves the chat it is clearing.
    expect(chatArchive.deleteAllAshaChats).toHaveBeenCalledTimes(1);
    expect(chatArchive.archiveAshaChat).not.toHaveBeenCalled();
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'A new topic');
    await fireEvent.press(view.getByLabelText('Send message'));
    await flushMicrotasks();
    expect(boloApi.sendMobileChat).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'A new topic', messages: [] }),
      expect.any(AbortSignal),
    );
    expect(view.queryByLabelText('Asha: Hello there.')).toBeNull();
    expect(view.getByLabelText('Asha: Fresh typed answer')).toBeTruthy();
    await view.unmount();
    alert.mockRestore();
  });

  it('stops reply playback when the user clears the chat that owns it', async () => {
    const playback = deferred<void>();
    speech.speakText.mockReturnValue(playback.promise);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    await pressReplyAction(view, /Read reply aloud/u);
    expect(speech.speakText).toHaveBeenCalledWith(
      'Hello there.',
      expect.any(AbortSignal),
      1,
      undefined,
      'playback',
      true,
    );

    await fireEvent.press(view.getByLabelText('Clear Asha chat history'));
    const prompt = alert.mock.calls.findLast(([title]) => title === 'Clear Asha chat?');
    const clearAction = (prompt?.[2] as { text?: string; onPress?: () => void }[] | undefined)
      ?.find(({ text }) => text === 'Clear chat');
    await act(async () => {
      clearAction?.onPress?.();
      await Promise.resolve();
    });

    expect(speech.stopSpeaking).toHaveBeenCalled();
    playback.resolve();
    await flushMicrotasks();
    await view.unmount();
    await flushMicrotasks();
    alert.mockRestore();
  });

  it('gives each Asha message action a unique bounded accessible name', async () => {
    const view = await renderChat();
    await fireVoiceMock(view, 'Create Asha reply');
    const rowLabels = view.getAllByRole('button')
      .map(({ props }) => props.accessibilityLabel)
      .filter((label): label is string => typeof label === 'string');
    expect(rowLabels.filter((label) => label.startsWith('Save phrase:'))).toEqual(['Save phrase: Namaste', 'Save phrase: Hello there.']);
    expect(rowLabels.filter((label) => label.startsWith('More actions:'))).toEqual(['More actions: Hello there.']);
    await openMoreMenu(view);
    const actionLabels = view.getAllByRole('button')
      .map(({ props }) => props.accessibilityLabel)
      .filter((label): label is string => typeof label === 'string');
    const listenLabels = actionLabels.filter((label) => label.startsWith('Read reply aloud:'));
    const reportLabels = actionLabels.filter((label) => label.startsWith('Report reply:'));

    expect(listenLabels).toHaveLength(1);
    expect(new Set(listenLabels).size).toBe(1);
    expect(listenLabels.every((label) => label.length <= 96)).toBe(true);
    expect(listenLabels.some((label) => label.includes('Hello there.'))).toBe(true);
    expect(reportLabels).toEqual(['Report reply: Hello there.']);
    await view.unmount();
    await flushMicrotasks();
  });
});

describe('live practice time', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('checkpoints a real practice visit once before the app backgrounds', async () => {
    let appStateListener: ((state: 'active' | 'background') => void) | undefined;
    const addEventListener = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
      appStateListener = listener as (state: 'active' | 'background') => void;
      return { remove: jest.fn() };
    });
    const view = await render(<LiveScreen />);

    await fireEvent.press(view.getByLabelText('Create Asha reply'));
    expect(appState.__markLiveTurnMock).toHaveBeenCalledTimes(1);

    await act(async () => appStateListener?.('background'));
    expect(appState.__addPracticeSecondsMock).toHaveBeenCalledWith(42);
    await act(async () => appStateListener?.('background'));
    expect(appState.__addPracticeSecondsMock).toHaveBeenCalledTimes(1);
    await act(async () => appStateListener?.('active'));
    await act(async () => appStateListener?.('background'));
    expect(appState.__addPracticeSecondsMock).toHaveBeenCalledTimes(2);

    await view.unmount();
    addEventListener.mockRestore();
  });
});

describe('live audio control exclusion', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('blocks typed chat and AI playback while realtime is capturing audio', async () => {
    const view = await renderChat();
    await fireVoiceMock(view, 'Mock realtime recording');
    await fireEvent.press(view.getByText('Correct my Hindi'));
    expect(boloApi.sendMobileChat).not.toHaveBeenCalled();

    await fireVoiceMock(view, 'Create Asha reply');
    expect(view.getByLabelText('Message Asha').props.editable).toBe(false);
    await openMoreMenu(view);
    for (const listen of view.getAllByLabelText(/Read reply aloud:/u)) {
      expect(listen.props.accessibilityState?.disabled ?? listen.props.disabled).toBe(true);
      await fireEvent.press(listen);
    }
    await fireEvent.press(view.getByLabelText('Close menu'));
    expect(boloApi.sendMobileChat).not.toHaveBeenCalled();
    expect(speech.speakText).not.toHaveBeenCalled();

    await fireVoiceMock(view, 'Mock realtime disconnected');
    expect(view.getByLabelText('Message Asha').props.editable).toBe(true);
    await openMoreMenu(view);
    const firstListen = expectDefined(view.getAllByLabelText(/Read reply aloud:/u)[0]);
    expect(firstListen.props.accessibilityState?.disabled
      ?? firstListen.props.disabled).toBe(false);

    await view.unmount();
    await flushMicrotasks();
  }, 20_000);

  it('blocks typed chat and replay while the connected microphone is muted', async () => {
    const view = await renderChat();
    await fireVoiceMock(view, 'Mock realtime ready');
    expect(view.getByLabelText('Message Asha').props.editable).toBe(false);
    await fireEvent.press(view.getByLabelText('Send message'));
    expect(boloApi.sendMobileChat).not.toHaveBeenCalled();
    expect(speech.speakText).not.toHaveBeenCalled();
    await view.unmount();
  });

  it('keeps replay disabled through live playback and muted state until disconnect', async () => {
    const view = await renderChat();
    await fireVoiceMock(view, 'Mock realtime responding');
    await fireVoiceMock(view, 'Mock completed realtime reply');
    // The menu stays open across status changes, so the Listen item reflects each state.
    await openMoreMenu(view);
    const read = () => view.getByLabelText('Read reply aloud: A completed voice reply.');
    expect(read().props.accessibilityState.disabled).toBe(true);
    await fireVoiceMock(view, 'Mock realtime ready');
    expect(read().props.accessibilityState.disabled).toBe(true);
    expect(speech.preloadSpeech).not.toHaveBeenCalled();
    await fireVoiceMock(view, 'Mock realtime disconnected');
    expect(read().props.accessibilityState.disabled).toBe(false);
    await view.unmount();
  });

  it('keeps live coaching actions accessible and easy to tap', async () => {
    const view = await renderChat();
    const example = view.getByRole('button', { name: 'Correct my Hindi' });
    expect(example.props.accessibilityState).toEqual({ disabled: false });
    expect(StyleSheet.flatten(example.props.style).minHeight).toBeGreaterThanOrEqual(44);
    expect(view.queryByLabelText(/More actions:/u)).toBeNull();
    await fireVoiceMock(view, 'Create Asha reply');
    const more = view.getByLabelText('More actions: Hello there.');
    expect(more.props.accessibilityRole).toBe('button');
    expect(StyleSheet.flatten(more.props.style)).toMatchObject({ minWidth: 44, minHeight: 44 });
    const save = view.getByLabelText('Save phrase: Hello there.');
    const saveSlop = save.props.hitSlop as { bottom: number; top: number };
    expect(StyleSheet.flatten(save.props.style).minHeight + saveSlop.top + saveSlop.bottom).toBeGreaterThanOrEqual(44);
    await fireEvent.press(more);
    const listen = view.getByLabelText('Read reply aloud: Hello there.');
    const send = view.getByLabelText('Send message');
    const listenStyle = StyleSheet.flatten(listen.props.style);

    expect(listen.props.accessibilityRole).toBe('button');
    expect(listen.props.accessibilityState).toEqual({ disabled: false });
    expect(listenStyle.minHeight).toBeGreaterThanOrEqual(44);
    expect(send.props.accessibilityState).toEqual({ disabled: true, busy: false });
    expect(StyleSheet.flatten(send.props.style).height).toBeGreaterThanOrEqual(44);

    await view.unmount();
    await flushMicrotasks();
  });
});

describe('live screen platform layout, chat mic guidance, and live call bar', () => {
  const originalOS = Platform.OS;

  beforeEach(() => {
    mockAiConsent = true;
    mockVoiceDisconnect.mockReset();
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
    mockSafeAreaBottom = 0;
    jest.restoreAllMocks();
  });

  it('adds webTabBarInset to Asha header on Web and omits accessible={false} on Web images/icons', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    const view = await render(<LiveScreen />);

    const header = view.getByTestId('asha-screen-header');
    expect(StyleSheet.flatten(header.props.style).paddingTop).toBe(layout.webTabBarInset + spacing.sm);
    const settingsIcon = view.getByTestId('asha-settings-icon', { includeHiddenElements: true });
    expect(settingsIcon.props.accessible).toBeUndefined();
    expect(settingsIcon.props['aria-hidden']).toBe(true);
    const portrait = view.getByTestId('asha-header-portrait');
    expect(portrait.props.accessible).toBeUndefined();
    expect(portrait.props.alt).toBe('');

    // Pre-consent portrait on Web also avoids accessible={false}.
    mockAiConsent = false;
    await view.rerender(<LiveScreen />);
    const invitePortrait = view.getByTestId('asha-header-portrait');
    expect(invitePortrait.props.accessible).toBeUndefined();
    expect(invitePortrait.props.alt).toBe('');

    await view.unmount();
    await flushMicrotasks();
  });

  it('removes the 52px dead bottom gap on Web and adapts Android keyboard avoidance and bottom inset', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    const webView = await renderChat();
    expect(StyleSheet.flatten(webView.getByTestId('live-composer-area').props.style).paddingBottom).toBe(spacing.md);
    expect(StyleSheet.flatten(webView.getByTestId('voice-conversation-hero', { includeHiddenElements: true }).props.style).paddingBottom).toBe(spacing.md);
    await webView.unmount();

    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    mockSafeAreaBottom = 24;
    const listeners = new Map<string, ((event?: unknown) => void)[]>();
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, listener: (event?: unknown) => void) => {
      const list = listeners.get(event) ?? [];
      list.push(listener);
      listeners.set(event, list);
      return { remove: jest.fn() };
    }) as unknown as typeof Keyboard.addListener);

    const androidView = await renderChat();
    expect(StyleSheet.flatten(androidView.getByTestId('live-composer-area').props.style).paddingBottom).toBe(24 + 52);

    await act(async () => {
      fireEvent(androidView.getByTestId('live-keyboard-avoiding'), 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 800 } },
        persist: jest.fn(),
      });
      for (const listener of listeners.get('keyboardDidShow') ?? []) {
        listener({ endCoordinates: { height: 320, screenX: 0, screenY: 480, width: 390 } });
      }
      await Promise.resolve();
    });
    expect(StyleSheet.flatten(androidView.getByTestId('live-keyboard-avoiding').props.style).height).toBe(480);
    expect(StyleSheet.flatten(androidView.getByTestId('live-composer-area').props.style).paddingBottom).toBe(spacing.sm);

    await act(async () => {
      for (const listener of listeners.get('keyboardDidHide') ?? []) {
        listener();
      }
      await Promise.resolve();
    });
    expect(StyleSheet.flatten(androidView.getByTestId('live-composer-area').props.style).paddingBottom).toBe(24 + 52);

    await androidView.unmount();
    await flushMicrotasks();
  });

  it('shows microphone denial guidance and Open Settings in Chat mode', async () => {
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined as never);
    const view = await renderChat();

    await fireVoiceMock(view, 'Show microphone explainer');
    expect(view.getByTestId('composer-mic-explainer')).toBeTruthy();

    await fireVoiceMock(view, 'Show microphone denied');
    expect(view.getByTestId('composer-mic-denied')).toBeTruthy();
    await fireEvent.press(view.getByTestId('composer-mic-open-settings'));
    expect(openSettings).toHaveBeenCalledTimes(1);

    await fireEvent.press(view.getByTestId('composer-mic-denied-dismiss'));
    expect(view.queryByTestId('composer-mic-denied')).toBeNull();

    await view.unmount();
    await flushMicrotasks();
  });

  it('shows live call status and a working End Call button directly in Chat mode', async () => {
    const view = await renderChat();
    expect(view.queryByTestId('chat-live-call-bar')).toBeNull();

    await fireVoiceMock(view, 'Mock realtime connecting');
    expect(within(view.getByTestId('chat-live-call-bar')).getByText('Connecting to Asha…')).toBeTruthy();

    await fireVoiceMock(view, 'Mock realtime recording');
    expect(within(view.getByTestId('chat-live-call-bar')).getByText('Live call · Listening')).toBeTruthy();

    await fireVoiceMock(view, 'Mock realtime responding');
    expect(within(view.getByTestId('chat-live-call-bar')).getByText('Live call · Asha is speaking')).toBeTruthy();

    await fireVoiceMock(view, 'Mock realtime ready');
    expect(within(view.getByTestId('chat-live-call-bar')).getByText('Live call · Muted')).toBeTruthy();

    const endCall = view.getByTestId('chat-end-call');
    expect(StyleSheet.flatten(endCall.props.style).minHeight).toBeGreaterThanOrEqual(44);
    await fireEvent.press(endCall);
    expect(mockVoiceDisconnect).toHaveBeenCalledWith('user_ended');
    expect(view.queryByTestId('chat-live-call-bar')).toBeNull();

    await view.unmount();
    await flushMicrotasks();
  });

  it('uses >=44pt button targets for Voice and Chat mode pills and wraps narrow active-call headers', async () => {
    const originalWindow = Dimensions.get('window');
    const originalScreen = Dimensions.get('screen');
    const narrowPhone = { fontScale: 1, height: 812, scale: 3, width: 375 };
    mockFloatingAvailable = true;
    mockFloatingVoice = {
      disconnect: jest.fn(),
      finishTurn: jest.fn(),
      microphoneEnabled: false,
      startTurn: jest.fn(),
      status: 'disconnected',
    };
    await act(async () => {
      Dimensions.set({ screen: narrowPhone, window: narrowPhone });
      await Promise.resolve();
    });
    const view = await render(<LiveScreen />);
    try {
      const voiceMode = view.getByTestId('asha-mode-voice');
      const chatMode = view.getByTestId('asha-mode-chat');
      expect(voiceMode.props.accessibilityRole).toBe('button');
      expect(chatMode.props.accessibilityRole).toBe('button');
      expect(voiceMode.props.accessibilityState).toEqual({ selected: true });
      expect(chatMode.props.accessibilityState).toEqual({ selected: false });
      expect(StyleSheet.flatten(voiceMode.props.style).minHeight).toBeGreaterThanOrEqual(44);
      expect(StyleSheet.flatten(chatMode.props.style).minHeight).toBeGreaterThanOrEqual(44);

      // Disconnected at 375pt: minimize button is absent and header does not wrap.
      expect(view.queryByTestId('asha-minimize')).toBeNull();
      expect(StyleSheet.flatten(view.getByTestId('asha-header-topbar').props.style).flexWrap).toBeUndefined();

      // Active call at 375pt: minimize button appears and header enables wrapping so Settings never clips.
      await fireEvent.press(view.getByLabelText('Mock realtime recording'));
      expect(view.getByTestId('asha-minimize')).toBeTruthy();
      expect(StyleSheet.flatten(view.getByTestId('asha-header-topbar').props.style).flexWrap).toBe('wrap');
    } finally {
      mockFloatingAvailable = false;
      mockFloatingVoice = null;
      await view.unmount();
      await flushMicrotasks();
      await act(async () => {
        Dimensions.set({ screen: originalScreen, window: originalWindow });
        await Promise.resolve();
      });
    }
  });

  it('scrolls to the latest message when switching Voice to Chat or tapping Open transcript', async () => {
    const scrollToEnd = jest.spyOn(FlatList.prototype, 'scrollToEnd');
    const view = await render(<LiveScreen />);
    try {
      await fireEvent.press(view.getByLabelText('Create Asha reply'));
      scrollToEnd.mockClear();

      await fireEvent.press(view.getByTestId('asha-open-chat'));
      await flushScrollFrames();
      expect(scrollToEnd).toHaveBeenCalledWith({ animated: true });

      scrollToEnd.mockClear();
      await fireEvent.press(view.getByTestId('asha-mode-voice'));
      await fireEvent.press(view.getByTestId('asha-mode-chat'));
      await flushScrollFrames();
      expect(scrollToEnd).toHaveBeenCalledWith({ animated: false });
    } finally {
      scrollToEnd.mockRestore();
      await view.unmount();
      await flushMicrotasks();
    }
  });

  it('saves a typed reply without speaking it aloud if the user switched away from Asha first', async () => {
    const request = deferred<{ transcript: string; reply: string; language: 'en' }>();
    boloApi.sendMobileChat.mockReturnValueOnce(request.promise);
    const view = await renderChat();
    try {
      await fireEvent.changeText(view.getByLabelText('Message Asha'), 'How do I say water?');
      await fireEvent.press(view.getByLabelText('Send message'));
      await act(async () => { mockBlurScreen(); });

      await act(async () => {
        request.resolve({ transcript: '', reply: 'Say paani.', language: 'en' });
        for (let index = 0; index < 12; index += 1) await Promise.resolve();
      });

      expect(view.getByLabelText('Asha: Say paani.')).toBeTruthy();
      expect(speech.speakText).not.toHaveBeenCalled();
    } finally {
      await view.unmount();
      await flushMicrotasks();
    }
  });

  it('clears voice-specific errors when switching from Voice mode to Chat mode', async () => {
    const view = await render(<LiveScreen />);
    try {
      await fireEvent.press(view.getByLabelText('Mock realtime error'));
      expect(view.getByText('I didn’t receive enough audio.')).toBeTruthy();

      await fireEvent.press(view.getByTestId('asha-mode-chat'));
      expect(view.queryByText('I didn’t receive enough audio.')).toBeNull();
    } finally {
      await view.unmount();
      await flushMicrotasks();
    }
  });

  it('clears stale interrupted banners, errors, and live captions when reopening a past chat', async () => {
    const view = await render(<LiveScreen />);
    try {
      await fireEvent.press(view.getByLabelText('Create Asha reply'));
      await fireEvent.press(view.getByLabelText('Mock realtime error'));
      await fireEvent.press(view.getByLabelText('Mock session interrupted'));
      expect(view.getByTestId('live-interrupted-banner')).toBeTruthy();
      expect(view.getByText('I didn’t receive enough audio.')).toBeTruthy();

      await act(async () => {
        mockChatSwitchListeners.forEach((listener) => listener());
      });
      expect(view.getByTestId('live-chat-list')).toBeTruthy();
      expect(view.queryByTestId('live-interrupted-banner')).toBeNull();
      expect(view.queryByText('I didn’t receive enough audio.')).toBeNull();
    } finally {
      await view.unmount();
      await flushMicrotasks();
    }
  });

  it('includes the Hide suggestions chip width when computing expanded chip viewport width', async () => {
    const view = await renderChat();
    try {
      await fireVoiceMock(view, 'Create Asha reply');
      await fireEvent.press(view.getByTestId('asha-suggestions'));

      const hideButton = view.getByTestId('asha-suggestions-hide');
      const hideWrapper = hideButton.parent;
      expect(typeof hideWrapper?.props.onLayout).toBe('function');
      await act(async () => {
        hideWrapper?.props.onLayout({ nativeEvent: { layout: { width: 58 } } });
      });
      // Combined chip widths include Hide (58) + 4 chips so trailing chips fit cleanly.
      expect(visibleChipRowWidth([58, 90, 100, 80, 120], 480, layout.chipPeek, spacing.sm)).toBe(480);
    } finally {
      await view.unmount();
      await flushMicrotasks();
    }
  });

  it('stops active Repeat/Slower playback when reopening another chat via subscribeAshaChatSwitch', async () => {
    boloApi.sendMobileChat.mockResolvedValueOnce({ transcript: '', reply: 'Say paani.', language: 'en' });
    const pendingPlayback = deferred<void>();
    speech.speakText.mockReturnValueOnce(pendingPlayback.promise);
    const view = await renderChat();
    try {
      await fireEvent.changeText(view.getByLabelText('Message Asha'), 'How do I say water?');
      await fireEvent.press(view.getByLabelText('Send message'));
      await flushMicrotasks();

      const ashaId = appState.__appendChatMessagesMock.mock.calls.at(-1)?.[0]?.[1]?.id as string;
      speech.stopSpeaking.mockClear();
      await fireEvent.press(view.getByTestId(`chat-slower-${ashaId}`));
      expect(speech.speakText).toHaveBeenCalled();

      await act(async () => {
        mockChatSwitchListeners.forEach((listener) => listener());
      });
      expect(speech.stopSpeaking).toHaveBeenCalled();
    } finally {
      pendingPlayback.resolve();
      await view.unmount();
      await flushMicrotasks();
    }
  });

  it('clears live corrections on voice disconnect and on chat clear so no stale corrections survive', async () => {
    const view = await render(<LiveScreen />);
    try {
      await fireEvent.press(view.getByLabelText('Mock realtime recording'));
      await fireEvent.press(view.getByLabelText('Mock overlapping captions'));
      await act(async () => {
        liveCorrections.addLiveCorrection({ youSaid: { romanized: 'speak' }, say: { devanagari: 'बोलता', romanized: 'bolta', english: 'speak' } });
      });
      expect(liveCorrections.liveCorrectionEntries()).toHaveLength(1);

      await fireEvent.press(view.getByLabelText('Mock realtime disconnected'));
      expect(liveCorrections.liveCorrectionEntries()).toEqual([]);

      // Adding a correction and then starting a new chat (which calls resetChat -> clearLiveVoiceState) also clears it.
      await openChat(view);
      await act(async () => {
        liveCorrections.addLiveCorrection({ youSaid: { romanized: 'speak' }, say: { devanagari: 'बोलता', romanized: 'bolta', english: 'speak' } });
      });
      expect(liveCorrections.liveCorrectionEntries()).toHaveLength(1);
      await fireEvent.press(view.getByLabelText('Start a new chat with Asha'));
      await flushMicrotasks();
      expect(liveCorrections.liveCorrectionEntries()).toEqual([]);
    } finally {
      liveCorrections.resetLiveCorrections();
      await view.unmount();
      await flushMicrotasks();
    }
  });
});

describe('lesson chat handoff', () => {
  const handoff = jest.requireActual('../src/lib/lesson-chat-handoff') as typeof import('../src/lib/lesson-chat-handoff');
  const api = jest.requireMock('@/services/bolo-api') as { sendMobileChat: jest.Mock };

  it('keeps the existing chat until the learner accepts and then sends the lesson opener once', async () => {
    mockAiConsent = false;
    const opener = handoff.lessonChatOpener('Tea', []);
    handoff.setPendingLessonChat(opener);
    api.sendMobileChat.mockResolvedValue({ transcript: opener, reply: 'Let us practice.', language: 'en' });
    const view = await render(<LiveScreen />);
    try {
      expect(view.getByText('Before chatting with Asha')).toBeTruthy();
      expect(appState.__clearChatHistoryMock).not.toHaveBeenCalled();
      expect(api.sendMobileChat).not.toHaveBeenCalled();
      mockAiConsent = true;
      await view.rerender(<LiveScreen />);
      await waitFor(() => expect(api.sendMobileChat).toHaveBeenCalledTimes(1));
      expect(api.sendMobileChat).toHaveBeenCalledWith(expect.objectContaining({ text: opener, messages: [] }), expect.anything());
    } finally {
      mockAiConsent = true;
      await view.unmount();
    }
  });

  it('leaves an offline lesson opener ready to send again', async () => {
    const opener = handoff.lessonChatOpener('Greetings', []);
    handoff.setPendingLessonChat(opener);
    api.sendMobileChat.mockRejectedValueOnce(new Error('Offline'));
    const view = await render(<LiveScreen />);
    await waitFor(() => expect(view.getByLabelText('Message Asha').props.value).toBe(opener));
    expect(api.sendMobileChat).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('opens Chat on a fresh conversation and sends the lesson opener once', async () => {
    const opener = handoff.lessonChatOpener('Say your name', [{ hi: 'नमस्ते।', latin: 'Namaste.', en: 'Hello.' }]);
    expect(opener).toBe('I just finished the lesson “Say your name”. Can we practice it in a short chat? The phrases were: नमस्ते। (Hello).');
    api.sendMobileChat.mockResolvedValue({ transcript: opener, reply: 'Let us practice.', language: 'en' });
    handoff.setPendingLessonChat(opener);
    const view = await render(<LiveScreen />);

    await waitFor(() => expect(api.sendMobileChat).toHaveBeenCalledTimes(1));
    // The earlier conversation is not sent along as context.
    expect(api.sendMobileChat).toHaveBeenCalledWith(expect.objectContaining({ text: opener, messages: [] }), expect.anything());
    expect(view.getByTestId('live-chat-list')).toBeTruthy();
    // The opener is used once; coming back to the screen does not send it again.
    expect(handoff.takePendingLessonChat()).toBeNull();
    await view.unmount();
  });

  it('drops a delayed lesson opener when the learner has already left the tab', async () => {
    const cleared = deferred<boolean>();
    api.sendMobileChat.mockClear();
    appState.__clearChatHistoryMock.mockReturnValueOnce(cleared.promise);
    handoff.setPendingLessonChat(handoff.lessonChatOpener('Tea', [], { hi: 'एक चाय दीजिए।', en: 'One tea, please.', latin: 'Ek chai dijiye.' }));
    const view = await render(<LiveScreen />);
    await act(async () => { mockBlurScreen(); });
    await act(async () => { cleared.resolve(true); });
    await flushMicrotasks();
    expect(api.sendMobileChat).not.toHaveBeenCalled();
    expect(handoff.takePendingLessonChat()).toBeNull();
    await view.unmount();
  });

  it('keeps the opener inside the chat limit and sends nothing when none is waiting', async () => {
    const many = Array.from({ length: 40 }, (_, index) => ({ hi: `वाक्यांश ${index}।`, latin: `Vaakyaansh ${index}.`, en: `Phrase number ${index}.` }));
    const long = handoff.lessonChatOpener('A long lesson', many);
    expect(long.length).toBeLessThanOrEqual(500);
    expect(long.endsWith('.')).toBe(true);
    expect(handoff.lessonChatOpener('No phrases', [])).toBe('I just finished the lesson “No phrases”. Can we practice it in a short chat?');
    handoff.setPendingLessonChat('   ');
    expect(handoff.takePendingLessonChat()).toBeNull();

    api.sendMobileChat.mockClear();
    const view = await render(<LiveScreen />);
    await flushMicrotasks();
    expect(api.sendMobileChat).not.toHaveBeenCalled();
    await view.unmount();
  });
});
