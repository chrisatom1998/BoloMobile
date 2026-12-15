import { Redirect, useRouter, type Href } from 'expo-router';
import { Image } from 'expo-image';
import { PressableFeedback } from 'heroui-native/pressable-feedback';
import { BookOpen, ChevronDown, ChevronRight, Flame, Mic, Play, Settings } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Platform, StatusBar, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { JournalDisplay } from '@/components/journal-chrome';
import { MotionReveal } from '@/components/motion';
import { PlanPickerSheet } from '@/components/plan-picker-sheet';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { getScene } from '@/data/scenes';
import { lessonPlans, type LessonPlan } from '@/data/lesson-plans';
import { SceneIllustration } from '@/components/lesson/scene-illustration';
import { lessonArt } from '@/lib/lesson-art';
import { announceAshaChatSwitch } from '@/lib/asha-chat-archive-store';
import { FLOATING_ASHA_BUBBLE_SIZE, FLOATING_ASHA_TAB_BAR_HEIGHT } from '@/lib/floating-asha';
import { beatPart, lessonCheckpoint, lessonMinutes, lessonPartLabels } from '@/lib/lesson-parts';
import { lessonPose } from '@/lib/lesson-pose';
import { selectNextLesson } from '@/lib/lesson-path';
import { useCalendarDay } from '@/hooks/use-calendar-day';
import { useLargeTextLayout } from '@/hooks/use-large-text-layout';
import { useMotionPreference } from '@/hooks/use-motion-preference';
import { dueReviewPhrases } from '@/lib/learning';
import { DEFAULT_MOTION_PREFERENCE } from '@/lib/storage';
import { buildTodayPlan, completedLessonIds, isFirstRun } from '@/lib/today-plan';
import { useAppState } from '@/state/app-state';
import { useAshaVoiceSession } from '@/state/asha-voice-session';
import { brandLift, createButtonStyles, layout, lift, makeStyles, maxContentWidth, radius, spacing, type NamedStyles, type, useSharedStyles, useTheme } from '@/theme';
import { ashaFaceSource as ashaFace, ashaPoseSources } from '@/components/asha-pose-image';
import { StatusBarScrim } from '@/components/status-bar-scrim';

/** Asha's floating button in Today's bottom corner. */
const ashaBubbleSize = 68;
// The 64 pt ring leaves room for the two-line lesson count.
const ringSize = 64;
const ringRadius = ringSize / 2 - spacing.xs;
const circumference = 2 * Math.PI * ringRadius;
// The path winds under the card, with connectors centred on each 64 pt thumbnail.
const thumbWidth = 64;
const pathOffsets = [spacing.xs, spacing.xs + spacing.xxl] as const;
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
  // On web the tab bar is a fixed pill at the top of the page, so Today's plan controls start below it.
  const contentTopPadding = Platform.OS === 'android'
    ? Math.max(spacing.lg, (StatusBar.currentHeight ?? 0) + spacing.md)
    : Platform.OS === 'web'
      ? spacing.lg + layout.webTabBarInset
      : spacing.lg;
  // Native tabs on iOS can report the whole bar in the bottom inset.
  // The classic iPhone SE bar measures 49pt. Only add the fallback for smaller safe areas.
  const bottomInset = Platform.OS === 'ios' && insets.bottom >= FLOATING_ASHA_TAB_BAR_HEIGHT
    ? insets.bottom
    : insets.bottom + nativeTabBarClearance;
  const contentBottomPadding = Platform.OS === 'web' ? spacing.xxl : bottomInset + spacing.xxl;
  const largeTextLayout = useLargeTextLayout();
  const { width: screenWidth, height: screenHeight, fontScale } = useWindowDimensions();
  const { goal, learnerProfile, motionPreference = DEFAULT_MOTION_PREFERENCE, phraseReviews, phrases, practice, practiceHistory, reviewStreakDays, sceneProgress: savedSceneProgress, streak, streakDays, updateLearnerProfile } = state;
  const { mode: motionMode } = useMotionPreference(motionPreference);
  const sceneProgress = useMemo(() => savedSceneProgress ?? {}, [savedSceneProgress]);
  const [plansOpen, setPlansOpen] = useState(false);
  const openLesson = (id: string, entry?: 'start' | 'preview') =>
    router.push({ pathname: '/scene/[id]', params: entry ? { id, entry } : { id } });
  const openPlan = useCallback((planId: string) => router.push({ pathname: '/lesson-plans', params: { planId } }), [router]);
  // A minimized session expands the way the floating bubble does, which also brings the Asha screen back.
  const openAsha = useCallback(() => {
    if (floatingAsha.available && floatingAsha.minimized) {
      floatingAsha.expand();
      return;
    }
    announceAshaChatSwitch('voice');
    router.push('/live' as Href);
  }, [floatingAsha, router]);
  const minutesToday = Math.floor(practice.seconds / 60);
  // Past the goal the caption shows "15+" rather than a lopsided "911 of 15 min".
  const goalExceeded = minutesToday > goal;
  const minutesLine = goalExceeded ? `${goal}+ min today` : `${minutesToday} of ${goal} min today`;
  // Count the full review queue, including missed phrases without a bookmark.
  // `calendarDay` re-runs these after midnight: this tab stays mounted, and
  // phrases can fall due overnight without their references changing.
  const calendarDay = useCalendarDay();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- calendarDay invalidates the clock-based due check.
  const dueCount = useMemo(() => dueReviewPhrases(phrases, phraseReviews ?? {}, sceneProgress).length, [phraseReviews, phrases, sceneProgress, calendarDay]);
  const todayPlan = useMemo(
    () => buildTodayPlan({ dueCount, practice, practiceHistory, reviewStreakDays, sceneProgress }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- calendarDay rolls the plan over at midnight.
    [calendarDay, dueCount, practice, practiceHistory, reviewStreakDays, sceneProgress],
  );
  const firstRun = useMemo(
    () => isFirstRun({ practice, practiceHistory, reviewStreakDays, sceneProgress, streak, streakDays }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- calendarDay re-checks whether today's minutes are today's.
    [calendarDay, practice, practiceHistory, reviewStreakDays, sceneProgress, streak, streakDays],
  );
  const { plan: currentPlan, lessonId, mode } = useMemo(
    () => selectNextLesson(sceneProgress, learnerProfile),
    [learnerProfile, sceneProgress],
  );
  // Picking a plan in the sheet puts it at the front of the path, so Today stays put and redraws.
  // A finished plan has nothing left to put on Today, so it opens its lesson list to review instead.
  const pickPlan = useCallback((plan: LessonPlan) => {
    setPlansOpen(false);
    if (plan.id === currentPlan.id) return;
    if (plan.lessonIds.every((lessonId) => (sceneProgress[lessonId]?.completions ?? 0) > 0)) {
      openPlan(plan.id);
      return;
    }
    updateLearnerProfile({ focusPlanId: plan.id });
  }, [currentPlan.id, openPlan, sceneProgress, updateLearnerProfile]);
  if (learnerProfile?.completed === false) return <Redirect href={'/onboarding' as Href} />;

  const scene = getScene(lessonId);
  const lessonIndex = currentPlan.lessonIds.indexOf(lessonId);
  const lessonCount = currentPlan.lessonIds.length;
  const completed = completedLessonIds(currentPlan.lessonIds, sceneProgress).length;
  const title = scene?.title ?? currentPlan.title;
  const checkpoint = lessonCheckpoint(scene, sceneProgress[lessonId]);
  const savedTurn = checkpoint?.started ? scene?.beats[checkpoint.index] : undefined;
  const action = savedTurn ? 'Continue' : mode === 'review' ? 'Review lesson' : 'Start lesson';
  const detail = savedTurn ? lessonPartLabels[beatPart(savedTurn)]
    : scene ? `${lessonMinutes(scene.beats)} min` : currentPlan.title;
  const goalCaption = firstRun ? 'Your first Hindi lesson' : minutesLine;
  const planLabel = `${currentPlan.title}, plan ${currentPlan.order} of ${lessonPlans.length}, ${completed} of ${lessonCount} lessons complete${firstRun ? '' : ', ' + goalCaption}`;
  // Someone can start a later lesson first. Keep earlier unfinished lessons reachable, in plan order.
  const upcoming = currentPlan.lessonIds
    .map((id, index) => ({ id, index }))
    .filter(({ id }) => id !== lessonId && !sceneProgress[id]?.completions);
  const stack = largeTextLayout || screenWidth < layout.headerStackBelow;
  const pillOffset = (index: number) => stack ? 0 : pathOffsets[index % pathOffsets.length]!;
  // A minimized live session already shows its own floating Asha bubble, so Today's steps aside.
  const showAshaBubble = !(floatingAsha.available && floatingAsha.minimized);

  // On short screens a floating shortcut used to reserve a blank strip across
  // the whole list. Put the same action in the toolbar so the lesson can use it.
  const compactAsha = stack || screenHeight < 800 || screenHeight < screenWidth || fontScale > 1.15;
  // The minimized call has its own, slightly larger draggable bubble on every screen.
  const bubbleClearance = !showAshaBubble ? FLOATING_ASHA_BUBBLE_SIZE : compactAsha ? 0 : ashaBubbleSize;
  const pillLimit = showAshaBubble && !compactAsha
    ? screenWidth - 2 * spacing.gutter - Math.max(...pathOffsets) - ashaBubbleSize - spacing.sm
    : undefined;
  const ashaButton = showAshaBubble ? (
    <Pressable
      accessibilityHint="Opens the Asha screen"
      accessibilityLabel="Talk with Asha"
      accessibilityRole="button"
      onPress={openAsha}
      style={[styles.ashaBubble, compactAsha ? styles.headerAsha : [styles.floatingAsha, { bottom: contentBottomPadding - spacing.md }]]}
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
      <View style={[styles.ashaBubbleMic, compactAsha && styles.headerAshaMic]}>
        <Mic color={colors.white} size={compactAsha ? 11 : 14} strokeWidth={2.4} />
      </View>
    </Pressable>
  ) : null;

  function illustration(id: string, featured = false) {
    const art = lessonArt(id);
    const style = featured ? [styles.heroArt, (dueCount > 0 || screenHeight < 700) && styles.heroArtCompact] : styles.thumbnail;
    const testID = featured ? 'today-lesson-art' : `today-art-${id}`;
    if (art !== undefined) return <SceneIllustration source={art} style={style} testID={testID} />;
    return (
      <Image
        accessible={Platform.OS === 'web' ? undefined : false}
        aria-hidden={Platform.OS === 'web' ? true : undefined}
        importantForAccessibility="no"
        contentFit={featured ? 'contain' : 'cover'}
        source={ashaPoseSources[lessonPose(id)]}
        style={style}
        testID={testID}
      />
    );
  }

  const lessonCard = (
    <MotionReveal mode={motionMode} motionKey={lessonId} style={styles.stepCard} testID="today-next-card">
      {illustration(lessonId, true)}
      <View style={styles.stepBody}>
        <Text style={styles.stepKicker}>Lesson {lessonIndex + 1} · {detail}</Text>
        <Text accessibilityRole="header" style={styles.stepTitle}>{title}</Text>
        <View style={[styles.actions, stack && styles.stacked]}>
          <Pressable
            accessibilityLabel={`${action}, ${title}, ${detail}`}
            accessibilityRole="button"
            onPress={() => openLesson(lessonId, 'start')}
            style={[styles.stepButton, !stack && styles.flex]}
            testID="today-next-step"
          >
            <Play color={colors.ink} fill={colors.ink} size={layout.playIconSize} strokeWidth={2} />
            <Text style={styles.stepButtonText}>{action}</Text>
          </Pressable>
          <Pressable
            accessibilityLabel={`Preview ${title}`}
            accessibilityRole="button"
            onPress={() => openLesson(lessonId, 'preview')}
            style={styles.preview}
            testID="today-preview"
          >
            <Text style={styles.previewText}>Preview</Text>
          </Pressable>
        </View>
      </View>
    </MotionReveal>
  );

  // Re-measure native text when Dynamic Type changes with the screen already open.
  const header = (
    <View key={fontScale} style={styles.headerContent}>
      <View style={styles.topbar} testID="today-topbar">
        <Pressable accessibilityHint="Shows the lesson plans to switch between" accessibilityLabel={`Plan ${currentPlan.order} of ${lessonPlans.length}, ${currentPlan.title}`} accessibilityRole="button" accessibilityState={{ expanded: plansOpen }} onPress={() => setPlansOpen(true)} style={styles.chip} testID="today-plan-catalog">
          <Text maxFontSizeMultiplier={layout.headerFontScaleCap} style={styles.chipText}>Plans</Text>
          <ChevronDown color={colors.muted} size={16} strokeWidth={2.4} />
        </Pressable>
        <View style={styles.topbarActions} testID="today-topbar-actions">
          {compactAsha ? ashaButton : null}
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
        accessibilityLabel={planLabel}
        accessibilityRole="button"
        onPress={() => openPlan(currentPlan.id)}
        style={styles.unitHeader}
        testID="today-current-plan"
      >
        <View style={styles.unitCopy}>
          <Text style={styles.unitKicker}>Plan {currentPlan.order}</Text>
          <JournalDisplay maxFontSizeMultiplier={layout.headerFontScaleCap} style={styles.unitTitle}>{currentPlan.title}</JournalDisplay>
          <Text style={styles.unitMeta} testID="today-goal-value">{goalCaption}</Text>
        </View>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.ring} testID="today-plan-segments">
          <Svg width={ringSize} height={ringSize} style={styles.ringArt} viewBox="0 0 64 64">
            <Circle cx={32} cy={32} r={ringRadius} fill="none" stroke={colors.line} strokeWidth={5} />
            {completed > 0 ? (
              <Circle
                cx={32} cy={32} r={ringRadius} fill="none" stroke={colors.brand} strokeWidth={5}
                strokeLinecap="round" transform="rotate(-90 32 32)"
                strokeDasharray={[circumference * completed / lessonCount, circumference]}
                testID="today-ring-fill"
              />
            ) : null}
          </Svg>
          <Text allowFontScaling={false} style={styles.ringCount}>{completed}<Text style={styles.unitMeta}>/{lessonCount}</Text></Text>
          <Text allowFontScaling={false} style={styles.ringLabel}>{lessonCount === 1 ? 'lesson' : 'lessons'}</Text>
        </View>
      </Pressable>

      {dueCount > 0 ? (
        <Pressable accessibilityLabel={`Review ${plural(dueCount, 'phrase')}`} accessibilityRole="button"
          onPress={() => router.push('/review' as Href)} style={styles.review} testID="today-review">
          <View style={styles.reviewIcon}><BookOpen color={colors.brandText} size={22} /></View>
          <View style={[styles.reviewCopy, stack && styles.stacked]}>
            <Text style={styles.rowTitle}>{plural(dueCount, 'phrase')} due</Text>
            <Text style={styles.linkText}>Review now</Text>
          </View>
          <ChevronRight color={colors.brandText} size={18} />
        </Pressable>
      ) : null}

      {todayPlan.nextStep === 'asha' && !firstRun ? (
        <Pressable accessibilityRole="button" accessibilityHint="Opens the Asha screen" onPress={openAsha}
          style={styles.review} testID="today-practice-asha">
          <View style={styles.reviewIcon}><Mic color={colors.brandText} size={22} /></View>
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>Practice with Asha</Text>
            <Text style={styles.unitMeta}>Try today’s lesson lines out loud in a short chat with Asha.</Text>
          </View>
          <ChevronRight color={colors.brandText} size={18} />
        </Pressable>
      ) : null}
      {todayPlan.nextStep === null ? (
        <View style={styles.done}>
          <Text style={styles.sectionTitle}>Shabaash!</Text>
          <Text style={styles.unitMeta}>Today’s practice is complete. {streak > 0 ? `${plural(streak, 'day')} in a row. ` : ''}More is optional.</Text>
        </View>
      ) : null}

      {lessonCard}

      <View style={styles.upcoming}>
        <View style={[styles.sectionHeader, stack && styles.stacked]}>
          {upcoming.length > 0 ? <Text accessibilityRole="header" style={styles.sectionTitle}>Up next</Text> : null}
          <PressableFeedback accessibilityHint="Opens the list of lesson plans and their lessons" accessibilityLabel="See all lessons" accessibilityRole="button" onPress={() => router.push('/lesson-plans' as Href)} style={styles.allLessons} testID="today-all-lessons">
            <Text style={styles.linkText}>See all lessons</Text>
            <ChevronRight color={colors.brandText} size={16} />
          </PressableFeedback>
        </View>
        <View accessibilityLabel={`${currentPlan.title} lessons`} accessibilityRole="list" testID="today-path">
          {upcoming.map(({ id, index }, position) => {
            const name = getScene(id)?.title ?? `Lesson ${index + 1}`;
            const from = pillOffset(position);
            const to = pillOffset(position + 1);
            const width = Math.abs(to - from) + 4;
            const start = from <= to ? 2 : width - 2;
            const end = width - start;
            return (
              <View key={id} testID={`today-path-row-${index}`}>
                <Pressable
                  accessibilityLabel={`Lesson ${index + 1}, ${name}`}
                  accessibilityRole="button"
                  onPress={() => openLesson(id)}
                  style={[styles.pill, stack && styles.pillLarge, { marginLeft: from, maxWidth: pillLimit }]}
                  testID={`today-path-lesson-${index}`}
                >
                  {illustration(id)}
                  <View style={styles.flex}>
                    <Text style={styles.unitMeta}>Lesson {index + 1}</Text>
                    <Text style={styles.rowTitle}>{name}</Text>
                  </View>
                </Pressable>
                {position < upcoming.length - 1 ? (
                  <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ marginLeft: Math.min(from, to) + spacing.md + thumbWidth / 2 - 2 }} testID={`today-path-connector-${position}`}>
                    <Svg width={width} height={spacing.lg} viewBox={`0 0 ${width} ${spacing.lg}`}>
                      <Path d={`M ${start} 0 C ${start} ${spacing.lg / 2}, ${end} ${spacing.lg / 2}, ${end} ${spacing.lg}`} fill="none" stroke={colors.lineStrong} strokeWidth={2} />
                    </Svg>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      </View>
    </View>
  );

  // The list has to be the screen's first child: the native tab bar insets the first scroll view
  // it finds there for the status bar, and a wrapping View hides the list from it, which left
  // the top bar under the clock on iPhone.
  return (
    <>
      <FlatList
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={[styles.list, { paddingTop: contentTopPadding, paddingBottom: contentBottomPadding + bubbleClearance }]}
        data={[]}
        renderItem={() => null}
        ListHeaderComponent={header}
        style={sharedStyles.screen}
        testID="today-guided-plan-list"
      />
      {!compactAsha ? ashaButton : null}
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
  topbarActions: { flexDirection: 'row', flexWrap: 'wrap', maxWidth: '100%', alignItems: 'center', gap: spacing.sm },
  chip: { minHeight: layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderRadius: radius.pill, borderCurve: 'continuous', backgroundColor: c.paperRaised, paddingHorizontal: spacing.md, ...raised },
  chipText: { ...type.label, color: c.ink, fontVariant: ['lining-nums', 'tabular-nums'] },
  settingsButton: { width: layout.touchTarget, height: layout.touchTarget, minWidth: layout.touchTarget, minHeight: layout.touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, borderCurve: 'continuous', backgroundColor: c.paperRaised, ...raised },
  flex: { flex: 1, minWidth: 0 },
  stacked: { flexDirection: 'column', alignItems: 'stretch' },
  unitHeader: { minHeight: layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.xs },
  unitCopy: { flex: 1, gap: spacing.xs },
  unitKicker: { ...type.eyebrow, color: c.brandText },
  unitTitle: { ...type.display },
  unitMeta: { ...type.caption, color: c.muted, fontVariant: ['lining-nums', 'tabular-nums'] },
  ring: { width: ringSize, height: ringSize, alignItems: 'center', justifyContent: 'center' },
  ringArt: { position: 'absolute' },
  ringCount: { ...type.label, color: c.ink, fontVariant: ['lining-nums', 'tabular-nums'] },
  // The small fixed legend shares its accessible, scalable text equivalent with the plan button.
  ringLabel: { ...type.caption, fontSize: 11, lineHeight: 14, color: c.muted },
  review: { minHeight: layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: c.paperRaised, borderRadius: radius.lg, ...raised },
  reviewIcon: { width: layout.touchTarget, height: layout.touchTarget, borderRadius: radius.pill, backgroundColor: c.brandSoft, alignItems: 'center', justifyContent: 'center' },
  reviewCopy: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
  done: { gap: spacing.xs },
  stepCard: { backgroundColor: c.brand, borderRadius: radius.xl, borderCurve: 'continuous', ...brandLift(c) },
  // A wider crop beside a due review keeps the lesson action near the top of the screen.
  heroArt: { width: '100%', aspectRatio: 2.05, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl },
  heroArtCompact: { aspectRatio: 3.2 },
  stepBody: { padding: spacing.gutter, paddingTop: spacing.lg },
  stepKicker: { ...type.eyebrow, color: c.onBrandText },
  stepTitle: { ...type.title, color: c.white, marginTop: spacing.xs },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  stepButton: { ...button.primaryOnBrand, backgroundColor: c.white, paddingVertical: spacing.sm },
  stepButtonText: { ...button.primaryOnBrandText, flexShrink: 1 },
  preview: { ...button.quiet, paddingHorizontal: spacing.lg },
  previewText: { ...type.label, color: c.white },
  upcoming: { marginTop: -spacing.sm, gap: spacing.xs },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' },
  sectionTitle: { ...type.headline, color: c.ink },
  allLessons: { ...button.quiet, paddingHorizontal: 0 },
  linkText: { ...button.quietText, flexShrink: 1 },
  pill: { width: '70%', minHeight: layout.nextRowMinHeight, flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radius.xxl, borderCurve: 'continuous', backgroundColor: c.paperRaised, paddingVertical: spacing.sm, paddingLeft: spacing.md, paddingRight: spacing.lg, ...raised },
  pillLarge: { width: '100%' },
  thumbnail: { width: thumbWidth, height: button.primary.minHeight, borderRadius: radius.lg },
  rowTitle: { ...type.label, flexShrink: 1, color: c.ink },
  ashaBubble: { borderRadius: radius.pill, backgroundColor: c.paperRaised, borderColor: c.gold, borderWidth: 3, ...brandLift(c) },
  floatingAsha: { position: 'absolute', right: spacing.gutter, width: ashaBubbleSize, height: ashaBubbleSize },
  headerAsha: { width: layout.touchTarget, height: layout.touchTarget, borderWidth: 2 },
  headerAshaMic: { width: 20, height: 20 },
  ashaBubbleImage: { width: '100%', height: '100%', borderRadius: radius.pill },
  ashaBubbleMic: { position: 'absolute', right: -spacing.xs, bottom: -spacing.xs, width: 26, height: 26, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: c.brand, borderColor: c.background, borderWidth: 2 },
  } satisfies NamedStyles;
});
