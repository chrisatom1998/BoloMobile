import { ChevronRight, Headphones, MessageCircle, Mic, Volume2, X } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AshaPoseImage } from '@/components/asha-pose-image';
import { SceneIllustration } from '@/components/lesson/scene-illustration';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import type { LessonPart } from '@/data/scenes';
import type { AshaPose } from '@/lib/lesson-pose';
import type { LessonPartSummary } from '@/lib/lesson-parts';
import type { ScriptPreference } from '@/state/app-state-types';
import { hindiType, layout, lift, makeStyles, maxContentWidth, radius, spacing, type, useSharedStyles, useTheme } from '@/theme';

export type IntroPhrase = { hi: string; latin: string; en: string; isNew: boolean };

type Props = {
  /** Plan name for a guided lesson, the topic for any other. */
  kicker: string;
  /** "Lesson 3 of 10" for a guided lesson. */
  position?: string;
  title: string;
  /** The moment the lesson is for, in one sentence. */
  setting: string;
  pose: AshaPose;
  parts: readonly LessonPartSummary[];
  minutes: number;
  phrases: readonly IntroPhrase[];
  scriptPreference: ScriptPreference;
  canPlay: (hi: string) => boolean;
  onPlay: (hi: string) => void;
  resuming?: boolean;
  onStart: () => void;
  onClose: () => void;
  /** A quiet line under the phrases, such as the offline note. */
  footer?: ReactNode;
  /** Landscape artwork for the lesson; shown in place of the pose when present. */
  illustration?: number;
};

const PART_ICONS: Record<LessonPart, typeof Headphones> = { hear: Headphones, say: Mic, chat: MessageCircle };

/**
 * The page before a lesson: who you are talking to, what the lesson's parts are and how long
 * they take, and the phrases you are about to use, each one playable before you begin.
 */
export function LessonIntro({ kicker, position, title, setting, pose, parts, minutes, phrases, scriptPreference, canPlay, onPlay, onStart, resuming, onClose, footer, illustration }: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  const sharedStyles = useSharedStyles();
  const insets = useSafeAreaInsets();
  const hasNew = phrases.some((phrase) => phrase.isNew) && phrases.some((phrase) => !phrase.isNew);

  return (
    <View style={sharedStyles.screen} testID="lesson-intro">
      <ScrollView
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.sm }]}
        style={sharedStyles.screen}
        testID="lesson-intro-scroll"
      >
        <View style={styles.inner}>
          <View style={styles.topRow}>
            <Pressable accessibilityLabel="Close lesson" accessibilityRole="button" onPress={onClose} style={styles.closeButton} testID="scene-close">
              <X color={colors.ink} size={18} strokeWidth={2.2} />
            </Pressable>
            {position ? <Text style={styles.position} testID="lesson-intro-position">{position}</Text> : null}
          </View>

          <View style={styles.hero}>
            {illustration !== undefined ? (
              <SceneIllustration source={illustration} style={styles.illustration} testID="lesson-intro-illustration" />
            ) : (
              <AshaPoseImage pose={pose} style={styles.pose} testID="lesson-intro-pose" />
            )}
            <Text style={sharedStyles.eyebrow}>{kicker}</Text>
            <Text accessibilityRole="header" style={styles.title} testID="lesson-intro-title">{title}</Text>
            <Text style={styles.setting}>{setting}</Text>
          </View>

          <View style={styles.card} testID="lesson-intro-parts">
            {parts.map((summary, index) => {
              const Icon = PART_ICONS[summary.part];
              return (
                <View
                  accessible
                  accessibilityLabel={`${summary.label}, about ${summary.minutes} ${summary.minutes === 1 ? 'minute' : 'minutes'}`}
                  key={summary.part}
                  style={[styles.partRow, index > 0 && styles.rowDivider]}
                >
                  <View style={styles.partIcon}><Icon color={colors.brand} size={18} /></View>
                  <Text style={styles.partLabel}>{summary.label}</Text>
                  <Text style={styles.partMinutes}>{summary.minutes} min</Text>
                </View>
              );
            })}
          </View>

          <Text accessibilityRole="header" style={styles.sectionLabel}>{phrases.length === 1 ? 'The phrase you’ll learn' : 'Phrases in this lesson'}</Text>
          <View style={styles.card} testID="lesson-intro-phrases">
            {phrases.map((phrase, index) => {
              const playable = canPlay(phrase.hi);
              return (
                <View key={phrase.hi} style={[styles.phraseRow, index > 0 && styles.rowDivider]}>
                  <View style={styles.phraseCopy}>
                    {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={styles.phraseHindi}>{phrase.hi}</Text> : null}
                    <Text style={styles.phraseMeta}>
                      {scriptPreference !== 'devanagari' ? <Text style={scriptPreference === 'latin' ? styles.phraseLatinOnly : undefined}>{phrase.latin}{'  ·  '}</Text> : null}
                      {phrase.en}
                    </Text>
                    {hasNew && phrase.isNew ? <Text style={styles.newTag}>New</Text> : null}
                  </View>
                  <Pressable
                    accessibilityLabel={`Hear ${phrase.latin}`}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !playable }}
                    disabled={!playable}
                    onPress={() => onPlay(phrase.hi)}
                    style={[styles.playButton, !playable && styles.disabled]}
                    testID={`lesson-intro-play-${index}`}
                  >
                    <Volume2 color={colors.brandText} size={18} />
                  </Pressable>
                </View>
              );
            })}
          </View>
          {footer}
        </View>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: Math.max(spacing.md, insets.bottom + (Platform.OS === 'android' ? spacing.md : 0)) }]}>
        <Pressable accessibilityRole="button" onPress={onStart} style={[sharedStyles.primaryButton, styles.start]} testID="lesson-intro-start">
          <Text style={sharedStyles.primaryButtonText}>{resuming ? 'Continue' : `Start lesson · ${minutes} min`}</Text>
          <ChevronRight color={colors.white} size={18} />
        </Pressable>
      </View>
    </View>
  );
}

const POSE_SIZE = 132;

const useStyles = makeStyles((c) => ({
  content: { flexGrow: 1, paddingHorizontal: spacing.gutter, paddingBottom: spacing.xl },
  inner: { width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', gap: spacing.lg },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  closeButton: { width: layout.touchTarget, height: layout.touchTarget, borderRadius: radius.pill, backgroundColor: c.paperRaised, ...lift(c), alignItems: 'center', justifyContent: 'center' },
  position: { ...type.caption, color: c.muted, fontWeight: '600', fontVariant: ['lining-nums', 'tabular-nums'] },
  hero: { alignItems: 'center', gap: spacing.xs },
  // Asha's pose for this lesson, ringed in white like a framed portrait.
  pose: { width: POSE_SIZE, height: POSE_SIZE, borderRadius: radius.pill, borderWidth: 4, borderColor: c.paperRaised, backgroundColor: c.brandSoft, marginBottom: spacing.sm },
  illustration: { width: '100%', maxWidth: 304, height: POSE_SIZE, borderRadius: radius.xxl, borderCurve: 'continuous', borderWidth: 4, borderColor: c.paperRaised, backgroundColor: c.brandSoft, overflow: 'hidden', alignSelf: 'center', marginBottom: spacing.sm },
  title: { ...type.title, color: c.ink, textAlign: 'center' },
  setting: { ...type.body, color: c.muted, textAlign: 'center' },
  card: { backgroundColor: c.paperRaised, ...lift(c), borderRadius: radius.lg, borderCurve: 'continuous', paddingHorizontal: spacing.lg },
  rowDivider: { borderTopWidth: 1, borderTopColor: c.track },
  partRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  partIcon: { width: 36, height: 36, borderRadius: radius.pill, backgroundColor: c.brandSoft, alignItems: 'center', justifyContent: 'center' },
  partLabel: { ...type.label, color: c.ink, flex: 1 },
  partMinutes: { ...type.caption, color: c.muted, fontVariant: ['lining-nums', 'tabular-nums'] },
  sectionLabel: { ...type.eyebrow, color: c.muted, marginTop: spacing.xs, marginBottom: -spacing.sm, marginLeft: spacing.xs },
  phraseRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  phraseCopy: { flex: 1, minWidth: 0, gap: 2 },
  phraseHindi: { ...hindiType(20), color: c.ink },
  phraseMeta: { ...type.caption, color: c.muted },
  phraseLatinOnly: { ...type.label, color: c.ink },
  newTag: { ...type.eyebrow, color: c.brandText, marginTop: 2 },
  playButton: { width: layout.touchTarget, height: layout.touchTarget, borderRadius: radius.pill, backgroundColor: c.brandSoft, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  footer: { paddingHorizontal: spacing.gutter, paddingTop: spacing.md, backgroundColor: c.background },
  start: { width: '100%', maxWidth: maxContentWidth, alignSelf: 'center' },
}));
