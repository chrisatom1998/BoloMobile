import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { Dimensions, FlatList, Keyboard, Platform } from 'react-native';

import { isAiProcessingSuspended } from '@/lib/ai-consent-runtime';
import { phrasePlaybackKey } from '@/components/chat-message-row';
import { animatedFollowReleaseMs, CLEAR_CHAT_CONFIRMATION, tailFollowFrameMs, welcome } from '@/components/live/live-helpers';
import type { RealtimeVoiceStatus } from '@/hooks/use-realtime-conversation';
import { showAppAlert } from '@/lib/app-alert';
import { isVoiceChatMessage } from '@/lib/asha-chat-archive';
import { archiveAshaChat, deleteAllAshaChats, subscribeAshaChatSwitch } from '@/lib/asha-chat-archive-store';
import { clearAshaSessionContent, ensureAshaSessionLogLoaded, getAshaSessionReadIssue } from '@/lib/asha-session-log-store';
import { onChatRequestCancellation } from '@/lib/chat-requests';
import { hapticTap } from '@/lib/haptics';
import { speakText, stopSpeaking } from '@/lib/speech';
import type { VoiceAudioMode } from '@/lib/voice';
import { sendMobileChat } from '@/services/bolo-api';
import type { AshaResponseLanguage, ChatMessage, LearnerProfile, StructuredPhrase, StructuredReply } from '@/state/app-state-types';

type SpeakFn = (
  text: string,
  signal?: AbortSignal,
  playbackRate?: number,
  language?: AshaResponseLanguage,
  audioMode?: VoiceAudioMode,
  normalizeGeneratedChatReply?: boolean,
) => Promise<boolean>;

type UseLiveChatOptions = {
  activeMode: 'voice' | 'chat';
  aiConsent: boolean;
  appendChatMessages: (messages: ChatMessage[]) => Promise<boolean>;
  chatHistory: ChatMessage[];
  clearAudioError: () => void;
  clearChatHistory: (expected?: ChatMessage[]) => Promise<boolean>;
  clearInterruptedReason: () => void;
  clearLiveCaptions: () => void;
  clearLiveVoiceState: () => void;
  clientId: string;
  insetsBottom: number;
  isFocusedRef: RefObject<boolean>;
  onMarkPracticed: () => void;
  onResetUi: () => void;
  realtimeLocked: boolean;
  realtimeOwnsAudio: boolean;
  realtimeStatusRef: RefObject<RealtimeVoiceStatus>;
  reducedMotion: boolean;
  responseLanguage: AshaResponseLanguage;
  screenFocused: boolean;
  setActiveMode: (mode: 'voice' | 'chat') => void;
  setChatError: (message: string) => void;
  setError: Dispatch<SetStateAction<string>>;
  speak: SpeakFn;
  updateLearnerProfile: (patch: Partial<LearnerProfile>) => void;
};

/**
 * Orchestrates typed chat messaging, reply/phrase audio playback, chat reset/archive/clear
 * flows, chat-history switching, and keyboard-aware FlatList tail following.
 */
export function useLiveChat({
  activeMode,
  aiConsent,
  appendChatMessages,
  chatHistory,
  clearAudioError,
  clearChatHistory,
  clearInterruptedReason,
  clearLiveCaptions,
  clearLiveVoiceState,
  clientId,
  insetsBottom,
  isFocusedRef,
  onMarkPracticed,
  onResetUi,
  realtimeLocked,
  realtimeOwnsAudio,
  realtimeStatusRef,
  reducedMotion,
  responseLanguage,
  screenFocused,
  setActiveMode,
  setChatError,
  setError,
  speak,
  updateLearnerProfile,
}: UseLiveChatOptions) {
  const [busy, setBusy] = useState(false);
  const [readingReply, setReadingReply] = useState(false);
  const [clearingChat, setClearingChat] = useState(false);
  const [pendingUserMessage, setPendingUserMessage] = useState<ChatMessage | null>(null);
  const [playingPhrase, setPlayingPhrase] = useState<string | null>(null);
  // How far a docked keyboard reaches up from the bottom of the screen; 0 when hidden or floating.
  const [keyboardOverlap, setKeyboardOverlap] = useState(0);

  // The chat on screen right now, for callbacks that archive it before it is cleared.
  const chatHistoryRef = useRef(chatHistory);
  useEffect(() => {
    chatHistoryRef.current = chatHistory;
  }, [chatHistory]);

  const mountedRef = useRef(true);
  const requestRef = useRef<AbortController | null>(null);
  const replySpeechRef = useRef<AbortController | null>(null);
  const chatResetRef = useRef<Promise<boolean> | null>(null);
  const chatActivityRef = useRef(0);

  const listRef = useRef<FlatList<ChatMessage>>(null);
  const nearBottomRef = useRef(true);
  const followedMessageCountRef = useRef(0);
  // Pending learner row that should be brought into view. Honored only while
  // that row is on screen, or for the commit that replaces it with Asha's turn.
  const forceFollowIdRef = useRef<string | null>(null);
  // Animated send-follow emits onScroll from mid-flight offsets. Ignore those
  // until the list is near the tail, the scroll ends, or this timeout fires.
  const animatedFollowRef = useRef(false);
  const animatedFollowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeModeRef = useRef<'voice' | 'chat'>('voice');
  const previousActiveModeRef = useRef<'voice' | 'chat'>('voice');
  const pendingChatEntryAnimatedRef = useRef<boolean | null>(null);

  const visibleMessages = useMemo(
    () => clearingChat ? [welcome] : pendingUserMessage ? [welcome, ...chatHistory, pendingUserMessage] : [welcome, ...chatHistory],
    [chatHistory, clearingChat, pendingUserMessage],
  );
  const messageCount = chatHistory.length + (pendingUserMessage ? 1 : 0);
  const hasTranscriptMessages = !clearingChat && (chatHistory.length > 0 || pendingUserMessage !== null);
  const replyPlaybackLocked = busy || clearingChat || realtimeOwnsAudio;
  const languageControlLocked = busy || clearingChat || realtimeOwnsAudio;
  const clearChatDisabled = busy || clearingChat || realtimeLocked || chatHistory.length === 0;
  const keyboardCoversTabBar = screenFocused && keyboardOverlap > 0 && keyboardOverlap >= insetsBottom;

  const messageCountRef = useRef(0);
  const aiConsentRef = useRef(aiConsent);
  const clientIdRef = useRef(clientId);
  // Sync before paint so the first native content-size event sees the new count.
  useLayoutEffect(() => {
    messageCountRef.current = messageCount;
    aiConsentRef.current = aiConsent;
    clientIdRef.current = clientId;
    activeModeRef.current = activeMode;
  }, [activeMode, aiConsent, clientId, messageCount]);

  const releaseAnimatedFollow = useCallback(() => {
    animatedFollowRef.current = false;
    if (animatedFollowTimerRef.current === null) return;
    clearTimeout(animatedFollowTimerRef.current);
    animatedFollowTimerRef.current = null;
  }, []);

  const armAnimatedFollow = useCallback(() => {
    animatedFollowRef.current = true;
    if (animatedFollowTimerRef.current !== null) clearTimeout(animatedFollowTimerRef.current);
    animatedFollowTimerRef.current = setTimeout(() => {
      animatedFollowTimerRef.current = null;
      animatedFollowRef.current = false;
    }, animatedFollowReleaseMs);
  }, []);

  const scrollTailIntoView = useCallback((animated: boolean) => {
    nearBottomRef.current = true;
    listRef.current?.scrollToEnd({ animated });
  }, []);

  // Content-size changes follow only when the reader is already near the bottom.
  // VoiceHero lives in its own stage, so live captions growing in Chat mode can auto-scroll safely.
  // Refs keep a list callback from the first render aligned with the latest chat.
  const followTail = useCallback((animated: boolean) => {
    if (!aiConsentRef.current || messageCountRef.current === 0) return;
    if (!nearBottomRef.current) return;
    listRef.current?.scrollToEnd({ animated });
  }, []);

  const scrollToChat = useCallback(() => {
    nearBottomRef.current = true;
    if (activeModeRef.current === 'chat') {
      scrollTailIntoView(!reducedMotion);
      return;
    }
    pendingChatEntryAnimatedRef.current = !reducedMotion;
    setActiveMode('chat');
  }, [reducedMotion, scrollTailIntoView, setActiveMode]);

  const clearPendingUserMessage = useCallback((expectedId: string) => {
    setPendingUserMessage((current) => current?.id === expectedId ? null : current);
  }, []);

  const abortReplySpeech = useCallback(() => {
    if (!replySpeechRef.current) return;
    replySpeechRef.current?.abort();
    replySpeechRef.current = null;
    if (mountedRef.current) {
      setReadingReply(false);
      setPlayingPhrase(null);
    }
  }, []);

  useEffect(() => {
    if (activeMode === 'voice') abortReplySpeech();
  }, [abortReplySpeech, activeMode]);

  // Once the reply is visible the learner can type again. Audio has its own
  // lifetime, so stopping an old clip never cancels the next typed turn.
  const readReply = useCallback(async (text: string, language?: AshaResponseLanguage, rate = 1, phraseKey?: string) => {
    abortReplySpeech();
    clearAudioError();
    const controller = new AbortController();
    replySpeechRef.current = controller;
    setReadingReply(true);
    setPlayingPhrase(phraseKey ?? null);
    try {
      if (phraseKey) await speak(text, controller.signal, rate, 'hi', 'playback');
      else await speakText(text, controller.signal, rate, language === 'hi' ? 'hi' : undefined, 'playback', true);
    } catch (cause) {
      if (mountedRef.current && !controller.signal.aborted && isFocusedRef.current) {
        const reason = cause instanceof Error ? cause.message : 'Bolo could not play the AI voice.';
        setChatError(`Asha replied, but the voice audio could not play. ${reason}`);
      }
    } finally {
      if (replySpeechRef.current === controller) {
        replySpeechRef.current = null;
        if (mountedRef.current) {
          setReadingReply(false);
          setPlayingPhrase(null);
        }
      }
    }
  }, [abortReplySpeech, clearAudioError, isFocusedRef, setChatError, speak]);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    // Tabs stay mounted, so a keyboard opened on another tab must not move this thread.
    const showSubscription = Keyboard.addListener(showEvent, (event) => {
      if (!mountedRef.current) return;
      const { height, screenY } = event.endCoordinates;
      const screenHeight = Dimensions.get('window').height;
      // On Android, adjustResize may shrink window.height so screenY equals screenHeight while height > 0.
      // On iOS, a floating keyboard does not reach the bottom edge, so it leaves the tab bar visible.
      const overlap = Platform.OS === 'android'
        ? Math.max(height, Math.max(0, screenHeight - screenY))
        : (screenY + height >= screenHeight - 1 ? Math.max(0, screenHeight - screenY) : 0);
      setKeyboardOverlap(overlap);
      if (screenFocused) scrollTailIntoView(!reducedMotion);
    });
    const hideSubscription = Keyboard.addListener(hideEvent, () => {
      if (mountedRef.current) setKeyboardOverlap(0);
    });
    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, [reducedMotion, screenFocused, scrollTailIntoView]);

  // A new message follows the tail when the reader is already near it. A send
  // names its pending row so the same follow runs after that row commits, even
  // if they had scrolled up. Entering Chat mode also scrolls to the latest row
  // once LiveChatList has mounted. The first scrollToEnd can run before layout,
  // so retry once on the next frame.
  useEffect(() => {
    const enteredChat = activeMode === 'chat' && previousActiveModeRef.current !== 'chat';
    previousActiveModeRef.current = activeMode;
    if (activeMode !== 'chat') return;
    const previousCount = followedMessageCountRef.current;
    const countChanged = messageCount !== previousCount;
    followedMessageCountRef.current = messageCount;
    const forceId = forceFollowIdRef.current;
    const showsForcedRow = forceId !== null && pendingUserMessage?.id === forceId;
    // A fast success replaces the pending row in the same commit the count grows.
    // A failure clears the id before that, so a later voice turn cannot inherit it.
    const forcedSendLanded = forceId !== null && !showsForcedRow && messageCount > previousCount;
    if (forceId !== null && !showsForcedRow) forceFollowIdRef.current = null;
    const forceFollow = showsForcedRow || forcedSendLanded;
    const entryAnimated = pendingChatEntryAnimatedRef.current;
    pendingChatEntryAnimatedRef.current = null;
    if (enteredChat) nearBottomRef.current = true;
    if (!aiConsent || messageCount === 0) return;
    if (!enteredChat && (!countChanged || (!nearBottomRef.current && !forceFollow))) return;
    const animate = enteredChat
      ? Boolean(entryAnimated) && !reducedMotion
      : forceFollow && !reducedMotion;
    let settled = false;
    let firstFrame = 0;
    let secondFrame = 0;
    const kick = setTimeout(() => {
      firstFrame = requestAnimationFrame(() => {
        if (animate) armAnimatedFollow();
        listRef.current?.scrollToEnd({ animated: animate });
        secondFrame = requestAnimationFrame(() => {
          if (animate) armAnimatedFollow();
          listRef.current?.scrollToEnd({ animated: animate });
          settled = true;
          if (!forceFollow && !enteredChat) return;
          if (forceFollow) forceFollowIdRef.current = null;
          nearBottomRef.current = true;
        });
      });
    }, tailFollowFrameMs);
    return () => {
      clearTimeout(kick);
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
      if (!settled) releaseAnimatedFollow();
    };
  }, [activeMode, aiConsent, armAnimatedFollow, messageCount, pendingUserMessage, reducedMotion, releaseAnimatedFollow]);

  const cancelPendingReply = useCallback(() => {
    abortReplySpeech();
    if (!requestRef.current) return;
    requestRef.current.abort();
    requestRef.current = null;
    forceFollowIdRef.current = null;
    setBusy(false);
    setPendingUserMessage(null);
  }, [abortReplySpeech]);

  // A blur alone still lets a reply land. A change of consent or identity must
  // cancel even if the screen stays mounted, including the API's network retry.
  useLayoutEffect(() => {
    if (!aiConsent) return undefined;
    const unsubscribe = onChatRequestCancellation(cancelPendingReply);
    return () => {
      unsubscribe();
      cancelPendingReply();
    };
  }, [aiConsent, cancelPendingReply, clientId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestRef.current?.abort();
      requestRef.current = null;
      replySpeechRef.current?.abort();
      replySpeechRef.current = null;
      if (animatedFollowTimerRef.current !== null) clearTimeout(animatedFollowTimerRef.current);
      void stopSpeaking();
    };
  }, []);

  const recordTurn = useCallback((result: { transcript: string; reply: string; language: 'en' | 'hi'; structured?: StructuredReply }) => {
    if (!mountedRef.current) return;
    const now = Date.now();
    // speakText prepares clips with an abort signal. A detached preload could
    // keep sending the reply for speech after consent was withdrawn.
    const additions: ChatMessage[] = [];
    if (result.transcript.trim()) additions.push({ id: `you-${now}`, role: 'you', text: result.transcript.trim() });
    additions.push({
      id: `asha-${now}`,
      role: 'asha',
      text: result.reply.trim(),
      language: result.language,
      ...(result.structured ? { structured: result.structured } : {}),
    });
    void appendChatMessages(additions);
    onMarkPracticed();
  }, [appendChatMessages, onMarkPracticed]);

  // `playbackRate` below 1 is the transcript's Slower button; Listen and Repeat use normal speed.
  const playReply = useCallback((message: ChatMessage, playbackRate = 1) => {
    if (!aiConsent || replyPlaybackLocked) return;
    setError('');
    void readReply(message.text, message.language, playbackRate);
  }, [aiConsent, readReply, replyPlaybackLocked, setError]);

  // A phrase card's Listen speaks that phrase's Devanagari alone, as Hindi, never the English framing around it.
  const playPhrase = useCallback((message: ChatMessage, phrase: StructuredPhrase) => {
    if (!aiConsent || replyPlaybackLocked) return;
    setError('');
    void readReply(phrase.devanagari, 'hi', 1, phrasePlaybackKey(message.id, phrase));
  }, [aiConsent, readReply, replyPlaybackLocked, setError]);

  const changeResponseLanguage = useCallback((nextLanguage: AshaResponseLanguage) => {
    if (languageControlLocked || nextLanguage === responseLanguage) return;
    abortReplySpeech();
    void stopSpeaking();
    clearLiveCaptions();
    setError('');
    clearAudioError();
    updateLearnerProfile({ responseLanguage: nextLanguage });
  }, [abortReplySpeech, clearAudioError, clearLiveCaptions, languageControlLocked, responseLanguage, setError, updateLearnerProfile]);

  const resetChat = useCallback((action: 'archive' | 'clearAll' | 'clearCurrent'): Promise<boolean> => {
    if (chatResetRef.current) return chatResetRef.current;
    // Invalidate a pending typed request before clearing, even if its network
    // response arrives after abort. No old turn may repopulate the new chat.
    cancelPendingReply();
    setClearingChat(true);
    void stopSpeaking();
    clearLiveVoiceState();
    onResetUi();
    setError('');
    clearAudioError();
    // A new conversation must not remove the only copy of a chat. Keep the
    // reset locked during the save and leave newer messages alone.
    const messages = chatHistoryRef.current;
    const clearCurrent = () => chatHistoryRef.current === messages ? clearChatHistory(messages) : Promise.resolve(false);
    const clear = async () => {
      if (action === 'archive' && messages.length > 0) return archiveAshaChat(messages, clearCurrent);
      if (action === 'clearAll') {
        // Leave the current chat and its Clear button available for retry if
        // a saved call or the archive can't be cleared on disk.
        await clearAshaSessionContent();
        if (chatHistoryRef.current !== messages) return false;
        await deleteAllAshaChats('clearChat');
      }
      return clearCurrent();
    };
    const pending = clear().catch(() => false).finally(() => {
      if (chatResetRef.current !== pending) return;
      chatResetRef.current = null;
      if (mountedRef.current) setClearingChat(false);
    });
    chatResetRef.current = pending;
    return pending;
  }, [cancelPendingReply, clearAudioError, clearChatHistory, clearLiveVoiceState, onResetUi, setError]);

  const clearSavedChat = useCallback(async () => {
    // The confirmation can remain open while new work starts. Read refs here,
    // not the state captured when the alert was originally displayed.
    if (!mountedRef.current || requestRef.current || chatResetRef.current || realtimeStatusRef.current !== 'disconnected') return;
    const activity = ++chatActivityRef.current;
    // Check that all parts can be opened before removing the typed half.
    await ensureAshaSessionLogLoaded();
    if (!mountedRef.current || chatActivityRef.current !== activity || requestRef.current || chatResetRef.current || realtimeStatusRef.current !== 'disconnected') return;
    if (getAshaSessionReadIssue()) {
      const recovery = 'Open History, then Last voice call details to check unavailable calls.';
      const messages = chatHistoryRef.current;
      if (!messages.length || messages.some(isVoiceChatMessage)) {
        setChatError(recovery);
        return;
      }
      showAppAlert('Some calls couldn’t open', `You can still delete just this typed chat. Past chats and calls will stay on this device. ${recovery}`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete this chat', style: 'destructive', onPress: () => {
          if (!mountedRef.current || chatHistoryRef.current !== messages || chatActivityRef.current !== activity ||
              requestRef.current || chatResetRef.current || realtimeStatusRef.current !== 'disconnected') return;
          void resetChat('clearCurrent').then((cleared) => {
            if (mountedRef.current && chatActivityRef.current === activity && !cleared) setChatError('This chat could not be deleted. Please try again.');
          });
        } },
      ]);
      return;
    }
    // Learner-initiated only: the automatic reset before a new session never touches
    // saved sessions, and this explicit delete keeps queued reports and their retries.
    // Chat history goes too: the confirmation promises every saved transcript.
    const cleared = await resetChat('clearAll');
    if (mountedRef.current && chatActivityRef.current === activity && !cleared) {
      setChatError('Bolo couldn’t clear everything. Some messages may already be gone. Please try again.');
    }
  }, [realtimeStatusRef, resetChat, setChatError]);

  // Chat history is about to replace the chat on screen with a past one. Drop a typed
  // request still in flight, or its reply would be appended to the reopened chat,
  // and clear stale banners or live captions from the earlier session.
  useEffect(() => subscribeAshaChatSwitch((destination) => {
    // Returning to this same chat must not interrupt its pending answer.
    if (destination === 'current' || destination === 'voice') {
      setActiveMode(destination === 'voice' ? 'voice' : 'chat');
      return;
    }
    chatActivityRef.current += 1;
    cancelPendingReply();
    void stopSpeaking();
    if (!mountedRef.current) return;
    clearInterruptedReason();
    setError('');
    clearAudioError();
    clearLiveCaptions();
    setActiveMode('chat');
  }), [cancelPendingReply, clearAudioError, clearInterruptedReason, clearLiveCaptions, setActiveMode, setError]);

  /** New chat: the chat on screen moves to Chat history and the screen starts empty. */
  const startNewChat = useCallback(async () => {
    if (!mountedRef.current || requestRef.current || chatResetRef.current || realtimeStatusRef.current !== 'disconnected') return;
    const messages = chatHistoryRef.current;
    if (messages.length === 0) return;
    hapticTap();
    const activity = ++chatActivityRef.current;
    const cleared = await resetChat('archive');
    if (mountedRef.current && chatActivityRef.current === activity && !cleared) {
      setChatError('A new chat could not be started. Please try again.');
    }
  }, [realtimeStatusRef, resetChat, setChatError]);

  const confirmClearChat = useCallback(() => {
    if (clearChatDisabled) return;
    const activity = chatActivityRef.current;
    showAppAlert(
      'Clear Asha chat?',
      CLEAR_CHAT_CONFIRMATION,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear chat', style: 'destructive', onPress: () => {
          if (chatActivityRef.current === activity) void clearSavedChat();
        } },
      ],
    );
  }, [clearChatDisabled, clearSavedChat]);

  const sendText = useCallback(async (raw: string, keepUnsent?: (text: string) => void): Promise<boolean> => {
    const text = raw.trim().slice(0, 500);
    if (isAiProcessingSuspended() || !aiConsent || !aiConsentRef.current || clientIdRef.current !== clientId || !text || busy || realtimeLocked || requestRef.current || chatResetRef.current || realtimeStatusRef.current !== 'disconnected') return false;
    hapticTap();
    abortReplySpeech();
    chatActivityRef.current += 1;
    const userMessage: ChatMessage = { id: `you-${Date.now()}`, role: 'you', text };
    // Tie the follow to this row. A failure clears it before the next paint, so
    // a later voice turn cannot inherit a send that never stayed on screen.
    forceFollowIdRef.current = userMessage.id;
    setPendingUserMessage(userMessage);
    setBusy(true);
    setError('');
    const controller = new AbortController();
    requestRef.current = controller;
    try {
      const result = await sendMobileChat({ text, messages: chatHistory, clientId, responseLanguage }, controller.signal);
      if (!mountedRef.current || controller.signal.aborted || requestRef.current !== controller || !aiConsentRef.current || clientIdRef.current !== clientId) {
        if (forceFollowIdRef.current === userMessage.id) forceFollowIdRef.current = null;
        if (mountedRef.current) clearPendingUserMessage(userMessage.id);
        return false;
      }
      clearPendingUserMessage(userMessage.id);
      recordTurn({ transcript: userMessage.text, reply: result.reply, language: result.language, structured: result.structured });
      if (isFocusedRef.current && activeModeRef.current === 'chat' && realtimeStatusRef.current === 'disconnected') {
        void readReply(result.reply, result.language);
      }
      return true;
    } catch (cause) {
      if (forceFollowIdRef.current === userMessage.id) forceFollowIdRef.current = null;
      if (mountedRef.current) clearPendingUserMessage(userMessage.id);
      if (mountedRef.current && !controller.signal.aborted) {
        // Shortcuts have no draft of their own. Leave the question ready for
        // the learner to send again after a connection failure.
        keepUnsent?.(text);
        setChatError(cause instanceof Error ? cause.message : 'Asha could not answer right now.');
      }
      return false;
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        if (mountedRef.current) setBusy(false);
      }
    }
  }, [abortReplySpeech, aiConsent, busy, chatHistory, clearPendingUserMessage, clientId, isFocusedRef, readReply, realtimeLocked, realtimeStatusRef, recordTurn, responseLanguage, setChatError, setError]);

  const bumpChatActivity = useCallback(() => {
    chatActivityRef.current += 1;
  }, []);

  const archiveAndResetChat = useCallback(() => resetChat('archive'), [resetChat]);

  return {
    abortReplySpeech,
    readingReply,
    animatedFollowRef,
    archiveAndResetChat,
    bumpChatActivity,
    busy,
    changeResponseLanguage,
    clearChatDisabled,
    clearingChat,
    confirmClearChat,
    followTail,
    hasTranscriptMessages,
    keyboardCoversTabBar,
    keyboardOverlap,
    languageControlLocked,
    listRef,
    nearBottomRef,
    pendingUserMessage,
    playPhrase,
    playReply,
    playingPhrase,
    releaseAnimatedFollow,
    replyPlaybackLocked,
    scrollToChat,
    sendText,
    startNewChat,
    visibleMessages,
  };
}
