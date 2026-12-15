import { ChevronRight, RotateCcw, Volume2, X } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AshaPoseImage } from '@/components/asha-pose-image';
import { MotionReveal } from '@/components/motion';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import type { EffectiveMotion } from '@/hooks/use-motion-preference';
import { lessonHindiLabel } from '@/lib/lesson-display';
import type { ScriptPreference } from '@/state/app-state-types';
import { buttons, hindiType, layout, lift, makeStyles, maxContentWidth, radius, spacing, type, useSharedStyles, useTheme } from '@/theme';

export type FinishPhrase = { hi: string; latin: string; en: string };

type Props = {
  title: string;
  /** "Lesson complete" for a guided lesson, "Scene complete" for any other. */
  kicker: string;
  scriptPreference: ScriptPreference;
  motionMode: EffectiveMotion;
  motionKey: string;
  correct: number;
  total: number;
  minutes: number;
  /** Phrases answered right the first time, or fixed in the mistakes round. */
  gotIt: readonly FinishPhrase[];
  /** Phrases missed or skipped that have not been fixed yet. */
  practiceAgain: readonly FinishPhrase[];
  includesSkips?: boolean;
  canPlay: (hi: string) => boolean;
  onPlay: (hi: string) => void;
  primaryLabel: string;
  onPrimary: () => void;
  onFixMistakes: () => void;
  onReplay: () => void;
  /** Leave out to hide the Asha link. */
  onChat?: () => void;
  onClose: () => void;
  /** The one-time reminder offer after a first finished lesson. */
  reminderOffer?: ReactNode;
};

/**
 * The end of a lesson: Asha celebrates, three plain numbers, the phrases sorted into "got it" and
 * "practice again", then one clear way forward plus a quick round on only the missed phrases.
 */
export function LessonFinish({ title, kicker, scriptPreference, motionMode, motionKey, correct, total, minutes, gotIt, practiceAgain, includesSkips, canPlay, onPlay, primaryLabel, onPrimary, onFixMistakes, onReplay, onChat, onClose, reminderOffer }: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  const sharedStyles = useSharedStyles();
  const insets = useSafeAreaInsets();
  const phraseCount = gotIt.length + practiceAgain.length;
  const mistakes = practiceAgain.length;

  const chip = (phrase: FinishPhrase, tone: 'good' | 'again') => {
    const playable = canPlay(phrase.hi);
    return (
      <Pressable
        accessibilityHint={phrase.en}
        accessibilityLabel={`Hear ${phrase.latin}`}
        accessibilityRole="button"
        accessibilityState={{ disabled: !playable }}
        disabled={!playable}
        key={phrase.hi}
        onPress={() => onPlay(phrase.hi)}
        style={[styles.chip, tone === 'good' ? styles.chipGood : styles.chipAgain]}
        testID={`scene-completion-phrase-${tone}`}
      >
        <View style={styles.chipCopy}>
          {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={[styles.chipHindi, tone === 'good' ? styles.chipGoodText : styles.chipAgainText]}>{phrase.hi}</Text> : null}
          {scriptPreference !== 'devanagari' ? <Text style={[scriptPreference === 'latin' ? styles.chipLatinOnly : styles.chipLatin, tone === 'good' ? styles.chipGoodText : styles.chipAgainText]}>{phrase.latin}</Text> : null}
        </View>
        {playable ? <Volume2 color={tone === 'good' ? colors.forestText : colors.goldText} size={15} /> : null}
      </Pressable>
    );
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="never"
      contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.sm, paddingBottom: Math.max(spacing.xl, insets.bottom + (Platform.OS === 'android' ? spacing.xxl : spacing.md)) }]}
      key="scene-completion"
      style={styles.screen}
      testID="scene-completion-scroll"
    >
      <View style={styles.inner}>
        <Pressable accessibilityLabel="Close lesson" accessibilityRole="button" onPress={onClose} style={styles.closeButton} testID="scene-completion-close">
          <X color={colors.ink} size={18} strokeWidth={2.2} />
        </Pressable>

        <MotionReveal mode={motionMode} motionKey={motionKey} style={styles.hero} testID="scene-completion-motion">
          <View style={styles.glow}>
            <AshaPoseImage pose="celebrations" style={styles.pose} testID="scene-completion-pose" />
          </View>
          <Text style={sharedStyles.eyebrow}>{kicker}</Text>
          <View style={styles.heading}>
            <Text accessibilityLanguage={scriptPreference === 'latin' ? undefined : 'hi-IN'} style={[styles.headlineHindi, scriptPreference !== 'latin' && styles.headlineHindiScript]} testID="scene-completion-headline">{lessonHindiLabel('आपने कर दिखाया!', scriptPreference, 'Aapne kar dikhaya!')}</Text>
            <Text style={styles.gloss} testID="scene-completion-gloss">You did it!</Text>
          </View>
          <Text style={styles.done} testID="scene-completion-title">You finished “{title}.”</Text>
        </MotionReveal>

        <View style={styles.stats}>
          <View style={styles.stat}><Text style={styles.statValue}>{phraseCount}</Text><Text style={styles.statLabel}>{phraseCount === 1 ? 'phrase' : 'phrases'}</Text></View>
          <View style={styles.stat}><Text style={styles.statValue}>{correct} of {total}</Text><Text style={styles.statLabel}>right first try</Text></View>
          <View style={styles.stat}><Text style={styles.statValue}>{minutes} min</Text><Text style={styles.statLabel}>practiced</Text></View>
        </View>

        <View style={styles.phrases} testID="scene-completion-phrases">
          {gotIt.length ? (
            <View style={styles.group}>
              <Text accessibilityRole="header" style={styles.goodLabel}>Got it</Text>
              <View style={styles.chips}>{gotIt.map((phrase) => chip(phrase, 'good'))}</View>
            </View>
          ) : null}
          {practiceAgain.length ? (
            <View style={styles.group}>
              <Text accessibilityRole="header" style={styles.againLabel}>Practice again</Text>
              <View style={styles.chips}>{practiceAgain.map((phrase) => chip(phrase, 'again'))}</View>
            </View>
          ) : null}
        </View>

        {reminderOffer}

        <View style={styles.spacer} />

        <View style={styles.actions}>
          <Pressable accessibilityRole="button" onPress={onPrimary} style={sharedStyles.primaryButton} testID="scene-completion-primary">
            <Text style={sharedStyles.primaryButtonText}>{primaryLabel}</Text>
            <ChevronRight color={colors.white} size={18} />
          </Pressable>
          {mistakes ? (
            <Pressable accessibilityHint={includesSkips ? 'Practice missed or skipped phrases. Your score stays the same.' : 'A short round on only the phrases you missed. Your score stays the same.'} accessibilityRole="button" onPress={onFixMistakes} style={styles.secondary} testID="scene-completion-fix">
              <Text style={styles.secondaryText}>{includesSkips ? `Practice ${mistakes} ${mistakes === 1 ? 'phrase' : 'phrases'}` : `Fix my ${mistakes === 1 ? '1 mistake' : `${mistakes} mistakes`}`}</Text>
            </Pressable>
          ) : (
            <Pressable accessibilityRole="button" onPress={onReplay} style={styles.secondary} testID="scene-completion-secondary">
              <RotateCcw color={colors.ink} size={18} />
              <Text style={styles.secondaryText}>Practice again</Text>
            </Pressable>
          )}
          <View style={styles.links}>
            {onChat ? (
              <Pressable accessibilityRole="button" onPress={onChat} style={styles.link} testID="scene-completion-chat">
                <Text style={styles.linkText}>Chat with Asha about it</Text>
              </Pressable>
            ) : null}
            {mistakes ? (
              <Pressable accessibilityRole="button" onPress={onReplay} style={styles.link} testID="scene-completion-secondary">
                <Text style={styles.linkText}>Start over</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const POSE_SIZE = 132;

const useStyles = makeStyles((c) => ({
  screen: { flex: 1, backgroundColor: c.backgroundWarm },
  content: { flexGrow: 1, paddingHorizontal: spacing.gutter },
  inner: { flexGrow: 1, width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', gap: spacing.lg },
  closeButton: { width: layout.touchTarget, height: layout.touchTarget, borderRadius: radius.pill, backgroundColor: c.paperRaised, ...lift(c), alignItems: 'center', justifyContent: 'center' },
  hero: { alignItems: 'center', gap: spacing.sm },
  // A soft gold halo behind Asha's celebration pose.
  glow: { width: POSE_SIZE + spacing.xl, height: POSE_SIZE + spacing.xl, borderRadius: radius.pill, backgroundColor: c.goldSoft, alignItems: 'center', justifyContent: 'center' },
  pose: { width: POSE_SIZE, height: POSE_SIZE, borderRadius: radius.pill, borderWidth: 4, borderColor: c.paperRaised, backgroundColor: c.brandSoft },
  heading: { alignItems: 'center', gap: 2 },
  headlineHindi: { ...type.title, color: c.brandDark, textAlign: 'center' },
  headlineHindiScript: hindiType(28),
  gloss: { ...type.headline, color: c.ink, textAlign: 'center' },
  done: { ...type.body, color: c.muted, textAlign: 'center' },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  stat: { minWidth: 96, flexGrow: 1, flexBasis: 96, backgroundColor: c.paperRaised, borderRadius: radius.lg, borderCurve: 'continuous', paddingVertical: spacing.md, paddingHorizontal: spacing.sm, alignItems: 'center', gap: 2, ...lift(c) },
  statValue: { ...type.headline, color: c.ink, fontVariant: ['lining-nums', 'tabular-nums'] },
  statLabel: { ...type.caption, color: c.muted, textAlign: 'center' },
  phrases: { gap: spacing.md },
  group: { gap: spacing.sm },
  goodLabel: { ...type.eyebrow, color: c.forestText },
  againLabel: { ...type.eyebrow, color: c.goldText },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { maxWidth: '100%', minHeight: layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radius.lg, borderCurve: 'continuous', paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  chipCopy: { flexShrink: 1, minWidth: 0 },
  chipGood: { backgroundColor: c.forestSoft },
  chipAgain: { backgroundColor: c.goldSoft },
  chipHindi: hindiType(17),
  chipLatin: type.caption,
  chipLatinOnly: type.label,
  chipGoodText: { color: c.forestText },
  chipAgainText: { color: c.goldText },
  spacer: { flexGrow: 1 },
  actions: { gap: spacing.sm },
  secondary: { ...buttons.secondary, backgroundColor: c.paperRaised },
  secondaryText: buttons.secondaryText,
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: spacing.lg },
  link: buttons.quiet,
  linkText: buttons.quietText,
}));
