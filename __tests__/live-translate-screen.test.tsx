import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Linking, Platform } from 'react-native';

import LiveTranslateScreen, { LIVE_TRANSLATE_NOTES } from '../src/app/live-translate';
import { suspendAiProcessing } from '../src/lib/ai-consent-runtime';
import { LIVE_MIC_PERMISSION_MESSAGE } from '../src/lib/live-permission';
import type { LiveTranscriptRow } from '../src/lib/live-transcripts';

type HookOptions = {
  liveSession?: () => { mode?: string } | null;
  muteAssistantAudio?: boolean;
  onConnectionStart?: (signal: AbortSignal) => void;
  onTranscriptSnapshot?: (rows: LiveTranscriptRow[]) => void;
};

const mockBack = jest.fn();
const mockCanGoBack = jest.fn(() => true);
const mockReplace = jest.fn();
const mockStartTurn = jest.fn(async () => undefined);
const mockFinishTurn = jest.fn(async () => undefined);
const mockDisconnect = jest.fn();
const mockEndAshaCall = jest.fn();
const mockSendMobileChat = jest.fn();
const mockClearTranscript = jest.fn();
let mockVoice = { status: 'disconnected', microphoneEnabled: false };
let mockConsent = true;
let mockFocused = true;
let mockOptions: HookOptions = {};

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual('react').useEffect(
    () => mockFocused ? effect() : undefined, [effect, mockFocused],
  ),
  useRouter: () => ({ back: mockBack, canGoBack: mockCanGoBack, replace: mockReplace }),
}));
jest.mock('expo-status-bar', () => ({ setStatusBarStyle: jest.fn() }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: jest.fn(async () => undefined), deactivateKeepAwake: jest.fn(async () => undefined) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components/ai-consent-gate', () => ({ AiConsentGate: () => { const { Text } = jest.requireActual('react-native'); return <Text>consent notice</Text>; } }));
jest.mock('@/lib/voice', () => ({ endRealtimeVoiceSession: () => mockEndAshaCall() }));
jest.mock('@/state/app-state', () => ({ useAppState: () => ({ aiConsent: mockConsent, clientId: 'mobile-client-123' }) }));
jest.mock('@/services/bolo-api', () => ({
  LIVE_TRANSLATE_MODE: 'live-translate',
  liveVoiceConfigError: () => null,
  sendMobileChat: (...args: unknown[]) => mockSendMobileChat(...args),
}));
jest.mock('@/hooks/use-realtime-conversation', () => ({
  isRealtimeCommandCanceledError: (cause: unknown) => cause instanceof Error && cause.name === 'RealtimeCommandCanceledError',
  useRealtimeConversation: (options: HookOptions) => {
    mockOptions = options;
    return { ...mockVoice, clearTranscript: mockClearTranscript, connect: jest.fn(), disconnect: mockDisconnect, finishTurn: mockFinishTurn, startTurn: mockStartTurn, isPlaying: false };
  },
}));

function row(id: string, speaker: 'you' | 'asha', text: string): LiveTranscriptRow {
  return { id, speaker, text, startMs: 0, endMs: 0, fragments: [] };
}

describe('Live Translate screen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockVoice = { status: 'disconnected', microphoneEnabled: false };
    mockConsent = true;
    mockFocused = true;
  });

  it('explains the microphone and privacy before it listens, then starts a muted translate session', async () => {
    const screen = await render(<LiveTranslateScreen />);
    for (const note of LIVE_TRANSLATE_NOTES) expect(screen.getByText(note.text)).toBeTruthy();
    expect(mockStartTurn).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('translate-start'));
    expect(mockEndAshaCall).toHaveBeenCalledTimes(1);
    expect(mockStartTurn).toHaveBeenCalledTimes(1);
    expect(mockOptions.muteAssistantAudio).toBe(true);
    expect(mockOptions.liveSession?.()).toEqual({ mode: 'live-translate' });
  });

  it('can exit to Asha after following a link without navigation history', async () => {
    const screen = await render(<LiveTranslateScreen />);
    mockCanGoBack.mockReturnValueOnce(false);
    await fireEvent.press(screen.getByTestId('translate-back'));
    expect(mockReplace).toHaveBeenCalledWith('/live');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('stops listening, aborts replies and clears captions when another screen covers Translate', async () => {
    mockVoice = { status: 'recording', microphoneEnabled: true };
    mockSendMobileChat.mockImplementationOnce(() => new Promise(() => {}));
    const screen = await render(<LiveTranslateScreen />);
    await act(async () => mockOptions.onTranscriptSnapshot?.([row('a', 'you', 'नमस्ते'), row('b', 'asha', 'Hello.')]));
    await fireEvent.press(screen.getByTestId('translate-ask-reply'));
    const signal = mockSendMobileChat.mock.calls[0]![1] as AbortSignal;

    mockFocused = false;
    mockVoice = { status: 'disconnected', microphoneEnabled: false };
    await screen.rerender(<LiveTranslateScreen />);
    expect(mockDisconnect).toHaveBeenCalledTimes(1);
    expect(signal.aborted).toBe(true);

    await act(async () => mockOptions.onTranscriptSnapshot?.([row('late', 'asha', 'A late caption.')]));
    mockFocused = true;
    await screen.rerender(<LiveTranslateScreen />);
    expect(screen.queryByText('Hello.')).toBeNull();
    expect(screen.queryByText('A late caption.')).toBeNull();
    expect(screen.queryByTestId('translate-status')).toBeNull();
    expect(screen.getByText('Start listening')).toBeTruthy();
    expect(mockStartTurn).not.toHaveBeenCalled();
  });

  it('cancels a pending start while it is still idle and ignores its late rejection after refocus', async () => {
    let rejectStart!: (reason: Error) => void;
    mockStartTurn.mockImplementationOnce(() => new Promise((_, reject) => { rejectStart = reject; }));
    const screen = await render(<LiveTranslateScreen />);
    await fireEvent.press(screen.getByTestId('translate-start'));
    expect(mockStartTurn).toHaveBeenCalledTimes(1);

    mockFocused = false;
    await screen.rerender(<LiveTranslateScreen />);
    expect(mockDisconnect).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('translate-start'));
    expect(mockStartTurn).toHaveBeenCalledTimes(1);
    expect(mockEndAshaCall).toHaveBeenCalledTimes(1);

    mockFocused = true;
    await screen.rerender(<LiveTranslateScreen />);
    await act(async () => rejectStart(new Error('Old permission error')));
    expect(screen.queryByTestId('translate-error')).toBeNull();
    expect(mockStartTurn).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId('translate-start'));
    expect(mockStartTurn).toHaveBeenCalledTimes(2);
  });

  it('offers Cancel without a misleading Resume control while connecting', async () => {
    mockVoice = { status: 'connecting', microphoneEnabled: false };
    const screen = await render(<LiveTranslateScreen />);
    expect(screen.queryByTestId('translate-pause')).toBeNull();
    await fireEvent.press(screen.getByText('Cancel'));
    expect(mockDisconnect).toHaveBeenCalled();
  });

  it('asks for AI consent instead of offering to listen', async () => {
    mockConsent = false;
    const screen = await render(<LiveTranslateScreen />);
    expect(screen.getByText('consent notice')).toBeTruthy();
    expect(screen.queryByTestId('translate-start')).toBeNull();
  });

  it('shows Hindi with its English, a word note, and pause and stop while listening', async () => {
    mockVoice = { status: 'recording', microphoneEnabled: true };
    const screen = await render(<LiveTranslateScreen />);
    await act(async () => mockOptions.onTranscriptSnapshot?.([
      row('a', 'you', 'कल हम मौसी के घर चलेंगे।'),
      row('b', 'asha', 'Tomorrow we will go to Mausi’s house. [Mausi: your mother’s sister]'),
      row('c', 'you', 'चाय बना दो ना'),
    ]));
    expect(screen.getByText('कल हम मौसी के घर चलेंगे।')).toBeTruthy();
    expect(screen.getByText('Tomorrow we will go to Mausi’s house.')).toBeTruthy();
    expect(screen.getByText('Mausi: your mother’s sister')).toBeTruthy();
    expect(screen.getByText('Translating…')).toBeTruthy();
    expect(screen.getByTestId('translate-status')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('translate-pause'));
    expect(mockFinishTurn).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('translate-stop'));
    expect(mockDisconnect).toHaveBeenCalledWith('user_ended');
    // Resuming must not end this screen's own session the way starting ends an Asha call.
    expect(mockEndAshaCall).not.toHaveBeenCalled();
  });

  it('asks Asha how to reply to a translated line and shows her suggestion', async () => {
    mockVoice = { status: 'recording', microphoneEnabled: true };
    mockSendMobileChat.mockResolvedValue({ reply: 'Say: Haan ji', structured: { version: 1, phrases: [{ devanagari: 'हाँ जी, थोड़ी और।', romanized: 'Haan ji, thodi aur.', english: 'Yes please, a little more.' }] } });
    const screen = await render(<LiveTranslateScreen />);
    await act(async () => mockOptions.onTranscriptSnapshot?.([row('a', 'you', 'और रोटी चाहिए क्या?'), row('b', 'asha', 'Do you want more roti?')]));
    await fireEvent.press(screen.getByTestId('translate-ask-reply'));
    await waitFor(() => expect(screen.getByText('Haan ji, thodi aur.')).toBeTruthy());
    expect(screen.getByText('Yes please, a little more.')).toBeTruthy();
    expect(mockSendMobileChat.mock.calls[0]![0]).toMatchObject({ clientId: 'mobile-client-123', structuredReply: true });
    expect(mockSendMobileChat.mock.calls[0]![0].messages[0].text).toContain('और रोटी चाहिए क्या?');
  });

  it('aborts and prevents reply requests at the start of consent withdrawal', async () => {
    mockVoice = { status: 'recording', microphoneEnabled: true };
    mockSendMobileChat.mockImplementationOnce(() => new Promise(() => {}));
    const screen = await render(<LiveTranslateScreen />);
    await act(async () => mockOptions.onTranscriptSnapshot?.([row('a', 'you', 'नमस्ते'), row('b', 'asha', 'Hello.')]));
    await fireEvent.press(screen.getByTestId('translate-ask-reply'));
    const signal = mockSendMobileChat.mock.calls[0]![1] as AbortSignal;
    let endSuspension: (() => void) | undefined;
    try {
      await act(async () => { endSuspension = suspendAiProcessing(); });
      expect(signal.aborted).toBe(true);
      await fireEvent.press(screen.getByTestId('translate-ask-reply'));
      expect(mockSendMobileChat).toHaveBeenCalledTimes(1);
    } finally {
      endSuspension?.();
    }
  });

  it('keeps earlier lines when listening restarts, switches to big text, and clears on request', async () => {
    mockVoice = { status: 'recording', microphoneEnabled: true };
    const screen = await render(<LiveTranslateScreen />);
    await act(async () => mockOptions.onTranscriptSnapshot?.([row('a', 'you', 'नमस्ते'), row('b', 'asha', 'Hello.')]));
    await act(async () => mockOptions.onConnectionStart?.(new AbortController().signal));
    await act(async () => mockOptions.onTranscriptSnapshot?.([row('c', 'you', 'खाना तैयार है।'), row('d', 'asha', 'Food is ready.')]));
    expect(screen.getByText('Hello.')).toBeTruthy();
    expect(screen.getByText('Food is ready.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('translate-big-text-toggle'));
    expect(screen.getByTestId('translate-big-text')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('translate-clear'));
    expect(screen.queryByText('Food is ready.')).toBeNull();
    expect(mockClearTranscript).toHaveBeenCalledTimes(1);
    expect(mockDisconnect).not.toHaveBeenCalled();
    await act(async () => mockOptions.onTranscriptSnapshot?.([row('e', 'you', 'चाय पियोगे?'), row('f', 'asha', 'Will you have tea?')]));
    expect(screen.queryByText('Food is ready.')).toBeNull();
    expect(screen.getByText('Will you have tea?')).toBeTruthy();
  });

  it('surfaces real pause errors cleanly while ignoring benign command cancellations', async () => {
    mockVoice = { status: 'recording', microphoneEnabled: true };
    const sessionEnded = Object.assign(new Error('The live voice session ended.'), { name: 'RealtimeCommandCanceledError', reason: 'session_ended' });
    mockFinishTurn
      .mockRejectedValueOnce(sessionEnded)
      .mockRejectedValueOnce(new Error('The live voice service did not confirm the microphone change. Reconnect to continue.'));
    const screen = await render(<LiveTranslateScreen />);

    await fireEvent.press(screen.getByTestId('translate-pause'));
    expect(screen.queryByTestId('translate-error')).toBeNull();

    await fireEvent.press(screen.getByTestId('translate-pause'));
    await waitFor(() => expect(screen.getByTestId('translate-error')).toHaveTextContent('The live voice service did not confirm the microphone change. Reconnect to continue.'));
  });

  it('scrolls big text subtitles and clears Translating… once stopped', async () => {
    mockVoice = { status: 'recording', microphoneEnabled: true };
    const screen = await render(<LiveTranslateScreen />);
    await act(async () => mockOptions.onTranscriptSnapshot?.([row('a', 'you', 'चाय बना दो ना')]));
    await fireEvent.press(screen.getByTestId('translate-big-text-toggle'));

    const bigText = screen.getByTestId('translate-big-text');
    expect(bigText.type).toBe('RCTScrollView');
    expect(typeof bigText.props.onContentSizeChange).toBe('function');
    expect(screen.getByText('Translating…')).toBeTruthy();

    mockVoice = { status: 'disconnected', microphoneEnabled: false };
    await act(async () => { screen.rerender(<LiveTranslateScreen />); });
    expect(screen.queryByText('Translating…')).toBeNull();
    expect(screen.getByText('Not translated')).toBeTruthy();
  });

  it('offers Open Settings on native when microphone permission is denied', async () => {
    const openSettings = jest.spyOn(Linking, 'openSettings').mockRejectedValueOnce(new Error('settings unavailable'));
    mockStartTurn.mockRejectedValueOnce(new Error(LIVE_MIC_PERMISSION_MESSAGE));
    const originalPlatform = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    try {
      const screen = await render(<LiveTranslateScreen />);
      await fireEvent.press(screen.getByTestId('translate-start'));
      await waitFor(() => expect(screen.getByTestId('translate-open-settings')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('translate-open-settings'));
      expect(openSettings).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
      openSettings.mockRestore();
    }
  });
});
