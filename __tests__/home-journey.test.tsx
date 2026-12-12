// Keep built-in journey fixtures independent of locally imported lessons.
jest.mock('../src/data/creator-lessons', () => ({ creatorLessons: [] }));

import { fireEvent, render, within } from '@testing-library/react-native';
import { Dimensions, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { lessonPlans } from '../src/data/lesson-plans';
import { getScene } from '../src/data/scenes';
import { dateKey } from '../src/lib/storage';
import { colors, layout, spacing } from '../src/theme';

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

import HomeScreen from '../src/app/(tabs)/index';

function essentialsDone(count: number) {
  return Object.fromEntries(Array.from({ length: count }, (_, index) => [
    `plan-essentials-${String(index + 1).padStart(2, '0')}`,
    { completions: 1 },
  ]));
}

/** Opens the current step's details under its pill. */
async function renderOpen() {
  const view = await render(<HomeScreen />);
  await fireEvent.press(view.getByTestId('today-next-row'));
  return view;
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
    expect(view.getByTestId('today-path-row-0')).toBeTruthy();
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
    expect(plan.props.accessibilityLabel).toBe('Start speaking, plan 1 of 10, 2 of 10 lessons complete');
    expect(view.getByTestId('today-goal-value').props.children.join('')).toBe('2 of 10 lessons · 5 of 10 min today');
    const fill = view.getByTestId('today-plan-segments', { includeHiddenElements: true }).children[0] as unknown as { props: { style: StyleProp<ViewStyle> } };
    expect(StyleSheet.flatten(fill.props.style)).toMatchObject({ backgroundColor: colors.brand, width: '20%' });

    await fireEvent.press(plan);
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/lesson-plans', params: { planId: 'essentials' } });
  });

  it('caps the minutes caption once the goal is passed', async () => {
    mockAppState.practice = { chaiDone: true, date: dateKey(), liveDone: true, seconds: 1200 };
    const view = await render(<HomeScreen />);

    expect(view.getByTestId('today-goal-value').props.children.join('')).toBe('0 of 10 lessons · 10+ min today');
  });

  it('keeps Asha one tap away as a floating portrait button', async () => {
    const view = await render(<HomeScreen />);

    const bubble = view.getByTestId('today-talk-with-asha');
    expect(bubble.props.accessibilityRole).toBe('button');
    expect(bubble.props.accessibilityLabel).toBe('Talk with Asha');
    expect(StyleSheet.flatten(bubble.props.style)).toMatchObject({ position: 'absolute', right: spacing.gutter });
    expect(view.getByTestId('today-asha-portrait', { includeHiddenElements: true })).toBeTruthy();

    await fireEvent.press(bubble);
    expect(mockRouterPush).toHaveBeenCalledWith('/live');
    expect(mockExpand).not.toHaveBeenCalled();
  });

  it('steps aside for the shared session’s own bubble while a live session is minimized', async () => {
    mockAshaSession.available = true;
    mockAshaSession.minimized = true;
    mockAshaSession.status = 'ready';
    const view = await render(<HomeScreen />);

    expect(view.queryByTestId('today-talk-with-asha')).toBeNull();
    expect(StyleSheet.flatten(view.getByTestId('today-guided-plan-list').props.style).marginBottom ?? 0).toBe(0);
  });

  it('lays the plan out as a path of Asha pills with the current lesson in rust', async () => {
    mockAppState.phrases = [];
    mockAppState.sceneProgress = essentialsDone(2);
    const plan = lessonPlans.find((item) => item.id === 'essentials')!;
    const view = await render(<HomeScreen />);

    expect(view.getByTestId('today-path').children).toHaveLength(plan.lessonIds.length);
    expect(view.getByTestId('today-path-lesson-0').props.accessibilityLabel).toBe(`Lesson 1, ${getScene(plan.lessonIds[0]!)!.title}, done`);
    expect(view.getByTestId('today-path-done-0')).toBeTruthy();
    expect(view.getByTestId('today-path-lesson-3').props.accessibilityLabel).toBe(`Lesson 4, ${getScene(plan.lessonIds[3]!)!.title}, later`);
    expect(view.queryByTestId('today-path-done-3')).toBeNull();
    // The current lesson is the rust pill, in its own place on the path.
    expect(view.queryByTestId('today-path-lesson-2')).toBeNull();
    const current = within(view.getByTestId('today-path-row-2')).getByTestId('today-next-row');
    expect(StyleSheet.flatten(current.props.style).backgroundColor).toBe(colors.brand);
    expect(within(current).getByText(getScene(plan.lessonIds[2]!)!.title)).toBeTruthy();

    // Any other lesson on the path opens from its pill.
    await fireEvent.press(view.getByTestId('today-path-lesson-0'));
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/scene/[id]', params: { id: plan.lessonIds[0] } });
    await fireEvent.press(view.getByTestId('today-path-lesson-3'));
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/scene/[id]', params: { id: plan.lessonIds[3] } });
  });

  it('connects the path and makes the current and upcoming states visible without changing the controls', async () => {
    mockAppState.phrases = [];
    const view = await render(<HomeScreen />);
    const lessons = lessonPlans.find((plan) => plan.id === 'essentials')!.lessonIds;
    const connectors = view.getAllByTestId(/^today-path-connector-\d+$/, { includeHiddenElements: true });
    expect(connectors.map((node) => node.props.testID)).toEqual(lessons.slice(1).map((_, index) => `today-path-connector-${index}`));
    expect(view.getByTestId('today-path-play', { includeHiddenElements: true })).toBeTruthy();
    expect(view.getByTestId('today-path-number-1', { includeHiddenElements: true })).toBeTruthy();
    expect(view.queryByTestId('today-next-card')).toBeNull();
  });

  it('gives every pill the same width and staggers them into a winding path', async () => {
    const view = await render(<HomeScreen />);

    const pills = ['today-next-row', 'today-path-lesson-1', 'today-path-lesson-2', 'today-path-lesson-3'].map((id) => StyleSheet.flatten(view.getByTestId(id).props.style));
    expect(new Set(pills.map((pill) => pill.width)).size).toBe(1);
    expect(pills.map((pill) => pill.marginLeft)).toEqual([64, 32, 0, 32]);
  });

  it('opens the current step’s details and start button from its pill, and closes them again', async () => {
    mockAppState.phrases = [];
    const view = await render(<HomeScreen />);

    const pill = view.getByTestId('today-next-row');
    expect(pill.props.accessibilityState).toEqual({ expanded: false });
    expect(view.queryByTestId('today-next-card')).toBeNull();
    expect(mockRouterPush).not.toHaveBeenCalled();

    await fireEvent.press(pill);
    expect(view.getByTestId('today-next-row').props.accessibilityState).toEqual({ expanded: true });
    expect(view.getByTestId('today-next-card')).toBeTruthy();
    expect(mockRouterPush).not.toHaveBeenCalled();

    await fireEvent.press(view.getByTestId('today-next-row'));
    expect(view.queryByTestId('today-next-card')).toBeNull();
  });

  it('starts the day with review when phrases are due and previews them', async () => {
    mockAppState.phrases = [
      { en: 'Hello', hi: 'नमस्ते', latin: 'namaste' },
      { en: 'Thank you', hi: 'धन्यवाद', latin: 'Dhanyavaad' },
      { en: 'How much is it?', hi: 'कितने का है?', latin: 'Kitne ka hai?' },
      { en: 'Water, please', hi: 'पानी, कृपया', latin: 'Paani, kripya' },
    ];
    const view = await renderOpen();

    const card = view.getByTestId('today-next-card');
    expect(within(card).getByText('STEP 1 OF 3 · REVIEW')).toBeTruthy();
    expect(within(view.getByTestId('today-next-row')).getByText('Review your phrases')).toBeTruthy();
    // The pill carries the review, so the round side button waits.
    expect(view.queryByTestId('today-review')).toBeNull();
    expect(within(card).getByText('4 phrases due. A quick recall keeps them fresh.')).toBeTruthy();
    const preview = view.getByTestId('today-review-preview');
    expect(preview.children).toHaveLength(3);
    expect(within(preview).queryByText('पानी, कृपया')).toBeNull();
    const lastChip = preview.children[2] as unknown as { props: { style: StyleProp<ViewStyle> } };
    expect(StyleSheet.flatten(lastChip.props.style).opacity).toBe(0.5);

    const start = view.getByTestId('today-next-step');
    expect(start.props.accessibilityLabel).toBe('Start review, Review your phrases, 5 of 10 min today');
    await fireEvent.press(start);
    expect(mockRouterPush).toHaveBeenCalledWith('/review');
  });

  it('previews romanized phrases and lesson word chips for Latin-script learners', async () => {
    Object.assign(mockAppState, { learnerProfile: { completed: true, scriptPreference: 'latin' } });
    try {
      const view = await renderOpen();
      const preview = view.getByTestId('today-review-preview');
      expect(within(preview).getByText(/^namaste$/i)).toBeTruthy();
      expect(within(preview).queryByText('नमस्ते')).toBeNull();
      await view.unmount();

      mockAppState.phrases = [];
      const lessonView = await renderOpen();
      const words = lessonView.getByTestId('today-lesson-words');
      const renderedWords = within(words).getAllByRole('text').map((node) => String(node.props.children));
      expect(renderedWords.length).toBeGreaterThan(0);
      expect(renderedWords.every((word) => !/[ऀ-ॿ]/u.test(word))).toBe(true);
    } finally {
      delete (mockAppState as { learnerProfile?: unknown }).learnerProfile;
    }
  });

  it('moves to the next lesson once review is done, from real scene data', async () => {
    mockAppState.reviewStreakDays = [dateKey()];
    const scene = getScene('plan-essentials-01')!;
    const view = await renderOpen();

    const card = view.getByTestId('today-next-card');
    expect(within(card).getByText('STEP 2 OF 3 · NEXT LESSON')).toBeTruthy();
    expect(within(view.getByTestId('today-next-row')).getByText('A warm hello')).toBeTruthy();
    // The subtitle names the phrase being taught instead of repeating the title.
    expect(within(card).getByText(`New phrase: “${scene.subtitle.replace(/[.!?]$/u, '')}”`)).toBeTruthy();
    for (const word of scene.words) expect(within(view.getByTestId('today-lesson-words')).getAllByText(word).length).toBeGreaterThanOrEqual(1);

    await fireEvent.press(view.getByTestId('today-next-step'));
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/scene/[id]', params: { id: 'plan-essentials-01' } });
  });

  it('offers due phrases on a round button beside the path once review is no longer the current step', async () => {
    mockAppState.reviewStreakDays = [dateKey()];
    const view = await render(<HomeScreen />);

    const review = view.getByTestId('today-review');
    expect(review.props.accessibilityLabel).toBe('Review 1 phrase');
    expect(within(review).getByText('1')).toBeTruthy();
    expect(StyleSheet.flatten(review.props.style)).toMatchObject({ width: layout.pathPillMinHeight, height: layout.pathPillMinHeight });
    // It sits in the free space beside the left-most pill.
    expect(within(view.getByTestId('today-path-row-2')).getByTestId('today-review')).toBeTruthy();

    await fireEvent.press(review);
    expect(mockRouterPush).toHaveBeenCalledWith('/review');
  });

  it.each([360, 393])('keeps the expanded step and review row above Asha at %i points', async (width) => {
    mockAppState.reviewStreakDays = [dateKey()];
    const size = { ...Dimensions.get('window'), width };
    const dimensions = jest.spyOn(Dimensions, 'get').mockReturnValue(size);
    try {
      const view = await renderOpen();
      expect(view.getByTestId('today-next-step')).toBeTruthy();
      expect(view.getByTestId('today-review')).toBeTruthy();
      const list = StyleSheet.flatten(view.getByTestId('today-guided-plan-list').props.style);
      const bubble = StyleSheet.flatten(view.getByTestId('today-talk-with-asha').props.style);
      expect(list.marginBottom ?? 0).toBeGreaterThanOrEqual(bubble.bottom + bubble.height);
    } finally {
      dimensions.mockRestore();
    }
  });

  it('separates the full-width review button from the first lesson at large text sizes', async () => {
    mockLargeText = true;
    mockAppState.reviewStreakDays = [dateKey()];
    const view = await render(<HomeScreen />);
    const review = StyleSheet.flatten(view.getByTestId('today-review').props.style);
    expect(review.marginBottom ?? 0).toBeGreaterThan(0);
  });

  it('skips review when nothing is due', async () => {
    mockAppState.phrases = [];
    const view = await renderOpen();

    expect(view.getByText('STEP 1 OF 2 · NEXT LESSON')).toBeTruthy();
    expect(view.queryByTestId('today-review-preview')).toBeNull();
    expect(view.queryByTestId('today-review')).toBeNull();
  });

  it('invites the learner to speak with Asha after the lesson', async () => {
    mockAppState.phrases = [];
    mockAppState.practiceHistory = [{ answers: 10, correct: 9, date: dateKey(), reviews: 0, seconds: 300 }];
    mockAppState.sceneProgress = { 'plan-essentials-01': { completions: 1 } };
    const view = await renderOpen();

    const card = view.getByTestId('today-next-card');
    expect(within(card).getByText('STEP 2 OF 2 · SPEAK')).toBeTruthy();
    expect(within(view.getByTestId('today-next-row')).getByText('Say it out loud')).toBeTruthy();
    expect(within(card).getByText('Try today’s lesson lines out loud in a short chat with Asha.')).toBeTruthy();
    const nextStep = view.getByTestId('today-next-step');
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
    const view = await renderOpen();

    await fireEvent.press(view.getByTestId('today-next-step'));

    expect(mockExpand).toHaveBeenCalledTimes(1);
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it('celebrates a finished day and still offers the next lesson', async () => {
    mockAppState.phrases = [];
    mockAppState.streak = 7;
    mockAppState.practice = { chaiDone: false, date: dateKey(), liveDone: true, seconds: 600 };
    mockAppState.practiceHistory = [{ answers: 10, correct: 9, date: dateKey(), reviews: 0, seconds: 600 }];
    mockAppState.sceneProgress = { 'plan-essentials-01': { completions: 1 } };
    const view = await renderOpen();

    expect(view.getByText('DONE FOR TODAY')).toBeTruthy();
    expect(view.getByText('Shabaash!')).toBeTruthy();
    expect(view.getByText('Today’s practice is complete. 7 days in a row. More is optional.')).toBeTruthy();

    await fireEvent.press(view.getByTestId('today-next-step'));
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/scene/[id]', params: { id: 'plan-essentials-02' } });
  });

  it('keeps the step’s button white on the rust card, with no other filled button', async () => {
    const view = await renderOpen();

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
      const view = await renderOpen();

      expect(view.queryByTestId('today-streak')).toBeNull();
      expect(view.getByTestId('today-settings')).toBeTruthy();
      expect(view.getByText('YOUR FIRST STEP')).toBeTruthy();
      expect(view.getByTestId('today-goal-value').props.children.join('')).toBe('0 of 10 lessons');
      expect(view.getByTestId('today-next-step').props.accessibilityLabel).toBe('Start lesson, A warm hello, about 4 min');
    });

    it('ends as soon as a lesson is started, and a 0-day streak then shows the chip', async () => {
      mockAppState.sceneProgress = { 'plan-essentials-01': { completions: 0, lastBeatIndex: 1 } };
      const view = await renderOpen();

      expect(view.getByTestId('today-streak')).toBeTruthy();
      expect(view.queryByText('YOUR FIRST STEP')).toBeNull();
    });
  });

  it('shows a See all lessons link under the path', async () => {
    const view = await render(<HomeScreen />);

    await fireEvent.press(view.getByTestId('today-all-lessons'));
    expect(mockRouterPush).toHaveBeenCalledWith('/lesson-plans');
  });

  it('advances the path to the next plan after the prior plan is complete', async () => {
    mockAppState.sceneProgress = essentialsDone(10);
    const view = await render(<HomeScreen />);

    expect(within(view.getByTestId('today-current-plan')).getByText('Plan 2')).toBeTruthy();
    expect(view.getByLabelText('Make a connection, plan 2 of 10, 0 of 10 lessons complete')).toBeTruthy();
  });

  it('prioritizes the most recently practiced unfinished lesson and its plan', async () => {
    mockAppState.phrases = [];
    mockAppState.sceneProgress = {
      'plan-essentials-03': { completions: 0, lastBeatIndex: 2, lastPracticedAt: '2026-07-20T12:00:00.000Z' },
      'plan-connection-02': { completions: 0, lastBeatIndex: 1, lastPracticedAt: '2026-07-21T12:00:00.000Z' },
    };
    const view = await renderOpen();

    expect(view.getByText('STEP 1 OF 2 · CONTINUE LESSON')).toBeTruthy();
    expect(view.getByText('Say you are new')).toBeTruthy();
    expect(view.getByLabelText('Make a connection, plan 2 of 10, lesson 2 in progress, 0 of 10 lessons complete')).toBeTruthy();
    // The rust pill sits where lesson 2 belongs on the path.
    expect(within(view.getByTestId('today-path-row-1')).getByTestId('today-next-row')).toBeTruthy();

    await fireEvent.press(view.getByTestId('today-next-step'));
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/scene/[id]', params: { id: 'plan-connection-02' } });
  });
});
