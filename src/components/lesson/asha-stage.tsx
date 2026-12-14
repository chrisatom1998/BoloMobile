import { Languages, Volume2 } from 'lucide-react-native';
import { useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';

import { AshaPoseImage } from '@/components/asha-pose-image';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { romanizeDevanagari } from '@/lib/devanagari-romanization';
import type { AshaPose } from '@/lib/lesson-pose';
import type { ScriptPreference } from '@/state/app-state-types';
import { hindiType, lift, makeStyles, radius, spacing, type, useTheme } from '@/theme';

type Props = {
  /** Asha's line in Hindi. */
  line: string;
  /** Its romanized form, when the lesson has a hand-written one. */
  latin?: string;
  /** Its English meaning, shown when the learner taps Translate. Leave out to hide the button. */
  translation?: string;
  /** A listening turn: the words stay off screen until the turn is answered, so the ear does the work. */
  listenOnly?: boolean;
  pose: AshaPose;
  /** Shrinks the portrait on short screens so the answers stay in view. */
  compact?: boolean;
  /** Stacks the buttons under the line at accessibility text sizes. */
  largeText?: boolean;
  scriptPreference: ScriptPreference;
  audioDisabled: boolean;
  listenHint: string;
  onListen: () => void;
  onListenSlowly: () => void;
};

/**
 * Asha on stage: her line in a speech bubble with Listen, a slower replay and Translate,
 * and her portrait beside it, so a turn reads as someone talking to you.
 */
export function AshaStage({ line, latin, translation, listenOnly = false, pose, compact = false, largeText = false, scriptPreference, audioDisabled, listenHint, onListen, onListenSlowly }: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  // At 375pt the three controls need the full column, including the SE.
  const { fontScale, width } = useWindowDimensions();
  const narrow = width < 390;
  const [translated, setTranslated] = useState(false);

  return (
    <View style={styles.stage} testID="scene-asha-card">
      <View style={[styles.bubble, (largeText || narrow) && styles.bubbleLarge]} testID="scene-asha-bubble">
        {listenOnly ? (
          <Text key={fontScale} style={styles.listenOnly} testID="scene-asha-listen-only">Listen closely…</Text>
        ) : (
          <View key={fontScale} style={styles.lineBlock}>
            {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={largeText ? styles.hindiLarge : styles.hindi} testID="scene-asha-line">{line}</Text> : null}
            {scriptPreference !== 'devanagari' ? <Text style={scriptPreference === 'latin' ? (largeText ? styles.latinOnlyLarge : styles.latinOnly) : styles.latin}>{latin ?? romanizeDevanagari(line)}</Text> : null}
          </View>
        )}
        {translated && translation ? <Text key={`translation-${fontScale}`} style={styles.translation} testID="scene-asha-translation">{translation}</Text> : null}
        <View style={styles.chips} testID="scene-speaker-buttons">
          <Pressable
            accessibilityHint={listenHint}
            accessibilityLabel="Hear Asha"
            accessibilityRole="button"
            accessibilityState={{ disabled: audioDisabled }}
            disabled={audioDisabled}
            hitSlop={4}
            onPress={onListen}
            style={[styles.chip, narrow && styles.chipNarrow, styles.chipBrand, audioDisabled && styles.disabled]}
            testID="scene-listen"
          >
            <Volume2 color={colors.brandText} size={15} />
            <Text key={fontScale} style={styles.chipBrandText}>Listen</Text>
          </Pressable>
          <Pressable
            accessibilityLabel="Hear Asha slowly"
            accessibilityRole="button"
            accessibilityState={{ disabled: audioDisabled }}
            disabled={audioDisabled}
            hitSlop={4}
            onPress={onListenSlowly}
            style={[styles.chip, narrow && styles.chipNarrow, styles.chipQuiet, audioDisabled && styles.disabled]}
            testID="scene-listen-slow"
          >
            <Text key={fontScale} style={styles.chipQuietText}>0.75×</Text>
          </Pressable>
          {translation ? (
            <Pressable
              accessibilityLabel={translated ? 'Hide the English' : 'Translate Asha’s line'}
              accessibilityRole="button"
              aria-expanded={translated}
              hitSlop={4}
              onPress={() => setTranslated((shown) => !shown)}
              style={[styles.chip, narrow && styles.chipNarrow, translated ? styles.chipSelected : styles.chipQuiet]}
              testID="scene-translate"
            >
              <Languages color={translated ? colors.white : colors.ink} size={15} />
              <Text key={fontScale} style={translated ? styles.chipSelectedText : styles.chipInkText}>Translate</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      <AshaPoseImage pose={pose} style={[styles.pose, compact && styles.poseCompact]} testID="scene-asha-portrait" />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  stage: { gap: 0 },
  // A speech bubble: every corner is round except the one that points down at Asha.
  bubble: { alignSelf: 'flex-start', maxWidth: '88%', backgroundColor: c.paperRaised, ...lift(c), borderRadius: radius.xl, borderBottomRightRadius: spacing.xs, borderCurve: 'continuous', padding: spacing.lg, gap: spacing.md, zIndex: 1 },
  bubbleLarge: { maxWidth: '100%', alignSelf: 'stretch', paddingHorizontal: spacing.sm },
  lineBlock: { gap: 2 },
  hindi: { ...hindiType(28), color: c.ink },
  hindiLarge: { ...hindiType(24), color: c.ink },
  latin: { ...type.body, color: c.muted },
  latinOnly: { ...type.title, color: c.ink },
  latinOnlyLarge: { ...type.label, color: c.ink },
  listenOnly: { ...type.headline, color: c.muted },
  translation: { ...type.body, color: c.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  chip: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderRadius: radius.pill, paddingHorizontal: spacing.md },
  chipNarrow: { paddingHorizontal: spacing.sm },
  chipBrand: { backgroundColor: c.brandSoft },
  chipBrandText: { ...type.caption, color: c.brandText, fontWeight: '600' },
  chipQuiet: { backgroundColor: c.background, borderWidth: 1, borderColor: c.line },
  chipQuietText: { ...type.caption, color: c.muted, fontWeight: '600', fontVariant: ['lining-nums', 'tabular-nums'] },
  chipInkText: { ...type.caption, color: c.ink, fontWeight: '600' },
  chipSelected: { backgroundColor: c.ink },
  chipSelectedText: { ...type.caption, color: c.white, fontWeight: '600' },
  disabled: { opacity: 0.4 },
  // Asha stands just under her bubble, tucked up against its pointed corner.
  pose: { alignSelf: 'flex-end', width: 148, height: 148, marginTop: -spacing.md, borderRadius: radius.xxl, borderCurve: 'continuous', borderWidth: 4, borderColor: c.paperRaised, backgroundColor: c.brandSoft },
  poseCompact: { width: 96, height: 96, borderRadius: radius.lg },
}));
