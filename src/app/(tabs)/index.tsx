import { Redirect, useRouter, type Href } from 'expo-router';
import { Image } from 'expo-image';
import { PressableFeedback } from 'heroui-native/pressable-feedback';
import { BookOpen, Check, ChevronDown, Flame, Mic, Play, Settings } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Platform, StatusBar, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { JournalDisplay } from '@/components/journal-chrome';
import { MotionReveal } from '@/components/motion';
import { PlanPickerSheet } from '@/components/plan-picker-sheet';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { getScene } from '@/data/scenes';
import { lessonPlans, type LessonPlan } from '@/data/lesson-plans';
import { lessonPose, type AshaPose } from '@/lib/lesson-pose';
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
import { brandLift, createButtonStyles, hindiType, layout, lift, makeStyles, maxContentWidth, radius, spacing, type NamedStyles, type, useSharedStyles, useTheme } from '@/theme';
import { StatusBarScrim } from '@/components/status-bar-scrim';

/** Topic-matched illustrations supplied by Chris. */
const ashaPoses: Record<AshaPose, number> = {
  greetings: require('../../../assets/images/asha-pose-01-greetings.jpg'),
  introductions: require('../../../assets/images/asha-pose-02-introductions.jpg'),
  food: require('../../../assets/images/asha-pose-03-food-and-drink.jpg'),
  market: require('../../../assets/images/asha-pose-04-market-bargaining.jpg'),
  directions: require('../../../assets/images/asha-pose-05-directions.jpg'),
  travel: require('../../../assets/images/asha-pose-06-travel.jpg'),
  family: require('../../../assets/images/asha-pose-07-family.jpg'),
  everyday: require('../../../assets/images/asha-pose-08-everyday-conversation.jpg'),
  celebrations: require('../../../assets/images/asha-pose-09-celebrations.jpg'),
  goodbyes: require('../../../assets/images/asha-pose-10-goodbyes-and-thanks.jpg'),
};
/** The floating button keeps the face from the portrait on the Asha screen it opens. */
const ashaFace = require('../../../assets/images/asha-face.jpg');
/** Asha's floating button in Today's bottom corner. */
const ashaBubbleSize = 68;
/** Left insets that stagger the lesson pills into a winding path. */
const pathOffsets = [64, 32, 0, 32] as const;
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
  // Native tabs on iOS can report the whole bar in the bottom inset.
  // Only add our fallback when the inset covers the device safe area alone.
  const bottomInset = Platform.OS === 'ios' && insets.bottom >= nativeTabBarClearance
    ? insets.bottom
    : insets.bottom + nativeTabBarClearance;
  const contentBottomPadding = Platform.OS === 'web' ? spacing.xxl : bottomInset + spacing.xxl;
  const largeTextLayout = useLargeTextLayout();
  const { width: screenWidth } = useWindowDimensions();
  const { goal, learnerProfile, motionPreference = DEFAULT_MOTION_PREFERENCE, phraseReviews, phrases, practice, practiceHistory, reviewStreakDays, sceneProgress: savedSceneProgress, streak, streakDays, updateLearnerProfile } = state;
  const { mode: motionMode } = useMotionPreference(motionPreference);
  const sceneProgress = useMemo(() => savedSceneProgress ?? {}, [savedSceneProgress]);
  // The current step's pill opens its details and start button in place.
  const [stepOpen, setStepOpen] = useState(false);
  const [plansOpen, setPlansOpen] = useState(false);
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
  // Picking a plan in the sheet puts it at the front of the path, so Today stays put and redraws.
  // A finished plan has nothing left to put on Today, so it opens its lesson list to review instead.
  const pickPlan = useCallback((plan: LessonPlan) => {
    setPlansOpen(false);
    if (plan.id === currentPlan.id) return;
    if (plan.lessonIds.every((lessonId) => (sceneProgress[lessonId]?.completions ?? 0) > 0)) {
      openPlan(plan.id);
      return;
    }
    setStepOpen(false);
    updateLearnerProfile({ focusPlanId: plan.id });
  }, [currentPlan.id, openPlan, sceneProgress, updateLearnerProfile]);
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

  const planPercent = Math.round(planDetails.completed / currentPlan.lessonIds.length * 100);
  const lessonCount = currentPlan.lessonIds.length;
  // A single lesson sits at the left edge; longer plans wind left and right.
  const pillOffset = (index: number) => (largeTextLayout || lessonCount === 1 ? 0 : pathOffsets[index % pathOffsets.length]!);
  // The review button sits in the free space beside the left-most pill near the top of the path.
  const reviewRow = lessonCount > 2 ? 2 : lessonCount - 1;
  // A minimized live session already shows its own floating Asha bubble, so Today's steps aside.
  const showAshaBubble = !(floatingAsha.available && floatingAsha.minimized);

  // The expanded step spans the entire centered column. Only let the list
  // scroll beside Asha when the portrait fits outside that column.
  const reserveBubbleSpace = showAshaBubble && (screenWidth - maxContentWidth) / 2 < spacing.gutter + ashaBubbleSize + spacing.sm;
  const bubbleClearance = contentBottomPadding - spacing.md + ashaBubbleSize + spacing.sm;

  const ashaAvatar = (lessonId: string, current = false) => (
    <View style={[styles.avatarRing, current && styles.avatarRingCurrent]}>
      <Image
        accessible={Platform.OS === 'web' ? undefined : false}
        aria-hidden={Platform.OS === 'web' ? true : undefined}
        cachePolicy="memory-disk"
        contentFit="cover"
        importantForAccessibility="no"
        source={ashaPoses[lessonPose(lessonId)]}
        style={styles.avatar}
        transition={0}
      />
    </View>
  );

  // While review is the current step its own pill carries it, so the side button waits.
  const reviewButton = dueCount > 0 && currentStep !== 'review' ? (
    <Pressable
      accessibilityHint="Starts the review"
      accessibilityLabel={`Review ${plural(dueCount, 'phrase')}`}
      accessibilityRole="button"
      onPress={() => router.push('/review' as Href)}
      style={[styles.sideButton, largeTextLayout && styles.sideButtonLarge]}
      testID="today-review"
    >
      <BookOpen color={colors.brand} size={26} strokeWidth={2} />
      {largeTextLayout ? <Text style={styles.pillTitle}>Review {plural(dueCount, 'phrase')}</Text> : (
        <View style={styles.sideBadge}>
          <Text maxFontSizeMultiplier={layout.headerFontScaleCap} style={styles.sideBadgeText}>{dueCount > 9 ? '9+' : dueCount}</Text>
        </View>
      )}
    </Pressable>
  ) : null;

  // The current step's details, opened under its pill: what it teaches and the button that starts it.
  const stepCard = (
    <MotionReveal mode={motionMode} motionKey={currentStep ?? 'done'} style={styles.stepCard} testID="today-next-card">
      <View style={styles.stepCopy} testID="today-next-practice">
        <Text numberOfLines={2} style={styles.stepKicker}>{hero.kicker}</Text>
        {hero.subtitle ? <Text style={styles.stepSubtitle}>{hero.subtitle}</Text> : null}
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
        style={styles.stepButton}
        testID="today-next-step"
      >
        <Play color={colors.ink} fill={colors.ink} size={layout.playIconSize} strokeWidth={2} />
        <Text style={styles.stepButtonText}>{hero.action}</Text>
      </PressableFeedback>
    </MotionReveal>
  );

  const header = (
    <View style={styles.headerContent}>
      <View style={styles.topbar} testID="today-topbar">
        <Pressable accessibilityHint="Shows the lesson plans to switch between" accessibilityLabel={`Plan ${currentPlan.order} of ${lessonPlans.length}, ${currentPlan.title}`} accessibilityRole="button" accessibilityState={{ expanded: plansOpen }} onPress={() => setPlansOpen(true)} style={styles.chip} testID="today-plan-catalog">
          <Text maxFontSizeMultiplier={layout.headerFontScaleCap} style={styles.chipText}>Plans</Text>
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

      {/* The plan's progress as one thin bar under the top bar. */}
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.unitTrack} testID="today-plan-segments">
        <View style={[styles.unitFill, { width: `${planPercent}%` }]} />
      </View>

      <Pressable
        accessibilityLabel={`${currentPlan.title}, plan ${currentPlan.order} of ${lessonPlans.length}, ${planDetails.selectedLessonIsInProgress ? `${planDetails.planMeta.toLowerCase()}, ` : ''}${planDetails.completed} of ${currentPlan.lessonIds.length} lessons complete`}
        accessibilityRole="button"
        onPress={() => openPlan(currentPlan.id)}
        style={styles.unitHeader}
        testID="today-current-plan"
      >
        <Text style={styles.unitKicker}>Plan {currentPlan.order}</Text>
        <JournalDisplay maxFontSizeMultiplier={layout.headerFontScaleCap} style={styles.unitTitle}>{currentPlan.title}</JournalDisplay>
        <Text style={styles.unitMeta} testID="today-goal-value">{planDetails.planMeta}{firstRun ? '' : ` · ${minutesLine}`}</Text>
      </Pressable>

      <View accessibilityLabel={`${currentPlan.title} lessons`} accessibilityRole="list" style={styles.path} testID="today-path">
        {largeTextLayout ? reviewButton : null}
        {currentPlan.lessonIds.map((lessonId, index) => {
          const current = lessonId === lessonSelection.lessonId;
          const done = !current && planDetails.completedIds.includes(lessonId);
          const title = current ? hero.title : getScene(lessonId)?.title ?? `Lesson ${index + 1}`;
          return (
            <View key={lessonId} style={styles.pathStep}>
              <View style={styles.pathRow} testID={`today-path-row-${index}`}>
                <Pressable
                  accessibilityHint={current ? (stepOpen ? 'Hides the details' : 'Shows the details and the start button') : done ? 'Opens the lesson again' : 'Opens the lesson'}
                  accessibilityLabel={current ? `${hero.title}, up next` : `Lesson ${index + 1}, ${title}, ${done ? 'done' : 'later'}`}
                  accessibilityRole="button"
                  accessibilityState={current ? { expanded: stepOpen } : undefined}
                  onPress={current ? () => setStepOpen((open) => !open) : () => openLesson(lessonId)}
                  style={[styles.pill, current && styles.pillCurrent, largeTextLayout && styles.pillLarge, { marginLeft: pillOffset(index) }]}
                  testID={current ? 'today-next-row' : `today-path-lesson-${index}`}
                >
                  {ashaAvatar(lessonId, current)}
                  <Text numberOfLines={largeTextLayout ? undefined : 2} style={[styles.pillTitle, current ? styles.pillTitleCurrent : !done && styles.pillTitleLater]}>{title}</Text>
                  {current ? (
                    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.playMarker} testID="today-path-play">
                      <Play color={colors.white} fill={colors.white} size={14} strokeWidth={2} />
                    </View>
                  ) : !done ? (
                    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.numberMarker} testID={`today-path-number-${index}`}>
                      <Text style={styles.numberText} maxFontSizeMultiplier={layout.headerFontScaleCap}>{index + 1}</Text>
                    </View>
                  ) : null}
                  {done ? (
                    <View style={styles.doneBadge} testID={`today-path-done-${index}`}>
                      <Check color={colors.ink} size={12} strokeWidth={3.4} />
                    </View>
                  ) : null}
                </Pressable>
                {!largeTextLayout && index === reviewRow ? reviewButton : null}
              </View>
              {current && stepOpen ? stepCard : null}
              {index < lessonCount - 1 ? (() => {
                const from = pillOffset(index);
                const to = pillOffset(index + 1);
                const distance = Math.abs(to - from);
                const width = distance + 4;
                const start = from <= to ? 2 : width - 2;
                const end = from <= to ? width - 2 : 2;
                return (
                  <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden={Platform.OS === 'web' ? true : undefined} style={[styles.connector, { marginLeft: Math.min(from, to) + spacing.md + layout.ashaInvitePortraitSize / 2 - 2 }]} testID={`today-path-connector-${index}`}>
                    <Svg width={width} height={spacing.lg} viewBox={`0 0 ${width} ${spacing.lg}`}>
                      <Path d={`M ${start} 0 C ${start} ${spacing.lg / 2}, ${end} ${spacing.lg / 2}, ${end} ${spacing.lg}`} fill="none" stroke={done ? colors.goldIcon : colors.lineStrong} strokeWidth={2} strokeLinecap="round" />
                    </Svg>
                  </View>
                );
              })() : null}
            </View>
          );
        })}
      </View>

      {/* Always visible, so every lesson is one tap away. */}
      <PressableFeedback accessibilityHint="Opens the list of lesson plans and their lessons" accessibilityLabel="See all lessons" accessibilityRole="button" onPress={() => router.push('/lesson-plans' as Href)} style={styles.allLessons} testID="today-all-lessons">
        <Text style={styles.allLessonsText}>See all lessons</Text>
      </PressableFeedback>
    </View>
  );

  // The list has to be the screen's first child: the native tab bar insets the first scroll view
  // it finds there for the status bar, and a wrapping View hides the list from it, which left
  // the top bar under the clock on iPhone.
  return (
    <>
      <FlatList
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={[styles.list, { paddingTop: contentTopPadding, paddingBottom: reserveBubbleSpace ? spacing.lg : contentBottomPadding + ashaBubbleSize }]}
        data={[]}
        renderItem={() => null}
        ListHeaderComponent={header}
        style={[sharedStyles.screen, reserveBubbleSpace && { marginBottom: bubbleClearance }]}
        testID="today-guided-plan-list"
      />
      {/* Asha floats in the bottom corner, one tap from a conversation. */}
      {showAshaBubble ? (
        <Pressable
          accessibilityHint="Opens the Asha screen"
          accessibilityLabel="Talk with Asha"
          accessibilityRole="button"
          onPress={openAsha}
          style={[styles.ashaBubble, { bottom: contentBottomPadding - spacing.md }]}
          testID="today-talk-with-asha"
        >
          <Image
            accessible={Platform.OS === 'web' ? undefined : false}
            aria-hidden={Platform.OS === 'web' ? true : undefined}
            cachePolicy="memory-disk"
            contentFit="cover"
            importantForAccessibility="no"
            source={ashaFace}
            style={styles.ashaBubbleImage}
            testID="today-asha-portrait"
            transition={0}
          />
          <View style={styles.ashaBubbleMic}>
            <Mic color={colors.white} size={14} strokeWidth={2.4} />
          </View>
        </Pressable>
      ) : null}
      <StatusBarScrim />
      <PlanPickerSheet
        currentPlanId={currentPlan.id}
        motionMode={motionMode}
        onClose={() => setPlansOpen(false)}
        onPick={pickPlan}
        onSeeAll={() => { setPlansOpen(false); router.push('/lesson-plans' as Href); }}
        sceneProgress={sceneProgress}
        visible={plansOpen}
      />
    </>
  );
}

const useStyles = makeStyles((c) => {
  const button = createButtonStyles(c);
  const raised = lift(c);
  return {
  list: { width: '100%', alignItems: 'stretch', paddingHorizontal: spacing.gutter, paddingTop: spacing.lg, paddingBottom: spacing.xxl },
  headerContent: { width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', minWidth: 0, alignItems: 'stretch', gap: spacing.lg, marginBottom: spacing.lg },
  // Wraps, so chips that no longer fit on one row at large text drop below instead of overlapping.
  topbar: { width: '100%', minHeight: layout.touchTarget, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  topbarActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  chip: { minHeight: layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderRadius: radius.pill, borderCurve: 'continuous', backgroundColor: c.paperRaised, paddingHorizontal: spacing.md, ...raised },
  chipText: { ...type.label, color: c.ink, fontVariant: ['lining-nums', 'tabular-nums'] },
  settingsButton: { width: layout.touchTarget, height: layout.touchTarget, minWidth: layout.touchTarget, minHeight: layout.touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, borderCurve: 'continuous', backgroundColor: c.paperRaised, ...raised },
  unitTrack: { height: 4, borderRadius: radius.pill, backgroundColor: c.track, overflow: 'hidden' },
  unitFill: { height: '100%', borderRadius: radius.pill, backgroundColor: c.brand },
  unitHeader: { width: '100%', minHeight: layout.touchTarget, gap: spacing.xs },
  unitKicker: { ...type.eyebrow, color: c.muted, fontVariant: ['lining-nums', 'tabular-nums'] },
  unitTitle: { ...type.display },
  unitMeta: { ...type.caption, color: c.muted, fontVariant: ['lining-nums', 'tabular-nums'] },
  path: { width: '100%', paddingTop: spacing.sm },
  pathStep: { width: '100%' },
  connector: { height: spacing.lg, alignSelf: 'flex-start' },
  pathRow: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  // One width for every pill, so the stagger alone draws the winding path.
  pill: { width: '62%', minHeight: layout.pathPillMinHeight, flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radius.xxl, borderCurve: 'continuous', backgroundColor: c.paperRaised, paddingVertical: spacing.md, paddingLeft: spacing.md, paddingRight: spacing.lg, ...raised },
  pillCurrent: { backgroundColor: c.brand, ...brandLift(c) },
  // Accessibility text sizes: full width, no stagger.
  pillLarge: { width: '100%' },
  pillTitle: { ...type.label, minWidth: 0, flex: 1, color: c.ink },
  pillTitleLater: { color: c.muted },
  pillTitleCurrent: { ...type.bodyLarge, fontWeight: '700', color: c.white },
  playMarker: { position: 'absolute', top: -spacing.xs, right: -spacing.xs, width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: c.brand, borderColor: c.background, borderWidth: 2 },
  numberMarker: { position: 'absolute', top: -spacing.xs, right: -spacing.xs, width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: c.track, borderColor: c.background, borderWidth: 2 },
  numberText: { ...type.caption, color: c.muted, fontWeight: '600' },
  avatarRing: { borderRadius: radius.pill, backgroundColor: c.brandSoft },
  // The current step's portrait sits in a gold ring, the way the Asha screen frames her.
  avatarRingCurrent: { borderColor: c.gold, borderWidth: 3 },
  avatar: { width: layout.ashaInvitePortraitSize, height: layout.ashaInvitePortraitSize, borderRadius: radius.pill },
  doneBadge: { position: 'absolute', top: -spacing.xs, right: -spacing.xs, width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: c.gold, borderColor: c.background, borderWidth: 2 },
  sideButton: { width: layout.pathPillMinHeight, height: layout.pathPillMinHeight, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: c.paperRaised, ...raised },
  sideButtonLarge: { width: '100%', marginBottom: spacing.lg, height: undefined, minHeight: layout.pathPillMinHeight, flexDirection: 'row', justifyContent: 'flex-start', gap: spacing.md, borderRadius: radius.xxl, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  sideBadge: { position: 'absolute', top: 0, right: 0, minWidth: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: c.brand, paddingHorizontal: spacing.xs },
  sideBadgeText: { ...type.caption, fontWeight: '700', color: c.white, fontVariant: ['lining-nums', 'tabular-nums'] },
  stepCard: { width: '100%', marginTop: spacing.md, gap: spacing.lg, borderRadius: radius.xl, borderCurve: 'continuous', backgroundColor: c.brand, padding: spacing.gutter, ...brandLift(c) },
  stepCopy: { gap: spacing.xs },
  stepKicker: { ...type.eyebrow, color: c.onBrandText },
  stepSubtitle: { ...type.body, color: c.white },
  heroWords: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  heroWord: { maxWidth: '100%', borderRadius: radius.pill, backgroundColor: c.onBrandChip, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  heroWordFaded: { opacity: 0.5 },
  heroWordText: { ...hindiType(17), color: c.white },
  heroWordLatin: { ...type.body, color: c.white },
  // White on rust, the way the reference keeps its Start button: the screen's single filled action.
  stepButton: { ...button.primaryOnBrand, backgroundColor: c.white },
  stepButtonText: button.primaryOnBrandText,
  allLessons: { ...button.quiet, alignSelf: 'center' },
  allLessonsText: button.quietText,
  ashaBubble: { position: 'absolute', right: spacing.gutter, width: ashaBubbleSize, height: ashaBubbleSize, borderRadius: radius.pill, backgroundColor: c.paperRaised, borderColor: c.gold, borderWidth: 3, ...brandLift(c) },
  ashaBubbleImage: { width: '100%', height: '100%', borderRadius: radius.pill },
  ashaBubbleMic: { position: 'absolute', right: -spacing.xs, bottom: -spacing.xs, width: 26, height: 26, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: c.brand, borderColor: c.background, borderWidth: 2 },
  } satisfies NamedStyles;
});
