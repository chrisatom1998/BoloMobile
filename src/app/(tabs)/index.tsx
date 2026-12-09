import { Redirect, useRouter, type Href } from 'expo-router';
import { Image } from 'expo-image';
import { PressableFeedback } from 'heroui-native/pressable-feedback';
import { Check, ChevronDown, Flame, Mic, Play, Settings } from 'lucide-react-native';
import { useCallback, useMemo } from 'react';
import { FlatList, Platform, StatusBar, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { JournalDisplay } from '@/components/journal-chrome';
import { MotionReveal } from '@/components/motion';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { getScene } from '@/data/scenes';
import { ashaStatusCopy } from '@/lib/asha-status-copy';
import { lessonPlans } from '@/data/lesson-plans';
import { selectNextLesson } from '@/lib/lesson-path';
import { useCalendarDay } from '@/hooks/use-calendar-day';
import { useLargeTextLayout } from '@/hooks/use-large-text-layout';
import { useMotionPreference } from '@/hooks/use-motion-preference';
import { displayHindiTranscript, learnerPhraseLatin } from '@/lib/learner-phrase-display';
import { dueSavedPhrases } from '@/lib/learning';
import { DEFAULT_MOTION_PREFERENCE } from '@/lib/storage';
import { buildTodayPlan, completedLessonIds, isFirstRun, type TodayStep } from '@/lib/today-plan';
import { useAppState } from '@/state/app-state';
import { useAshaVoiceSession } from '@/state/asha-voice-session';
import { createButtonStyles, hindiType, layout, makeStyles, maxContentWidth, radius, spacing, type NamedStyles, type, useSharedStyles, useTheme } from '@/theme';
import { StatusBarScrim } from '@/components/status-bar-scrim';

const ashaPortrait = require('../../../assets/images/asha-portrait.png');
/** Left insets that stagger the lesson pills into a winding path. */
const pathOffsets = [0, 36, 72, 36] as const;
/** Due phrases previewed on the review step; the last one fades to hint at the rest. */
const reviewPreviewLimit = 3;
/** The lesson step's estimate in the steps list; the first-run row reads it as "about 4 min". */
const lessonMinutes = '4 min';
const lessonEstimate = `about ${lessonMinutes}`;
/** Native bottom tab bar height (iOS UITabBar / Liquid Glass & Android bottom bar) above the system safe-area inset. */
const nativeTabBarClearance = 64;

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export default function HomeScreen() {
  const router = useRouter();
  const state = useAppState();
  // Today reads the shared live voice session's status. For a minimized session it only calls
  // expand(), the same public call the floating bubble makes, so the minimized flag clears.
  // It never starts, stops or otherwise changes a session.
  const floatingAsha = useAshaVoiceSession();
  const { colors } = useTheme();
  const sharedStyles = useSharedStyles();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  // On web the tab bar is a fixed pill at the top of the page, so Today's date line and greeting start below it.
  const contentTopPadding = Platform.OS === 'android'
    ? Math.max(spacing.lg, (StatusBar.currentHeight ?? 0) + spacing.md)
    : Platform.OS === 'web'
      ? spacing.lg + layout.webTabBarInset
      : spacing.lg;
  // FlatList keeps `contentInsetAdjustmentBehavior="never"` so Today controls its top offset;
  // on iOS and Android we add bottom tab-bar + safe-area clearance so scrolled bottom controls stay reachable.
  const contentBottomPadding = Platform.OS === 'web'
    ? spacing.xxl
    : insets.bottom + nativeTabBarClearance + spacing.xxl;
  const largeTextLayout = useLargeTextLayout();
  const { goal, learnerProfile, motionPreference = DEFAULT_MOTION_PREFERENCE, phraseReviews, phrases, practice, practiceHistory, reviewStreakDays, sceneProgress: savedSceneProgress, streak, streakDays } = state;
  const { mode: motionMode } = useMotionPreference(motionPreference);
  const sceneProgress = useMemo(() => savedSceneProgress ?? {}, [savedSceneProgress]);
  const openLesson = useCallback((lessonId: string) => router.push({ pathname: '/scene/[id]', params: { id: lessonId } }), [router]);
  const openPlan = useCallback((planId: string) => router.push({ pathname: '/lesson-plans', params: { planId } }), [router]);
  // A minimized session expands the way the floating bubble does, which also brings the Asha screen back.
  const openAsha = useCallback(() => {
    if (floatingAsha.available && floatingAsha.minimized) {
      floatingAsha.expand();
      return;
    }
    router.push('/live' as Href);
  }, [floatingAsha, router]);
  // Whole minutes drive both the label and the ring so they never disagree.
  const minutesToday = Math.floor(practice.seconds / 60);
  // Past the goal the caption shows "15+" rather than a lopsided "911 of 15 min".
  const goalExceeded = minutesToday > goal;
  const minutesLine = goalExceeded ? `${goal}+ min today` : `${minutesToday} of ${goal} min today`;
  // Every due phrase counts here, not the 5-phrase review-session cap from duePhrases.
  // `calendarDay` re-runs these after midnight: this tab stays mounted, and
  // phrases can fall due overnight without their references changing.
  const calendarDay = useCalendarDay();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- calendarDay invalidates the clock-based due check.
  const duePhraseList = useMemo(() => dueSavedPhrases(phrases, phraseReviews ?? {}, Infinity), [phraseReviews, phrases, calendarDay]);
  const dueCount = duePhraseList.length;
  const showLatinPreview = learnerProfile?.scriptPreference === 'latin';
  const reviewPreview = useMemo(() => duePhraseList.slice(0, reviewPreviewLimit).map((phrase) => ({
    key: phrase.hi,
    text: showLatinPreview ? learnerPhraseLatin(phrase.hi, phrase.latin) : phrase.hi,
  })), [duePhraseList, showLatinPreview]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- calendarDay is the only input to today's date line.
  const dateLine = useMemo(() => new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }), [calendarDay]);
  const todayPlan = useMemo(
    () => buildTodayPlan({ dueCount, practice, practiceHistory, reviewStreakDays, sceneProgress }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- calendarDay rolls the plan over at midnight.
    [calendarDay, dueCount, practice, practiceHistory, reviewStreakDays, sceneProgress],
  );
  // Nothing practised yet: no streak pill or goal ring, one first step, and a welcome under the portrait.
  const firstRun = useMemo(
    () => isFirstRun({ practice, practiceHistory, reviewStreakDays, sceneProgress, streak, streakDays }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- calendarDay re-checks whether today's minutes are today's.
    [calendarDay, practice, practiceHistory, reviewStreakDays, sceneProgress, streak, streakDays],
  );
  const lessonSelection = useMemo(() => {
    const { lessonId, mode, plan } = selectNextLesson(sceneProgress, learnerProfile);
    const scene = getScene(lessonId);

    return {
      action: mode === 'continue' ? 'Continue' : mode === 'next' ? 'Start lesson' : 'Review lesson',
      hint: mode === 'continue' ? 'Continues the lesson' : mode === 'next' ? 'Starts the lesson' : 'Opens the lesson again',
      kicker: mode === 'continue' ? 'CONTINUE LESSON' : mode === 'next' ? 'NEXT LESSON' : 'REVIEW LESSON',
      lessonId,
      plan,
      scene,
      title: scene?.title ?? plan.title,
    };
  }, [learnerProfile, sceneProgress]);
  const currentPlan = lessonSelection.plan;
  const heroScene = lessonSelection.scene;

  const currentStep = todayPlan.nextStep;
  // A review step with nothing due is not shown, so a new learner never sees a struck-out "Skipped" row.
  const visibleSteps = useMemo(() => todayPlan.steps.filter((step) => !step.skipped), [todayPlan.steps]);
  const stepKicker = useCallback((key: TodayStep['key'], label: string) => {
    const position = visibleSteps.findIndex((step) => step.key === key) + 1;
    return position > 0 ? `STEP ${position} OF ${visibleSteps.length} · ${label}` : label;
  }, [visibleSteps]);
  const hero = useMemo(() => {
    const lessonStep = {
      action: lessonSelection.action,
      chips: (heroScene?.words ?? []).map((word) => ({
        key: word,
        latin: showLatinPreview,
        text: showLatinPreview ? displayHindiTranscript(word) : word,
      })),
      hint: lessonSelection.hint,
      kicker: stepKicker('lesson', lessonSelection.kicker),
      onPress: () => openLesson(lessonSelection.lessonId),
      subtitle: heroScene?.subtitle ? `New phrase: “${heroScene.subtitle.replace(/[.!?]$/u, '')}”` : undefined,
      title: lessonSelection.title,
    };
    // First run: one first step, the lesson.
    if (firstRun) {
      return {
        ...lessonStep,
        kicker: 'YOUR FIRST STEP',
      };
    }
    switch (currentStep) {
      case 'review':
        return {
          action: 'Start review',
          chips: reviewPreview.map((item) => ({ ...item, latin: showLatinPreview })),
          hint: 'Starts the review',
          kicker: stepKicker('review', 'REVIEW'),
          onPress: () => router.push('/review' as Href),
          subtitle: `${plural(dueCount, 'phrase')} due. A quick recall keeps them fresh.`,
          title: 'Review your phrases',
        };
      case 'lesson':
        return lessonStep;
      case 'asha':
        // "Practice", not "Talk": the hero's filled Talk with Asha button already owns that verb, and this step is practising the lesson lines.
        return {
          action: 'Practice with Asha',
          chips: [],
          hint: 'Opens the Asha screen',
          kicker: stepKicker('asha', 'SPEAK'),
          onPress: openAsha,
          subtitle: 'Try today’s lesson lines out loud in a short chat with Asha.',
          title: 'Say it out loud',
        };
      default:
        return {
          ...lessonStep,
          action: 'Keep going',
          chips: [],
          hint: 'Starts the next lesson',
          kicker: 'DONE FOR TODAY',
          subtitle: `Today’s practice is complete. ${streak > 0 ? `${plural(streak, 'day')} in a row. ` : ''}More is optional.`,
          title: 'Shabaash!',
        };
    }
  }, [dueCount, firstRun, heroScene, lessonSelection, openAsha, openLesson, reviewPreview, router, showLatinPreview, stepKicker, streak, currentStep]);
  // On first run the caption reads the lesson estimate instead of "0 of 10 min today".
  const rowMinutes = firstRun ? lessonEstimate : minutesLine;

  const planDetails = useMemo(() => {
    const completedIds = completedLessonIds(currentPlan.lessonIds, sceneProgress);
    const completed = completedIds.length;
    const selectedLessonIndex = currentPlan.lessonIds.indexOf(lessonSelection.lessonId);
    const selectedProgress = sceneProgress[lessonSelection.lessonId];
    const selectedLessonIsInProgress = selectedLessonIndex >= 0
      && (selectedProgress?.completions ?? 0) === 0
      && (selectedProgress?.lastBeatIndex ?? 0) > 0;
    const planMeta = selectedLessonIsInProgress
      ? `Lesson ${selectedLessonIndex + 1} in progress`
      : `${completed} of ${currentPlan.lessonIds.length} lessons`;
    return { completed, completedIds, planMeta, selectedLessonIsInProgress };
  }, [currentPlan, lessonSelection.lessonId, sceneProgress]);

  if (learnerProfile?.completed === false) return <Redirect href={'/onboarding' as Href} />;

  const planNumber = String(currentPlan.order).padStart(2, '0');
  const planPercent = Math.round(planDetails.completed / currentPlan.lessonIds.length * 100);
  const live = floatingAsha.status !== 'disconnected';
  const ashaCopy = ashaStatusCopy(floatingAsha.status);
  const ashaTitle = live ? ashaCopy.title : 'Talk with Asha';
  const ashaCaption = live ? ashaCopy.kicker : firstRun ? 'Welcome to Bolo. Say hello any time.' : 'Ready when you are';

  // The current step, opened up in place on the path: the one filled card on the screen.
  const currentCard = (
    <MotionReveal key="current" mode={motionMode} motionKey={currentStep ?? 'done'} style={styles.currentCard} testID="today-next-card">
      <View style={styles.currentCopy} testID="today-next-practice">
        <Text numberOfLines={2} style={styles.currentKicker}>{hero.kicker}</Text>
        <JournalDisplay style={styles.currentTitle}>{hero.title}</JournalDisplay>
        {hero.subtitle ? <Text style={styles.currentSubtitle}>{hero.subtitle}</Text> : null}
      </View>
      {hero.chips.length > 0 ? (
        <View style={styles.heroWords} testID={currentStep === 'review' ? 'today-review-preview' : 'today-lesson-words'}>
          {hero.chips.map((chip, index) => (
            <View key={chip.key} style={[styles.heroWord, currentStep === 'review' && index === reviewPreviewLimit - 1 && styles.heroWordFaded]}>
              <Text accessibilityLanguage={chip.latin ? undefined : 'hi-IN'} ellipsizeMode="tail" numberOfLines={1} style={chip.latin ? styles.heroWordLatin : styles.heroWordText}>{chip.text}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <PressableFeedback
        accessibilityHint={hero.hint}
        accessibilityLabel={`${hero.action}, ${hero.title}, ${rowMinutes}`}
        accessibilityRole="button"
        onPress={hero.onPress}
        style={styles.currentButton}
        testID="today-next-step"
      >
        <Play color={colors.ink} fill={colors.ink} size={layout.playIconSize} strokeWidth={2} />
        <Text style={styles.currentButtonText}>{hero.action}</Text>
      </PressableFeedback>
    </MotionReveal>
  );

  const header = (
    <View style={styles.headerContent}>
      <View style={styles.topbar} testID="today-topbar">
        <Pressable accessibilityHint="Opens the list of lesson plans" accessibilityLabel={`Plan ${currentPlan.order} of ${lessonPlans.length}, ${currentPlan.title}`} accessibilityRole="button" onPress={() => router.push('/lesson-plans' as Href)} style={styles.chip} testID="today-plan-catalog">
          <Text maxFontSizeMultiplier={layout.headerFontScaleCap} style={styles.chipText}>Plan {planNumber}</Text>
          <ChevronDown color={colors.muted} size={16} strokeWidth={2.4} />
        </Pressable>
        <View style={styles.topbarActions} testID="today-topbar-actions">
          {/* No "0 days" before the first practice; a streak that later drops to 0 still shows. */}
          {firstRun ? null : (
            <Pressable accessibilityLabel={`${streak} day practice streak`} accessibilityRole="button" hitSlop={4} onPress={() => router.push('/progress' as Href)} style={styles.chip} testID="today-streak">
              <Flame color={colors.goldIcon} fill={colors.gold} size={layout.streakIconSize} strokeWidth={2.2} />
              <Text maxFontSizeMultiplier={layout.headerFontScaleCap} style={styles.chipText}>{streak}</Text>
            </Pressable>
          )}
          <Pressable accessibilityLabel="Settings" accessibilityRole="button" onPress={() => router.push('/settings')} style={styles.settingsButton} testID="today-settings">
            <Settings color={colors.ink} size={20} strokeWidth={2} />
          </Pressable>
        </View>
      </View>

      <Pressable
        accessibilityLabel={`${currentPlan.title}, plan ${currentPlan.order} of ${lessonPlans.length}, ${planDetails.selectedLessonIsInProgress ? `${planDetails.planMeta.toLowerCase()}, ` : ''}${planDetails.completed} of ${currentPlan.lessonIds.length} lessons complete`}
        accessibilityRole="button"
        onPress={() => openPlan(currentPlan.id)}
        style={styles.unitHeader}
        testID="today-current-plan"
      >
        <Text style={styles.unitKicker}>{dateLine}</Text>
        <JournalDisplay maxFontSizeMultiplier={layout.headerFontScaleCap} style={styles.unitTitle}>{currentPlan.title}</JournalDisplay>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.unitTrack} testID="today-plan-segments">
          <View style={[styles.unitFill, { width: `${planPercent}%` }]} />
        </View>
        <Text style={styles.unitMeta} testID="today-goal-value">{planDetails.planMeta}{firstRun ? '' : ` · ${minutesLine}`}</Text>
      </Pressable>

      {/* Asha stays one tap away at the top of the path, as a compact row instead of a full-height portrait. */}
      <Pressable accessibilityHint="Opens the Asha screen" accessibilityLabel="Talk with Asha" accessibilityRole="button" onPress={openAsha} style={styles.ashaRow} testID="today-talk-with-asha">
        <View style={[styles.ashaPortraitRing, live && styles.ashaPortraitRingLive]}>
          <Image
            accessible={Platform.OS === 'web' ? undefined : false}
            aria-hidden={Platform.OS === 'web' ? true : undefined}
            cachePolicy="memory-disk"
            contentFit="cover"
            importantForAccessibility="no"
            source={ashaPortrait}
            style={styles.ashaPortrait}
            testID="today-asha-portrait"
            transition={0}
          />
        </View>
        <View style={styles.ashaCopy}>
          <Text style={styles.ashaTitle}>{ashaTitle}</Text>
          <Text style={styles.ashaCaption} testID={live ? 'today-asha-status' : undefined}>{ashaCaption}</Text>
        </View>
        <View style={styles.ashaMic}>
          <Mic color={colors.white} size={20} strokeWidth={2.2} />
        </View>
      </Pressable>

      <View accessibilityLabel={`${currentPlan.title} lessons`} accessibilityRole="list" style={styles.path} testID="today-path">
        {currentPlan.lessonIds.map((lessonId, index) => {
          if (lessonId === lessonSelection.lessonId) return currentCard;
          const done = planDetails.completedIds.includes(lessonId);
          const title = getScene(lessonId)?.title ?? `Lesson ${index + 1}`;
          return (
            <Pressable
              key={lessonId}
              accessibilityHint={done ? 'Opens the lesson again' : 'Opens the lesson'}
              accessibilityLabel={`Lesson ${index + 1}, ${title}, ${done ? 'done' : 'later'}`}
              accessibilityRole="button"
              onPress={() => openLesson(lessonId)}
              style={[styles.node, !done && styles.nodeLater, !largeTextLayout && { marginLeft: pathOffsets[index % pathOffsets.length] }]}
              testID={`today-path-lesson-${index}`}
            >
              <View style={[styles.nodeDot, done && styles.nodeDotDone]}>
                {done
                  ? <Check color={colors.ink} size={14} strokeWidth={3.2} />
                  : <Text style={styles.nodeNumber}>{index + 1}</Text>}
              </View>
              <Text numberOfLines={2} style={[styles.nodeTitle, !done && styles.nodeTitleLater]}>{title}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Always visible, so every lesson is one tap away. */}
      <PressableFeedback accessibilityHint="Opens the list of lesson plans and their lessons" accessibilityLabel="See all lessons" accessibilityRole="button" onPress={() => router.push('/lesson-plans' as Href)} style={styles.allLessons} testID="today-all-lessons">
        <Text style={styles.allLessonsText}>See all lessons</Text>
      </PressableFeedback>
    </View>
  );

  return (
    <>
      <FlatList
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={[styles.list, { paddingTop: contentTopPadding, paddingBottom: contentBottomPadding }]}
        data={[]}
        renderItem={() => null}
        ListHeaderComponent={header}
        style={sharedStyles.screen}
        testID="today-guided-plan-list"
      />
      <StatusBarScrim />
    </>
  );
}

const useStyles = makeStyles((c) => {
  const button = createButtonStyles(c);
  // Flat white surfaces lifted by one soft shadow, in place of outlined cards.
  const lift = { boxShadow: `0 2px 10px ${c.shadow}` } as const;
  return {
  list: { width: '100%', alignItems: 'stretch', paddingHorizontal: spacing.gutter, paddingTop: spacing.lg, paddingBottom: spacing.xxl },
  headerContent: { width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', minWidth: 0, alignItems: 'stretch', gap: spacing.lg, marginBottom: spacing.lg },
  // Wraps, so chips that no longer fit on one row at large text drop below instead of overlapping.
  topbar: { width: '100%', minHeight: layout.touchTarget, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  topbarActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  chip: { minHeight: layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderRadius: radius.pill, borderCurve: 'continuous', backgroundColor: c.paperRaised, paddingHorizontal: spacing.md, ...lift },
  chipText: { ...type.label, color: c.ink, fontVariant: ['lining-nums', 'tabular-nums'] },
  settingsButton: { width: layout.touchTarget, height: layout.touchTarget, minWidth: layout.touchTarget, minHeight: layout.touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, borderCurve: 'continuous', backgroundColor: c.paperRaised, ...lift },
  unitHeader: { width: '100%', gap: spacing.sm },
  unitKicker: { ...type.eyebrow, color: c.muted },
  unitTitle: { ...type.display },
  unitTrack: { height: 6, borderRadius: radius.pill, backgroundColor: c.track, overflow: 'hidden' },
  unitFill: { height: '100%', borderRadius: radius.pill, backgroundColor: c.brand },
  unitMeta: { ...type.caption, color: c.muted, fontVariant: ['lining-nums', 'tabular-nums'] },
  ashaRow: { width: '100%', minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radius.pill, borderCurve: 'continuous', backgroundColor: c.paperRaised, paddingVertical: spacing.sm, paddingLeft: spacing.sm, paddingRight: spacing.md, ...lift },
  ashaPortraitRing: { borderRadius: radius.pill, borderColor: c.gold, borderWidth: 2, padding: 2 },
  ashaPortraitRingLive: { borderColor: c.brand },
  ashaPortrait: { width: layout.ashaInvitePortraitSize, height: layout.ashaInvitePortraitSize, borderRadius: radius.pill, backgroundColor: c.brandSoft },
  ashaCopy: { minWidth: 0, flex: 1 },
  ashaTitle: { ...type.label, color: c.ink },
  ashaCaption: { ...type.caption, color: c.muted },
  ashaMic: { width: layout.touchTarget, height: layout.touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: c.brand },
  path: { width: '100%', gap: spacing.md },
  node: { alignSelf: 'flex-start', maxWidth: '82%', minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radius.lg, borderCurve: 'continuous', backgroundColor: c.paperRaised, paddingVertical: spacing.sm, paddingLeft: spacing.md, paddingRight: spacing.lg, ...lift },
  // Later lessons sit back: no lift, on the page colour.
  nodeLater: { backgroundColor: c.paper, boxShadow: undefined },
  nodeDot: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: c.track },
  nodeDotDone: { backgroundColor: c.gold },
  nodeNumber: { ...type.caption, fontWeight: '600', color: c.muted, fontVariant: ['lining-nums', 'tabular-nums'] },
  nodeTitle: { ...type.label, minWidth: 0, flexShrink: 1, color: c.ink },
  nodeTitleLater: { color: c.muted },
  currentCard: { width: '100%', gap: spacing.lg, borderRadius: radius.xl, borderCurve: 'continuous', backgroundColor: c.brand, padding: spacing.gutter, boxShadow: `0 10px 24px ${c.brandShadow}` },
  currentCopy: { gap: spacing.xs },
  currentKicker: { ...type.eyebrow, color: c.onBrandText },
  currentTitle: { ...type.title, color: c.white },
  currentSubtitle: { ...type.body, color: c.onBrandText },
  heroWords: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  heroWord: { maxWidth: '100%', borderRadius: radius.pill, backgroundColor: c.onBrandChip, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  heroWordFaded: { opacity: 0.5 },
  heroWordText: { ...hindiType(17), color: c.white },
  heroWordLatin: { ...type.body, color: c.white },
  // White on rust, the way the reference keeps its Start button: the screen's single filled action.
  currentButton: { ...button.primaryOnBrand, backgroundColor: c.white },
  currentButtonText: button.primaryOnBrandText,
  allLessons: { ...button.quiet, alignSelf: 'center' },
  allLessonsText: button.quietText,
  } satisfies NamedStyles;
});
