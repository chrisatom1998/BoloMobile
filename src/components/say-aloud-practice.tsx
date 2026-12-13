import { Check } from 'lucide-react-native';
import { useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';

import { TapPressable as Pressable } from '@/components/tap-pressable';
import type { ScriptPreference } from '@/state/app-state-types';
import { hapticSuccess } from '@/lib/haptics';
import { displayFont, hindiType, lift, makeStyles, radius, spacing, useTheme, type } from '@/theme';

type Props = {
  disabled?: boolean;
  scriptPreference?: ScriptPreference;
  targetHi: string;
  targetLatin: string;
  targetEn: string;
  onResolve: (result: 'correct') => void;
};

/**
 * Say-it-back is the speaking turn that needs no microphone: the phrase stays on screen, the
 * learner says it out loud, then confirms it themselves. Nothing is recorded or graded, so it
 * works offline and before anyone has agreed to voice coaching.
 *
 * Hearing the phrase lives in the lesson header (Listen and 0.75×), so this card only shows it
 * once and never repeats the audio controls.
 *
 * The scene runtime remounts this with a per-beat `key`, so each turn opens unconfirmed.
 */
export function SayAloudPractice({ disabled = false, scriptPreference = 'both', targetHi, targetLatin, targetEn, onResolve }: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const [said, setSaid] = useState(false);
  const locked = disabled || said;

  function confirm() {
    if (locked) return;
    hapticSuccess();
    setSaid(true);
    onResolve('correct');
  }

  return (
    <View key={fontScale} style={styles.container} testID="scene-say-aloud">
      <View style={styles.phraseCard} testID="scene-say-aloud-phrase">
        {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={styles.hindi}>{targetHi}</Text> : null}
        {scriptPreference !== 'devanagari' ? <Text style={scriptPreference === 'latin' ? styles.latinOnly : styles.latin}>{targetLatin}</Text> : null}
        <Text style={styles.meaning}>{targetEn}</Text>
      </View>
      <View style={styles.actions}>
        <Text style={styles.footer}>No microphone needed.</Text>
        <Pressable
          accessibilityHint="Confirms you said the phrase out loud. Nothing is recorded."
          accessibilityLabel="I said it"
          accessibilityRole="button"
          accessibilityState={{ disabled: locked }}
          disabled={locked}
          onPress={confirm}
          style={[styles.primary, locked && styles.disabled]}
          testID="scene-say-aloud-done"
        >
          <Check color={colors.white} size={18} />
          <Text style={styles.primaryText}>I said it</Text>
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  // Grows so the confirm button settles at the bottom of a tall screen and stays one scroll away on a short one.
  container: { flexGrow: 1, justifyContent: 'space-between', gap: spacing.lg },
  phraseCard: { alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.xl, paddingHorizontal: spacing.lg, borderRadius: radius.xl, borderCurve: 'continuous', backgroundColor: c.paperRaised, ...lift(c) },
  hindi: { ...hindiType(40), color: c.ink, textAlign: 'center' },
  latin: { ...type.bodyLarge, color: c.brandText, fontWeight: '700', textAlign: 'center' },
  latinOnly: { fontFamily: displayFont, fontSize: 28, lineHeight: 34, fontWeight: '700', color: c.ink, textAlign: 'center' },
  meaning: { ...type.body, color: c.muted, textAlign: 'center' },
  actions: { gap: spacing.md },
  primary: { minHeight: 52, borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.brand, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg },
  primaryText: { ...type.label, color: c.white, fontWeight: '700' },
  disabled: { opacity: 0.4 },
  footer: { ...type.caption, color: c.muted, textAlign: 'center' },
}));
