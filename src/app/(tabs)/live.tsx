import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { History } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import { AppState, Text, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AiConsentGate } from '@/components/ai-consent-gate';
import {
  CLEAR_CHAT_CONFIRMATION,
  LIVE_OFFLINE_MESSAGE,
  visibleChipRowWidth,
} from '@/components/live/live-helpers';
import { createLiveStyles } from '@/components/live/live-styles';
import { LiveScreenView } from '@/components/live/live-screen-view';
import type { LiveComposerHandle } from '@/components/live-composer';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { useForegroundTimer } from '@/hooks/use-foreground-timer';
import { useLargeTextLayout } from '@/hooks/use-large-text-layout';
import { useLiveChat } from '@/hooks/use-live-chat';
import { useLiveReporting } from '@/hooks/use-live-reporting';
import { useLiveVoiceSession } from '@/hooks/use-live-voice-session';
import { useMotionPreference } from '@/hooks/use-motion-preference';
import { useSpeakText } from '@/hooks/use-speak-text';
import { showAppAlert } from '@/lib/app-alert';
import { takePendingLessonChat } from '@/lib/lesson-chat-handoff';
import { ensureAshaSessionLogLoaded } from '@/lib/asha-session-log-store';
import { stopSpeaking } from '@/lib/speech';
import { DEFAULT_MOTION_PREFERENCE, SAVED_PHRASES_FULL_MESSAGE, SAVED_PHRASES_FULL_TITLE } from '@/lib/storage';
import { useAppState } from '@/state/app-state';
import type { AshaResponseLanguage, ChatMessage, SavedPhrase, StructuredPhrase } from '@/state/app-state-types';
import { layout, makeStyles, spacing, useTheme } from '@/theme';

export { CLEAR_CHAT_CONFIRMATION, LIVE_OFFLINE_MESSAGE, visibleChipRowWidth };
export { createLiveStyles };

// Below this width (covering 375–393pt phones), adding the active-call Minimize button
// alongside Asha + Voice|Chat + EN/HI + Settings can exceed inner width unless the topbar wraps.
const HEADER_MINIMIZE_WRAP_BELOW = 408;

export default function LiveScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { fontScale, height: windowHeight, width: windowWidth } = useWindowDimensions();
  const heroContentWidth = Math.max(288, Math.min(420, windowWidth - spacing.xxl));
  const compactVoiceLayout = windowHeight < 760;
  const largeTextLayout = useLargeTextLayout();
  // At the standard text size a narrow header can wrap only the controls that need it.
  const reflowHeaderLayout = largeTextLayout || fontScale >= 1.2;
  const wrapHeaderForMinimize = windowWidth < HEADER_MINIMIZE_WRAP_BELOW;
  const accessibilityCompact = fontScale >= layout.accessibilityFontScale;
  const { elapsedSeconds, reset: resetPracticeTimer, touch: touchPracticeTimer } = useForegroundTimer();
  const { addPracticeSeconds, aiConsent, appendChatMessages, replaceLiveChatSnapshot, chatHistory, clearChatHistory, clientId, learnerProfile, markLiveTurn, motionPreference = DEFAULT_MOTION_PREFERENCE, phraseReviews = {}, phrases = [], togglePhrase, updateLearnerProfile } = useAppState();
  const { mode: motionMode, reducedMotion } = useMotionPreference(motionPreference);
  const { audioError, clearAudioError, speak } = useSpeakText();
  const responseLanguage: AshaResponseLanguage = learnerProfile.responseLanguage;

  const [consentSheetOpen, setConsentSheetOpen] = useState(false);
  const [error, setErrorState] = useState('');
  const errorSourceRef = useRef<'voice' | 'chat' | null>(null);
  const setError = useCallback((next: SetStateAction<string>) => {
    setErrorState((current) => {
      const resolved = typeof next === 'function' ? next(current) : next;
      if (!resolved) errorSourceRef.current = null;
      return resolved;
    });
  }, []);
  const setVoiceError = useCallback((message: string) => {
    errorSourceRef.current = message ? 'voice' : null;
    setErrorState(message);
  }, []);
  const setChatError = useCallback((message: string) => {
    errorSourceRef.current = message ? 'chat' : null;
    setErrorState(message);
  }, []);

  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const [activeMode, setActiveModeState] = useState<'voice' | 'chat'>(mode === 'chat' ? 'chat' : 'voice');
  const setActiveMode = useCallback((mode: 'voice' | 'chat') => {
    // Switching from Voice into Chat clears voice-specific errors so they do not linger in Chat.
    if (mode === 'chat' && errorSourceRef.current === 'voice') {
      errorSourceRef.current = null;
      setErrorState('');
    }
    setActiveModeState(mode);
  }, []);

  const [screenFocused, setScreenFocused] = useState(true);
  const isFocusedRef = useRef(true);
  const mountedRef = useRef(true);
  const practiced = useRef(false);
  const backgroundCheckpointedRef = useRef(false);
  const composerRef = useRef<LiveComposerHandle>(null);

  const [phraseMessage, setPhraseMessage] = useState<{ message: ChatMessage; prefill?: StructuredPhrase; selectedText?: string; sourceText?: string } | null>(null);
  const [phraseSheetVisible, setPhraseSheetVisible] = useState(false);
  const pendingPhraseAlertRef = useRef<{ session: number; title: string; message: string } | null>(null);
  const phraseSheetSessionRef = useRef(0);
  const closingPhraseSessionRef = useRef(0);
  // Set once the closing sheet has finished, so a save result that arrives
  // afterwards can show its own notice instead of a premature success.
  const phraseSheetDismissedRef = useRef(false);
  const [wordDefinitionPhrase, setWordDefinitionPhrase] = useState<string | null>(null);
  const [wordSheetVisible, setWordSheetVisible] = useState(false);
  const selectedChatTextRef = useRef<Map<string, { sourceText: string; text: string }>>(new Map());
  const selectionClearTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const [chipClipWidth, setChipClipWidth] = useState(0);
  const [chipWidths, setChipWidths] = useState<number[]>([0, 0, 0, 0]);
  const [hideSuggestionsChipWidth, setHideSuggestionsChipWidth] = useState(0);
  const [scrolledCompact, setScrolledCompact] = useState(false);
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  if (!accessibilityCompact && languageMenuOpen) setLanguageMenuOpen(false);

  const markPracticed = useCallback(() => {
    touchPracticeTimer();
    if (!practiced.current) {
      practiced.current = true;
      markLiveTurn();
    }
  }, [markLiveTurn, touchPracticeTimer]);

  const reporting = useLiveReporting({ chatHistory, clientId });
  const voice = useLiveVoiceSession({
    compactVoiceLayout,
    onMarkPracticed: markPracticed,
    replaceLiveChatSnapshot,
    responseLanguage,
    setError,
    setVoiceError,
  });

  const [trackedConsent, setTrackedConsent] = useState(aiConsent);
  if (aiConsent !== trackedConsent) {
    setTrackedConsent(aiConsent);
    setConsentSheetOpen(false);
    voice.setMicrophonePhase('idle');
  }

  const resetUiOnClear = useCallback(() => {
    selectionClearTimersRef.current.forEach(clearTimeout);
    selectionClearTimersRef.current.clear();
    selectedChatTextRef.current.clear();
    phraseSheetSessionRef.current += 1;
    closingPhraseSessionRef.current = phraseSheetSessionRef.current;
    pendingPhraseAlertRef.current = null;
    setPhraseSheetVisible(false);
    setPhraseMessage(null);
    setWordSheetVisible(false);
    setWordDefinitionPhrase(null);
    // Same event as the clear, so the header does not stay collapsed for a frame.
    setScrolledCompact(false);
    setLanguageMenuOpen(false);
  }, []);

  const chat = useLiveChat({
    activeMode,
    aiConsent,
    appendChatMessages,
    chatHistory,
    clearAudioError,
    clearChatHistory,
    clearInterruptedReason: voice.clearInterruptedReason,
    clearLiveCaptions: voice.clearLiveCaptions,
    clearLiveVoiceState: voice.clearLiveVoiceState,
    clientId,
    insetsBottom: insets.bottom,
    isFocusedRef,
    onMarkPracticed: markPracticed,
    onResetUi: resetUiOnClear,
    realtimeLocked: voice.realtimeLocked,
    realtimeOwnsAudio: voice.realtimeOwnsAudio,
    realtimeStatusRef: voice.realtimeStatusRef,
    reducedMotion,
    responseLanguage,
    screenFocused,
    setActiveMode,
    setChatError,
    setError,
    speak,
    updateLearnerProfile,
  });

  const { abortReplySpeech, archiveAndResetChat, bumpChatActivity } = chat;

  // "Chat with Asha about it" on a lesson's finish screen: open Chat on a fresh conversation and send
  // the learner's opener (the lesson and its phrases), so Asha answers about that lesson.
  const lessonOpenerRef = useRef<string | null>(null);
  const lessonAwaitingConsent = useRef<string | null>(null);
  const [lessonOpenerTick, setLessonOpenerTick] = useState(0);
  const { busy: chatBusy, clearingChat, sendText } = chat;
  const realtimeIdle = voice.realtimeStatus === 'disconnected';
  useFocusEffect(useCallback(() => {
    if (!screenFocused) return;
    const opener = takePendingLessonChat() ?? lessonAwaitingConsent.current;
    // A live call owns the conversation; the lesson chat is not started over it.
    if (!opener || !realtimeIdle) return;
    setActiveMode('chat');
    if (!aiConsent) {
      // Keep the existing conversation intact until the learner opts in.
      lessonAwaitingConsent.current = opener;
      setConsentSheetOpen(true);
      return;
    }
    lessonAwaitingConsent.current = null;
    let cancelled = false;
    void archiveAndResetChat().then((cleared) => {
      if (cancelled || !mountedRef.current || !isFocusedRef.current) return;
      if (!cleared) {
        setChatError('Bolo could not save your previous chat. Please try again.');
        return;
      }
      lessonOpenerRef.current = opener;
      setLessonOpenerTick((tick) => tick + 1);
    });
    return () => { cancelled = true; };
  }, [aiConsent, archiveAndResetChat, realtimeIdle, screenFocused, setActiveMode, setChatError]));
  useEffect(() => {
    const opener = lessonOpenerRef.current;
    // Wait for the emptied chat, so the earlier conversation is not sent along as context.
    if (!opener || !screenFocused || !aiConsent || !realtimeIdle || chatBusy || clearingChat || chatHistory.length > 0) return;
    lessonOpenerRef.current = null;
    void sendText(opener, composerRef.current?.keepUnsent);
  }, [aiConsent, chatBusy, chatHistory.length, clearingChat, lessonOpenerTick, realtimeIdle, screenFocused, sendText]);
  const {
    disconnectFloatingIfNotMinimized,
    floatingAsha,
    handleSessionEvent,
    invokeComposerMic,
    recordLiveSnapshot,
    showRealtimeError,
    updateLiveTranscript,
    updateRealtimeStatus,
  } = voice;

  const collapseSuggestions = accessibilityCompact || chat.hasTranscriptMessages;
  const measuredChipWidths = collapseSuggestions ? [hideSuggestionsChipWidth, ...chipWidths] : chipWidths;
  const chipViewportWidth = visibleChipRowWidth(measuredChipWidths, chipClipWidth, layout.chipPeek, spacing.sm);
  const headerCollapsed = chat.hasTranscriptMessages || scrolledCompact || accessibilityCompact;
  // At large text the fixed header (stacked title, actions, two-row language switch) can fill most of
  // the space left above the keyboard. While typing there, keep only the title so the transcript and
  // composer still fit. Everything comes back when the keyboard closes.
  const composingAtLargeText = largeTextLayout && chat.keyboardOverlap > 0;
  const conversationStarted = aiConsent && (chat.hasTranscriptMessages || voice.speechCaption !== null);
  const studioPhrase = phrases[0] ?? { en: 'Less sugar, please.', hi: 'चीनी कम, कृपया।', latin: 'Cheeni kam, kripya.' };
  const studioPhraseMastery = phraseReviews[studioPhrase.hi]?.mastery ?? 0;

  const pendingComposerFocusRef = useRef(false);
  const focusAshaComposer = useCallback(() => {
    if (!aiConsent) {
      pendingComposerFocusRef.current = true;
      setActiveMode('chat');
      setConsentSheetOpen(true);
      return;
    }
    if (activeMode !== 'chat') {
      pendingComposerFocusRef.current = true;
      setActiveMode('chat');
      return;
    }
    composerRef.current?.focus();
  }, [activeMode, aiConsent, setActiveMode]);
  useEffect(() => {
    if (!aiConsent || activeMode !== 'chat' || !pendingComposerFocusRef.current) return;
    pendingComposerFocusRef.current = false;
    composerRef.current?.focus();
  }, [activeMode, aiConsent]);

  // Same gate as the portrait control, plus connecting (the button blocks that itself)
  // and a missing turn action, which happens when the floating session has no voice yet.
  const composerMicDisabled = !aiConsent || chat.busy || chat.clearingChat || voice.liveConfigError !== null || (!floatingAsha.available && !screenFocused) || voice.realtimeStatus === 'connecting' || !voice.composerMicActionBound;
  // The mic beside the Chat text box continues the chat on screen: the call keeps those
  // messages and gets them as context. Starting from Voice still begins a fresh conversation.
  const continueChatOnConnectRef = useRef(false);
  const continuingChatRef = useRef(false);
  const chatHistoryRef = useRef(chatHistory);
  useEffect(() => {
    chatHistoryRef.current = chatHistory;
  }, [chatHistory]);
  const pressComposerMic = useCallback(() => {
    if (composerMicDisabled) return;
    if (voice.realtimeStatusRef.current === 'disconnected') continueChatOnConnectRef.current = activeMode === 'chat';
    invokeComposerMic();
  }, [activeMode, composerMicDisabled, invokeComposerMic, voice.realtimeStatusRef]);
  // A start the mic check denies, fails, or abandons (the learner leaves) must not carry the
  // intent to a later call started from Voice.
  const setMicrophonePhase = voice.setMicrophonePhase;
  const updateMicrophonePhase = useCallback((phase: Parameters<typeof setMicrophonePhase>[0]) => {
    if (phase === 'denied') continueChatOnConnectRef.current = false;
    setMicrophonePhase(phase);
  }, [setMicrophonePhase]);
  const showVoiceError = useCallback((...args: Parameters<typeof showRealtimeError>) => {
    continueChatOnConnectRef.current = false;
    showRealtimeError(...args);
  }, [showRealtimeError]);
  const getContinuedChatHistory = useCallback(() => (
    continuingChatRef.current ? chatHistoryRef.current.map(({ role, text }) => ({ role, text })) : undefined
  ), []);

  // Warm cream Asha screen uses dark status-bar text like the rest of Bolo.
  useFocusEffect(useCallback(() => {
    setStatusBarStyle('dark', true);
  }, []));

  useFocusEffect(useCallback(() => {
    isFocusedRef.current = true;
    setScreenFocused(true);
    practiced.current = false;
    backgroundCheckpointedRef.current = false;
    resetPracticeTimer();
    return () => {
      isFocusedRef.current = false;
      lessonOpenerRef.current = null;
      lessonAwaitingConsent.current = null;
      pendingComposerFocusRef.current = false;
      setConsentSheetOpen(false);
      continueChatOnConnectRef.current = false;
      setScreenFocused(false);
      abortReplySpeech();
      disconnectFloatingIfNotMinimized();
      if (practiced.current) addPracticeSeconds(elapsedSeconds());
      void stopSpeaking();
    };
  }, [abortReplySpeech, addPracticeSeconds, disconnectFloatingIfNotMinimized, elapsedSeconds, resetPracticeTimer]));

  // Tabs stay mounted and iOS can kill a backgrounded app without running the
  // focus cleanup. Persist the active portion of a real practice visit before
  // backgrounding, then reset so a later blur cannot count it twice.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        backgroundCheckpointedRef.current = false;
        return;
      }
      if (nextState !== 'background' || !practiced.current || backgroundCheckpointedRef.current) return;
      backgroundCheckpointedRef.current = true;
      addPracticeSeconds(elapsedSeconds());
      resetPracticeTimer();
    });
    return () => subscription?.remove();
  }, [addPracticeSeconds, elapsedSeconds, resetPracticeTimer]);

  useEffect(() => {
    mountedRef.current = true;
    const selectionClearTimers = selectionClearTimersRef.current;
    return () => {
      mountedRef.current = false;
      selectionClearTimers.forEach(clearTimeout);
      selectionClearTimers.clear();
    };
  }, []);

  const startNewConversation = useCallback(async (signal: AbortSignal) => {
    if (!mountedRef.current || signal.aborted) return;
    bumpChatActivity();
    // Claim the screen synchronously rather than waiting for the button's
    // status effect, so a stale text/clear action cannot race connection start.
    updateRealtimeStatus('connecting');
    // A session left active by a killed app is recovered and saved before this
    // connection may create a new record; the automatic reset keeps saved sessions.
    await ensureAshaSessionLogLoaded();
    if (!mountedRef.current || signal.aborted) return;
    const continuing = continueChatOnConnectRef.current;
    continueChatOnConnectRef.current = false;
    continuingChatRef.current = continuing;
    // Started from the Chat composer: keep the chat and add this call to it.
    if (continuing) return;
    // The chat this call replaces moves to Chat history instead of being lost.
    const cleared = await archiveAndResetChat();
    if (!mountedRef.current || signal.aborted) return;
    if (!cleared) throw new Error('The previous chat could not be cleared. Please try starting a new conversation again.');
  }, [archiveAndResetChat, bumpChatActivity, updateRealtimeStatus]);

  const floatingAvailable = floatingAsha.available;
  const setFloatingListeners = floatingAsha.setListeners;
  useEffect(() => {
    if (!floatingAvailable) return undefined;
    setFloatingListeners({
      onError: showVoiceError,
      getHistory: getContinuedChatHistory,
      onConnectionStart: startNewConversation,
      onSessionEvent: handleSessionEvent,
      onTranscriptChange: updateLiveTranscript,
      onTranscriptSnapshot: recordLiveSnapshot,
    });
    return () => setFloatingListeners(null);
  }, [floatingAvailable, getContinuedChatHistory, handleSessionEvent, recordLiveSnapshot, setFloatingListeners, showVoiceError, startNewConversation, updateLiveTranscript]);

  const rememberSelectedChatText = useCallback((messageId: string, selection: { sourceText: string; text: string }) => {
    const pendingClear = selectionClearTimersRef.current.get(messageId);
    if (pendingClear) clearTimeout(pendingClear);
    selectionClearTimersRef.current.delete(messageId);
    selectedChatTextRef.current.set(messageId, selection);
  }, []);

  const forgetSelectedChatText = useCallback((messageId: string) => {
    const pendingClear = selectionClearTimersRef.current.get(messageId);
    if (pendingClear) clearTimeout(pendingClear);
    const timer = setTimeout(() => {
      selectedChatTextRef.current.delete(messageId);
      selectionClearTimersRef.current.delete(messageId);
    }, 250);
    selectionClearTimersRef.current.set(messageId, timer);
  }, []);

  const hasSelectedChatText = useCallback((messageId: string) => selectedChatTextRef.current.has(messageId), []);

  const openPhrasePicker = useCallback((message: ChatMessage, prefill?: StructuredPhrase) => {
    const selection = selectedChatTextRef.current.get(message.id);
    const pendingClear = selectionClearTimersRef.current.get(message.id);
    if (pendingClear) clearTimeout(pendingClear);
    selectionClearTimersRef.current.delete(message.id);
    selectedChatTextRef.current.delete(message.id);
    phraseSheetSessionRef.current += 1;
    pendingPhraseAlertRef.current = null;
    // Words the learner highlighted win; otherwise a structured phrase is the canonical prefill.
    setPhraseMessage(prefill && !selection
      ? { message, prefill, selectedText: prefill.romanized, sourceText: prefill.devanagari }
      : { message, selectedText: selection?.text, sourceText: selection?.sourceText || message.text });
    setPhraseSheetVisible(true);
  }, []);

  const openChatHistory = useCallback(() => {
    router.push('/chat-history' as Href);
  }, [router]);
  // Saved chats stay available offline and after consent is withdrawn, so this
  // entry point renders with or without AI consent.
  const chatHistoryButton = (
    <Pressable
      accessibilityHint="Opens your past chats and voice calls with Asha, saved on this device."
      accessibilityLabel="Open Asha chat history"
      accessibilityRole="button"
      onPress={openChatHistory}
      style={[styles.chatHistoryButton, !aiConsent && styles.chatHistoryButtonConsent]}
    >
      <History color={colors.brandText} size={17} />
      <Text style={styles.secondaryActionText}>History</Text>
    </Pressable>
  );

  const publishPhraseNotice = useCallback((session: number, title: string, message: string) => {
    if (phraseSheetSessionRef.current !== session || closingPhraseSessionRef.current !== session) return;
    if (phraseSheetDismissedRef.current) {
      showAppAlert(title, message);
      return;
    }
    pendingPhraseAlertRef.current = { session, title, message };
  }, []);

  const saveTranscriptPhrase = useCallback((phrase: SavedPhrase) => {
    const alreadySaved = phrases.some((saved) => saved.hi.trim().toLocaleLowerCase() === phrase.hi.trim().toLocaleLowerCase());
    const session = phraseSheetSessionRef.current;
    closingPhraseSessionRef.current = session;
    phraseSheetDismissedRef.current = false;
    const detail = `${phrase.latin} — ${phrase.en}`;
    // Already saved is known immediately. A new save waits for storage so a
    // failure cannot close the sheet with "Phrase saved".
    if (alreadySaved) publishPhraseNotice(session, 'Phrase already saved', detail);
    setPhraseSheetVisible(false);
    if (alreadySaved) return;
    void togglePhrase(phrase).then((result) => {
      switch (result) {
        case 'saved':
          publishPhraseNotice(session, 'Phrase saved', detail);
          return;
        case 'full':
          publishPhraseNotice(session, SAVED_PHRASES_FULL_TITLE, SAVED_PHRASES_FULL_MESSAGE);
          return;
        case 'failed':
        case 'removed':
          return;
        default: {
          const unexpected: never = result;
          return unexpected;
        }
      }
    });
  }, [phrases, publishPhraseNotice, togglePhrase]);

  const closePhraseSheet = useCallback(() => {
    closingPhraseSessionRef.current = phraseSheetSessionRef.current;
    setPhraseSheetVisible(false);
  }, []);

  const finishPhraseSheet = useCallback(() => {
    if (closingPhraseSessionRef.current !== phraseSheetSessionRef.current) return;
    phraseSheetDismissedRef.current = true;
    setPhraseSheetVisible(false);
    setPhraseMessage(null);
    const pending = pendingPhraseAlertRef.current;
    pendingPhraseAlertRef.current = null;
    if (pending && pending.session === phraseSheetSessionRef.current) showAppAlert(pending.title, pending.message);
  }, []);
  const closeWordSheet = useCallback(() => setWordSheetVisible(false), []);
  const finishWordSheet = useCallback(() => setWordDefinitionPhrase(null), []);

  return (
    <LiveScreenView
      liveConfigError={voice.liveConfigError}
      composerRef={composerRef}
      focusAshaComposer={focusAshaComposer}
      accessibilityCompact={accessibilityCompact}
      activeMode={activeMode}
      aiConsent={aiConsent}
      animatedFollowRef={chat.animatedFollowRef}
      audioError={audioError}
      bindComposerMicAction={voice.bindComposerMicAction}
      bindOwnedDisconnect={voice.bindOwnedDisconnect}
      busy={chat.busy}
      changeResponseLanguage={chat.changeResponseLanguage}
      chatHistory={chatHistory}
      chipClipWidth={chipClipWidth}
      chipViewportWidth={chipViewportWidth}
      clearAudioError={clearAudioError}
      clearChatDisabled={chat.clearChatDisabled}
      clearingChat={chat.clearingChat}
      clientId={clientId}
      closePhraseSheet={closePhraseSheet}
      closeWordSheet={closeWordSheet}
      colors={colors}
      compactVoiceLayout={compactVoiceLayout}
      composerMicActionBound={voice.composerMicActionBound}
      composerMicDisabled={composerMicDisabled}
      composerMicLabel={voice.composerMicLabel}
      composingAtLargeText={composingAtLargeText}
      confirmClearChat={chat.confirmClearChat}
      startNewChat={chat.startNewChat}
      stopReplyAudio={chat.readingReply ? abortReplySpeech : undefined}
      conversationStarted={conversationStarted}
      discardReport={reporting.discardReport}
      endVoiceCall={voice.endVoiceCall}
      error={error}
      finishPhraseSheet={finishPhraseSheet}
      finishWordSheet={finishWordSheet}
      floatingAsha={floatingAsha}
      followTail={chat.followTail}
      forgetSelectedChatText={forgetSelectedChatText}
      hasSelectedChatText={hasSelectedChatText}
      hasTranscriptMessages={chat.hasTranscriptMessages}
      headerCollapsed={headerCollapsed}
      heroContentWidth={heroContentWidth}
      insets={insets}
      interruptedReason={voice.interruptedReason}
      keyboardCoversTabBar={chat.keyboardCoversTabBar}
      languageControlLocked={chat.languageControlLocked}
      languageMenuOpen={languageMenuOpen}
      largeTextLayout={largeTextLayout}
      chatHistoryButton={chatHistoryButton}
      learnerProfile={learnerProfile}
      listRef={chat.listRef}
      liveSession={voice.liveSession}
      microphonePhase={voice.microphonePhase}
      motionMode={motionMode}
      nearBottomRef={chat.nearBottomRef}
      openPhrasePicker={openPhrasePicker}
      pendingReports={reporting.pendingReports}
      pendingUserMessage={chat.pendingUserMessage}
      phraseMessage={phraseMessage}
      phraseSheetVisible={phraseSheetVisible}
      playPhrase={chat.playPhrase}
      playReply={chat.playReply}
      playingPhrase={chat.playingPhrase}
      pressComposerMic={pressComposerMic}
      queuedReports={reporting.queuedReports}
      realtimeLocked={voice.realtimeLocked}
      realtimeOwnsAudio={voice.realtimeOwnsAudio}
      realtimeStatus={voice.realtimeStatus}
      recordOwnedSessionEvent={voice.recordOwnedSessionEvent}
      recordOwnedSnapshot={voice.recordOwnedSnapshot}
      reducedMotion={reducedMotion}
      reflowHeaderLayout={reflowHeaderLayout}
      releaseAnimatedFollow={chat.releaseAnimatedFollow}
      rememberSelectedChatText={rememberSelectedChatText}
      replyPlaybackLocked={chat.replyPlaybackLocked}
      report={reporting.report}
      reported={reporting.reported}
      responseLanguage={responseLanguage}
      restingVoiceLayout={voice.restingVoiceLayout}
      retryReport={reporting.retryReport}
      router={router}
      saveTranscriptPhrase={saveTranscriptPhrase}
      screenFocused={screenFocused}
      scrollToChat={chat.scrollToChat}
      sendText={chat.sendText}
      setActiveMode={setActiveMode}
      setChipClipWidth={setChipClipWidth}
      setChipWidths={setChipWidths}
      setConsentSheetOpen={setConsentSheetOpen}
      setError={setError}
      setHideSuggestionsChipWidth={setHideSuggestionsChipWidth}
      setLanguageMenuOpen={setLanguageMenuOpen}
      setMicrophonePhase={updateMicrophonePhase}
      setScrolledCompact={setScrolledCompact}
      setSuggestionsOpen={setSuggestionsOpen}
      setWordDefinitionPhrase={setWordDefinitionPhrase}
      setWordSheetVisible={setWordSheetVisible}
      showRealtimeError={showVoiceError}
      speak={speak}
      speechCaption={voice.speechCaption}
      startNewConversation={startNewConversation}
      getContinuedChatHistory={getContinuedChatHistory}
      studioPhrase={studioPhrase}
      studioPhraseMastery={studioPhraseMastery}
      styles={styles}
      suggestionsOpen={suggestionsOpen}
      unassociatedReports={reporting.unassociatedReports}
      updateLiveTranscript={updateLiveTranscript}
      updateRealtimeStatus={updateRealtimeStatus}
      visibleMessages={chat.visibleMessages}
      voiceHeroBody={voice.voiceHeroBody}
      voiceHeroTitle={voice.voiceHeroTitle}
      wordDefinitionPhrase={wordDefinitionPhrase}
      wordSheetVisible={wordSheetVisible}
      wrapHeaderForMinimize={wrapHeaderForMinimize}
    >
      <AiConsentGate
        actionLabel={activeMode === 'chat' ? 'Enable Asha coaching' : 'Enable live practice'}
        title={activeMode === 'chat' ? 'Before chatting with Asha' : 'Before your first live conversation'}
        onCloseSheet={() => {
          lessonAwaitingConsent.current = null;
          pendingComposerFocusRef.current = false;
          setConsentSheetOpen(false);
        }}
        presentation="sheet"
        reducedMotion={reducedMotion}
        sheetVisible={consentSheetOpen}
      />
    </LiveScreenView>
  );
}

const useStyles = makeStyles(createLiveStyles);
