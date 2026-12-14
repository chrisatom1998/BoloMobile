import { fireEvent, render, within } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';

import HomeScreen from '../src/app/(tabs)/index';
import { lessonPlans } from '../src/data/lesson-plans';
import { getScene } from '../src/data/scenes';
import { FLOATING_ASHA_BUBBLE_SIZE } from '../src/lib/floating-asha';
import { lessonArt } from '../src/lib/lesson-art';
import { dateKey } from '../src/lib/storage';
import type { SceneAttempt } from '../src/state/app-state-types';
import { colors, layout, spacing } from '../src/theme';

// Keep built-in journey fixtures independent of locally imported lessons.
jest.mock('../src/data/creator-lessons', () => ({ creatorLessons: [] }));

const mockRouterPush = jest.fn();
const mockSetGoal = jest.fn();
const mockUpdateLearnerProfile = jest.fn();
const mockAppState = {
  duePhrases: [] as { en: string; hi: string; latin: string }[],
  goal: 10 as 5 | 10 | 15,
  hydrated: true,
  phraseReviews: {} as Record<string, { mastery: number; dueAt?: string }>,
  phrases: [{ en: 'Hello', hi: 'नमस्ते', latin: 'namaste' }] as { en: string; hi: string; latin: string }[],
  practice: { chaiDone: true, date: dateKey(), liveDone: false, seconds: 300 },
  practiceHistory: [] as { date: string; seconds: number; correct: number; answers: number; reviews: number }[],
  reviewStreakDays: [] as string[],
  sceneProgress: {} as Record<string, {
    completions: number;
    lastBeatIndex?: number;
    attempt?: SceneAttempt;
    weakPhrases?: string[];
    lastPracticedAt?: string | null;
  }>,
  setGoal: mockSetGoal,
  streak: 2,
  updateLearnerProfile: mockUpdateLearnerProfile,
};
const mockExpand = jest.fn();
const mockAshaSession = {
  available: false,
  expand: mockExpand,
  minimized: false,
  status: 'disconnected' as 'disconnected' | 'connecting' | 'ready' | 'recording' | 'responding',
};

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockRouterPush }),
}));

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

let mockLargeText = false;
jest.mock('@/hooks/use-large-text-layout', () => ({
  useLargeTextLayout: () => mockLargeText,
}));

jest.mock('@/state/app-state', () => ({
  useAppState: () => mockAppState,
}));

jest.mock('@/state/asha-voice-session', () => ({
  useAshaVoiceSession: () => mockAshaSession,
}));

function savedAttempt(turns: number, total: number, skippedBeats: number[] = []): SceneAttempt {
  return {
    id: 'attempt', turns, total, skippedBeats, correct: total, score: total * 50,
    seconds: 30, weakPhrases: [], answeredBeatIndex: total + skippedBeats.length - 1,
  };
}

function essentialsDone(count: number) {
  return Object.fromEntries(Array.from({ length: count }, (_, index) => [
    `plan-essentials-${String(index + 1).padStart(2, '0')}`,
    { completions: 1 },
  ]));
}

describe('HomeScreen primary journey', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLargeText = false;
    mockAppState.goal = 10;
    mockAppState.hydrated = true;
    mockAppState.duePhrases = [];
    mockAppState.phraseReviews = {};
    mockAppState.phrases = [{ en: 'Hello', hi: 'नमस्ते', latin: 'namaste' }];
    mockAppState.practice = { chaiDone: true, date: dateKey(), liveDone: false, seconds: 300 };
    mockAppState.practiceHistory = [];
    mockAppState.reviewStreakDays = [];
    mockAppState.sceneProgress = {};
    mockAppState.streak = 2;
    mockAshaSession.available = false;
    mockAshaSession.minimized = false;
    mockAshaSession.status = 'disconnected';
  });

  it('shows the plans chip, the streak chip and Settings in the top bar', async () => {
    const view = await render(<HomeScreen />);

    expect(view.getByTestId('today-topbar').children).toHaveLength(2);
    expect(within(view.getByTestId('today-plan-catalog')).getByText('Plans')).toBeTruthy();
    expect(within(view.getByTestId('today-streak')).getByText('2')).toBeTruthy();
    for (const id of ['today-plan-catalog', 'today-streak', 'today-settings']) {
      expect(StyleSheet.flatten(view.getByTestId(id).props.style).minHeight).toBeGreaterThanOrEqual(layout.touchTarget);
    }

    await fireEvent.press(view.getByLabelText('Settings'));
    expect(mockRouterPush).toHaveBeenCalledWith('/settings');
    await fireEvent.press(view.getByLabelText('2 day practice streak'));
    expect(mockRouterPush).toHaveBeenCalledWith('/progress');
  });

  it('keeps the list as the screen\'s first child so the native tab bar insets it below the status bar', async () => {
    // A wrapping View hid the list from the tab bar on iPhone and left the top bar under the clock.
    const view = await render(<HomeScreen />);
    expect(view.root === view.getByTestId('today-guided-plan-list')).toBe(true);
  });

  it('pulls down the plan list from the Plans chip and switches plans without leaving Today', async () => {
    const food = lessonPlans.find((plan) => plan.id === 'food')!;
    const connection = lessonPlans.find((plan) => plan.id === 'connection')!;
    mockAppState.sceneProgress = Object.fromEntries(connection.lessonIds.map((id) => [id, { completions: 1 }]));
    const view = await render(<HomeScreen />);

    expect(view.queryByTestId('today-plan-sheet')).toBeNull();
    expect(view.getByTestId('today-plan-catalog').props.accessibilityState).toMatchObject({ expanded: false });
    await fireEvent.press(view.getByTestId('today-plan-catalog'));
    expect(mockRouterPush).not.toHaveBeenCalled();
    expect(view.getByTestId('today-plan-catalog').props.accessibilityState).toMatchObject({ expanded: true });

    // Every plan is listed, and the one on Today is marked.
    const sheet = within(view.getByTestId('today-plan-sheet'));
    for (const plan of lessonPlans) expect(sheet.getByTestId(`today-plan-option-${plan.id}`)).toBeTruthy();
    expect(sheet.getByTestId('today-plan-option-essentials').props.accessibilityState).toMatchObject({ selected: true });
    expect(sheet.getByLabelText(`Plan 1, Start speaking, On Today, ${lessonPlans[0]!.lessonIds.length} lessons`)).toBeTruthy();
    expect(sheet.getByTestId('today-plan-option-food').props.accessibilityState).toMatchObject({ selected: false });
    expect(within(sheet.getByTestId('today-plan-option-connection')).getByText('Complete')).toBeTruthy();

    // Picking an unfinished plan saves the choice, closes the sheet and stays on Today.
    await fireEvent.press(sheet.getByTestId(`today-plan-option-${food.id}`));
    expect(mockUpdateLearnerProfile).toHaveBeenCalledWith({ focusPlanId: 'food' });
    expect(mockRouterPush).not.toHaveBeenCalled();
    expect(view.queryByTestId('today-plan-sheet')).toBeNull();

    // The plan already on Today just closes the sheet.
    mockUpdateLearnerProfile.mockClear();
    await fireEvent.press(view.getByTestId('today-plan-catalog'));
    await fireEvent.press(view.getByTestId('today-plan-option-essentials'));
    expect(mockUpdateLearnerProfile).not.toHaveBeenCalled();
    expect(view.queryByTestId('today-plan-sheet')).toBeNull();

    // A finished plan has nothing to put on Today, so it opens its lessons to review.
    await fireEvent.press(view.getByTestId('today-plan-catalog'));
    await fireEvent.press(view.getByTestId('today-plan-option-connection'));
    expect(mockUpdateLearnerProfile).not.toHaveBeenCalled();
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/lesson-plans', params: { planId: 'connection' } });
    expect(view.queryByTestId('today-plan-sheet')).toBeNull();

    // The close button and the full list both put the sheet away.
    await fireEvent.press(view.getByTestId('today-plan-catalog'));
    await fireEvent.press(view.getByTestId('today-plan-sheet-close'));
    expect(view.queryByTestId('today-plan-sheet')).toBeNull();
    await fireEvent.press(view.getByTestId('today-plan-catalog'));
    await fireEvent.press(view.getByTestId('today-plan-sheet-all'));
    expect(mockRouterPush).toHaveBeenCalledWith('/lesson-plans');
    expect(view.queryByTestId('today-plan-sheet')).toBeNull();
  });

  it('shows the picked plan on Today', async () => {
    const food = lessonPlans.find((plan) => plan.id === 'food')!;
    (mockAppState as { learnerProfile?: unknown }).learnerProfile = { completed: true, level: 'new', primaryGoal: 'conversation', focusPlanId: 'food' };
    const view = await render(<HomeScreen />);

    expect(within(view.getByTestId('today-current-plan')).getByText(food.title)).toBeTruthy();
    expect(view.getByTestId('today-path-row-1')).toBeTruthy();
    expect(view.getByLabelText(`${food.title} lessons`)).toBeTruthy();
    delete (mockAppState as { learnerProfile?: unknown }).learnerProfile;
  });

  it('heads the path with the current plan, its progress and today’s minutes', async () => {
    mockAppState.phrases = [];
    mockAppState.sceneProgress = essentialsDone(2);
    const view = await render(<HomeScreen />);

    const plan = view.getByTestId('today-current-plan');
    expect(within(plan).getByText('Plan 1')).toBeTruthy();
    expect(within(plan).getByText('Start speaking')).toBeTruthy();
    expect(plan.props.accessibilityLabel).toBe('Start speaking, plan 1 of 10, 2 of 10 lessons complete, 5 of 10 min today');
    expect(view.getByTestId('today-goal-value').props.children).toBe('5 of 10 min today');
    const ring = within(view.getByTestId('today-plan-segments', { includeHiddenElements: true }));
    expect(ring.getByText('2/10', { includeHiddenElements: true })).toBeTruthy();
    const fill = ring.getByTestId('today-ring-fill', { includeHiddenElements: true });
    expect(fill.props.stroke.payload).toBe(parseInt('ff' + colors.brand.slice(1), 16));
    const [arc, circumference] = fill.props.strokeDasharray;
    expect(arc / circumference).toBeCloseTo(0.2);

    await fireEvent.press(plan);
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/lesson-plans', params: { planId: 'essentials' } });
  });

  it('caps the minutes caption once the goal is passed', async () => {
    mockAppState.practice = { chaiDone: true, date: dateKey(), liveDone: true, seconds: 1200 };
    const view = await render(<HomeScreen />);

    expect(view.getByTestId('today-goal-value').props.children).toBe('10+ min today');
  });

  it('keeps Asha one tap away as a floating portrait button when the display has room', async () => {
    const phone = { ...Dimensions.get('window'), width: 393, height: 852, fontScale: 1 };
    const dimensions = jest.spyOn(Dimensions, 'get').mockReturnValue(phone);
    try {
      const view = await render(<HomeScreen />);
      const bubble = view.getByTestId('today-talk-with-asha');
      expect(bubble.props.accessibilityRole).toBe('button');
      expect(bubble.props.accessibilityLabel).toBe('Talk with Asha');
      expect(StyleSheet.flatten(bubble.props.style)).toMatchObject({ position: 'absolute', right: spacing.gutter });
      expect(view.getByTestId('today-asha-portrait', { includeHiddenElements: true })).toBeTruthy();

      await fireEvent.press(bubble);
      expect(mockRouterPush).toHaveBeenCalledWith('/live');
      expect(mockExpand).not.toHaveBeenCalled();
    } finally {
      dimensions.mockRestore();
    }
  });

  it.each([[375, 667], [393, 852]])('leaves room for the minimized call at %i by %i points', async (width, height) => {
    mockAshaSession.available = true;
    mockAshaSession.minimized = true;
    mockAshaSession.status = 'ready';
    const phone = { ...Dimensions.get('window'), width, height, fontScale: 1 };
    const dimensions = jest.spyOn(Dimensions, 'get').mockReturnValue(phone);
    try {
      const view = await render(<HomeScreen />);
      expect(view.queryByTestId('today-talk-with-asha')).toBeNull();
      const list = view.getByTestId('today-guided-plan-list').props;
      expect(StyleSheet.flatten(list.style).marginBottom ?? 0).toBe(0);
      expect(StyleSheet.flatten(list.contentContainerStyle).paddingBottom)
        .toBeGreaterThanOrEqual(64 + spacing.xxl + FLOATING_ASHA_BUBBLE_SIZE);
    } finally {
      dimensions.mockRestore();
    }
  });

  it('shows the current illustration once and connects the remaining lessons in plan order', async () => {
    mockAppState.phrases = [];
    mockAppState.sceneProgress = essentialsDone(2);
    const plan = lessonPlans.find((item) => item.id === 'essentials')!;
    const view = await render(<HomeScreen />);
    const card = within(view.getByTestId('today-next-card'));
    expect(card.getByText('Ask how someone is')).toBeTruthy();
    expect(card.getByTestId('today-lesson-art', { includeHiddenElements: true }).props.source).toEqual([lessonArt(plan.lessonIds[2]!)]);
    expect(view.getByTestId('today-path').children).toHaveLength(plan.lessonIds.length - 3);
    expect(view.queryByTestId('today-path-lesson-0')).toBeNull();
    expect(view.queryByTestId('today-path-lesson-2')).toBeNull();
    const next = view.getByTestId('today-path-lesson-3');
    expect(next.props.accessibilityLabel).toBe(`Lesson 4, ${getScene(plan.lessonIds[3]!)!.title}`);
    expect(within(next).getByTestId('today-art-plan-essentials-04', { includeHiddenElements: true }).props.source).toEqual([lessonArt(plan.lessonIds[3]!)]);
    expect(view.getAllByTestId(/^today-path-connector-\d+$/, { includeHiddenElements: true })).toHaveLength(plan.lessonIds.length - 4);
    await fireEvent.press(next);
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/scene/[id]', params: { id: plan.lessonIds[3] } });
  });

  it('keeps unfinished lessons available even if a learner skipped ahead', async () => {
    mockAppState.sceneProgress = { 'plan-essentials-03': { completions: 0, lastBeatIndex: 3, attempt: savedAttempt(7, 3) } };
    const view = await render(<HomeScreen />);
    expect(view.getByTestId('today-path-lesson-0')).toBeTruthy();
    expect(view.getByTestId('today-path-lesson-1')).toBeTruthy();
    expect(view.queryByTestId('today-path-lesson-2')).toBeNull();
    expect(view.getByTestId('today-path-lesson-3')).toBeTruthy();
  });

  it('keeps the path winding under the card', async () => {
    const view = await render(<HomeScreen />);
    const pills = [1, 2, 3].map((index) => StyleSheet.flatten(view.getByTestId(`today-path-lesson-${index}`).props.style));
    expect(new Set(pills.map((pill) => pill.width)).size).toBe(1);
    expect(pills.map((pill) => pill.marginLeft)).toEqual([4, 36, 4]);
  });

  it('offers Start and Preview separately without expanding the lesson', async () => {
    const view = await render(<HomeScreen />);
    expect(view.getByText('A warm hello')).toBeTruthy();
    expect(view.getByText('Lesson 1 · 3 min')).toBeTruthy();
    await fireEvent.press(view.getByTestId('today-preview'));
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/scene/[id]', params: { id: 'plan-essentials-01', entry: 'preview' } });
    await fireEvent.press(view.getByTestId('today-next-step'));
    expect(mockRouterPush).toHaveBeenLastCalledWith({ pathname: '/scene/[id]', params: { id: 'plan-essentials-01', entry: 'start' } });
  });

  it('shows all due phrases in a separate row without displacing the current lesson', async () => {
    mockAppState.phrases = Array.from({ length: 7 }, (_, index) => ({ en: 'Hello', hi: 'नमस्ते' + index, latin: 'Namaste' }));
    const view = await render(<HomeScreen />);
    expect(view.getByText('7 phrases due')).toBeTruthy();
    expect(view.getByText('Review now')).toBeTruthy();
    expect(view.getByText('A warm hello')).toBeTruthy();
    await fireEvent.press(view.getByLabelText('Review 7 phrases'));
    expect(mockRouterPush).toHaveBeenCalledWith('/review');
  });

  it('offers unbookmarked review alongside Continue after a skipped speaking turn', async () => {
    mockAppState.phrases = [];
    mockAppState.sceneProgress = {
      chai: { completions: 1, weakPhrases: ['एक चाय दीजिए।'] },
      'plan-essentials-01': { completions: 0, lastBeatIndex: 2, attempt: savedAttempt(3, 1, [1]) },
    };
    const view = await render(<HomeScreen />);
    expect(view.getByText('Continue')).toBeTruthy();
    await fireEvent.press(view.getByLabelText('Review 1 phrase'));
    expect(mockRouterPush).toHaveBeenLastCalledWith('/review');
    await fireEvent.press(view.getByTestId('today-next-step'));
    expect(mockRouterPush).toHaveBeenLastCalledWith({ pathname: '/scene/[id]', params: { id: 'plan-essentials-01', entry: 'start' } });
  });

  it('keeps the review row available after today’s first review if another phrase is due', async () => {
    mockAppState.reviewStreakDays = [dateKey()];
    const view = await render(<HomeScreen />);
    const review = view.getByTestId('today-review');
    expect(review.props.accessibilityLabel).toBe('Review 1 phrase');
    expect(within(review).getByText('1 phrase due')).toBeTruthy();
    expect(StyleSheet.flatten(review.props.style).minHeight).toBeGreaterThanOrEqual(layout.touchTarget);
    await fireEvent.press(review);
    expect(mockRouterPush).toHaveBeenCalledWith('/review');
  });

  it.each([[320, 568], [375, 667], [360, 740], [393, 852], [430, 932]])('keeps the path clear of Asha at %i by %i points', async (width, height) => {
    mockAppState.reviewStreakDays = [dateKey()];
    const size = { ...Dimensions.get('window'), width, height, fontScale: 1 };
    const dimensions = jest.spyOn(Dimensions, 'get').mockReturnValue(size);
    try {
      const view = await render(<HomeScreen />);
      expect(view.getByTestId('today-next-step')).toBeTruthy();
      expect(view.getByTestId('today-review')).toBeTruthy();
      const list = StyleSheet.flatten(view.getByTestId('today-guided-plan-list').props.style);
      const bubble = StyleSheet.flatten(view.getByTestId('today-talk-with-asha').props.style);
      if (height < 800) {
        expect(list.marginBottom ?? 0).toBe(0);
        expect(bubble.position).not.toBe('absolute');
        const button = within(view.getByTestId('today-topbar')).getByTestId('today-talk-with-asha');
        await fireEvent.press(button);
        expect(mockRouterPush).toHaveBeenCalledWith('/live');
      } else {
        const row = StyleSheet.flatten(view.getByTestId('today-path-lesson-2').props.style);
        expect(spacing.gutter + row.marginLeft + row.maxWidth + spacing.sm).toBeLessThanOrEqual(width - bubble.right - bubble.width);
      }
    } finally {
      dimensions.mockRestore();
    }
  });

  it('separates the full-width review button from the first lesson at large text sizes', async () => {
    mockLargeText = true;
    mockAppState.reviewStreakDays = [dateKey()];
    const view = await render(<HomeScreen />);
    expect(view.getByTestId('today-review')).toBeTruthy();
    expect(within(view.getByTestId('today-next-card')).queryByTestId('today-review')).toBeNull();
  });

  it('skips review when nothing is due', async () => {
    mockAppState.phrases = [];
    const view = await render(<HomeScreen />);

    expect(view.getByText('Start lesson')).toBeTruthy();
    expect(view.queryByTestId('today-review')).toBeNull();
  });

  it('invites the learner to speak with Asha after the lesson', async () => {
    mockAppState.phrases = [];
    mockAppState.practiceHistory = [{ answers: 10, correct: 9, date: dateKey(), reviews: 0, seconds: 300 }];
    mockAppState.sceneProgress = { 'plan-essentials-01': { completions: 1 } };
    const view = await render(<HomeScreen />);

    expect(view.getByText('Say your name')).toBeTruthy();
    expect(view.getByText('Try today’s lesson lines out loud in a short chat with Asha.')).toBeTruthy();
    const nextStep = view.getByTestId('today-practice-asha');
    expect(within(nextStep).getByText('Practice with Asha')).toBeTruthy();
    expect(nextStep.props.accessibilityHint).toBe('Opens the Asha screen');

    await fireEvent.press(nextStep);
    expect(mockRouterPush).toHaveBeenCalledWith('/live');
  });

  it('sends the SPEAK step’s own action back to a minimized session too', async () => {
    mockAppState.phrases = [];
    mockAppState.practiceHistory = [{ answers: 10, correct: 9, date: dateKey(), reviews: 0, seconds: 300 }];
    mockAppState.sceneProgress = { 'plan-essentials-01': { completions: 1 } };
    mockAshaSession.available = true;
    mockAshaSession.minimized = true;
    mockAshaSession.status = 'ready';
    const view = await render(<HomeScreen />);

    await fireEvent.press(view.getByTestId('today-practice-asha'));

    expect(mockExpand).toHaveBeenCalledTimes(1);
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it('celebrates a finished day and still offers the next lesson', async () => {
    mockAppState.phrases = [];
    mockAppState.streak = 7;
    mockAppState.practice = { chaiDone: false, date: dateKey(), liveDone: true, seconds: 600 };
    mockAppState.practiceHistory = [{ answers: 10, correct: 9, date: dateKey(), reviews: 0, seconds: 600 }];
    mockAppState.sceneProgress = { 'plan-essentials-01': { completions: 1 } };
    const view = await render(<HomeScreen />);

    expect(view.getByText('Say your name')).toBeTruthy();
    expect(view.getByText('Shabaash!')).toBeTruthy();
    expect(view.getByText('Today’s practice is complete. 7 days in a row. More is optional.')).toBeTruthy();

    await fireEvent.press(view.getByTestId('today-next-step'));
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/scene/[id]', params: { id: 'plan-essentials-02', entry: 'start' } });
  });

  it('keeps the step’s button white on the rust card, with no other filled button', async () => {
    const view = await render(<HomeScreen />);

    expect(StyleSheet.flatten(view.getByTestId('today-next-card').props.style).backgroundColor).toBe(colors.brand);
    expect(StyleSheet.flatten(view.getByTestId('today-next-step').props.style).backgroundColor).toBe(colors.white);
    expect(StyleSheet.flatten(view.getByTestId('today-path-lesson-1').props.style).backgroundColor).toBe(colors.paperRaised);
    expect(StyleSheet.flatten(view.getByTestId('today-all-lessons').props.style).backgroundColor).toBeUndefined();
  });

  describe('first run', () => {
    beforeEach(() => {
      mockAppState.phrases = [];
      mockAppState.practice = { chaiDone: false, date: dateKey(), liveDone: false, seconds: 0 };
      mockAppState.streak = 0;
    });

    it('welcomes the learner with one first step and no streak chip or minutes', async () => {
      const view = await render(<HomeScreen />);

      expect(view.queryByTestId('today-streak')).toBeNull();
      expect(view.getByTestId('today-settings')).toBeTruthy();
      expect(view.getByTestId('today-goal-value').props.children).toBe('Your first Hindi lesson');
      expect(view.queryByTestId('today-ring-fill', { includeHiddenElements: true })).toBeNull();
      expect(view.getByTestId('today-next-step').props.accessibilityLabel).toBe('Start lesson, A warm hello, 3 min');
    });

    it('ends as soon as a lesson is started, and a 0-day streak then shows the chip', async () => {
      mockAppState.sceneProgress = { 'plan-essentials-01': { completions: 0, lastBeatIndex: 1, attempt: savedAttempt(3, 1) } };
      const view = await render(<HomeScreen />);

      expect(view.getByTestId('today-streak')).toBeTruthy();
      expect(view.queryByText('Your first Hindi lesson')).toBeNull();
    });
  });

  it('shows a See all lessons link beside Up next', async () => {
    const view = await render(<HomeScreen />);

    await fireEvent.press(view.getByTestId('today-all-lessons'));
    expect(mockRouterPush).toHaveBeenCalledWith('/lesson-plans');
  });

  it('advances the path to the next plan after the prior plan is complete', async () => {
    mockAppState.sceneProgress = essentialsDone(10);
    const view = await render(<HomeScreen />);

    expect(within(view.getByTestId('today-current-plan')).getByText('Plan 2')).toBeTruthy();
    expect(view.getByLabelText('Make a connection, plan 2 of 10, 0 of 10 lessons complete, 5 of 10 min today')).toBeTruthy();
  });

  it('offers Start instead of promising a turn from an obsolete lesson', async () => {
    mockAppState.sceneProgress = { 'plan-essentials-01': { completions: 0, lastBeatIndex: 1, attempt: savedAttempt(10, 1) } };
    const view = await render(<HomeScreen />);
    expect(view.getByText('Start lesson')).toBeTruthy();
    expect(view.getByText('Lesson 1 · 3 min')).toBeTruthy();
  });

  it('continues a later lesson after answering the first prompt and leaving before Continue', async () => {
    mockAppState.sceneProgress = { 'plan-essentials-03': { completions: 0, lastBeatIndex: 0, attempt: savedAttempt(7, 1) } };
    const view = await render(<HomeScreen />);
    await fireEvent.press(view.getByLabelText('Continue, Ask how someone is, Hear it'));
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/scene/[id]', params: { id: 'plan-essentials-03', entry: 'start' } });
  });

  it('keeps a completed course reviewable with no empty Up next heading', async () => {
    mockAppState.sceneProgress = Object.fromEntries(lessonPlans.flatMap(plan => plan.lessonIds.map(id => [id, { completions: 1 }])));
    const view = await render(<HomeScreen />);
    expect(view.queryByText('Up next')).toBeNull();
    expect(view.getByText('Review lesson')).toBeTruthy();
    expect(view.getByText('See all lessons')).toBeTruthy();
  });

  it('prioritizes the most recently practiced unfinished lesson and its plan', async () => {
    mockAppState.phrases = [];
    mockAppState.sceneProgress = {
      'plan-essentials-03': { completions: 0, lastBeatIndex: 2, attempt: savedAttempt(7, 2), lastPracticedAt: '2026-07-20T12:00:00.000Z' },
      'plan-connection-02': { completions: 0, lastBeatIndex: 1, attempt: savedAttempt(7, 1), lastPracticedAt: '2026-07-21T12:00:00.000Z' },
    };
    const view = await render(<HomeScreen />);

    expect(view.getByText('Continue')).toBeTruthy();
    expect(view.getByText('Lesson 2 · Hear it')).toBeTruthy();
    expect(view.getByText('Say you are new')).toBeTruthy();
    expect(view.getByLabelText('Make a connection, plan 2 of 10, 0 of 10 lessons complete, 5 of 10 min today')).toBeTruthy();
    await fireEvent.press(view.getByTestId('today-next-step'));
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/scene/[id]', params: { id: 'plan-connection-02', entry: 'start' } });
  });
});
