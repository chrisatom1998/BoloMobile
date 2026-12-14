import { ShieldCheck } from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, Platform, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TapPressable as Pressable } from '@/components/tap-pressable';
import { showAppAlert } from '@/lib/app-alert';
import { openPublicPage } from '@/lib/public-pages';
import { observe, observeOncePerSession } from '@/lib/observability';
import { AI_CONSENT_VERSION } from '@/lib/storage';
import { useAppState } from '@/state/app-state';
import { makeStyles, radius, spacing, useTheme, type, buttons, lift } from '@/theme';

type AiConsentPresentation = 'card' | 'sheet';

type AiConsentGateProps = {
  actionLabel?: string;
  children?: ReactNode;
  /**
   * Shows one line and a button instead of the full notice until the learner asks for it.
   * The full summary appears only on Asha; elsewhere the wall of text crowded out the screen's own job.
   */
  compact?: { body: string; label?: string };
  title?: string;
  /**
   * `sheet` keeps the notice off the screen until `sheetVisible` is set.
   * Closing the sheet does not record consent.
   */
  presentation?: AiConsentPresentation;
  sheetVisible?: boolean;
  onCloseSheet?: () => void;
  reducedMotion?: boolean;
};

/** Plain-language summary of the full notice below. The complete text stays reachable under "Read full notice". */
const consentSummary = [
  'Fixed lesson and saved-phrase audio works offline. Hearing Asha say your name is optional and uses OpenAI.',
  'After you agree, Asha speech, typed text, live voice, and pronunciation clips are processed by Bolo and OpenAI.',
  'Once live voice starts, your microphone stays on until you mute it, end the session, or leave the screen. Minimizing Asha keeps that conversation while you browse. Nothing is recorded in the background.',
  'Live voice also shares your level, current lesson, and a few saved phrases with Asha, and she can read your lesson progress during the call.',
  'Progress is stored on this device. You can withdraw consent or delete your data in Settings.',
] as const;

export function AiConsentGate({
  actionLabel = 'I agree and want to continue',
  children,
  compact,
  onCloseSheet,
  presentation = 'card',
  reducedMotion = false,
  sheetVisible = false,
  title = 'Before using Asha',
}: AiConsentGateProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  // Remeasure the notice when text size changes without resetting disclosure or consent.
  const { fontScale } = useWindowDimensions();
  const { aiConsent, setAiConsent } = useAppState();
  const [saving, setSaving] = useState(false);
  const [noticeExpanded, setNoticeExpanded] = useState(false);
  const [compactOpen, setCompactOpen] = useState(false);
  const savingRef = useRef(false);
  const collapsed = Boolean(compact) && !compactOpen;
  const showingNotice = !aiConsent && !collapsed && (presentation === 'card' || sheetVisible);
  useEffect(() => {
    if (showingNotice) observeOncePerSession('consent_viewed');
  }, [showingNotice]);
  if (aiConsent) return children;

  function openPrivacyPolicy() {
    void openPublicPage('privacy').catch((error: unknown) => {
      showAppAlert('Could not open Privacy Policy', error instanceof Error ? error.message : 'Check your connection and try again.');
    });
  }

  async function accept() {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const saved = await setAiConsent(true);
      if (saved) observe('consent_accepted');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (compact && collapsed) {
    return (
      <View key={fontScale} style={styles.compactCard} testID="consent-compact">
        <Text style={styles.compactBody}>{compact.body}</Text>
        <Pressable accessibilityRole="button" onPress={() => setCompactOpen(true)} style={styles.compactButton} testID="consent-compact-open">
          <Text style={styles.compactButtonText}>{compact.label ?? 'Turn on Asha coaching'}</Text>
        </Pressable>
      </View>
    );
  }

  const notice = (
    <View key={fontScale} style={styles.card}>
      <View style={styles.titleRow}>
        <ShieldCheck color={colors.forest} size={20} strokeWidth={2} />
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      </View>
      <View style={styles.summary}>
        {consentSummary.map((line) => (
          <View key={line} style={styles.summaryItem}>
            <Text accessible={false} style={styles.bullet}>•</Text>
            <Text style={styles.summaryText}>{line}</Text>
          </View>
        ))}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: noticeExpanded }}
        onPress={() => setNoticeExpanded((current) => !current)}
        style={styles.disclosure}
        testID="consent-notice-toggle"
      >
        <Text style={styles.disclosureText}>{noticeExpanded ? 'Hide full notice' : 'Read full notice'}</Text>
        <Text accessible={false} style={styles.disclosureChevron}>{noticeExpanded ? '▴' : '▾'}</Text>
      </Pressable>
      {noticeExpanded ? (
        <View style={styles.notice} testID="consent-notice-full">
          <Text style={styles.body}>
            Core lesson and saved-phrase audio is bundled with Bolo and works offline without sending text anywhere. If you choose to hear your name in lessons or saved phrases, Bolo sends the sentence with your name to OpenAI. After you agree, Bolo uses its service and OpenAI for generated Asha speech, submitted text, live voice turns, and pronunciation recordings. Typed coaching and live voice startup include a short recent conversation history. Starting live voice requests microphone permission and opens a WebRTC media stream. Your microphone stays on continuously until you mute it by tapping the orb. Tap again to unmute; you can speak while Asha is speaking. The stream is released when you tap End (the close control), leave the screen, or the app leaves the foreground. Minimizing Asha keeps that same live session while you browse other screens in Bolo; it still ends when you tap End or the app leaves the foreground. Live voice does not create a recording file or capture microphone audio in the background. Asha&apos;s spoken reply travels directly from OpenAI to the app. After each spoken turn, Bolo sends the caption text of your line and Asha&apos;s reply through its service to OpenAI to find corrections to underline. The last check can go out a few seconds after the call ends. To tailor live voice, Bolo also sends your learner level, the suggested lesson, a few of its phrases, and a few of your saved phrases; during the call Asha can ask the app for a summary of your lessons, progress, and saved phrases, save a phrase only after you approve it in the app, and record lesson practice. Those requests and their results pass through OpenAI. A random app identifier is used for safety and deletion requests. Do not include sensitive personal information.
          </Text>
          <Text style={styles.detail}>
            Saved phrases, learning progress, preferences, reminder settings, and content-free reliability counters are stored unencrypted on this device. Up to 100 recent Asha chat messages are encrypted on this device; live voice shares only the parts described above. Reliability counters contain no messages, transcripts, audio, phrases, identifiers, or error text and are never uploaded. Bolo stores generated content off device only when you choose Report, keeps those reports for up to 90 days, and lets you delete local data and reports from Settings. OpenAI does not use API data to train models unless the developer opts in and may retain abuse-monitoring logs for up to 30 days unless different data controls apply. You can withdraw consent at any time.
          </Text>
        </View>
      ) : null}
      <Pressable accessibilityRole="link" onPress={openPrivacyPolicy} style={styles.link}>
        <Text style={styles.linkText}>Read the public Privacy Policy</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: saving }} disabled={saving} onPress={() => void accept()} style={[styles.button, saving && styles.disabled]}>
        <Text style={styles.buttonText}>{saving ? 'Saving privacy choice…' : actionLabel}</Text>
      </Pressable>
      <Text style={styles.version}>AI data-use consent notice version {AI_CONSENT_VERSION}</Text>
    </View>
  );

  switch (presentation) {
    case 'card':
      return notice;
    case 'sheet':
      if (!sheetVisible) return null;
      return (
        <ConsentNoticeSheet onClose={onCloseSheet} reducedMotion={reducedMotion}>
          {notice}
        </ConsentNoticeSheet>
      );
    default: {
      const unreachable: never = presentation;
      return unreachable;
    }
  }
}

function ConsentNoticeSheet({ children, onClose, reducedMotion }: { children: ReactNode; onClose?: () => void; reducedMotion: boolean }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <Modal animationType={reducedMotion ? 'fade' : 'slide'} onRequestClose={onClose} presentationStyle="pageSheet" visible>
      <View style={[styles.sheetScreen, Platform.OS === 'android' && { paddingTop: insets.top }]} testID="consent-sheet">
        <View style={styles.sheetHeader}>
          <Pressable accessibilityLabel="Close consent notice" accessibilityRole="button" onPress={onClose} style={styles.sheetClose}>
            <Text style={styles.sheetCloseText}>Not now</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={[styles.sheetContent, { paddingBottom: Math.max(insets.bottom, spacing.xl) }]}>
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  card: { backgroundColor: c.paperRaised, ...lift(c), borderRadius: radius.lg, borderCurve: 'continuous', padding: spacing.xl, gap: spacing.md },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { ...type.headline, minWidth: 0, flex: 1, color: c.ink },
  summary: { gap: spacing.sm },
  summaryItem: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  bullet: { ...type.label, color: c.brandText, fontWeight: '700' },
  summaryText: { ...type.body, minWidth: 0, flex: 1, color: c.ink },
  disclosure: { alignSelf: 'flex-start', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  disclosureText: { ...type.label, flexShrink: 1, color: c.brandText, fontWeight: '700' },
  disclosureChevron: { ...type.label, color: c.brandText, fontWeight: '700' },
  notice: { gap: spacing.md, borderTopColor: c.line, borderTopWidth: 1, paddingTop: spacing.md },
  body: { ...type.body, color: c.ink },
  detail: { ...type.caption, color: c.muted },
  link: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  linkText: { ...type.label, color: c.brandText, textDecorationLine: 'underline', fontWeight: '700' },
  button: buttons.primary,
  buttonText: { ...buttons.primaryText, flexShrink: 1 },
  version: { ...type.caption, color: c.mutedSoft },
  disabled: { opacity: 0.5 },
  compactCard: { backgroundColor: c.paperRaised, ...lift(c), borderRadius: radius.lg, borderCurve: 'continuous', padding: spacing.md, gap: spacing.sm },
  compactBody: { ...type.caption, color: c.muted },
  compactButton: { alignSelf: 'flex-start', maxWidth: '100%', minHeight: 44, justifyContent: 'center' },
  compactButtonText: { ...type.label, color: c.brandText, fontWeight: '700' },
  sheetScreen: { flex: 1, backgroundColor: c.background },
  sheetHeader: { minHeight: 52, alignItems: 'flex-end', justifyContent: 'center', paddingHorizontal: spacing.lg },
  sheetClose: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.xs },
  sheetCloseText: buttons.quietText,
  sheetContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
}));
