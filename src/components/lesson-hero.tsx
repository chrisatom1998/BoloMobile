import { Image } from 'expo-image';
import { Volume2 } from 'lucide-react-native';
import { Platform, Text, useWindowDimensions, View } from 'react-native';

import { TapPressable as Pressable } from '@/components/tap-pressable';
import { LESSON_SLOW_RATE } from '@/lib/lesson-display';
import { makeStyles, radius, spacing, type, useTheme } from '@/theme';

/** Wide scene art is cropped to this ratio so every situation sits in the same rounded landscape frame. */
export const LESSON_ART_ASPECT_RATIO = 2.3;

// Read at render time so a web run (and its test) gets aria-hidden instead of accessible={false}.
function decorativeImageProps() {
  return Platform.OS === 'web'
    ? ({ 'aria-hidden': true } as const)
    : ({ accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const);
}

type ArtProps = {
  art: { portrait: boolean; source: number };
  /** Shrinks the portrait at accessibility text sizes so the choices stay near the top of the screen. */
  compact?: boolean;
};

/**
 * The picture that sets the moment: Asha herself on a portrait turn, a rounded landscape scene on any
 * other. It is decorative; the situation is always written out beside it.
 */
export function LessonArt({ art, compact = false }: ArtProps) {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const portraitSize = Math.round(Math.min(compact ? 160 : 232, Math.max(160, width * 0.56)));
  return (
    <Image
      {...decorativeImageProps()}
      cachePolicy="memory-disk"
      contentFit="cover"
      contentPosition={art.portrait ? 'center' : 'top center'}
      source={art.source}
      style={art.portrait
        ? [styles.portrait, { width: portraitSize, height: portraitSize, borderRadius: portraitSize / 2 }]
        : styles.landscape}
      testID={art.portrait ? 'scene-asha-portrait' : 'scene-lesson-art'}
      transition={0}
    />
  );
}

type PillProps = {
  disabled: boolean;
  /** Fills Listen in rust while hearing the phrase is the task itself; otherwise it is the quiet, soft version. */
  emphasized: boolean;
  hint: string;
  onListen: () => void;
  onSlow: () => void;
};

/** Listen and 0.75× as one joined capsule that overlaps the bottom of Asha's portrait. */
export function PortraitAudioPill({ disabled, emphasized, hint, onListen, onSlow }: PillProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.pill} testID="scene-speaker-buttons">
      <Pressable
        accessibilityHint={hint}
        accessibilityLabel="Hear Asha"
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        hitSlop={4}
        onPress={onListen}
        style={[styles.pillListen, emphasized ? styles.pillListenFilled : styles.pillListenSoft, disabled && styles.disabled]}
      >
        <Volume2 color={emphasized ? colors.white : colors.brandText} size={16} />
        <Text style={[styles.pillListenText, emphasized ? styles.pillListenTextFilled : styles.pillListenTextSoft]}>Listen</Text>
      </Pressable>
      <Pressable
        accessibilityLabel="Hear Asha slowly"
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        hitSlop={4}
        onPress={onSlow}
        style={[styles.pillSlow, disabled && styles.disabled]}
        testID="scene-listen-slow"
      >
        <Text style={styles.pillSlowText}>{LESSON_SLOW_RATE}×</Text>
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  portrait: { alignSelf: 'center', backgroundColor: c.brandSoft },
  landscape: { width: '100%', aspectRatio: LESSON_ART_ASPECT_RATIO, borderRadius: radius.xl, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: c.brandSoft },
  // Overlaps the portrait's lower edge so the audio controls read as part of the picture.
  pill: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: -38, padding: spacing.xs, borderRadius: radius.pill, backgroundColor: c.paperRaised, boxShadow: `0 3px 10px ${c.shadow}, 0 1px 3px ${c.shadow}` },
  pillListen: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, borderRadius: radius.pill, paddingHorizontal: spacing.lg },
  pillListenFilled: { backgroundColor: c.brand },
  pillListenSoft: { backgroundColor: c.brandSoft },
  pillListenText: { ...type.label, fontWeight: '700' },
  pillListenTextFilled: { color: c.white },
  pillListenTextSoft: { color: c.brandText },
  pillSlow: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md },
  pillSlowText: { ...type.label, color: c.brandText, fontWeight: '700', fontVariant: ['lining-nums', 'tabular-nums'] },
  disabled: { opacity: 0.4 },
}));
