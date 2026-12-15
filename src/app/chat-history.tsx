import { Stack, useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { ChevronRight, MessageCircle, Mic, Trash2 } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SavedHindiText, SavedTranscriptRows, savedAccessibleText, useSavedTranscriptScript } from '@/components/saved-transcript-rows';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { showAppAlert } from '@/lib/app-alert';
import { MAX_ASHA_CHATS, ashaChatHasVoice, ashaChatPreview, ashaChatTitle, createAshaChatRecord, type AshaChatRecord } from '@/lib/asha-chat-archive';
import { announceAshaChatSwitch, removeAshaChat, swapAshaChat, useAshaChats } from '@/lib/asha-chat-archive-store';
import { ashaSessionLogEnabled } from '@/lib/asha-session-log';
import { clearAshaSessionContentForRows, UnavailableCallError } from '@/lib/asha-session-log-store';
import { isRealtimeVoiceSessionActive } from '@/lib/voice';
import { useAshaVoiceSession } from '@/state/asha-voice-session';
import { useAppState } from '@/state/app-state';
import { buttons, layout, makeStyles, radius, spacing, useSharedStyles, useTheme, type, lift } from '@/theme';

// A cold link may open History before the Asha tab has mounted to hear a mode change.
const chatRoute = { pathname: '/live', params: { mode: 'chat' } } as Href;

function leaveDetail(router: ReturnType<typeof useRouter>) {
  if (router.canGoBack()) router.back();
  else router.replace('/chat-history' as Href);
}

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

export function describeChatDate(chat: AshaChatRecord) {
  return new Date(chat.updatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function chatKind(chat: AshaChatRecord) {
  return ashaChatHasVoice(chat) ? 'Voice call' : 'Typed chat';
}

export default function ChatHistoryScreen() {
  const { chatId, current } = useLocalSearchParams<{ chatId?: string; current?: string }>();
  if (current === '1') return <SavedChat />;
  const selectedId = Array.isArray(chatId) ? chatId[0] : chatId;
  return selectedId ? <SavedChat chatId={selectedId} /> : <ChatList />;
}

function ChatList() {
  const script = useSavedTranscriptScript();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const sharedStyles = useSharedStyles();
  const { colors } = useTheme();
  const { aiConsent, chatHistory } = useAppState();
  const chats = useAshaChats();
  const bottomPadding = Platform.OS === 'android' ? spacing.xxl + insets.bottom : spacing.xxl;

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[styles.content, { paddingBottom: bottomPadding }]} style={sharedStyles.screen} testID="chat-history-scroll">
      <Stack.Screen options={{ title: 'Chat history' }} />
      <Text style={sharedStyles.body}>Your past chats and voice calls with Asha. Open one to read it again or pick up where you left off.</Text>

      {chatHistory.length > 0 ? (
        <Pressable
          accessibilityHint={aiConsent ? 'Returns to Chat mode with Asha.' : 'Reads this chat on your device.'}
          accessibilityLabel={`Current chat, ${plural(chatHistory.length, 'message')}`}
          accessibilityRole="button"
          onPress={() => {
            if (!aiConsent) {
              router.push({ pathname: '/chat-history', params: { current: '1' } } as Href);
              return;
            }
            announceAshaChatSwitch('current');
            if (router.canGoBack()) router.back();
            else router.replace(chatRoute);
          }}
          style={[styles.row, styles.rowCurrent]}
          testID="chat-history-current"
        >
          <View style={styles.rowCopy}>
            <Text style={sharedStyles.eyebrow}>Current chat</Text>
            <SavedHindiText numberOfLines={2} script={script} style={styles.rowTitle} text={chatHistory.find((message) => message.role === 'you')?.text ?? chatHistory[0]?.text ?? ''} />
            <Text style={styles.rowMeta}>{plural(chatHistory.length, 'message')}</Text>
          </View>
          <ChevronRight color={colors.muted} size={20} />
        </Pressable>
      ) : null}

      {chats.length === 0 ? (
        <View style={[sharedStyles.card, styles.empty]} testID="chat-history-empty">
          <MessageCircle color={colors.brand} size={28} />
          <Text accessibilityRole="header" style={styles.emptyTitle}>No past chats yet</Text>
          <Text style={sharedStyles.body}>When you start a new chat or a new voice call, the one before it is saved here.</Text>
        </View>
      ) : (
        <View accessibilityLabel={plural(chats.length, 'past chat')} style={styles.list} testID="chat-history-list">
          <Text accessibilityRole="header" style={styles.sectionTitle}>Past chats</Text>
          {chats.map((chat) => {
            const title = ashaChatTitle(chat);
            const preview = ashaChatPreview(chat);
            const voice = ashaChatHasVoice(chat);
            const meta = `${describeChatDate(chat)} · ${plural(chat.messages.length, 'message')}`;
            const Icon = voice ? Mic : MessageCircle;
            return (
              <Pressable
                accessibilityHint="Opens this chat."
                accessibilityLabel={`${chatKind(chat)}: ${savedAccessibleText(title)}. ${meta}`}
                accessibilityRole="button"
                key={chat.id}
                onPress={() => router.push({ pathname: '/chat-history', params: { chatId: chat.id } } as Href)}
                style={styles.row}
                testID="chat-history-row"
              >
                <View style={styles.rowIcon}>
                  <Icon color={colors.brandText} size={18} />
                </View>
                <View style={styles.rowCopy}>
                  <SavedHindiText numberOfLines={2} script={script} style={styles.rowTitle} text={title} />
                  {preview ? <SavedHindiText numberOfLines={1} script={script} style={styles.rowPreview} text={preview} /> : null}
                  <Text style={styles.rowMeta}>{meta}</Text>
                </View>
                <ChevronRight color={colors.muted} size={20} />
              </Pressable>
            );
          })}
        </View>
      )}

      <Text style={styles.footnote}>{`Bolo keeps your ${MAX_ASHA_CHATS} most recent chats on this device. You can read them offline. Continuing a chat shares recent messages with Asha when you send a new message.`}</Text>
      {ashaSessionLogEnabled ? (
        <Pressable
          accessibilityHint="Shows how long your most recent voice call lasted and how it ended."
          accessibilityRole="button"
          onPress={() => router.push('/last-session' as Href)}
          style={[buttons.quiet, styles.quietLink]}
        >
          <Text style={buttons.quietText}>Last voice call details</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

function SavedChat({ chatId }: { chatId?: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const sharedStyles = useSharedStyles();
  const { colors } = useTheme();
  const { aiConsent, chatHistory, clearChatHistory, reopenChat } = useAppState();
  const floatingAsha = useAshaVoiceSession();
  const chats = useAshaChats();
  const current = chatId === undefined;
  const chat = current ? createAshaChatRecord(chatHistory) : chats.find((candidate) => candidate.id === chatId);
  const title = current ? 'Current chat' : 'Past chat';
  const [operation, setOperation] = useState<'opening' | 'deleting' | null>(null);
  const working = operation !== null;
  const workingRef = useRef(false);
  // Set just before this chat leaves history, so its removal does not flash the "no longer saved" card.
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState('');
  const mountedRef = useRef(true);
  const callActive = floatingAsha.available && floatingAsha.status !== 'disconnected';
  // A confirmation can outlive the selected chat, or a new call can start.
  const target = current ? chatHistory : chat?.messages;
  const latestTarget = useRef(target);
  latestTarget.current = current && callActive ? undefined : target;
  const openChat = useRef<typeof chatHistory | null>(null);
  openChat.current = aiConsent && !callActive ? chatHistory : null;
  const visit = useRef<symbol | null>(null);
  const opening = useRef<symbol | null>(null);
  const bottomPadding = Platform.OS === 'android' ? spacing.xxl + insets.bottom : spacing.xxl;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // A covered History screen can stay mounted. Returning to it must not
  // revive a pending switch or let it unlock a later attempt.
  useFocusEffect(useCallback(() => {
    visit.current = Symbol(chatId);
    if (opening.current) {
      opening.current = null;
      workingRef.current = false;
      setOperation(null);
      setLeaving(false);
    }
    return () => { visit.current = null; };
  }, [chatId]));

  /** Makes this the chat on the Asha screen. The chat that was open there is saved first. */
  const continueChat = useCallback(async () => {
    const started = visit.current;
    if (!started || !chat || workingRef.current || working || openChat.current !== chatHistory || latestTarget.current !== target) return;
    if (current) {
      announceAshaChatSwitch('current');
      router.dismissTo(chatRoute);
      return;
    }
    workingRef.current = true;
    opening.current = started;
    const active = () => mountedRef.current && visit.current === started && opening.current === started;
    setOperation('opening');
    setError('');
    // A copy of the open chat already in history (an interrupted reopen) is the same
    // conversation: keep what is on screen and drop the older copy, while still
    // announcing the switch so Asha leaves Voice mode and clears stale banners.
    const alreadyOpen = chatHistory[0]?.id === chat.id;
    const reopened = await swapAshaChat(chat, alreadyOpen ? [] : chatHistory, async () => {
      if (!active() || latestTarget.current !== target || openChat.current !== chatHistory || isRealtimeVoiceSessionActive()) return false;
      announceAshaChatSwitch();
      setLeaving(true);
      return alreadyOpen || reopenChat(chatHistory, chat.messages);
    });
    if (!active()) return;
    opening.current = null;
    workingRef.current = false;
    if (!reopened) {
      setLeaving(false);
      setOperation(null);
      setError('This chat could not be opened. Please try again.');
      return;
    }
    router.dismissTo(chatRoute);
  }, [chat, chatHistory, current, reopenChat, router, target, working]);

  const deleteChat = useCallback(async function deleteSelected(readableOnly = false) {
    if (!mountedRef.current || !chat || workingRef.current || !target || latestTarget.current !== target) return;
    workingRef.current = true;
    setOperation('deleting');
    setError('');
    setLeaving(true);
    // A voice call's lines are also kept for Last session; "removed from this device" covers that copy.
    try {
      const ids = chat.messages.map((message) => message.id);
      const stillSelected = () => mountedRef.current && latestTarget.current === target;
      await clearAshaSessionContentForRows(ids, { readableOnly, stillSelected });
      if (!stillSelected()) throw new Error('The selected chat changed.');
      if (current) {
        if (!await clearChatHistory()) throw new Error('Current chat could not be removed.');
      } else {
        await removeAshaChat(chat.id);
      }
      if (mountedRef.current) leaveDetail(router);
      return;
    } catch (error) {
      if (!mountedRef.current) return;
      setLeaving(false);
      setOperation(null);
      if (!(error instanceof UnavailableCallError) || readableOnly) {
        setError('This chat could not be fully deleted. Please try again.');
        return;
      }
      setError('Open Last voice call details in History to check unavailable calls, then try again.');
    } finally {
      workingRef.current = false;
    }
    // Release the lock before showing the prompt. Web confirmations run synchronously.
    showAppAlert('Some calls couldn’t open', 'Delete this chat and its readable transcripts? A copy may remain in an unavailable call. You can check those calls in Last voice call details.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete readable copies', style: 'destructive', onPress: () => void deleteSelected(true) },
    ]);
  }, [chat, clearChatHistory, current, router, target]);

  const confirmDelete = useCallback(() => {
    if (workingRef.current || working) return;
    showAppAlert('Delete this chat?', 'It will be removed from this device. Saved phrases and progress will remain.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete chat', style: 'destructive', onPress: () => void deleteChat() },
    ]);
  }, [deleteChat, working]);

  if (!chat && leaving) return <View style={sharedStyles.screen} />;
  if (!chat) {
    return (
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[styles.content, { paddingBottom: bottomPadding }]} style={sharedStyles.screen} testID="chat-history-scroll">
        <Stack.Screen options={{ title }} />
        <View style={[sharedStyles.card, styles.empty]} testID="chat-history-missing">
          <Text accessibilityRole="header" style={styles.emptyTitle}>This chat is no longer saved</Text>
          <Text style={sharedStyles.body}>It was deleted, or it is the chat open with Asha now.</Text>
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <Pressable accessibilityRole="button" onPress={() => leaveDetail(router)} style={sharedStyles.primaryButton}>
            <Text style={sharedStyles.primaryButtonText}>Back</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  const continueDisabled = working || callActive || !aiConsent;
  const continueNote = !aiConsent
    ? 'Turn on Asha in the Asha tab to continue this chat. You can still read it here.'
    : callActive
      ? 'End your voice call to continue this chat.'
      : current ? 'Return to your conversation with Asha.' : 'Your current chat is saved to Chat history first.';

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[styles.content, { paddingBottom: bottomPadding }]} style={sharedStyles.screen} testID="chat-history-scroll">
      <Stack.Screen options={{ title }} />
      <View accessible accessibilityLabel={`${chatKind(chat)}, ${describeChatDate(chat)}, ${plural(chat.messages.length, 'message')}`} style={[sharedStyles.card, styles.summary]} testID="chat-history-summary">
        <Text style={sharedStyles.eyebrow}>{describeChatDate(chat)}</Text>
        <Text style={styles.rowMeta}>{`${chatKind(chat)} · ${plural(chat.messages.length, 'message')}`}</Text>
      </View>

      <View style={styles.actions}>
        <Pressable
          accessibilityHint="Opens this chat with Asha so you can keep going. Your current chat is saved to Chat history."
          accessibilityRole="button"
          accessibilityState={{ disabled: continueDisabled }}
          disabled={continueDisabled}
          onPress={() => void continueChat()}
          style={[sharedStyles.primaryButton, continueDisabled && styles.disabled]}
          testID="chat-history-continue"
        >
          <Text style={sharedStyles.primaryButtonText}>{operation === 'opening' ? 'Opening…' : 'Continue this chat'}</Text>
        </Pressable>
        <Text style={styles.footnote}>{continueNote}</Text>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      </View>

      <View accessibilityLabel={`Transcript, ${plural(chat.messages.length, 'line')}, read only`} style={styles.transcript} testID="chat-history-transcript">
        <SavedTranscriptRows rows={chat.messages.map((message) => ({ id: message.id, speaker: message.role, text: message.text }))} />
      </View>

      <Pressable
        accessibilityHint="Removes this chat from this device."
        accessibilityLabel="Delete this chat"
        accessibilityRole="button"
        accessibilityState={{ disabled: working || (current && callActive) }}
        disabled={working || (current && callActive)}
        onPress={confirmDelete}
        style={[styles.deleteButton, working && styles.disabled]}
      >
        <Trash2 color={colors.danger} size={18} />
        <Text style={styles.deleteText}>{operation === 'deleting' ? 'Deleting…' : 'Delete chat'}</Text>
      </Pressable>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  content: { padding: spacing.xl, paddingBottom: spacing.xxl, gap: spacing.lg },
  list: { gap: spacing.sm },
  sectionTitle: { ...type.headline, color: c.ink },
  row: { minHeight: layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radius.lg, borderCurve: 'continuous', backgroundColor: c.paperRaised, ...lift(c), padding: spacing.lg },
  // The current item in a list: brandSoft fill with a rust left bar (docs/design-system.md).
  rowCurrent: { backgroundColor: c.brandSoft, borderColor: c.brandSoft, borderLeftColor: c.brand, borderLeftWidth: spacing.xs },
  rowIcon: { width: spacing.xxl, height: spacing.xxl, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: c.brandSoft },
  rowCopy: { flex: 1, gap: spacing.xs },
  rowTitle: { ...type.label, color: c.ink },
  rowPreview: { ...type.caption, color: c.muted },
  rowMeta: { ...type.caption, color: c.muted },
  empty: { alignItems: 'flex-start' },
  emptyTitle: { ...type.headline, color: c.ink },
  summary: { gap: spacing.xs },
  actions: { gap: spacing.sm },
  transcript: { gap: spacing.sm },
  footnote: { ...type.caption, color: c.muted },
  quietLink: { alignSelf: 'flex-start' },
  error: { ...type.caption, color: c.danger },
  deleteButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, borderRadius: radius.pill, borderCurve: 'continuous', borderWidth: 1, borderColor: c.line, paddingHorizontal: spacing.lg },
  deleteText: { ...type.label, color: c.danger, fontWeight: '700' },
  disabled: { opacity: 0.5 },
}));
