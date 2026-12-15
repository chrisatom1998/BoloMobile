import { Check, Eye, X } from 'lucide-react-native';
import { useState } from 'react';
import { AccessibilityInfo, Platform, Text, View } from 'react-native';

import { TapPressable as Pressable } from '@/components/tap-pressable';
import { lessonHindiLabel } from '@/lib/lesson-display';
import type { ScriptPreference } from '@/state/app-state-types';
import { hapticSelect, hapticSuccess, hapticWarning } from '@/lib/haptics';
import { hindiType, makeStyles, radius, spacing, useTheme, type } from '@/theme';

type PracticeResult = 'correct' | 'incorrect';

type Props = {
  disabled?: boolean;
  /** Asks for the phrase out loud instead of silently. Nothing is recorded either way. */
  aloud?: boolean;
  scriptPreference?: ScriptPreference;
  targetHi: string;
  targetLatin: string;
  targetEn: string;
  onResolve: (result: PracticeResult) => void;
};

/**
 * Recall-then-reveal is a silent memory check: the learner reads the English
 * meaning, silently retrieves the Hindi in their head, taps Reveal to see the
 * answer, then honestly self-grades with Got it or Needs work. The two grades
 * map directly to the runtime's existing correct/incorrect scoring so weak
 * phrases still queue up and audio playback still triggers the same feedback.
 *
 * No speech, no network, no timers — every learner can finish it offline.
 *
 * There is no reset effect here: the scene runtime remounts this component with
 * a per-beat `key`, so a new or resumed beat always opens with the answer hidden.
 */
export function RecallRevealPractice({ aloud = false, disabled = false, scriptPreference = 'both', targetHi, targetLatin, targetEn, onResolve }: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [revealed, setRevealed] = useState(false);
  const [status, setStatus] = useState<'building' | PracticeResult>('building');

  const locked = disabled || status !== 'building';
  const answerLabel = `Answer revealed. ${lessonHindiLabel(targetHi, scriptPreference, targetLatin)}.`;

  function reveal() {
    if (locked || revealed) return;
    hapticSelect();
    setRevealed(true);
    // Android reads the answer through its live region; iOS needs an explicit announcement.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(answerLabel);
  }

  function grade(result: PracticeResult) {
    if (locked || !revealed) return;
    if (result === 'correct') hapticSuccess();
    else hapticWarning();
    setStatus(result);
    onResolve(result);
  }

  return (
    <View testID="scene-recall-reveal" style={styles.container}>
      <Text style={styles.instructions}>
        {aloud ? 'Say the Hindi out loud from memory, then tap Reveal to check yourself.' : 'Silently rebuild the Hindi from memory, then tap Reveal to check yourself.'}
      </Text>
      <View style={styles.promptCard}>
        <Text style={styles.promptEyebrow}>English</Text>
        <Text style={styles.promptText}>{targetEn}</Text>
      </View>
      {revealed ? (
        <View
          accessibilityLabel={answerLabel}
          accessibilityLiveRegion="polite"
          style={styles.answerCard}
          testID="scene-recall-reveal-answer"
        >
          <Text style={styles.answerEyebrow}>Hindi</Text>
          {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={styles.answerHindi}>{targetHi}</Text> : null}
          {scriptPreference !== 'devanagari' ? <Text style={styles.answerLatin}>{targetLatin}</Text> : null}
        </View>
      ) : (
        <View style={styles.hiddenCard} testID="scene-recall-reveal-hidden">
          <Text style={styles.hiddenText}>{aloud ? 'Answer hidden — say it out loud first.' : 'Answer hidden — say it in your head first.'}</Text>
        </View>
      )}
      {!revealed ? (
        <Pressable
          accessibilityLabel="Reveal the Hindi answer"
          accessibilityRole="button"
          accessibilityState={{ disabled: locked }}
          disabled={locked}
          onPress={reveal}
          style={[styles.primary, locked && styles.disabled]}
          testID="scene-recall-reveal-show"
        >
          <Eye color={colors.white} size={16} />
          <Text style={styles.primaryText}>Reveal answer</Text>
        </Pressable>
      ) : (
        <View style={styles.gradeRow} testID="scene-recall-reveal-grade-row">
          <Pressable
            accessibilityHint="Scores this beat as needs practice and moves on."
            accessibilityLabel="Needs work"
            accessibilityRole="button"
            accessibilityState={{ disabled: locked }}
            disabled={locked}
            onPress={() => grade('incorrect')}
            style={[styles.gradeWrong, locked && styles.disabled]}
            testID="scene-recall-reveal-needs-work"
          >
            <X color={colors.danger} size={16} />
            <Text style={styles.gradeWrongText}>Needs work</Text>
          </Pressable>
          <Pressable
            accessibilityHint="Scores this beat as correct and moves on."
            accessibilityLabel="Got it"
            accessibilityRole="button"
            accessibilityState={{ disabled: locked }}
            disabled={locked}
            onPress={() => grade('correct')}
            style={[styles.gradeRight, locked && styles.disabled]}
            testID="scene-recall-reveal-got-it"
          >
            <Check color={colors.white} size={16} />
            <Text style={styles.gradeRightText}>Got it</Text>
          </Pressable>
        </View>
      )}
      <Text style={styles.footer}>Grade yourself honestly — Needs work marks this phrase for extra practice.</Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  container: { gap: spacing.md, borderRadius: radius.lg, borderCurve: 'continuous', borderColor: c.brand, borderWidth: 1, backgroundColor: c.brandSoft, padding: spacing.lg },
  instructions: { ...type.label, color: c.brandText, fontWeight: '700' },
  promptCard: { padding: spacing.md, borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.paperRaised, borderWidth: 1, borderColor: c.line, gap: spacing.xs },
  promptEyebrow: { ...type.eyebrow, color: c.brandText },
  promptText: { ...type.headline, color: c.ink },
  hiddenCard: { padding: spacing.md, borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.paper, borderWidth: 1, borderStyle: 'dashed', borderColor: c.line, alignItems: 'center', justifyContent: 'center' },
  hiddenText: { ...type.caption, color: c.muted, fontStyle: 'italic', textAlign: 'center' },
  answerCard: { padding: spacing.md, borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.night, gap: spacing.xs },
  answerEyebrow: { ...type.eyebrow, color: c.heroSubtle },
  answerHindi: { ...hindiType(20), color: c.white },
  answerLatin: { ...type.label, color: c.heroSubtle, fontWeight: '700' },
  primary: { minHeight: 48, borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.brand, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.md },
  primaryText: { ...type.label, color: c.white, fontWeight: '700' },
  gradeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  gradeWrong: { minHeight: 48, minWidth: 130, flexGrow: 1, flexShrink: 1, maxWidth: '100%', borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.dangerSoft, borderWidth: 1, borderColor: c.danger, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  gradeWrongText: { ...type.label, color: c.danger, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  gradeRight: { minHeight: 48, minWidth: 130, flexGrow: 1, flexShrink: 1, maxWidth: '100%', borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.success, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  gradeRightText: { ...type.label, color: c.white, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  disabled: { opacity: 0.4 },
  footer: { ...type.caption, color: c.muted },
}));
