import { AlertCircle, Mic, MicOff, Square, X } from 'lucide-react-native';
import { PressableFeedback } from 'heroui-native/pressable-feedback';
import type { Href } from 'expo-router';
import { useEffect, useReducer } from 'react';
import { ActivityIndicator, Linking, Platform, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { LiveScreenViewProps } from '@/components/live/live-screen-types';
import { interruptedCopy, LIVE_OFFLINE_MESSAGE } from '@/components/live/live-helpers';
import { LiveComposer } from '@/components/live-composer';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { onChatRequestCancellation } from '@/lib/chat-requests';
import { LIVE_MIC_EXPLAINER } from '@/lib/live-microphone';
import { LIVE_MIC_PERMISSION_MESSAGE } from '@/lib/live-permission';
import { layout, spacing } from '@/theme';

const chatCallStatusCopy = {
  connecting: 'Connecting to Asha…',
  ready: 'Live call · Muted',
  recording: 'Live call · Listening',
  responding: 'Live call · Asha is speaking',
} as const;

export function LiveComposerDock({
  accessibilityCompact,
  aiConsent,
  audioError,
  busy,
  chipClipWidth,
  chipViewportWidth,
  clearAudioError,
  clearingChat,
  clientId,
  colors,
  composerMicActionBound,
  composerMicDisabled,
  composerMicLabel,
  composerRef,
  endVoiceCall,
  error,
  hasTranscriptMessages,
  insets,
  interruptedReason,
  keyboardCoversTabBar,
  liveConfigError,
  microphonePhase,
  pendingUserMessage,
  pressComposerMic,
  realtimeLocked,
  realtimeStatus,
  router,
  sendText,
  setChipClipWidth,
  setChipWidths,
  setError,
  setHideSuggestionsChipWidth,
  setMicrophonePhase,
  setSuggestionsOpen,
  stopReplyAudio,
  styles,
  suggestionsOpen,
}: LiveScreenViewProps) {
  // The composer owns its draft. A canceled send otherwise leaves the deleted
  // question in the text box, ready to send again in the next conversation.
  const [draftVersion, resetDraft] = useReducer((version: number) => version + 1, 0);
  useEffect(() => {
    if (!pendingUserMessage) return;
    return onChatRequestCancellation(resetDraft);
  }, [pendingUserMessage]);
  const collapseSuggestions = accessibilityCompact || hasTranscriptMessages;
  const bottomPadding = Platform.OS === 'ios'
    ? spacing.sm
    : Platform.OS === 'web'
      ? spacing.md
      : keyboardCoversTabBar
        ? spacing.sm
        : Math.max(spacing.md, insets.bottom + 52);

  return aiConsent ? (
    <SafeAreaView
      edges={Platform.OS === 'ios' && !keyboardCoversTabBar ? { bottom: 'additive' } : {}}
      style={[styles.composer, { paddingBottom: bottomPadding }]}
      testID="live-composer-area"
    >
      {realtimeStatus !== 'disconnected' ? (
        <View style={styles.chatCallBar} testID="chat-live-call-bar">
          <View style={styles.chatCallStatus}>
            <View style={[styles.statusDot, realtimeStatus === 'recording' && styles.statusDotLive]} />
            <Text accessibilityLiveRegion="polite" style={styles.chatCallStatusText}>
              {chatCallStatusCopy[realtimeStatus]}
            </Text>
          </View>
          <Pressable
            accessibilityLabel="End live voice session"
            accessibilityRole="button"
            onPress={endVoiceCall}
            style={styles.chatCallEnd}
            testID="chat-end-call"
          >
            <X color={colors.danger} size={16} strokeWidth={2.2} />
            <Text style={styles.chatCallEndText}>End call</Text>
          </Pressable>
        </View>
      ) : null}
      {microphonePhase === 'explaining' ? (
        <View style={styles.noticeBanner} testID="composer-mic-explainer">
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Mic color={colors.brandText} size={16} />
          </View>
          <Text accessibilityLiveRegion="polite" style={styles.noticeText}>{LIVE_MIC_EXPLAINER}</Text>
        </View>
      ) : null}
      {microphonePhase === 'denied' ? (
        <>
          <View style={styles.errorBanner} testID="composer-mic-denied">
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <AlertCircle color={colors.danger} size={16} />
            </View>
            <Text accessibilityRole="alert" style={styles.error}>The microphone is off. {LIVE_MIC_PERMISSION_MESSAGE}</Text>
            <Pressable
              accessibilityLabel="Dismiss microphone notice"
              accessibilityRole="button"
              hitSlop={10}
              onPress={() => setMicrophonePhase('idle')}
              testID="composer-mic-denied-dismiss"
            >
              <X color={colors.muted} size={16} />
            </Pressable>
          </View>
          {Platform.OS !== 'web' ? (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="Open Settings to allow microphone access"
              hitSlop={8}
              onPress={() => void Linking.openSettings().catch(() => undefined)}
              style={styles.settingsLink}
              testID="composer-mic-open-settings"
            >
              <Text style={styles.settingsLinkText}>Open Settings</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}
      {busy && pendingUserMessage ? (
        <View style={styles.thinkingRow}>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <ActivityIndicator color={colors.brand} size="small" />
          </View>
          <Text accessibilityLiveRegion="polite" style={styles.requestStatus}>Asha is thinking…</Text>
        </View>
      ) : null}
      {interruptedReason && hasTranscriptMessages ? (
        <View accessibilityLiveRegion="polite" style={styles.noticeBanner} testID="live-interrupted-banner">
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <AlertCircle color={colors.brandText} size={16} />
          </View>
          <Text style={styles.noticeText}>{interruptedCopy[interruptedReason]}</Text>
        </View>
      ) : null}
      {error ? (
        <View style={styles.errorBanner}>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <AlertCircle color={colors.danger} size={16} />
          </View>
          <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
          <Pressable accessibilityLabel="Dismiss error" accessibilityRole="button" hitSlop={10} onPress={() => setError('')} testID="live-error-dismiss">
            <X color={colors.muted} size={16} />
          </Pressable>
        </View>
      ) : null}
      {error === LIVE_OFFLINE_MESSAGE ? (
        <Pressable accessibilityRole="link" accessibilityLabel="Go to today’s lesson" hitSlop={8} onPress={() => router.push('/' as Href)} style={styles.settingsLink}>
          <Text style={styles.settingsLinkText}>Go to today’s lesson</Text>
        </Pressable>
      ) : null}
      {error === LIVE_MIC_PERMISSION_MESSAGE && Platform.OS !== 'web' && microphonePhase !== 'denied' ? (
        <Pressable accessibilityRole="link" accessibilityLabel="Open Settings to allow microphone access" hitSlop={8} onPress={() => void Linking.openSettings().catch(() => undefined)} style={styles.settingsLink}>
          <Text style={styles.settingsLinkText}>Open Settings</Text>
        </Pressable>
      ) : null}
      {audioError ? (
        <View style={styles.errorBanner}>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <AlertCircle color={colors.danger} size={16} />
          </View>
          <Text accessibilityRole="alert" style={styles.error}>{audioError}</Text>
          <Pressable accessibilityLabel="Dismiss error" accessibilityRole="button" hitSlop={10} onPress={clearAudioError}>
            <X color={colors.muted} size={16} />
          </Pressable>
        </View>
      ) : null}
      {collapseSuggestions && !suggestionsOpen ? (
        <Pressable
          accessibilityLabel="Suggestions"
          accessibilityRole="button"
          onPress={() => setSuggestionsOpen(true)}
          style={[styles.example, styles.suggestionsToggle]}
          testID="asha-suggestions"
        >
          <Text maxFontSizeMultiplier={layout.headerFontScaleCap} style={styles.exampleText}>Suggestions</Text>
        </Pressable>
      ) : (
        <View
          onLayout={(event) => {
            const width = event.nativeEvent.layout.width;
            setChipClipWidth((current) => (current === width ? current : width));
          }}
          style={styles.exampleClip}
        >
          <View style={[styles.exampleViewport, chipViewportWidth > 0 && { width: chipViewportWidth }]}>
            <ScrollView
              horizontal
              keyboardShouldPersistTaps="handled"
              showsHorizontalScrollIndicator={false}
              style={styles.exampleScroller}
              contentContainerStyle={styles.examples}
              testID="live-example-chips"
            >
              {collapseSuggestions ? (
                <View
                  onLayout={(event) => {
                    const width = event.nativeEvent.layout.width;
                    setHideSuggestionsChipWidth((current) => (current === width ? current : width));
                  }}
                  style={styles.exampleSpacer}
                >
                  <Pressable
                    accessibilityLabel="Hide suggestions"
                    accessibilityRole="button"
                    onPress={() => setSuggestionsOpen(false)}
                    style={styles.example}
                    testID="asha-suggestions-hide"
                  >
                    <X color={colors.muted} size={16} />
                  </Pressable>
                </View>
              ) : null}
              {['Order tea', 'Ask the price', 'Be polite', 'Correct my Hindi'].map((example, index, examples) => (
                <View
                  key={example}
                  onLayout={(event) => {
                    const width = event.nativeEvent.layout.width;
                    setChipWidths((current) => {
                      if (current[index] === width) return current;
                      const next = current.slice();
                      next[index] = width;
                      return next;
                    });
                  }}
                  style={index < examples.length - 1 ? styles.exampleSpacer : undefined}
                >
                  <PressableFeedback
                    accessibilityRole="button"
                    accessibilityState={{ disabled: busy || clearingChat || realtimeLocked }}
                    isDisabled={busy || clearingChat || realtimeLocked}
                    onPress={() => {
                      if (collapseSuggestions) setSuggestionsOpen(false);
                      void sendText(example, composerRef.current?.keepUnsent);
                    }}
                    style={[styles.example, (busy || clearingChat || realtimeLocked) && styles.disabled]}
                  >
                    <Text style={styles.exampleText}>{example}</Text>
                  </PressableFeedback>
                </View>
              ))}
            </ScrollView>
            {chipClipWidth > 0 && chipViewportWidth < chipClipWidth - 1 ? (
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" style={styles.chipFade}>
                {Array.from({ length: 6 }, (_, index) => (
                  <View key={index} style={[styles.chipFadeStrip, { opacity: (index + 1) / 6 }]} />
                ))}
              </View>
            ) : null}
          </View>
        </View>
      )}
      <View style={styles.composerEntry}>
        {stopReplyAudio ? (
          <Pressable
            accessibilityLabel="Stop reading Asha’s reply"
            accessibilityRole="button"
            onPress={stopReplyAudio}
            style={styles.composerMic}
            testID="chat-stop-audio"
          >
            <Square color={colors.brandText} fill={colors.brandText} size={15} />
          </Pressable>
        ) : composerMicActionBound ? (
          <Pressable
            accessibilityHint={realtimeStatus === 'disconnected'
              ? 'Continues this chat in a live call with your microphone on.'
              : 'Mutes or unmutes your microphone.'}
            accessibilityLabel={composerMicLabel}
            accessibilityRole="button"
            accessibilityState={{ disabled: composerMicDisabled }}
            disabled={composerMicDisabled}
            onPress={pressComposerMic}
            style={[styles.composerMic, composerMicDisabled && (liveConfigError ? styles.voiceUnavailable : styles.disabled)]}
            testID="composer-mic-toggle"
          >
            {realtimeStatus === 'recording' ? <MicOff color={colors.brandText} size={20} /> : <Mic color={colors.brandText} size={20} />}
          </Pressable>
        ) : null}
        <LiveComposer key={`${clientId}-${draftVersion}`} ref={composerRef} disabled={busy || clearingChat || realtimeLocked} onSend={sendText} styles={styles} />
      </View>
    </SafeAreaView>
  ) : null;
}
