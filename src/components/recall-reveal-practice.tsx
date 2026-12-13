import { Check, Eye, RotateCcw, Volume2 } from 'lucide-react-native';
import { useState } from 'react';
import { AccessibilityInfo, Platform, Text, useWindowDimensions, View } from 'react-native';

import { TapPressable as Pressable } from '@/components/tap-pressable';
import { LESSON_SLOW_RATE, lessonHindiLabel } from '@/lib/lesson-display';
import type { ScriptPreference } from '@/state/app-state-types';
import { hapticSelect, hapticSuccess, hapticWarning } from '@/lib/haptics';
import { displayFont, hindiType, lift, makeStyles, radius, spacing, useTheme, type } from '@/theme';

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
  /** Plays the revealed phrase. Without it the revealed answer shows no audio controls. */
  onPlay?: (playbackRate: number) => void;
  audioDisabled?: boolean;
};

/**
 * Recall-then-reveal is a silent memory check: the learner reads the English
 * meaning, retrieves the Hindi from memory, taps Reveal to see the answer, then
 * honestly self-grades with Got it or Needs work. The two grades map directly to
 * the runtime's existing correct/incorrect scoring so weak phrases still queue up
 * and audio playback still triggers the same feedback.
 *
 * The lesson screen owns the one task instruction (its prompt), so this component
 * adds no instruction of its own: the English meaning is the card, Reveal is the action.
 *
 * No speech recording, no network, no timers — every learner can finish it offline.
 *
 * There is no reset effect here: the scene runtime remounts this component with
 * a per-beat `key`, so a new or resumed beat always opens with the answer hidden.
 */
export function RecallRevealPractice({ aloud = false, audioDisabled = false, disabled = false, onPlay, scriptPreference = 'both', targetHi, targetLatin, targetEn, onResolve }: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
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
    <View key={fontScale} testID="scene-recall-reveal" style={styles.container}>
      <View style={styles.card} testID="scene-recall-reveal-prompt">
        <Text style={styles.promptText}>{targetEn}</Text>
        {revealed ? (
          <View
            accessibilityLabel={answerLabel}
            accessibilityLiveRegion="polite"
            style={styles.answer}
            testID="scene-recall-reveal-answer"
          >
            <View style={styles.divider} />
            {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={styles.answerHindi}>{targetHi}</Text> : null}
            {scriptPreference !== 'devanagari' ? <Text style={scriptPreference === 'latin' ? styles.answerLatinOnly : styles.answerLatin}>{targetLatin}</Text> : null}
            {onPlay ? (
              <View style={styles.audioRow}>
                <Pressable
                  accessibilityLabel="Hear the phrase"
                  accessibilityRole="button"
                  accessibilityState={{ disabled: audioDisabled }}
                  disabled={audioDisabled}
                  hitSlop={4}
                  onPress={() => onPlay(1)}
                  style={[styles.listen, audioDisabled && styles.disabled]}
                  testID="scene-recall-reveal-listen"
                >
                  <Volume2 color={colors.brandText} size={16} />
                  <Text style={styles.listenText}>Listen</Text>
                </Pressable>
                <Pressable
                  accessibilityLabel="Hear the phrase slowly"
                  accessibilityRole="button"
                  accessibilityState={{ disabled: audioDisabled }}
                  disabled={audioDisabled}
                  hitSlop={4}
                  onPress={() => onPlay(LESSON_SLOW_RATE)}
                  style={[styles.slow, audioDisabled && styles.disabled]}
                  testID="scene-recall-reveal-slow"
                >
                  <Text style={styles.slowText}>{LESSON_SLOW_RATE}×</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
      <View style={styles.actions}>
        {!revealed ? (
          <Pressable
            accessibilityHint={aloud ? 'Say the Hindi out loud first, then reveal it.' : 'Recall the Hindi first, then reveal it.'}
            accessibilityLabel="Reveal the Hindi answer"
            accessibilityRole="button"
            accessibilityState={{ disabled: locked }}
            disabled={locked}
            onPress={reveal}
            style={[styles.primary, locked && styles.disabled]}
            testID="scene-recall-reveal-show"
          >
            <Eye color={colors.white} size={18} />
            <Text style={styles.primaryText}>Reveal answer</Text>
          </Pressable>
        ) : (
          <>
            <Text style={styles.footer}>“Needs work” adds this phrase to review.</Text>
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
                <RotateCcw color={colors.ink} size={18} />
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
                <Check color={colors.white} size={18} />
                <Text style={styles.gradeRightText}>Got it</Text>
              </Pressable>
            </View>
          </>
        )}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  // Grows so the action settles at the bottom of a tall screen and stays one scroll away on a short one.
  container: { flexGrow: 1, justifyContent: 'space-between', gap: spacing.lg },
  card: { alignItems: 'stretch', gap: spacing.md, paddingVertical: spacing.xl, paddingHorizontal: spacing.lg, borderRadius: radius.xl, borderCurve: 'continuous', backgroundColor: c.paperRaised, ...lift(c) },
  promptText: { fontFamily: displayFont, fontSize: 30, lineHeight: 38, fontWeight: '700', color: c.ink, textAlign: 'center' },
  answer: { alignItems: 'center', gap: spacing.xs },
  divider: { alignSelf: 'stretch', height: 1, backgroundColor: c.line, marginBottom: spacing.sm },
  answerHindi: { ...hindiType(34), color: c.ink, textAlign: 'center' },
  answerLatin: { ...type.bodyLarge, color: c.brandText, fontWeight: '700', textAlign: 'center' },
  answerLatinOnly: { fontFamily: displayFont, fontSize: 26, lineHeight: 32, fontWeight: '700', color: c.ink, textAlign: 'center' },
  audioRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  listen: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderRadius: radius.pill, backgroundColor: c.brandSoft, paddingHorizontal: spacing.lg },
  listenText: { ...type.label, color: c.brandText, fontWeight: '700' },
  slow: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm },
  slowText: { ...type.label, color: c.brandText, fontWeight: '700', fontVariant: ['lining-nums', 'tabular-nums'] },
  actions: { gap: spacing.md },
  primary: { minHeight: 52, borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.brand, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg },
  primaryText: { ...type.label, color: c.white, fontWeight: '700' },
  gradeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  gradeWrong: { minHeight: 52, minWidth: 130, flexGrow: 1, flexShrink: 1, maxWidth: '100%', borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.paperRaised, borderWidth: 1, borderColor: c.lineStrong, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  gradeWrongText: { ...type.label, color: c.ink, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  gradeRight: { minHeight: 52, minWidth: 130, flexGrow: 1, flexShrink: 1, maxWidth: '100%', borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.forest, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  gradeRightText: { ...type.label, color: c.white, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  disabled: { opacity: 0.4 },
  footer: { ...type.caption, color: c.muted, textAlign: 'center' },
}));
