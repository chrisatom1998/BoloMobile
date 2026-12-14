import { useRouter, type Href } from 'expo-router';
import { BookOpen, Bookmark, Flame, Share2, Target, type LucideIcon } from 'lucide-react-native';
import { PressableFeedback } from 'heroui-native/pressable-feedback';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Share, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { JournalDisplay } from '@/components/journal-chrome';
import { getScene } from '@/data/scenes';
import { lessonPlans } from '@/data/lesson-plans';
import { selectNextLesson } from '@/lib/lesson-path';
import { useCalendarDay } from '@/hooks/use-calendar-day';
import { useLargeTextLayout } from '@/hooks/use-large-text-layout';
import { showAppAlert } from '@/lib/app-alert';
import { completedLessonCount, learningAccuracy, milestoneProgress, weeklyPractice } from '@/lib/learning';
import { dateKey } from '@/lib/storage';
import { useAppStateValue } from '@/state/app-state';
import { createButtonStyles, hindiType, layout, makeStyles, maxContentWidth, radius, spacing, type, useSharedStyles, useTheme, type NamedStyles, type ThemeColors, lift } from '@/theme';
import { StatusBarScrim } from '@/components/status-bar-scrim';

// A shared plot height keeps the chart compact and the daily bars comparable.
const weekBarMaxHeight = 80;

function isShareAbortError(error: unknown) {
  return Boolean(
    error
    && typeof error === 'object'
    && 'name' in error
    && (error as { name?: unknown }).name === 'AbortError',
  );
}

function practiceDurationLabel(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  if (seconds > 0 && minutes === 0) return 'less than 1 minute';
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

export default function ProgressScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const sharedStyles = useSharedStyles();
  const styles = useStyles();
  const largeTextLayout = useLargeTextLayout();
  const insets = useSafeAreaInsets();
  const { learnerProfile, phrases, practiceHistory, reviewStreak, sceneProgress, streak } = useAppStateValue();
  // `calendarDay` rolls the 7-day chart and weekly totals forward after midnight while this tab stays mounted.
  const calendarDay = useCalendarDay();
  const { week, maxSeconds } = useMemo(() => {
    const today = dateKey();
    const week = weeklyPractice(practiceHistory, today).map((day) => {
      const date = new Date(`${day.date}T12:00:00`);
      const isToday = day.date === today;
      return {
        ...day,
        dayLabel: isToday ? 'Today' : date.toLocaleDateString(undefined, { weekday: 'long' }),
        shortDayLabel: date.toLocaleDateString(undefined, { weekday: 'short' }),
        isToday,
        minutes: day.seconds > 0 && day.seconds < 60 ? '<1' : String(Math.floor(day.seconds / 60)),
      };
    });
    return { week, maxSeconds: Math.max(1, ...week.map((day) => day.seconds)) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- calendarDay invalidates the clock-based 7-day window.
  }, [calendarDay, practiceHistory]);
  const { accuracy, answeredTurns, completedScenes, milestones } = useMemo(() => ({
    accuracy: learningAccuracy(sceneProgress),
    answeredTurns: Object.values(sceneProgress).reduce((total, item) => total + item.totalAnswers, 0),
    milestones: milestoneProgress(sceneProgress),
    completedScenes: completedLessonCount(sceneProgress),
  }), [sceneProgress]);
  const reviewedThisWeek = week.reduce((total, day) => total + day.reviews, 0);
  const secondsThisWeek = week.reduce((total, day) => total + day.seconds, 0);
  const minutesThisWeek = secondsThisWeek > 0 && secondsThisWeek < 60 ? '<1' : Math.floor(secondsThisWeek / 60);
  const activeDaysThisWeek = week.filter((day) => day.seconds > 0 || day.reviews > 0).length;
  const hasLearningActivity = practiceHistory.some((day) => day.seconds > 0 || day.reviews > 0)
    || Object.values(sceneProgress).some((item) => item.completions > 0 || item.lastBeatIndex > 0)
    || streak > 0
    || reviewStreak > 0;
  const lessonFocus = useMemo(() => {
    const { lessonId, mode: pathMode, plan } = selectNextLesson(sceneProgress, learnerProfile);
    const lesson = getScene(lessonId);
    const lessonIndex = Math.max(0, plan.lessonIds.indexOf(lessonId));
    const progress = sceneProgress[lessonId];
    const mode = pathMode === 'next' ? 'start' : pathMode;
    const turnCount = lesson?.beats.length ?? 10;
    const currentTurn = Math.min(turnCount, (progress?.lastBeatIndex ?? 0) + 1);

    return {
      action: mode === 'continue' ? 'Continue lesson' : mode === 'start' ? 'Start lesson' : 'Review lesson',
      lessonId,
      metric: mode === 'continue'
        ? `Plan ${String(plan.order).padStart(2, '0')} · Lesson ${lessonIndex + 1} of ${plan.lessonIds.length} · Turn ${currentTurn} of ${turnCount}`
        : `Plan ${String(plan.order).padStart(2, '0')} · Lesson ${lessonIndex + 1} of ${plan.lessonIds.length} · ${turnCount} turns`,
      mode,
      planId: plan.id,
      title: lesson?.title ?? plan.title,
    };
  }, [learnerProfile, sceneProgress]);
  // Only plans the learner has started, plus the current one; the full catalog lives in All plans.
  const planProgress = useMemo(() => lessonPlans.map((plan) => {
    const completed = plan.lessonIds.filter((id) => (sceneProgress[id]?.completions ?? 0) > 0).length;
    return { completed, id: plan.id, percent: Math.round(completed / plan.lessonIds.length * 100), title: plan.title, total: plan.lessonIds.length };
  }).filter((plan) => plan.completed > 0 || plan.id === lessonFocus.planId), [lessonFocus.planId, sceneProgress]);
  // One strip of four figures, each under its own icon, the way a profile summary reads.
  const statIcons: Record<string, LucideIcon> = { accuracy: Target, phrases: Bookmark, scenes: BookOpen, streak: Flame };
  const stats = [
    { accessibilityLabel: `${streak} day practice streak`, key: 'streak', label: 'day streak', value: String(streak) },
    { accessibilityLabel: `${phrases.length} phrase${phrases.length === 1 ? '' : 's'} saved`, key: 'phrases', label: phrases.length === 1 ? 'phrase' : 'phrases', value: String(phrases.length) },
    { accessibilityLabel: `${completedScenes} lesson${completedScenes === 1 ? '' : 's'} finished`, key: 'scenes', label: completedScenes === 1 ? 'lesson' : 'lessons', value: String(completedScenes) },
    // No answered turns yet: a dash, not a misleading 0%.
    answeredTurns > 0
      ? { accessibilityLabel: `${accuracy} percent answer accuracy`, key: 'accuracy', label: 'accuracy', value: `${accuracy}%` }
      : { accessibilityLabel: 'Answer accuracy, no answers yet', key: 'accuracy', label: 'accuracy', value: '–' },
  ];

  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const shareFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (shareFeedbackTimerRef.current) clearTimeout(shareFeedbackTimerRef.current);
  }, []);

  function announceShareFeedback(text: string) {
    setShareFeedback(text);
    if (shareFeedbackTimerRef.current) clearTimeout(shareFeedbackTimerRef.current);
    shareFeedbackTimerRef.current = setTimeout(() => {
      shareFeedbackTimerRef.current = null;
      setShareFeedback(null);
    }, 4000);
  }

  async function shareMilestones() {
    const achieved = milestones.filter((item) => item.achieved).map((item) => item.title);
    const message = achieved.length
      ? `I’m practicing real-life Hindi with Bolo. ${completedScenes} lesson${completedScenes === 1 ? '' : 's'} complete — ${achieved.join(', ')}.`
      : `I’m building practical Hindi confidence with Bolo. ${completedScenes} lesson${completedScenes === 1 ? '' : 's'} complete.`;

    if (Platform.OS === 'web') {
      const nav = typeof navigator !== 'undefined' ? navigator : undefined;
      if (typeof nav?.share === 'function') {
        try {
          await nav.share({ text: message, title: 'My Bolo progress' });
          return;
        } catch (error: unknown) {
          if (isShareAbortError(error)) return;
        }
      }
      if (typeof nav?.clipboard?.writeText === 'function') {
        try {
          await nav.clipboard.writeText(message);
          announceShareFeedback('Progress copied to clipboard.');
          return;
        } catch (error: unknown) {
          showAppAlert('Could not share your progress', error instanceof Error ? error.message : 'Try again in a moment.');
          return;
        }
      }
      showAppAlert('Could not share your progress', 'Sharing and clipboard access are unavailable in this browser.');
      return;
    }

    try {
      await Share.share({ message, title: 'My Bolo progress' });
    } catch (error: unknown) {
      if (isShareAbortError(error)) return;
      showAppAlert('Could not share your progress', error instanceof Error ? error.message : 'Try again in a moment.');
    }
  }

  return (
    <>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[
          styles.content,
          Platform.OS === 'android' && { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.xxl },
          Platform.OS === 'web' && { paddingTop: spacing.lg + layout.webTabBarInset },
        ]}
        style={sharedStyles.screen}
        testID="progress-scroll"
      >
        <View style={styles.inner} testID="progress-content">
        <View style={[styles.pageHeading, largeTextLayout && styles.pageHeadingLarge]} testID="progress-page-heading">
          <View style={[styles.pageHeadingCopy, largeTextLayout && styles.pageHeadingCopyLarge]}>
            <JournalDisplay style={styles.pageTitle}>Progress</JournalDisplay>
          </View>
          <PressableFeedback accessibilityLabel="Share progress" accessibilityRole="button" onPress={() => { void shareMilestones(); }} style={styles.shareButton}>
            <Share2 color={colors.ink} size={18} />
          </PressableFeedback>
        </View>
        {shareFeedback ? (
          <Text accessibilityLiveRegion="polite" style={styles.shareFeedback} testID="progress-share-feedback">
            {shareFeedback}
          </Text>
        ) : null}

        {hasLearningActivity ? <>
        <View style={styles.weekCard}>
          <Text accessibilityElementsHidden accessible={Platform.OS === 'web' ? undefined : false} aria-hidden importantForAccessibility="no-hide-descendants" numberOfLines={1} style={styles.weekWatermark}>बोलो</Text>
          <View style={[styles.weekHeading, largeTextLayout && styles.weekHeadingLarge]} testID="progress-week-heading">
            <View style={styles.weekHeadingCopy}>
              <Text accessibilityRole="header" style={styles.weekEyebrow}>Last 7 days</Text>
              {reviewedThisWeek > 0 ? <Text style={styles.weekMeta}>{reviewedThisWeek} phrase review{reviewedThisWeek === 1 ? '' : 's'}</Text> : null}
            </View>
            <Text
              accessibilityLabel={`${practiceDurationLabel(secondsThisWeek)} practiced in the last 7 days`}
              style={[styles.weekTotal, largeTextLayout && styles.weekTotalLarge]}
              testID="progress-week-total"
            >
              {minutesThisWeek}<Text style={styles.weekTotalUnit}> min</Text>
            </Text>
          </View>
          {largeTextLayout ? (
            <View style={styles.weekList} testID="progress-week-list">
              {week.map((day) => (
                <View accessible accessibilityLabel={`${day.dayLabel}, ${practiceDurationLabel(day.seconds)}`} key={day.date} style={styles.weekListRow}>
                  <Text style={[styles.weekListText, day.isToday && styles.dayToday]}>{day.dayLabel}</Text>
                  <Text style={styles.weekListText}>{day.minutes} min</Text>
                </View>
              ))}
            </View>
          ) : (
            <View
              accessible
              accessibilityLabel={`Practice time for the last 7 days. ${week.map((day) => `${day.dayLabel}, ${practiceDurationLabel(day.seconds)}`).join('. ')}`}
              accessibilityRole="image"
              style={styles.chart}
            >
              {week.map((day) => (
                <View key={day.date} style={styles.barColumn}>
                  <View style={styles.barTrack}>
                    {day.seconds > 0 ? <Text style={[styles.barValue, day.isToday && styles.dayToday]}>{day.minutes}</Text> : null}
                    <View
                      style={[
                        styles.bar,
                        day.seconds > 0 && day.isToday && styles.barToday,
                        day.seconds > 0 ? { height: Math.max(spacing.sm, day.seconds / maxSeconds * weekBarMaxHeight) } : styles.barEmpty,
                      ]}
                      testID="progress-day-bar"
                    />
                  </View>
                  <Text numberOfLines={1} style={[styles.day, day.isToday && styles.dayToday]}>{day.shortDayLabel}</Text>
                </View>
              ))}
            </View>
          )}
          <Text style={styles.weekSummary}>{activeDaysThisWeek} active day{activeDaysThisWeek === 1 ? '' : 's'}</Text>
        </View>

        <View style={[styles.stats, largeTextLayout && styles.statsLarge]} testID="progress-stats">
          {stats.map((stat) => (
            <View
              key={stat.key}
              accessible
              accessibilityLabel={stat.accessibilityLabel}
              style={[styles.stat, largeTextLayout && styles.statLarge]}
              testID={`progress-stat-${stat.key}`}
            >
              {largeTextLayout ? null : (() => {
                const Icon = statIcons[stat.key] ?? Target;
                return (
                  <View style={[styles.statIcon, stat.key === 'streak' && styles.statIconStreak]}>
                    <Icon color={stat.key === 'streak' ? colors.goldIcon : colors.brand} size={18} strokeWidth={2.2} />
                  </View>
                );
              })()}
              <Text style={styles.statValue}>{stat.value}</Text>
              <Text style={styles.statLabel}>{stat.label}</Text>
            </View>
          ))}
        </View>
        </> : null}

        <View style={styles.hero}>
          <Text style={styles.heroEyebrow}>
            {lessonFocus.mode === 'continue' ? 'Current lesson' : !hasLearningActivity ? 'Your first lesson' : lessonFocus.mode === 'review' ? 'Review lesson' : 'Next lesson'}
          </Text>
          <Text style={styles.heroTitle}>{lessonFocus.title}</Text>
          <Text style={styles.heroBody}>{lessonFocus.metric}</Text>
          {!hasLearningActivity ? (
            <View style={styles.heroFootnotes}>
              <Text style={styles.heroFootnoteText}>Your week, streak and saved phrases will show up here after your first lesson.</Text>
            </View>
          ) : null}
          <PressableFeedback
            accessibilityLabel={`${lessonFocus.action}: ${lessonFocus.title}`}
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/scene/[id]', params: { id: lessonFocus.lessonId } })}
            style={styles.heroAction}
          >
            <Text style={styles.heroActionText}>{lessonFocus.action}</Text>
          </PressableFeedback>
        </View>

        <View style={styles.card}>
          <View style={styles.cardTitleRow}>
            <Text style={styles.title}>Your plans</Text>
            <PressableFeedback accessibilityLabel={`See all ${lessonPlans.length} lesson plans`} accessibilityRole="button" onPress={() => router.push('/lesson-plans' as Href)} style={styles.seeAll}>
              <Text style={styles.seeAllText}>See all</Text>
            </PressableFeedback>
          </View>
          {planProgress.map((plan) => (
            <View key={plan.id} style={styles.planRow}>
              <View style={styles.planCopy}>
                <Text numberOfLines={largeTextLayout ? undefined : 1} style={styles.planTitle}>{plan.title}</Text>
                <Text style={styles.planMeta}>{plan.completed === plan.total ? 'Complete' : `${plan.completed}/${plan.total}`}</Text>
              </View>
              <View
                accessible
                accessibilityLabel={`${plan.title}: ${plan.completed} of ${plan.total} lessons complete`}
                accessibilityRole="progressbar"
                accessibilityValue={{ min: 0, max: plan.total, now: plan.completed }}
                style={styles.planTrack}
              >
                <View style={[styles.planFill, plan.completed === plan.total && styles.planFillComplete, { width: `${Math.max(plan.percent, plan.completed > 0 ? 4 : 0)}%` }]} />
              </View>
            </View>
          ))}
        </View>
        </View>
      </ScrollView>
      <StatusBarScrim />
    </>
  );
}

export const createProgressStyles = (c: ThemeColors) => {
  const button = createButtonStyles(c);
  return {
  content: { alignItems: 'center', padding: spacing.gutter, paddingTop: spacing.lg, paddingBottom: 120 },
  inner: { width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', gap: spacing.lg },
  pageHeading: { width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingTop: spacing.sm },
  pageHeadingLarge: { flexDirection: 'column', alignItems: 'stretch' },
  pageHeadingCopy: { minWidth: 0, flex: 1 },
  pageHeadingCopyLarge: { flex: 0, width: '100%' },
  pageTitle: { ...type.display },
  shareButton: { width: 44, height: 44, borderRadius: radius.pill, borderCurve: 'continuous', backgroundColor: c.paperRaised, ...lift(c), alignItems: 'center', justifyContent: 'center' },
  shareFeedback: { ...type.caption, color: c.forestText, width: '100%', textAlign: 'left' },
  weekCard: { width: '100%', overflow: 'hidden', borderRadius: radius.xl, borderCurve: 'continuous', backgroundColor: c.brand, padding: spacing.gutter, gap: spacing.lg },
  // Tucked into the top-right corner, small and faint, so it never sits behind the bars.
  weekWatermark: { ...hindiType(64), position: 'absolute', top: -14, right: -6, color: c.onBrandWatermark },
  weekHeading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  weekHeadingLarge: { flexDirection: 'column', alignItems: 'flex-start', gap: spacing.sm },
  weekHeadingCopy: { minWidth: 0, flexShrink: 1, gap: spacing.xs, paddingTop: spacing.sm },
  weekEyebrow: { ...type.eyebrow, color: c.brandSoft },
  weekMeta: { ...type.caption, color: c.brandSoft },
  weekTotal: { ...type.display, color: c.white, fontVariant: ['lining-nums', 'tabular-nums'], textAlign: 'right' },
  weekTotalLarge: { textAlign: 'left' },
  weekTotalUnit: { ...type.label, color: c.brandSoft },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.xs },
  barColumn: { minWidth: 0, flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm },
  barValue: { ...type.caption, color: c.brandSoft, fontVariant: ['lining-nums', 'tabular-nums'] },
  barTrack: { minHeight: weekBarMaxHeight + type.caption.lineHeight + spacing.xs, width: '100%', maxWidth: spacing.xxl, justifyContent: 'flex-end', alignItems: 'center', gap: spacing.xs },
  bar: { width: '100%', borderRadius: radius.sm, borderCurve: 'continuous', backgroundColor: c.backgroundWarm },
  // Inactive days keep a 4 pt stub so all seven days always show.
  barEmpty: { height: spacing.xs, minHeight: spacing.xs, borderRadius: radius.pill, backgroundColor: c.track },
  barToday: { backgroundColor: c.gold },
  day: { ...type.caption, color: c.brandSoft, textAlign: 'center' },
  dayToday: { color: c.white, fontWeight: '700' },
  weekList: { gap: spacing.sm },
  weekListRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing.sm },
  weekListText: { ...type.body, color: c.onBrandText, fontVariant: ['lining-nums', 'tabular-nums'] },
  weekSummary: { ...type.caption, color: c.onBrandText },
  stats: { width: '100%', flexDirection: 'row', backgroundColor: c.paperRaised, borderRadius: radius.lg, borderCurve: 'continuous', paddingVertical: spacing.lg, paddingHorizontal: spacing.sm, ...lift(c) },
  statsLarge: { flexDirection: 'column', gap: spacing.sm, paddingHorizontal: spacing.lg },
  stat: { minWidth: 0, flex: 1, alignItems: 'center', gap: spacing.xs },
  statLarge: { flex: 0, flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  statIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: c.brandSoft, marginBottom: spacing.xs },
  statIconStreak: { backgroundColor: c.goldSoft },
  statValue: { ...type.headline, color: c.ink, fontVariant: ['lining-nums', 'tabular-nums'] },
  statLabel: { ...type.caption, color: c.muted, textAlign: 'center' },
  hero: { width: '100%', alignItems: 'flex-start', borderRadius: radius.lg, borderCurve: 'continuous', backgroundColor: c.paperRaised, padding: spacing.lg, gap: spacing.sm, ...lift(c) },
  heroEyebrow: { ...type.eyebrow, color: c.brandText },
  heroTitle: { ...type.headline, color: c.ink, textAlign: 'left' },
  heroBody: { ...type.caption, color: c.muted, textAlign: 'left', fontVariant: ['lining-nums', 'tabular-nums'] },
  heroFootnotes: { width: '100%', gap: spacing.xs, borderTopColor: c.line, borderTopWidth: 1, paddingTop: spacing.sm, marginTop: spacing.xs },
  heroFootnoteText: { ...type.caption, color: c.muted, fontVariant: ['lining-nums', 'tabular-nums'] },
  heroFootnoteForestText: { color: c.forestText, fontWeight: '600' },
  heroAction: { ...button.primary, alignSelf: 'stretch', marginTop: spacing.xs },
  heroActionText: button.primaryText,
  card: { width: '100%', backgroundColor: c.paperRaised, borderRadius: radius.lg, borderCurve: 'continuous', padding: spacing.lg, gap: spacing.md, ...lift(c) },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  title: { ...type.headline, color: c.ink },
  seeAll: button.quiet,
  seeAllText: button.quietText,
  planRow: { gap: spacing.sm },
  planCopy: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing.sm },
  planTitle: { ...type.label, minWidth: 0, flexShrink: 1, color: c.ink },
  planMeta: { ...type.caption, color: c.muted, fontVariant: ['lining-nums', 'tabular-nums'] },
  planTrack: { height: 8, borderRadius: radius.pill, overflow: 'hidden', backgroundColor: c.track },
  planFill: { height: '100%', borderRadius: radius.pill, backgroundColor: c.brand },
  planFillComplete: { backgroundColor: c.forest },
  } satisfies NamedStyles;
};

const useStyles = makeStyles(createProgressStyles);
