import { act, fireEvent, render } from '@testing-library/react-native';
import { useEffect, type ReactNode } from 'react';
import { Pressable, Text } from 'react-native';

import { addLiveCorrection, resetLiveCorrections } from '../src/lib/live-corrections';
import { LINE_CHECK_SETTLE_MS, startLiveLineChecks, stopLiveLineChecks } from '../src/lib/live-line-checks';
import { AshaVoiceSessionProvider, isFloatingAshaMinimized, useAshaVoiceSession } from '../src/state/asha-voice-session';

const mockNavigate = jest.fn();
const mockDisconnect = jest.fn();
const mockFinishTurn = jest.fn();
const mockStartTurn = jest.fn();
const mockReplaceLiveChatSnapshot = jest.fn();
const mockMarkLiveTurn = jest.fn();
const mockClearChatHistory = jest.fn(async () => true);
const mockArchiveAshaChat = jest.fn(async (_messages: unknown, clearCurrent: () => Promise<boolean>) => clearCurrent());
const mockPreviousChat = [{ id: 'you-1763000000000', role: 'you', text: 'Earlier chat' }];
let mockStatus: 'disconnected' | 'connecting' | 'ready' | 'recording' | 'responding' = 'disconnected';
let mockAiConsent = true;
let mockTranscriptSnapshot: ((rows: { id: string; speaker: 'you' | 'asha'; text: string }[]) => void) | undefined;
let mockConnectionStart: ((signal: AbortSignal) => void | Promise<void>) | undefined;
let mockSessionEvent: ((event: { type: 'starting' | 'ready' | 'ended'; reason?: string }) => void) | undefined;

let mockRecovery: Promise<void> = Promise.resolve();
let mockErrorListener: ((message: string, details?: { kind?: string }) => void) | undefined;
const mockUnregisterEnder = jest.fn();

jest.mock('@/lib/asha-chat-archive-store', () => ({
  archiveAshaChat: (messages: unknown, clearCurrent: () => Promise<boolean>) => mockArchiveAshaChat(messages, clearCurrent),
}));

jest.mock('@/lib/asha-session-log-store', () => ({
  ensureAshaSessionLogLoaded: jest.fn(() => mockRecovery),
  logAshaSessionEvent: jest.fn(),
  logAshaSessionSnapshot: jest.fn(),
  registerLiveCallEnder: jest.fn(() => mockUnregisterEnder),
}));

import { ensureAshaSessionLogLoaded, logAshaSessionEvent, logAshaSessionSnapshot, registerLiveCallEnder } from '../src/lib/asha-session-log-store';

jest.mock('expo-router', () => ({
  useRouter: () => ({ navigate: mockNavigate }),
}));

jest.mock('@/components/floating-asha-bubble', () => {
  const React = jest.requireActual('react');
  const { Pressable: MockPressable, Text: MockText } = jest.requireActual('react-native');
  return {
    FloatingAshaBubble: ({ onEnd, onExpand, status }: { onEnd: () => void; onExpand: () => void; status: string }) => (
      React.createElement(React.Fragment, null,
        React.createElement(MockText, { testID: 'bubble-status' }, status),
        React.createElement(MockPressable, { accessibilityLabel: 'Expand Asha', onPress: onExpand, testID: 'bubble-expand' }),
        React.createElement(MockPressable, { accessibilityLabel: 'End from bubble', onPress: onEnd, testID: 'bubble-end' }),
      )
    ),
  };
});

jest.mock('@/hooks/use-asha-live-session', () => ({
  useAshaLiveSession: () => jest.fn(() => ({})),
}));

jest.mock('@/hooks/use-realtime-conversation', () => ({
  useRealtimeConversation: (options: {
    onConnectionStart?: (signal: AbortSignal) => void | Promise<void>;
    onError?: (message: string, details?: { kind?: string }) => void;
    onSessionEvent?: (event: { type: 'starting' | 'ready' | 'ended'; reason?: string }) => void;
    onTranscriptSnapshot?: (rows: { id: string; speaker: 'you' | 'asha'; text: string }[]) => void;
  }) => {
    mockConnectionStart = options.onConnectionStart;
    mockErrorListener = options.onError;
    mockSessionEvent = options.onSessionEvent;
    mockTranscriptSnapshot = options.onTranscriptSnapshot;
    return {
      disconnect: mockDisconnect,
      finishTurn: mockFinishTurn,
      isPlaying: mockStatus === 'responding',
      microphoneEnabled: mockStatus === 'recording',
      startTurn: mockStartTurn,
      status: mockStatus,
    };
  },
}));

jest.mock('@/lib/observability', () => ({ observe: jest.fn() }));
jest.mock('@/lib/speech', () => ({ stopSpeaking: jest.fn() }));

jest.mock('@/state/app-state', () => ({
  useAppState: () => ({
    hydrated: true,
    clientId: 'client-12345678',
    aiConsent: mockAiConsent,
    learnerProfile: { responseLanguage: 'en' },
    replaceLiveChatSnapshot: mockReplaceLiveChatSnapshot,
    markLiveTurn: mockMarkLiveTurn,
    clearChatHistory: mockClearChatHistory,
    chatHistory: mockPreviousChat,
  }),
}));

function Probe() {
  const session = useAshaVoiceSession();
  return (
    <>
      <Text testID="minimized">{session.minimized ? 'yes' : 'no'}</Text>
      <Text testID="available">{session.available ? 'yes' : 'no'}</Text>
      <Pressable accessibilityLabel="Minimize" onPress={session.minimize} testID="minimize" />
      <Pressable accessibilityLabel="Expand" onPress={session.expand} testID="expand" />
      <Pressable accessibilityLabel="End session" onPress={session.endSession} testID="end" />
    </>
  );
}

function renderSession(children: ReactNode = <Probe />) {
  return render(<AshaVoiceSessionProvider>{children}</AshaVoiceSessionProvider>);
}

describe('Asha voice session above the navigator', () => {
  beforeEach(() => {
    mockStatus = 'disconnected';
    mockAiConsent = true;
    mockDisconnect.mockClear();
    mockNavigate.mockClear();
    mockReplaceLiveChatSnapshot.mockClear();
    mockMarkLiveTurn.mockClear();
    mockClearChatHistory.mockClear();
    mockArchiveAshaChat.mockClear();
    mockConnectionStart = undefined;
    mockSessionEvent = undefined;
    mockTranscriptSnapshot = undefined;
    mockErrorListener = undefined;
    mockRecovery = Promise.resolve();
    jest.mocked(logAshaSessionEvent).mockClear();
    jest.mocked(logAshaSessionSnapshot).mockClear();
    jest.mocked(ensureAshaSessionLogLoaded).mockClear();
    jest.mocked(registerLiveCallEnder).mockClear();
    mockUnregisterEnder.mockClear();
  });

  it('waits for session log recovery before the screen may reset chat for a new connection', async () => {
    let finishRecovery!: () => void;
    mockRecovery = new Promise<void>((resolve) => { finishRecovery = resolve; });
    const screenStart = jest.fn(async () => undefined);
    function ListeningScreen() {
      const { setListeners } = useAshaVoiceSession();
      useEffect(() => {
        setListeners({ onConnectionStart: screenStart });
        return () => setListeners(null);
      }, [setListeners]);
      return null;
    }
    await renderSession(<ListeningScreen />);
    let started = false;
    const connection = mockConnectionStart?.(new AbortController().signal);
    void Promise.resolve(connection).then(() => { started = true; });
    for (let index = 0; index < 10; index += 1) await Promise.resolve();
    expect(ensureAshaSessionLogLoaded).toHaveBeenCalledTimes(1);
    expect(screenStart).not.toHaveBeenCalled();
    expect(started).toBe(false);
    finishRecovery();
    await connection;
    expect(screenStart).toHaveBeenCalledTimes(1);

    // A connection canceled during recovery never reaches the screen's reset.
    mockRecovery = new Promise<void>((resolve) => { finishRecovery = resolve; });
    const controller = new AbortController();
    const canceled = mockConnectionStart?.(controller.signal);
    controller.abort();
    finishRecovery();
    await canceled;
    expect(screenStart).toHaveBeenCalledTimes(1);
  });

  it('registers the shared call so Delete Bolo data can end it, and forwards error kinds to the screen', async () => {
    const screenError = jest.fn();
    function ListeningScreen() {
      const { setListeners } = useAshaVoiceSession();
      useEffect(() => {
        setListeners({ onError: screenError });
        return () => setListeners(null);
      }, [setListeners]);
      return null;
    }
    const view = await renderSession(<ListeningScreen />);
    expect(registerLiveCallEnder).toHaveBeenCalledWith(mockDisconnect);
    mockErrorListener?.('Bolo is unavailable right now. Check your connection and try again.', { kind: 'network' });
    expect(screenError).toHaveBeenCalledWith('Bolo is unavailable right now. Check your connection and try again.', { kind: 'network' });
    await view.unmount();
    expect(mockUnregisterEnder).toHaveBeenCalled();
  });

  it('writes every transcript snapshot to the session log, whether or not the screen is listening', async () => {
    const screenSnapshot = jest.fn();
    function ListeningScreen() {
      const { setListeners } = useAshaVoiceSession();
      useEffect(() => {
        setListeners({ onTranscriptSnapshot: screenSnapshot });
        return () => setListeners(null);
      }, [setListeners]);
      return null;
    }
    const rows = [{ id: 'you-1', speaker: 'you' as const, text: 'Namaste' }];
    await renderSession();
    mockTranscriptSnapshot?.(rows);
    expect(logAshaSessionSnapshot).toHaveBeenCalledWith(rows);

    await renderSession(<ListeningScreen />);
    mockTranscriptSnapshot?.(rows);
    expect(screenSnapshot).toHaveBeenCalledWith(rows);
    expect(logAshaSessionSnapshot).toHaveBeenCalledTimes(2);
  });

  it('logs session events with the reply language and forwards them to the listening screen', async () => {
    const screenEvent = jest.fn();
    function ListeningScreen() {
      const { setListeners } = useAshaVoiceSession();
      useEffect(() => {
        setListeners({ onSessionEvent: screenEvent });
        return () => setListeners(null);
      }, [setListeners]);
      return null;
    }
    await renderSession(<ListeningScreen />);
    mockSessionEvent?.({ type: 'starting' });
    mockSessionEvent?.({ type: 'ended', reason: 'connection_lost' });
    expect(logAshaSessionEvent).toHaveBeenNthCalledWith(1, { type: 'starting' }, 'en');
    expect(logAshaSessionEvent).toHaveBeenNthCalledWith(2, { type: 'ended', reason: 'connection_lost' }, 'en');
    expect(screenEvent).toHaveBeenCalledTimes(2);
  });

  it('keeps a minimized session available and restores it from the bubble', async () => {
    mockStatus = 'ready';
    const view = await renderSession();
    expect(view.getByTestId('available').props.children).toBe('yes');
    expect(view.queryByTestId('bubble-status')).toBeNull();

    await act(async () => {
      fireEvent.press(view.getByTestId('minimize'));
    });
    expect(isFloatingAshaMinimized()).toBe(true);
    expect(view.getByTestId('minimized').props.children).toBe('yes');
    expect(view.getByTestId('bubble-status').props.children).toBe('ready');

    await act(async () => {
      fireEvent.press(view.getByTestId('bubble-expand'));
    });
    expect(view.getByTestId('minimized').props.children).toBe('no');
    expect(isFloatingAshaMinimized()).toBe(false);
    expect(mockNavigate).toHaveBeenCalledWith('/live');
    expect(view.queryByTestId('bubble-status')).toBeNull();
  });

  it('ignores minimize when disconnected or without AI consent and clears minimized on disconnect', async () => {
    mockStatus = 'disconnected';
    const view = await renderSession();
    await act(async () => {
      fireEvent.press(view.getByTestId('minimize'));
    });
    expect(isFloatingAshaMinimized()).toBe(false);
    expect(view.getByTestId('minimized').props.children).toBe('no');
    expect(view.queryByTestId('bubble-status')).toBeNull();

    mockStatus = 'ready';
    mockAiConsent = false;
    await act(async () => {
      view.rerender(<AshaVoiceSessionProvider><Probe /></AshaVoiceSessionProvider>);
    });
    await act(async () => {
      fireEvent.press(view.getByTestId('minimize'));
    });
    expect(isFloatingAshaMinimized()).toBe(false);
    expect(view.getByTestId('minimized').props.children).toBe('no');

    mockAiConsent = true;
    await act(async () => {
      view.rerender(<AshaVoiceSessionProvider><Probe /></AshaVoiceSessionProvider>);
    });
    await act(async () => {
      fireEvent.press(view.getByTestId('minimize'));
    });
    expect(isFloatingAshaMinimized()).toBe(true);
    expect(view.getByTestId('minimized').props.children).toBe('yes');

    mockStatus = 'disconnected';
    await act(async () => {
      view.rerender(<AshaVoiceSessionProvider><Probe /></AshaVoiceSessionProvider>);
    });
    expect(isFloatingAshaMinimized()).toBe(false);
    expect(view.getByTestId('minimized').props.children).toBe('no');
    expect(view.queryByTestId('bubble-status')).toBeNull();
  });

  it('ends the shared session from the bubble', async () => {
    mockStatus = 'ready';
    const view = await renderSession();
    await act(async () => {
      fireEvent.press(view.getByTestId('minimize'));
    });
    await act(async () => {
      fireEvent.press(view.getByTestId('bubble-end'));
    });
    expect(mockDisconnect).toHaveBeenCalledTimes(1);
    expect(view.queryByTestId('bubble-status')).toBeNull();
    expect(isFloatingAshaMinimized()).toBe(false);
  });

  it('leaves the open chat alone if an off-screen call cannot save it', async () => {
    const view = await renderSession();
    mockArchiveAshaChat.mockResolvedValueOnce(false);
    await expect(mockConnectionStart?.(new AbortController().signal)).rejects.toThrow('previous chat');
    expect(mockClearChatHistory).not.toHaveBeenCalled();
    await view.unmount();
  });

  it('clears the previous chat when a call starts with no screen listening, and keeps captions that arrive before the call is ready', async () => {
    const view = await renderSession();
    mockStatus = 'connecting';
    await act(async () => {
      view.rerender(<AshaVoiceSessionProvider><Probe /></AshaVoiceSessionProvider>);
    });
    expect(mockClearChatHistory).not.toHaveBeenCalled();
    await mockConnectionStart?.(new AbortController().signal);
    expect(mockClearChatHistory).toHaveBeenCalledTimes(1);
    // The chat the call replaces is saved to Chat history first.
    expect(mockArchiveAshaChat).toHaveBeenCalledWith(mockPreviousChat, expect.any(Function));
    expect(mockArchiveAshaChat.mock.invocationCallOrder[0]).toBeLessThan(mockClearChatHistory.mock.invocationCallOrder[0] ?? 0);

    mockTranscriptSnapshot?.([{ id: 'asha-1', speaker: 'asha', text: 'Hello' }]);
    expect(mockReplaceLiveChatSnapshot).toHaveBeenCalledWith([], [
      { id: 'asha-1', role: 'asha', text: 'Hello', language: 'en' },
    ]);

    mockStatus = 'ready';
    await act(async () => {
      view.rerender(<AshaVoiceSessionProvider><Probe /></AshaVoiceSessionProvider>);
    });
    expect(mockClearChatHistory).toHaveBeenCalledTimes(1);
    mockTranscriptSnapshot?.([{ id: 'asha-2', speaker: 'asha', text: 'Again' }]);
    expect(mockReplaceLiveChatSnapshot).toHaveBeenLastCalledWith(['asha-1'], [
      { id: 'asha-2', role: 'asha', text: 'Again', language: 'en' },
    ]);
  });

  it('writes transcript snapshots itself when the conversation screen is not listening', async () => {
    await renderSession();
    mockTranscriptSnapshot?.([
      { id: 'you-1', speaker: 'you', text: 'Namaste' },
      { id: 'asha-1', speaker: 'asha', text: 'Hello' },
    ]);
    expect(mockReplaceLiveChatSnapshot).toHaveBeenCalledWith([], [
      { id: 'you-1', role: 'you', text: 'Namaste' },
      { id: 'asha-1', role: 'asha', text: 'Hello', language: 'en' },
    ]);
    expect(mockMarkLiveTurn).toHaveBeenCalledTimes(1);
  });

  it('saves a correction that arrives while the conversation screen is closed, on the line it belongs to', async () => {
    resetLiveCorrections();
    await renderSession();
    mockTranscriptSnapshot?.([
      { id: 'you-1', speaker: 'you', text: 'tum kaise ho' },
      { id: 'asha-1', speaker: 'asha', text: 'Say aap.' },
    ]);
    mockReplaceLiveChatSnapshot.mockClear();
    const correction = { youSaid: { romanized: 'tum' }, say: { devanagari: 'आप', romanized: 'aap' } };
    // No further transcript change follows: the host must save the correction itself.
    await act(async () => { addLiveCorrection(correction); });
    expect(mockReplaceLiveChatSnapshot).toHaveBeenCalledTimes(1);
    expect(mockReplaceLiveChatSnapshot).toHaveBeenCalledWith(['you-1', 'asha-1'], [
      { id: 'you-1', role: 'you', text: 'tum kaise ho', corrections: [correction] },
      { id: 'asha-1', role: 'asha', text: 'Say aap.', language: 'en' },
    ]);
    resetLiveCorrections();
  });

  it('does not replay the previous call\u2019s rows when a correction arrives before the new call has a transcript', async () => {
    resetLiveCorrections();
    await renderSession();
    mockTranscriptSnapshot?.([{ id: 'old-you', speaker: 'you', text: 'tum kaise ho' }]);
    mockReplaceLiveChatSnapshot.mockClear();
    // A new call starts: its setup clears the corrections of the call before.
    resetLiveCorrections();
    await act(async () => { addLiveCorrection({ youSaid: { romanized: 'tum' }, say: { devanagari: 'आप', romanized: 'aap' } }); });
    expect(mockReplaceLiveChatSnapshot).not.toHaveBeenCalled();
    resetLiveCorrections();
  });

  it('runs the conversation screen reset before the shared voice session connects', async () => {
    const resetConversation = jest.fn(async () => undefined);
    function ListeningScreen() {
      const { setListeners } = useAshaVoiceSession();
      useEffect(() => {
        setListeners({ onConnectionStart: resetConversation });
        return () => setListeners(null);
      }, [setListeners]);
      return null;
    }

    await renderSession(<ListeningScreen />);
    const signal = new AbortController().signal;
    await mockConnectionStart?.(signal);
    expect(resetConversation).toHaveBeenCalledWith(signal);
  });

  it('keeps snapshot ids from the conversation screen so a later snapshot drops stale rows', async () => {
    function ListeningScreen({ listen }: { listen: boolean }) {
      const { setListeners, snapshotIds } = useAshaVoiceSession();
      useEffect(() => {
        if (!listen) return undefined;
        setListeners({
          onTranscriptSnapshot: (rows) => {
            snapshotIds.current = rows.map((row) => row.id);
          },
        });
        return () => setListeners(null);
      }, [listen, setListeners, snapshotIds]);
      return null;
    }

    const view = await renderSession(<ListeningScreen listen />);
    mockTranscriptSnapshot?.([
      { id: 'you-1', speaker: 'you', text: 'Namaste' },
      { id: 'asha-1', speaker: 'asha', text: 'Hello' },
    ]);
    expect(mockReplaceLiveChatSnapshot).not.toHaveBeenCalled();

    await act(async () => {
      view.rerender(<AshaVoiceSessionProvider><ListeningScreen listen={false} /></AshaVoiceSessionProvider>);
    });
    mockTranscriptSnapshot?.([
      { id: 'you-2', speaker: 'you', text: 'Phir se' },
    ]);
    expect(mockReplaceLiveChatSnapshot).toHaveBeenCalledWith(['you-1', 'asha-1'], [
      { id: 'you-2', role: 'you', text: 'Phir se' },
    ]);
  });

  it('lands an in-flight line-check correction on saved chat when the call disconnects right after Asha finishes', async () => {
    jest.useFakeTimers();
    try {
      resetLiveCorrections();
      mockStatus = 'recording';
      const turn2Correction = {
        youSaid: 'khareedataa',
        sayDevanagari: 'खरीदता हूँ',
        sayRomanized: 'khareedataa hoon',
        sayEnglish: 'buy (male)',
      };
      let resolveTurn2: ((value: { correction: typeof turn2Correction | null }) => void) | null = null;
      const request = jest.fn(({ line }: { clientId: string; line: string; reply: string }, signal?: AbortSignal) => {
        if (line === 'Mujhe chaay pasand hai') return Promise.resolve({ correction: null });
        return new Promise<{ correction: typeof turn2Correction | null }>((resolve, reject) => {
          resolveTurn2 = resolve;
          signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { kind: 'aborted' })), { once: true });
        });
      });
      startLiveLineChecks({ clientId: 'client-12345678', request });

      const view = await renderSession();
      const rows = [
        { id: 'you-1', speaker: 'you' as const, text: 'Mujhe chaay pasand hai' },
        { id: 'asha-1', speaker: 'asha' as const, text: 'Good! That means I like tea. Nice simple sentence. Do you like coffee too?' },
        { id: 'you-2', speaker: 'you' as const, text: 'Main kitaab khareedataa' },
        { id: 'asha-2', speaker: 'asha' as const, text: "I think you meant you buy a book. A more natural way to say that in Hindi is, 'main kitaab khareedataa hoon' if you're male, or 'main kitaab khareedatee hoon' if you're female." },
        { id: 'asha-3', speaker: 'asha' as const, text: 'Try repeating one.' },
      ];
      mockTranscriptSnapshot?.(rows);
      // Let Turn 2 settle and kick off its server check, then disconnect while the check is in flight.
      await act(async () => {
        await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
      });
      expect(request).toHaveBeenCalledTimes(2);
      mockReplaceLiveChatSnapshot.mockClear();

      mockStatus = 'disconnected';
      await act(async () => {
        view.rerender(<AshaVoiceSessionProvider>{null}</AshaVoiceSessionProvider>);
      });

      // Server answers 2s after disconnect.
      await act(async () => {
        resolveTurn2?.({ correction: turn2Correction });
        await jest.advanceTimersByTimeAsync(0);
      });

      expect(mockReplaceLiveChatSnapshot).toHaveBeenCalledWith(
        ['you-1', 'asha-1', 'you-2', 'asha-2', 'asha-3'],
        expect.arrayContaining([
          expect.objectContaining({
            id: 'you-2',
            role: 'you',
            text: 'Main kitaab khareedataa',
            corrections: [expect.objectContaining({ say: expect.objectContaining({ romanized: 'khareedataa hoon' }) })],
          }),
        ]),
      );
    } finally {
      stopLiveLineChecks();
      resetLiveCorrections();
      jest.useRealTimers();
    }
  });

  it('aborts a post-disconnect line check and never leaks its correction when a new call starts', async () => {
    jest.useFakeTimers();
    try {
      resetLiveCorrections();
      mockStatus = 'recording';
      let resolveOldCall: ((value: { correction: { youSaid: string; sayDevanagari: string; sayRomanized: string } }) => void) | null = null;
      let capturedSignal: AbortSignal | undefined;
      const request = jest.fn((_input: { clientId: string; line: string; reply: string }, signal?: AbortSignal) => {
        capturedSignal = signal;
        return new Promise<{ correction: { youSaid: string; sayDevanagari: string; sayRomanized: string } }>((resolve) => {
          resolveOldCall = resolve;
        });
      });
      startLiveLineChecks({ clientId: 'client-12345678', request });

      const view = await renderSession();
      mockTranscriptSnapshot?.([
        { id: 'you-1', speaker: 'you', text: 'Main kitaab khareedataa' },
        { id: 'asha-1', speaker: 'asha', text: "Say 'main kitaab khareedataa hoon'." },
      ]);
      mockStatus = 'disconnected';
      await act(async () => {
        view.rerender(<AshaVoiceSessionProvider>{null}</AshaVoiceSessionProvider>);
      });
      expect(request).toHaveBeenCalledTimes(1);
      expect(capturedSignal?.aborted).toBe(false);

      // Brand-new call starts before the old check returns.
      mockReplaceLiveChatSnapshot.mockClear();
      resetLiveCorrections();
      expect(capturedSignal?.aborted).toBe(true);

      await act(async () => {
        resolveOldCall?.({ correction: { youSaid: 'khareedataa', sayDevanagari: 'खरीदता हूँ', sayRomanized: 'khareedataa hoon' } });
        await jest.advanceTimersByTimeAsync(0);
      });
      expect(mockReplaceLiveChatSnapshot).not.toHaveBeenCalled();
    } finally {
      stopLiveLineChecks();
      resetLiveCorrections();
      jest.useRealTimers();
    }
  });
});
