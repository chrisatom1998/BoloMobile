import { Flag, Sparkles } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, Text, View } from 'react-native';

import { TapPressable as Pressable } from '@/components/tap-pressable';
import { VoiceTurnButton } from '@/components/voice-turn-button';
import { AiConsentGate } from '@/components/ai-consent-gate';
import { showAppAlert } from '@/lib/app-alert';
import { hapticSuccess } from '@/lib/haptics';
import { speakText } from '@/lib/speech';
import { checkPronunciation, reportGeneratedMessage, type ReportReason } from '@/services/bolo-api';
import { useAppState } from '@/state/app-state';
import type { SavedPhrase } from '@/state/app-state-types';
import { makeStyles, radius, spacing, useTheme, type } from '@/theme';

type Props = {
  /** Review sheet: no tinted panel or heading, just an outlined "Record pronunciation" row. */
  compact?: boolean;
  lessonTitle: string;
  onActivityChange?: (active: boolean) => void;
  target: SavedPhrase;
};

export function PronunciationRecorder({ compact = false, lessonTitle, onActivityChange, target }: Props) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [feedback, setFeedback] = useState('');
  const [reported, setReported] = useState(false);
  const [reporting, setReporting] = useState(false);
  const { clientId } = useAppState();
  const mountedRef = useRef(true);
  const requestRef = useRef<AbortController | null>(null);
  const reportRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestRef.current?.abort();
      requestRef.current = null;
      reportRef.current?.abort();
      reportRef.current = null;
    };
  }, []);

  async function submitReport(reason: ReportReason) {
    if (!feedback || reported || reporting || reportRef.current) return;
    setReporting(true);
    const controller = new AbortController();
    reportRef.current = controller;
    try {
      await reportGeneratedMessage({ clientId, message: `Pronunciation feedback: ${feedback}`, reason }, controller.signal);
      if (!mountedRef.current || controller.signal.aborted) return;
      setReported(true);
      showAppAlert('Report received', 'Thank you. This pronunciation feedback was sent for review.');
    } catch (error) {
      if (mountedRef.current && !controller.signal.aborted) {
        showAppAlert('Could not send report', error instanceof Error ? error.message : 'Please try again.');
      }
    } finally {
      if (reportRef.current === controller) reportRef.current = null;
      if (mountedRef.current && !controller.signal.aborted) setReporting(false);
    }
  }

  function reportFeedback() {
    showAppAlert('Report Asha’s feedback', 'Choose the main problem.', [
      { text: 'Unsafe or inappropriate', onPress: () => void submitReport('unsafe_or_inappropriate') },
      { text: 'Incorrect or misleading', onPress: () => void submitReport('incorrect_or_misleading') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  return (
    <View style={compact ? styles.compactContainer : styles.container}>
      {compact ? null : (
        <View style={styles.copy}>
          <Sparkles color={colors.brandText} size={18} />
          <View style={styles.text}>
            <Text style={styles.title}>Practice this answer</Text>
            <Text style={styles.body}>Record up to 15 seconds. Asha will check one useful sound or rhythm detail.</Text>
          </View>
        </View>
      )}
      <AiConsentGate compact={{ body: 'Recording uses Asha coaching, which sends your clip to Bolo and OpenAI.' }}>
        <VoiceTurnButton
          idleLabel="Record pronunciation"
          variant={compact ? 'secondary' : 'primary'}
          onActivityChange={onActivityChange}
          onRecordingReady={async ({ audioBase64, mimeType }) => {
            requestRef.current?.abort();
            const controller = new AbortController();
            requestRef.current = controller;
            let speechStarted = false;
            try {
              const result = await checkPronunciation({ audioBase64, clientId, mimeType, target, lessonTitle }, controller.signal);
              if (!mountedRef.current || controller.signal.aborted) return;
              const pendingReport = reportRef.current;
              pendingReport?.abort();
              if (reportRef.current === pendingReport) reportRef.current = null;
              setReporting(false);
              if (result.outcome !== 'no-speech' && result.understood !== false) hapticSuccess();
              setFeedback(result.feedback);
              setReported(false);
              // Android reads the feedback via its live region; iOS needs an explicit announcement.
              if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(result.feedback);
              // Feedback is ready as soon as the card appears. Playback should
              // not keep the recorder labelled "Asha is thinking…", but the
              // AbortController stays live until playback settles so unmount cancels it.
              const speech = speakText(result.feedback, controller.signal);
              speechStarted = true;
              void speech
                .catch(() => undefined)
                .finally(() => {
                  if (requestRef.current === controller) requestRef.current = null;
                });
            } finally {
              if (!speechStarted && requestRef.current === controller) requestRef.current = null;
            }
          }}
        />
      </AiConsentGate>
      {feedback ? (
        <View style={styles.feedbackCard}>
          <Text accessibilityLiveRegion="polite" style={styles.feedback}>{feedback}</Text>
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: reported || reporting }} disabled={reported || reporting} onPress={reportFeedback} style={styles.reportButton}>
            <Flag color={reported ? colors.success : colors.muted} size={15} />
            <Text style={styles.reportText}>{reported ? 'Reported' : reporting ? 'Reporting…' : 'Report feedback'}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  container: {
    backgroundColor: c.brandSoft,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    padding: spacing.lg,
    gap: spacing.md,
  },
  compactContainer: { gap: spacing.md },
  copy: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  text: { flex: 1, gap: spacing.xs },
  title: { ...type.label, color: c.brandText, fontWeight: '700' },
  body: { ...type.caption, color: c.muted },
  feedbackCard: { gap: spacing.sm },
  feedback: { ...type.label, color: c.ink },
  reportButton: { alignSelf: 'flex-start', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm },
  reportText: { ...type.caption, color: c.muted, fontWeight: '700' },
}));
