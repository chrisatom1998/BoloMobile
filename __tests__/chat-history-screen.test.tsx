import { act, fireEvent, render } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';

import ChatHistoryScreen from '../src/app/chat-history';
import { createAshaChatRecord, type AshaChatRecord } from '../src/lib/asha-chat-archive';
import { UnavailableCallError } from '../src/lib/asha-session-log-store';
import type { ChatMessage } from '../src/state/app-state-types';
import { spacing } from '../src/theme';

const mockRouter = { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), dismissTo: jest.fn(), push: jest.fn() };
const chatRoute = { pathname: '/live', params: { mode: 'chat' } };
let mockInsets = { top: 0, bottom: 0, left: 0, right: 0 };
let mockParams: { chatId?: string; current?: string } = {};
let mockChats: AshaChatRecord[] = [];
let mockChatHistory: ChatMessage[] = [];
let mockAiConsent = true;
let mockScript: 'both' | 'devanagari' | 'latin' = 'latin';
let mockFloatingStatus: 'disconnected' | 'ready' = 'disconnected';
let mockFocused = true;
let mockAudioSessionActive = false;
const mockClearChatHistory = jest.fn(async () => true);
const mockReopen = jest.fn(async (_expected: unknown, _messages: unknown) => true);
const mockAnnounceSwitch = jest.fn();
const mockClearSessionRows = jest.fn(async (_ids: readonly string[], _options?: unknown) => undefined);
const mockArchive = jest.fn(async (_messages: unknown) => true);
const mockRemove = jest.fn(async (_id: string) => undefined);
const mockShowAppAlert = jest.fn();

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useFocusEffect: (effect: () => () => void) => {
    const focused = mockFocused;
    jest.requireActual('react').useEffect(() => focused ? effect() : undefined, [effect, focused]);
  },
  useLocalSearchParams: () => mockParams,
  useRouter: () => mockRouter,
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => mockInsets,
}));
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/lib/app-alert', () => ({ showAppAlert: (...args: unknown[]) => mockShowAppAlert(...args) }));
jest.mock('@/lib/voice', () => ({ isRealtimeVoiceSessionActive: () => mockAudioSessionActive }));
jest.mock('@/lib/asha-session-log-store', () => ({
  clearAshaSessionContentForRows: (...args: Parameters<typeof mockClearSessionRows>) => mockClearSessionRows(...args),
  UnavailableCallError: class UnavailableCallError extends Error {},
}));
jest.mock('@/lib/asha-chat-archive-store', () => ({
  announceAshaChatSwitch: (...args: unknown[]) => mockAnnounceSwitch(...args),
  swapAshaChat: async (selected: AshaChatRecord, messages: ChatMessage[], switchCurrent: () => Promise<boolean>) => {
    if (messages.length && !await mockArchive(messages)) return false;
    if (!await switchCurrent()) return false;
    await mockRemove(selected.id);
    return true;
  },
  removeAshaChat: (id: string) => mockRemove(id),
  useAshaChats: () => mockChats,
}));
jest.mock('@/state/app-state', () => ({
  useAppState: () => ({
    aiConsent: mockAiConsent,
    reopenChat: mockReopen,
    chatHistory: mockChatHistory,
    clearChatHistory: mockClearChatHistory,
    learnerProfile: { scriptPreference: mockScript },
  }),
}));
jest.mock('@/state/asha-voice-session', () => ({
  useAshaVoiceSession: () => ({ available: true, status: mockFloatingStatus }),
}));

const base = Date.parse('2026-11-20T18:00:00.000Z');
const typedChat = createAshaChatRecord([
  { id: `you-${base}`, role: 'you', text: 'How do I say thank you?' },
  { id: `asha-${base}`, role: 'asha', text: 'Say dhanyavaad.', language: 'en' },
]) as AshaChatRecord;
const voiceChat = createAshaChatRecord([
  { id: `live-${base + 3_600_000}-1-0`, role: 'asha', text: 'नमस्ते! आप कैसे हैं?', language: 'hi' },
  { id: `live-${base + 3_600_000}-1-1`, role: 'you', text: 'Main theek hoon' },
]) as AshaChatRecord;
const currentChat: ChatMessage[] = [{ id: `you-${base + 7_200_000}`, role: 'you', text: 'What is chai?' }];

function alertAction(text: string) {
  const buttons = mockShowAppAlert.mock.calls.at(-1)?.[2] as { text: string; onPress?: () => void }[] | undefined;
  return buttons?.find((button) => button.text === text);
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

describe('Chat history screen', () => {
  beforeEach(() => {
    mockScript = 'latin';
    mockInsets = { top: 0, bottom: 0, left: 0, right: 0 };
    jest.clearAllMocks();
    mockParams = {};
    mockChats = [voiceChat, typedChat];
    mockChatHistory = [];
    mockAiConsent = true;
    mockFloatingStatus = 'disconnected';
    mockFocused = true;
    mockAudioSessionActive = false;
  });

  it('explains itself when nothing is saved yet', async () => {
    mockChats = [];
    const view = await render(<ChatHistoryScreen />);
    expect(view.getByTestId('chat-history-empty')).toBeTruthy();
    expect(view.getByText('No past chats yet')).toBeTruthy();
    expect(view.queryByTestId('chat-history-list')).toBeNull();
    expect(view.getByText(/Bolo keeps your 30 most recent chats on this device\. You can read them offline\./u)).toBeTruthy();
    expect(view.getByText(/shares recent messages with Asha when you send a new message/u)).toBeTruthy();
  });

  it('lists past chats newest first with a title, preview, and kind, and opens the one tapped', async () => {
    const view = await render(<ChatHistoryScreen />);
    const rows = view.getAllByTestId('chat-history-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.props.accessibilityLabel).toMatch(/^Voice call: Main theek hoon\. .+ · 2 messages$/u);
    expect(rows[1]?.props.accessibilityLabel).toMatch(/^Typed chat: How do I say thank you\?\. .+ · 2 messages$/u);
    expect(view.queryByText(/[ऀ-ॿ]/u)).toBeNull();
    expect(view.getByText('Say dhanyavaad.')).toBeTruthy();
    expect(view.queryByTestId('chat-history-current')).toBeNull();

    await fireEvent.press(rows[1]!);
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/chat-history', params: { chatId: typedChat.id } });
  });

  it('shows the chat that is open now and goes back to it', async () => {
    mockChatHistory = currentChat;
    const view = await render(<ChatHistoryScreen />);
    const current = view.getByTestId('chat-history-current');
    expect(current.props.accessibilityLabel).toBe('Current chat, 1 message');
    expect(view.getByText('What is chai?')).toBeTruthy();
    await fireEvent.press(current);
    expect(mockAnnounceSwitch).toHaveBeenCalledWith('current');
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('can reopen the current chat from a cold history link', async () => {
    mockChatHistory = currentChat;
    mockRouter.canGoBack.mockReturnValueOnce(false);
    const view = await render(<ChatHistoryScreen />);
    await fireEvent.press(view.getByTestId('chat-history-current'));
    expect(mockRouter.replace).toHaveBeenCalledWith(chatRoute);
  });

  it('lets a learner read and delete only the current chat without re-enabling AI', async () => {
    mockAiConsent = false;
    mockChatHistory = typedChat.messages;
    mockChats = [voiceChat];
    const view = await render(<ChatHistoryScreen />);
    await fireEvent.press(view.getByTestId('chat-history-current'));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/chat-history', params: { current: '1' } });
    expect(mockAnnounceSwitch).not.toHaveBeenCalled();
    mockParams = { current: '1' };
    await view.rerender(<ChatHistoryScreen />);
    expect(view.getByLabelText('You: How do I say thank you?')).toBeTruthy();
    expect(view.getByLabelText('Asha: Say dhanyavaad.')).toBeTruthy();
    expect(view.getByTestId('chat-history-continue').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(view.getByLabelText('Delete this chat'));
    expect(mockClearChatHistory).not.toHaveBeenCalled();
    await act(async () => { alertAction('Delete chat')?.onPress?.(); });
    expect(mockClearChatHistory).toHaveBeenCalledTimes(1);
    expect(mockClearSessionRows).toHaveBeenCalledWith(typedChat.messages.map((row) => row.id), expect.objectContaining({ readableOnly: false }));
    expect(mockRemove).not.toHaveBeenCalled();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('links to the last voice call details', async () => {
    const view = await render(<ChatHistoryScreen />);
    await fireEvent.press(view.getByText('Last voice call details'));
    expect(mockRouter.push).toHaveBeenCalledWith('/last-session');
  });

  it('shows a past chat read-only; with the Latin setting, Hindi is romanized, set apart, and tagged as Hindi', async () => {
    mockParams = { chatId: voiceChat.id };
    const view = await render(<ChatHistoryScreen />);
    expect(view.getByTestId('chat-history-summary').props.accessibilityLabel).toMatch(/^Voice call, .+, 2 messages$/u);
    expect(view.getByTestId('chat-history-transcript').props.accessibilityLabel).toBe('Transcript, 2 lines, read only');
    const reply = view.getByLabelText(/^Asha: Namaste! /u);
    expect(reply.props.accessibilityLanguage).toBe('hi-IN');
    expect(view.queryByText(/[ऀ-ॿ]/u)).toBeNull();
    expect(view.getAllByTestId('saved-transcript-romanized')[0]).toHaveStyle({ fontStyle: 'italic' });
    expect(view.getByLabelText('You: Main theek hoon')).toBeTruthy();
  });

  it('uses the chat rule in the list too: romanized Hindi is italic', async () => {
    const view = await render(<ChatHistoryScreen />);
    const romanized = view.getAllByTestId('saved-transcript-romanized');
    expect(romanized.length).toBeGreaterThan(0);
    romanized.forEach((span) => expect(span).toHaveStyle({ fontStyle: 'italic' }));
  });

  it('gives lines with Hindi script extra height so marks are not clipped', async () => {
    mockParams = { chatId: voiceChat.id };
    mockScript = 'devanagari';
    const view = await render(<ChatHistoryScreen />);
    const span = view.getAllByTestId('saved-transcript-devanagari')[0]!;
    expect(span).toHaveStyle({ fontFamily: 'Tiro Devanagari Hindi', fontSize: 16 });
    const lines = view.getAllByTestId('saved-transcript-line');
    expect(lines.filter((line) => (StyleSheet.flatten(line.props.style) as { lineHeight?: number }).lineHeight === 23)).toHaveLength(1);
    expect(lines.filter((line) => (StyleSheet.flatten(line.props.style) as { lineHeight?: number }).lineHeight === Math.ceil(16 * 1.6))).toHaveLength(1);
  });

  it('follows the Hindi-script setting like the live chat', async () => {
    mockParams = { chatId: voiceChat.id };
    mockScript = 'devanagari';
    const view = await render(<ChatHistoryScreen />);
    expect(view.getAllByTestId('saved-transcript-devanagari')[0]).toHaveTextContent(/नमस्ते/u);
    expect(view.queryByTestId('saved-transcript-romanized')).toBeNull();
  });

  it('follows the both-scripts setting like the live chat', async () => {
    mockParams = { chatId: voiceChat.id };
    mockScript = 'both';
    const view = await render(<ChatHistoryScreen />);
    expect(view.getAllByTestId('saved-transcript-devanagari').length).toBeGreaterThan(0);
    expect(view.getAllByTestId('saved-transcript-romanized').length).toBeGreaterThan(0);
  });

  it('continues a past chat: saves the open chat, swaps in the old one, and returns to Asha', async () => {
    mockParams = { chatId: typedChat.id };
    mockChatHistory = currentChat;
    const view = await render(<ChatHistoryScreen />);
    await fireEvent.press(view.getByTestId('chat-history-continue'));
    await act(async () => {
      for (let index = 0; index < 10; index += 1) await Promise.resolve();
    });
    expect(mockArchive).toHaveBeenCalledWith(currentChat);
    expect(mockAnnounceSwitch).toHaveBeenCalledTimes(1);
    expect(mockArchive.mock.invocationCallOrder[0]).toBeLessThan(mockAnnounceSwitch.mock.invocationCallOrder[0] ?? 0);
    expect(mockAnnounceSwitch.mock.invocationCallOrder[0]).toBeLessThan(mockReopen.mock.invocationCallOrder[0] ?? 0);
    expect(mockReopen.mock.invocationCallOrder[0]).toBeLessThan(mockRemove.mock.invocationCallOrder[0] ?? 0);
    expect(mockClearChatHistory).not.toHaveBeenCalled();
    expect(mockReopen).toHaveBeenCalledWith(currentChat, typedChat.messages);
    expect(mockRemove).toHaveBeenCalledWith(typedChat.id);
    expect(mockRouter.dismissTo).toHaveBeenCalledWith(chatRoute);
  });

  it.each(['unmount', 'leave and return', 'new message', 'other selection', 'call starts', 'microphone starts', 'consent revoked'])(
    'abandons an unfinished reopen after a change (%s)', async (change) => {
      let finishArchive!: (ok: boolean) => void;
      mockArchive.mockReturnValueOnce(new Promise<boolean>((resolve) => { finishArchive = resolve; }));
      mockParams = { chatId: typedChat.id };
      mockChatHistory = currentChat;
      const view = await render(<ChatHistoryScreen />);
      await fireEvent.press(view.getByTestId('chat-history-continue'));
      expect(mockArchive).toHaveBeenCalledTimes(1);
      if (change === 'unmount') {
        await view.unmount();
      } else {
        if (change === 'leave and return') {
          mockFocused = false;
          await view.rerender(<ChatHistoryScreen />);
          mockFocused = true;
        }
        if (change === 'new message') mockChatHistory = [...currentChat, ...voiceChat.messages];
        if (change === 'other selection') mockParams = { chatId: voiceChat.id };
        if (change === 'call starts') mockFloatingStatus = 'ready';
        if (change === 'microphone starts') mockAudioSessionActive = true;
        if (change === 'consent revoked') mockAiConsent = false;
        await view.rerender(<ChatHistoryScreen />);
      }
      await act(async () => { finishArchive(true); });
      expect(mockAnnounceSwitch).not.toHaveBeenCalled();
      expect(mockClearChatHistory).not.toHaveBeenCalled();
      expect(mockReopen).not.toHaveBeenCalled();
      expect(mockRemove).not.toHaveBeenCalled();
      expect(mockRouter.dismissTo).not.toHaveBeenCalled();
      if (change === 'leave and return' || change === 'new message') {
        await fireEvent.press(view.getByTestId('chat-history-continue'));
        expect(mockRouter.dismissTo).toHaveBeenCalledWith(chatRoute);
      }
    },
  );

  it('keeps both chats in place if the open chat cannot be saved', async () => {
    mockParams = { chatId: typedChat.id };
    mockChatHistory = currentChat;
    mockArchive.mockResolvedValueOnce(false);
    const view = await render(<ChatHistoryScreen />);
    await fireEvent.press(view.getByTestId('chat-history-continue'));
    expect(mockClearChatHistory).not.toHaveBeenCalled();
    expect(mockReopen).not.toHaveBeenCalled();
    expect(mockRemove).not.toHaveBeenCalled();
    expect(view.getByRole('alert').props.children).toBe('This chat could not be opened. Please try again.');
  });

  it('does not navigate back when a different screen opens during the write', async () => {
    let finishWrite!: (ok: boolean) => void;
    mockReopen.mockReturnValueOnce(new Promise<boolean>((resolve) => { finishWrite = resolve; }));
    mockParams = { chatId: typedChat.id };
    mockChatHistory = currentChat;
    const view = await render(<ChatHistoryScreen />);
    await fireEvent.press(view.getByTestId('chat-history-continue'));
    expect(mockReopen).toHaveBeenCalledWith(currentChat, typedChat.messages);
    mockFocused = false;
    await view.rerender(<ChatHistoryScreen />);
    await act(async () => { finishWrite(true); });
    expect(mockRemove).toHaveBeenCalledWith(typedChat.id);
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();
  });

  it('keeps the past chat in history when the reopened chat cannot be stored', async () => {
    mockParams = { chatId: typedChat.id };
    mockReopen.mockResolvedValueOnce(false);
    const view = await render(<ChatHistoryScreen />);
    await fireEvent.press(view.getByTestId('chat-history-continue'));
    await act(async () => {
      for (let index = 0; index < 10; index += 1) await Promise.resolve();
    });
    expect(mockReopen).toHaveBeenCalledWith([], typedChat.messages);
    expect(mockRemove).not.toHaveBeenCalled();
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();
    expect(view.getByRole('alert').props.children).toBe('This chat could not be opened. Please try again.');
  });

  it('does not overwrite the open chat with an older copy of itself', async () => {
    mockParams = { chatId: typedChat.id };
    mockChatHistory = [...typedChat.messages, { id: `you-${base + 5_000}`, role: 'you', text: 'A newer line' }];
    const view = await render(<ChatHistoryScreen />);
    await fireEvent.press(view.getByTestId('chat-history-continue'));
    await act(async () => {
      for (let index = 0; index < 10; index += 1) await Promise.resolve();
    });
    expect(mockAnnounceSwitch).toHaveBeenCalledTimes(1);
    expect(mockArchive).not.toHaveBeenCalled();
    expect(mockClearChatHistory).not.toHaveBeenCalled();
    expect(mockReopen).not.toHaveBeenCalled();
    expect(mockRemove).toHaveBeenCalledWith(typedChat.id);
    expect(mockRouter.dismissTo).toHaveBeenCalledWith(chatRoute);
  });

  it('guards Continue this chat against rapid double-taps before state commits', async () => {
    let finishWrite!: (ok: boolean) => void;
    mockReopen.mockReturnValueOnce(new Promise<boolean>((resolve) => { finishWrite = resolve; }));
    mockParams = { chatId: typedChat.id };
    mockChatHistory = currentChat;
    const view = await render(<ChatHistoryScreen />);
    const button = view.getByTestId('chat-history-continue');
    const onPress = getOnPress(button);
    await act(async () => {
      onPress();
      onPress();
    });
    expect(mockReopen).toHaveBeenCalledTimes(1);
    await act(async () => {
      finishWrite(true);
      for (let index = 0; index < 10; index += 1) await Promise.resolve();
    });
    expect(mockRouter.dismissTo).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['during a voice call', () => { mockFloatingStatus = 'ready'; }, 'End your voice call to continue this chat.'],
    ['without AI consent', () => { mockAiConsent = false; }, 'Turn on Asha in the Asha tab to continue this chat. You can still read it here.'],
  ])('cannot continue a chat %s, but can still read it', async (_name, arrange, note) => {
    arrange();
    mockParams = { chatId: typedChat.id };
    const view = await render(<ChatHistoryScreen />);
    const button = view.getByTestId('chat-history-continue');
    expect(button.props.accessibilityState).toEqual({ disabled: true });
    expect(view.getByText(note)).toBeTruthy();
    await fireEvent.press(button);
    expect(mockClearChatHistory).not.toHaveBeenCalled();
    expect(view.getByLabelText('You: How do I say thank you?')).toBeTruthy();
  });

  it('deletes one chat only after confirmation', async () => {
    mockParams = { chatId: typedChat.id };
    const view = await render(<ChatHistoryScreen />);
    await fireEvent.press(view.getByLabelText('Delete this chat'));
    expect(mockShowAppAlert).toHaveBeenLastCalledWith('Delete this chat?', expect.stringMatching(/removed from this device/u), expect.any(Array));
    expect(alertAction('Cancel')).toMatchObject({ style: 'cancel' });
    expect(mockRemove).not.toHaveBeenCalled();
    await act(async () => {
      alertAction('Delete chat')?.onPress?.();
      for (let index = 0; index < 10; index += 1) await Promise.resolve();
    });
    expect(mockRemove).toHaveBeenCalledWith(typedChat.id);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockClearChatHistory).not.toHaveBeenCalled();
  });

  it('deleting a voice chat also clears its lines from the saved voice session', async () => {
    mockParams = { chatId: voiceChat.id };
    const view = await render(<ChatHistoryScreen />);
    await fireEvent.press(view.getByLabelText('Delete this chat'));
    await act(async () => {
      alertAction('Delete chat')?.onPress?.();
      for (let index = 0; index < 10; index += 1) await Promise.resolve();
    });
    expect(mockRemove).toHaveBeenCalledWith(voiceChat.id);
    expect(mockClearSessionRows).toHaveBeenCalledWith(voiceChat.messages.map((message) => message.id), expect.objectContaining({ readableOnly: false }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('points to call recovery only when the requested call could not be read', async () => {
    mockParams = { chatId: voiceChat.id };
    mockClearSessionRows.mockRejectedValueOnce(new UnavailableCallError());
    const view = await render(<ChatHistoryScreen />);
    await fireEvent.press(view.getByLabelText('Delete this chat'));
    await act(async () => { alertAction('Delete chat')?.onPress?.(); });
    expect(view.getByRole('alert')).toHaveTextContent(/Last voice call details/);
    expect(mockShowAppAlert).toHaveBeenLastCalledWith('Some calls couldn’t open', expect.stringMatching(/copy may remain/), expect.any(Array));
    expect(alertAction('Cancel')).toMatchObject({ style: 'cancel' });
    expect(mockRemove).not.toHaveBeenCalled();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('requires a second explicit choice to remove the readable copies of a voice chat', async () => {
    mockParams = { chatId: voiceChat.id };
    mockClearSessionRows.mockRejectedValueOnce(new UnavailableCallError());
    const view = await render(<ChatHistoryScreen />);
    await fireEvent.press(view.getByLabelText('Delete this chat'));
    await act(async () => { alertAction('Delete chat')?.onPress?.(); });
    expect(mockRemove).not.toHaveBeenCalled();
    await act(async () => { alertAction('Delete readable copies')?.onPress?.(); });
    expect(mockClearSessionRows).toHaveBeenLastCalledWith(voiceChat.messages.map((message) => message.id), expect.objectContaining({ readableOnly: true }));
    expect(mockRemove).toHaveBeenCalledWith(voiceChat.id);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('ignores a stale partial-delete confirmation after the current chat changes', async () => {
    mockAiConsent = false;
    mockParams = { current: '1' };
    mockChatHistory = voiceChat.messages;
    mockClearSessionRows.mockRejectedValueOnce(new UnavailableCallError());
    const view = await render(<ChatHistoryScreen />);
    await fireEvent.press(view.getByLabelText('Delete this chat'));
    await act(async () => { alertAction('Delete chat')?.onPress?.(); });
    const stale = alertAction('Delete readable copies');
    expect(stale).toBeDefined();
    mockChatHistory = currentChat;
    await view.rerender(<ChatHistoryScreen />);
    await act(async () => { stale?.onPress?.(); });
    expect(mockClearSessionRows).toHaveBeenCalledTimes(1);
    expect(mockClearChatHistory).not.toHaveBeenCalled();
    expect(mockRemove).not.toHaveBeenCalled();
  });

  it('stays put and says so when a delete cannot finish', async () => {
    mockParams = { chatId: voiceChat.id };
    mockClearSessionRows.mockRejectedValueOnce(new Error('disk full'));
    const view = await render(<ChatHistoryScreen />);
    await fireEvent.press(view.getByLabelText('Delete this chat'));
    await act(async () => {
      alertAction('Delete chat')?.onPress?.();
      for (let index = 0; index < 10; index += 1) await Promise.resolve();
    });
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(view.getByRole('alert').props.children).toBe('This chat could not be fully deleted. Please try again.');
  });

  it('says so when the chat is gone', async () => {
    mockParams = { chatId: 'you-1' };
    const view = await render(<ChatHistoryScreen />);
    expect(view.getByTestId('chat-history-missing')).toBeTruthy();
    await fireEvent.press(view.getByText('Back'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('can leave a missing chat when a link opened it without a back stack', async () => {
    mockParams = { chatId: 'unknown' };
    mockRouter.canGoBack.mockReturnValueOnce(false);
    const view = await render(<ChatHistoryScreen />);
    await fireEvent.press(view.getByText('Back'));
    expect(mockRouter.replace).toHaveBeenCalledWith('/chat-history');
  });

  it('adds bottom safe-area inset padding on Android across list and detail views', async () => {
    const originalPlatform = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    mockInsets = { top: 0, bottom: 48, left: 0, right: 0 };
    try {
      const listView = await render(<ChatHistoryScreen />);
      expect(StyleSheet.flatten(listView.getByTestId('chat-history-scroll').props.contentContainerStyle).paddingBottom).toBe(spacing.xxl + 48);

      mockParams = { chatId: typedChat.id };
      const detailView = await render(<ChatHistoryScreen />);
      expect(StyleSheet.flatten(detailView.getByTestId('chat-history-scroll').props.contentContainerStyle).paddingBottom).toBe(spacing.xxl + 48);
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
    }
  });
});
