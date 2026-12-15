import { Image } from 'expo-image';
import { useRouter, type Href } from 'expo-router';
import { AlertCircle, Languages, MessageCircle, Mic, MicOff, X } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Linking, Platform, ScrollView, Text, View, type ImageStyle, type StyleProp } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CaptionReveal } from '@/components/live/caption-reveal';
import { ashaPortrait, interruptedCopy, LIVE_OFFLINE_MESSAGE } from '@/components/live/live-helpers';
import type { LiveScreenViewProps } from '@/components/live/live-screen-types';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { ashaInviteAction, ashaInviteLine, ashaInviteSharing } from '@/lib/asha-invite';
import { LIVE_MIC_PERMISSION_MESSAGE } from '@/lib/live-permission';
import { layout, spacing } from '@/theme';

const micHints = {
  disconnected: 'Tap to speak · Live Translate on left',
  connecting: 'Connecting… · Cancel on right',
  recording: 'Tap mic to mute · End call on right',
  ready: 'Tap mic to unmute · End call on right',
  responding: 'Tap mic to unmute · End call on right',
};

export function VoiceHero({
  aiConsent,
  audioError,
  chatHistoryButton,
  clearAudioError,
  colors,
  compactVoiceLayout,
  composerMicDisabled,
  composerMicLabel,
  endVoiceCall,
  error,
  focusAshaComposer,
  hasTranscriptMessages,
  insets,
  interruptedReason,
  liveConfigError,
  microphoneGuidance,
  motionMode,
  portraitStyle,
  pressComposerMic,
  realtimeStatus,
  scrollToChat,
  setActiveMode,
  setConsentSheetOpen,
  setError,
  speechCaption,
  statusKicker,
  styles,
  talkControl,
  voiceHeroBody,
  voiceHeroTitle,
}: LiveScreenViewProps & {
  microphoneGuidance: ReactNode;
  portraitStyle: StyleProp<ImageStyle>;
  statusKicker: string;
  talkControl: ReactNode;
}) {
  const router = useRouter();
  const isLive = realtimeStatus !== 'disconnected';
  const translateDisabled = isLive || liveConfigError !== null;

  if (!aiConsent) {
    return (
      <ScrollView
        contentContainerStyle={[
          styles.voiceHero,
          { paddingTop: spacing.xl, paddingBottom: Math.max(spacing.xxl, insets.bottom + spacing.xl) },
        ]}
        showsVerticalScrollIndicator={false}
        testID="voice-conversation-hero"
      >
        <View style={styles.liveControls} testID="live-voice-controls">
          <View style={styles.voiceStage}>
            <View style={[styles.inviteRing, compactVoiceLayout && styles.inviteRingCompact]}>
              <View
                accessibilityLabel={liveConfigError ? 'Asha voice, unavailable' : undefined}
                accessibilityState={liveConfigError ? { disabled: true } : undefined}
                accessible={Boolean(liveConfigError)}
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
            </View>
            <View style={styles.heroCopy}>
              <Text accessibilityLabel={`Asha says: ${ashaInviteLine}`} style={styles.heroTitle}>{ashaInviteLine}</Text>
              <Text style={styles.heroBody}>{liveConfigError ? 'Use text chat to practice Hindi with Asha.' : ashaInviteSharing}</Text>
              {liveConfigError ? <Text maxFontSizeMultiplier={layout.headerFontScaleCap} style={styles.voiceOffCaption}>Voice off</Text> : null}
            </View>
            {!liveConfigError ? (
              <Pressable accessibilityRole="button" onPress={() => { setActiveMode('voice'); setConsentSheetOpen(true); }} style={styles.talkButton} testID="talk-with-asha">
                <Text style={styles.talkButtonText}>{ashaInviteAction}</Text>
              </Pressable>
            ) : null}
            <Pressable accessibilityRole="button" accessibilityHint="Opens text chat without starting the microphone" onPress={focusAshaComposer} style={[styles.talkButton, !liveConfigError && styles.typeButton]} testID="type-to-asha">
              <Text style={[styles.talkButtonText, !liveConfigError && styles.typeButtonText]}>Type to Asha</Text>
            </Pressable>
            {chatHistoryButton}
          </View>
        </View>
      </ScrollView>
    );
  }

  const voiceBottomPadding = Platform.OS === 'android'
    ? Math.max(spacing.md, insets.bottom + 52)
    : Platform.OS === 'web'
      ? spacing.md
      : undefined;

  return (
    <SafeAreaView
      edges={Platform.OS === 'ios' ? { bottom: 'additive' } : {}}
      style={[
        styles.liveControls,
        voiceBottomPadding !== undefined && { paddingBottom: voiceBottomPadding },
      ]}
      testID="voice-conversation-hero"
    >
      <ScrollView
        contentContainerStyle={[
          styles.voiceStage,
          compactVoiceLayout && styles.voiceStageCompact,
          styles.voiceStageScrollContent,
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={styles.voiceStageScroll}
        testID="live-voice-controls"
      >
        <View style={styles.statusPill} testID="asha-voice-status">
          <View style={[styles.statusDot, realtimeStatus === 'recording' && styles.statusDotLive]} />
          <Text
            accessibilityLiveRegion="polite"
            maxFontSizeMultiplier={layout.headerFontScaleCap}
            style={liveConfigError ? styles.voiceOffCaption : styles.liveVoiceText}
          >
            {liveConfigError ? 'VOICE OFF' : `${statusKicker} · PRIVATE`}
          </Text>
        </View>

        <View style={styles.portraitControl} testID="asha-portrait-control">
          {talkControl}
        </View>

        {liveConfigError ? (
          <View accessibilityRole="alert" style={styles.liveConfigCard} testID="live-voice-config-error">
            <Text maxFontSizeMultiplier={layout.headerFontScaleCap} style={styles.liveConfigTitle}>Voice isn’t set up</Text>
            <Text accessibilityLanguage="hi-IN" maxFontSizeMultiplier={layout.headerFontScaleCap} style={styles.liveConfigHindi}>आवाज़ तैयार नहीं</Text>
            <Text maxFontSizeMultiplier={layout.headerFontScaleCap} style={styles.liveConfigBody}>{liveConfigError}</Text>
            <Pressable accessibilityRole="button" onPress={focusAshaComposer} style={styles.talkButton} testID="type-to-asha">
              <Text maxFontSizeMultiplier={layout.headerFontScaleCap} style={styles.talkButtonText}>Type to Asha</Text>
            </Pressable>
          </View>
        ) : microphoneGuidance ? (
          <View style={styles.captionCard}>{microphoneGuidance}</View>
        ) : speechCaption && isLive ? (
          <CaptionReveal key={motionMode === 'lively' ? realtimeStatus : 'caption'} mode={motionMode} style={styles.captionBlock}>
            <View style={[styles.captionCard, speechCaption.speaker === 'you' ? styles.captionCardYou : styles.captionCardAsha]}>
              <View style={styles.captionLabelBadge} testID="live-caption-label-badge">
                <Text style={[styles.captionLabel, speechCaption.speaker === 'asha' && styles.captionLabelAsha]}>
                  {speechCaption.speaker === 'you' ? 'You' : 'Asha'}
                </Text>
              </View>
              <Text
                accessibilityLiveRegion="polite"
                style={[styles.captionText, speechCaption.speaker === 'asha' && styles.captionTextAsha]}
                testID={speechCaption.speaker === 'you' ? 'live-input-caption' : 'live-output-caption'}
              >
                {speechCaption.text}
              </Text>
            </View>
          </CaptionReveal>
        ) : (
          <View style={styles.captionCard}>
            <Text accessibilityLiveRegion="polite" style={styles.heroTitle}>{voiceHeroTitle}</Text>
            <Text style={styles.heroBody}>{voiceHeroBody}</Text>
          </View>
        )}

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
        {error === LIVE_MIC_PERMISSION_MESSAGE && Platform.OS !== 'web' ? (
          <Pressable accessibilityRole="link" accessibilityLabel="Open Settings to allow microphone access" hitSlop={8} onPress={() => void Linking.openSettings()} style={styles.settingsLink}>
            <Text style={styles.settingsLinkText}>Open Settings</Text>
          </Pressable>
        ) : null}
        {audioError ? (
          <View style={styles.errorBanner}>
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <AlertCircle color={colors.danger} size={16} />
            </View>
            <Text accessibilityRole="alert" style={styles.error}>{audioError}</Text>
            <Pressable accessibilityLabel="Dismiss error" accessibilityRole="button" hitSlop={10} onPress={clearAudioError} testID="live-audio-error-dismiss">
              <X color={colors.muted} size={16} />
            </Pressable>
          </View>
        ) : null}

        {chatHistoryButton}
      </ScrollView>

      <View style={styles.voiceDock} testID="asha-voice-dock">
        <View style={styles.voiceDockRow}>
          <Pressable
            accessibilityHint="Opens Live Translate, which listens to Hindi spoken nearby and shows it in English."
            accessibilityLabel="Live Translate"
            accessibilityRole="button"
            accessibilityState={{ disabled: translateDisabled }}
            disabled={translateDisabled}
            onPress={() => router.push('/live-translate' as Href)}
            style={[styles.voiceDockSide, translateDisabled && styles.disabled]}
            testID="open-live-translate"
          >
            <Languages color={colors.ink} size={22} />
          </Pressable>

          <Pressable
            accessibilityHint="Starts, mutes, or unmutes your live voice conversation with Asha."
            accessibilityLabel={composerMicLabel}
            accessibilityRole="button"
            accessibilityState={{ disabled: composerMicDisabled }}
            disabled={composerMicDisabled}
            onPress={pressComposerMic}
            style={[
              styles.voiceDockOrb,
              realtimeStatus === 'recording' && styles.voiceDockOrbActive,
              composerMicDisabled && (liveConfigError ? styles.voiceUnavailable : styles.disabled),
            ]}
            testID="asha-voice-orb"
          >
            {realtimeStatus === 'recording' ? <MicOff color={colors.white} size={28} /> : <Mic color={colors.white} size={28} />}
          </Pressable>

          {isLive ? (
            <Pressable
              accessibilityLabel="End live voice session"
              accessibilityRole="button"
              onPress={endVoiceCall}
              style={styles.voiceDockSide}
              testID="asha-end-call"
            >
              <X color={colors.muted} size={22} strokeWidth={2.2} />
            </Pressable>
          ) : (
            <Pressable
              accessibilityLabel="Open transcript"
              accessibilityRole="button"
              onPress={scrollToChat}
              style={styles.voiceDockSide}
              testID="asha-open-chat"
            >
              <MessageCircle color={colors.ink} size={22} />
            </Pressable>
          )}
        </View>
        <Text style={styles.voiceDockHint}>
          {liveConfigError ? 'Open Chat to type to Asha' : micHints[realtimeStatus]}
        </Text>
      </View>
    </SafeAreaView>
  );
}
