import { Image } from 'expo-image';
import { KeyboardAvoidingView, Linking, Platform, Text, View } from 'react-native';

import { AshaMinimizedCover } from '@/components/asha-minimize-control';
import { LiveChatList } from '@/components/live/live-chat-list';
import { LiveComposerDock } from '@/components/live/live-composer-dock';
import { ashaPortrait } from '@/components/live/live-helpers';
import { LiveScreenHeader } from '@/components/live/live-screen-header';
import type { LiveScreenViewProps } from '@/components/live/live-screen-types';
import { VoiceHero } from '@/components/live/voice-hero';
import { RealtimeVoiceButton } from '@/components/realtime-voice-button';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { TranscriptPhrasePicker } from '@/components/transcript-phrase-picker';
import { WordDefinitionSheet } from '@/components/word-definition-sheet';
import { LIVE_MIC_EXPLAINER } from '@/lib/live-microphone';
import { LIVE_MIC_PERMISSION_MESSAGE } from '@/lib/live-permission';

export function LiveScreenView(props: LiveScreenViewProps) {
  const {
    accessibilityCompact,
    activeMode,
    aiConsent,
    bindComposerMicAction,
    bindOwnedDisconnect,
    busy,
    chatHistory,
    clearingChat,
    clientId,
    closePhraseSheet,
    closeWordSheet,
    compactVoiceLayout,
    finishPhraseSheet,
    finishWordSheet,
    floatingAsha,
    learnerProfile,
    liveConfigError,
    liveSession,
    microphonePhase,
    motionMode,
    phraseMessage,
    phraseSheetVisible,
    realtimeStatus,
    recordOwnedSessionEvent,
    recordOwnedSnapshot,
    reducedMotion,
    responseLanguage,
    saveTranscriptPhrase,
    screenFocused,
    setMicrophonePhase,
    showRealtimeError,
    startNewConversation,
    getContinuedChatHistory,
    styles,
    updateLiveTranscript,
    updateRealtimeStatus,
    wordDefinitionPhrase,
    wordSheetVisible,
  } = props;

  const statusKicker = aiConsent
    ? { disconnected: 'READY', connecting: 'CONNECTING', ready: 'MUTED', recording: 'LISTENING', responding: 'SPEAKING' }[realtimeStatus]
    : 'LIVE VOICE';

  const compactPortrait = compactVoiceLayout || accessibilityCompact;
  const portraitStyle = [
    styles.ashaPortrait,
    compactPortrait && styles.ashaPortraitCompact,
  ];

  const talkControl = floatingAsha.available && !floatingAsha.voice ? (
    <View
      accessibilityLabel={liveConfigError ? 'Asha voice, unavailable' : 'Talk to Asha'}
      accessibilityState={liveConfigError ? { disabled: true } : undefined}
      accessible
      style={liveConfigError ? styles.voiceUnavailable : undefined}
    >
      <Image
        {...(Platform.OS === 'web' ? { alt: '' } : { accessible: false })}
        cachePolicy="memory-disk"
        contentFit="cover"
        source={ashaPortrait}
        style={portraitStyle}
        testID="asha-header-portrait"
        transition={0}
      />
    </View>
  ) : (
    <RealtimeVoiceButton
      key={floatingAsha.available ? `shared-${clientId}` : `${screenFocused && aiConsent ? 'enabled' : 'disabled'}-${clientId}`}
      active={screenFocused}
      clientId={clientId}
      compact={compactPortrait}
      disabled={!aiConsent || busy || Boolean(props.stopReplyAudio) || clearingChat || liveConfigError !== null || (!floatingAsha.available && !screenFocused)}
      motionMode={motionMode}
      onError={showRealtimeError}
      onMicrophonePhase={setMicrophonePhase}
      liveSession={floatingAsha.available ? undefined : liveSession}
      onConnectionStart={floatingAsha.available ? undefined : startNewConversation}
      getHistory={floatingAsha.available ? undefined : getContinuedChatHistory}
      onDisconnectReady={floatingAsha.available ? undefined : bindOwnedDisconnect}
      onSessionEvent={floatingAsha.available ? undefined : recordOwnedSessionEvent}
      onTranscriptSnapshot={floatingAsha.available ? undefined : recordOwnedSnapshot}
      onStatusChange={updateRealtimeStatus}
      onTranscriptChange={floatingAsha.available ? undefined : updateLiveTranscript}
      onTurnActionReady={bindComposerMicAction}
      responseLanguage={responseLanguage}
      showEndButton={false}
      size="portrait"
      tone="light"
      unavailable={liveConfigError !== null}
      voice={floatingAsha.voice ?? undefined}
    >
      <Image
        {...(Platform.OS === 'web' ? { alt: '' } : { accessible: false })}
        cachePolicy="memory-disk"
        contentFit="cover"
        source={ashaPortrait}
        style={portraitStyle}
        testID="asha-header-portrait"
        transition={0}
      />
    </RealtimeVoiceButton>
  );

  const microphoneGuidance = microphonePhase === 'explaining' ? (
    <Text accessibilityLiveRegion="polite" style={styles.heroBody} testID="mic-explainer">{LIVE_MIC_EXPLAINER}</Text>
  ) : microphonePhase === 'denied' ? (
    <View style={styles.micDenied} testID="mic-denied">
      <Text accessibilityRole="alert" style={styles.heroTitle}>The microphone is off</Text>
      <Text style={styles.heroBody}>{LIVE_MIC_PERMISSION_MESSAGE}</Text>
      {Platform.OS !== 'web' ? (
        <Pressable
          accessibilityLabel="Open Settings to allow microphone access"
          accessibilityRole="button"
          onPress={() => void Linking.openSettings().catch(() => undefined)}
          style={styles.talkButton}
          testID="mic-open-settings"
        >
          <Text style={styles.talkButtonText}>Open Settings</Text>
        </Pressable>
      ) : null}
    </View>
  ) : null;

  const showVoice = !aiConsent || activeMode === 'voice';

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}
      style={styles.screen}
      testID="live-keyboard-avoiding"
    >
      <LiveScreenHeader {...props} />
      {/* Keep VoiceHero mounted when switched to Chat so an active RealtimeVoiceButton session never drops. */}
      <View style={showVoice ? styles.voiceScreen : styles.hiddenStage}>
        <VoiceHero
          {...props}
          microphoneGuidance={microphoneGuidance}
          portraitStyle={portraitStyle}
          statusKicker={statusKicker}
          talkControl={talkControl}
        />
      </View>
      {/* Keep chat mounted while Voice is showing so an unsent typed draft survives a mode switch. */}
      {aiConsent ? (
        <View style={activeMode === 'chat' ? styles.chatStage : styles.hiddenStage}>
          <LiveChatList {...props} />
          <LiveComposerDock {...props} />
        </View>
      ) : null}
      {phraseMessage ? (
        <TranscriptPhrasePicker
          aiConsent={aiConsent}
          clientId={clientId}
          message={phraseMessage.message}
          onClose={closePhraseSheet}
          onDismissed={finishPhraseSheet}
          onSave={saveTranscriptPhrase}
          prefill={phraseMessage.prefill}
          reducedMotion={reducedMotion}
          selectedText={phraseMessage.selectedText}
          sourceText={phraseMessage.sourceText}
          visible={phraseSheetVisible}
        />
      ) : null}
      {aiConsent ? (
        <WordDefinitionSheet
          key={chatHistory[0]?.id ?? 'empty'}
          clientId={clientId}
          onClose={closeWordSheet}
          onDismissed={finishWordSheet}
          phrase={wordDefinitionPhrase ?? ''}
          reducedMotion={reducedMotion}
          scriptPreference={learnerProfile?.scriptPreference ?? 'both'}
          visible={wordSheetVisible && !!wordDefinitionPhrase}
        />
      ) : null}
      {floatingAsha.minimized && aiConsent && realtimeStatus !== 'disconnected'
        ? <AshaMinimizedCover onExpand={floatingAsha.expand} statusLabel={statusKicker} />
        : null}
      {props.children}
    </KeyboardAvoidingView>
  );
}
