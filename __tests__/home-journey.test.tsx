// Keep built-in journey fixtures independent of locally imported lessons.
jest.mock('../src/data/creator-lessons', () => ({ creatorLessons: [] }));

import { fireEvent, render, within } from '@testing-library/react-native';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { lessonPlans } from '../src/data/lesson-plans';
import { getScene } from '../src/data/scenes';
import { dateKey } from '../src/lib/storage';
import { colors, layout } from '../src/theme';

const mockRouterPush = jest.fn();
const mockSetGoal = jest.fn();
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

jest.mock('@/hooks/use-large-text-layout', () => ({
  useLargeTextLayout: () => false,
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

describe('HomeScreen primary journey', () => {
  beforeEach(() => {
    jest.clearAllMocks();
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

  it('shows the plan chip, the streak chip and Settings in the top bar', async () => {
    const view = await render(<HomeScreen />);

    expect(view.getByTestId('today-topbar').children).toHaveLength(2);
    expect(within(view.getByTestId('today-plan-catalog')).getByText('Plan 01')).toBeTruthy();
    expect(within(view.getByTestId('today-streak')).getByText('2')).toBeTruthy();
    for (const id of ['today-plan-catalog', 'today-streak', 'today-settings']) {
      expect(StyleSheet.flatten(view.getByTestId(id).props.style).minHeight).toBeGreaterThanOrEqual(layout.touchTarget);
    }

    await fireEvent.press(view.getByLabelText('Settings'));
    expect(mockRouterPush).toHaveBeenCalledWith('/settings');
    await fireEvent.press(view.getByTestId('today-plan-catalog'));
    expect(mockRouterPush).toHaveBeenCalledWith('/lesson-plans');
    await fireEvent.press(view.getByLabelText('2 day practice streak'));
    expect(mockRouterPush).toHaveBeenCalledWith('/progress');
  });

  it('heads the path with the current plan, its progress and today’s minutes', async () => {
    mockAppState.phrases = [];
    mockAppState.sceneProgress = essentialsDone(2);
    const view = await render(<HomeScreen />);

    const plan = view.getByTestId('today-current-plan');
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

  it('keeps Asha one tap away in a compact row', async () => {
    const view = await render(<HomeScreen />);

    const row = view.getByTestId('today-talk-with-asha');
    expect(row.props.accessibilityRole).toBe('button');
    expect(within(row).getByText('Talk with Asha')).toBeTruthy();
    expect(within(row).getByText('Ready when you are')).toBeTruthy();
    expect(view.getAllByText('Talk with Asha')).toHaveLength(1);
    expect(view.queryByTestId('today-asha-status')).toBeNull();

    await fireEvent.press(row);
    expect(mockRouterPush).toHaveBeenCalledWith('/live');
    expect(mockExpand).not.toHaveBeenCalled();
  });

  it('expands a minimized shared session instead of pushing a second Asha screen', async () => {
    mockAshaSession.available = true;
    mockAshaSession.minimized = true;
    mockAshaSession.status = 'ready';
    const view = await render(<HomeScreen />);

    await fireEvent.press(view.getByTestId('today-talk-with-asha'));

    expect(mockExpand).toHaveBeenCalledTimes(1);
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it('mirrors the shared session status in the Asha row', async () => {
    mockAshaSession.available = true;
    mockAshaSession.status = 'responding';
    const view = await render(<HomeScreen />);

    const row = view.getByTestId('today-talk-with-asha');
    expect(within(row).getByText('Asha is speaking')).toBeTruthy();
    expect(view.getByTestId('today-asha-status').props.children).toBe('SPEAKING');
    expect(view.queryByText('Ready when you are')).toBeNull();
  });

  it('lays the plan out as a path with the current lesson opened in place', async () => {
    mockAppState.phrases = [];
    mockAppState.sceneProgress = essentialsDone(2);
    const plan = lessonPlans.find((item) => item.id === 'essentials')!;
    const view = await render(<HomeScreen />);

    const path = view.getByTestId('today-path');
    expect(path.children).toHaveLength(plan.lessonIds.length);
    expect(view.getByTestId('today-path-lesson-0').props.accessibilityLabel).toBe(`Lesson 1, ${getScene(plan.lessonIds[0]!)!.title}, done`);
    expect(view.getByTestId('today-path-lesson-3').props.accessibilityLabel).toBe(`Lesson 4, ${getScene(plan.lessonIds[3]!)!.title}, later`);
    // The current lesson is the card, not a pill.
    expect(view.queryByTestId('today-path-lesson-2')).toBeNull();
    expect((path.children[2] as unknown as { props: { testID?: string } }).props.testID).toBe('today-next-card');
    expect(StyleSheet.flatten(view.getByTestId('today-next-card').props.style).backgroundColor).toBe(colors.brand);

    // Any lesson on the path opens from its pill.
    await fireEvent.press(view.getByTestId('today-path-lesson-0'));
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/scene/[id]', params: { id: plan.lessonIds[0] } });
    await fireEvent.press(view.getByTestId('today-path-lesson-3'));
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/scene/[id]', params: { id: plan.lessonIds[3] } });
  });

  it('staggers the pills into a winding path', async () => {
    const view = await render(<HomeScreen />);

    const insets = [1, 2, 3, 4].map((index) => StyleSheet.flatten(view.getByTestId(`today-path-lesson-${index}`).props.style).marginLeft);
    expect(new Set(insets).size).toBeGreaterThan(1);
  });

  it('starts the day with review when phrases are due and previews them', async () => {
    mockAppState.phrases = [
      { en: 'Hello', hi: 'नमस्ते', latin: 'namaste' },
      { en: 'Thank you', hi: 'धन्यवाद', latin: 'Dhanyavaad' },
      { en: 'How much is it?', hi: 'कितने का है?', latin: 'Kitne ka hai?' },
      { en: 'Water, please', hi: 'पानी, कृपया', latin: 'Paani, kripya' },
    ];
    const view = await render(<HomeScreen />);

    const card = view.getByTestId('today-next-card');
    expect(within(card).getByText('STEP 1 OF 3 · REVIEW')).toBeTruthy();
    expect(within(card).getByText('Review your phrases')).toBeTruthy();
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
      const view = await render(<HomeScreen />);
      const preview = view.getByTestId('today-review-preview');
      expect(within(preview).getByText(/^namaste$/i)).toBeTruthy();
      expect(within(preview).queryByText('नमस्ते')).toBeNull();
      await view.unmount();

      mockAppState.phrases = [];
      const lessonView = await render(<HomeScreen />);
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
    const view = await render(<HomeScreen />);

    const card = view.getByTestId('today-next-card');
    expect(within(card).getByText('STEP 2 OF 3 · NEXT LESSON')).toBeTruthy();
    expect(within(card).getByText('A warm hello')).toBeTruthy();
    // The subtitle names the phrase being taught instead of repeating the title.
    expect(within(card).getByText(`New phrase: “${scene.subtitle.replace(/[.!?]$/u, '')}”`)).toBeTruthy();
    for (const word of scene.words) expect(within(view.getByTestId('today-lesson-words')).getAllByText(word).length).toBeGreaterThanOrEqual(1);

    await fireEvent.press(view.getByTestId('today-next-step'));
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/scene/[id]', params: { id: 'plan-essentials-01' } });
  });

  it('skips review when nothing is due', async () => {
    mockAppState.phrases = [];
    const view = await render(<HomeScreen />);

    expect(view.getByText('STEP 1 OF 2 · NEXT LESSON')).toBeTruthy();
    expect(view.queryByTestId('today-review-preview')).toBeNull();
  });

  it('invites the learner to speak with Asha after the lesson', async () => {
    mockAppState.phrases = [];
    mockAppState.practiceHistory = [{ answers: 10, correct: 9, date: dateKey(), reviews: 0, seconds: 300 }];
    mockAppState.sceneProgress = { 'plan-essentials-01': { completions: 1 } };
    const view = await render(<HomeScreen />);

    const card = view.getByTestId('today-next-card');
    expect(within(card).getByText('STEP 2 OF 2 · SPEAK')).toBeTruthy();
    expect(within(card).getByText('Say it out loud')).toBeTruthy();
    expect(within(card).getByText('Try today’s lesson lines out loud in a short chat with Asha.')).toBeTruthy();
    // "Practice", not "Talk": the Asha row above owns that verb.
    const nextStep = view.getByTestId('today-next-step');
    expect(within(nextStep).getByText('Practice with Asha')).toBeTruthy();
    expect(nextStep.props.accessibilityHint).toBe('Opens the Asha screen');
    expect(view.getAllByText('Talk with Asha')).toHaveLength(1);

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
    const view = await render(<HomeScreen />);

    expect(view.getByText('DONE FOR TODAY')).toBeTruthy();
    expect(view.getByText('Shabaash!')).toBeTruthy();
    expect(view.getByText('Today’s practice is complete. 7 days in a row. More is optional.')).toBeTruthy();

    await fireEvent.press(view.getByTestId('today-next-step'));
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/scene/[id]', params: { id: 'plan-essentials-02' } });
  });

  it('keeps the card’s button the only filled action, in white on the rust card', async () => {
    const view = await render(<HomeScreen />);

    expect(StyleSheet.flatten(view.getByTestId('today-next-step').props.style).backgroundColor).toBe(colors.white);
    expect(StyleSheet.flatten(view.getByTestId('today-talk-with-asha').props.style).backgroundColor).toBe(colors.paperRaised);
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
      expect(view.getByText('YOUR FIRST STEP')).toBeTruthy();
      expect(view.getByText('Welcome to Bolo. Say hello any time.')).toBeTruthy();
      expect(view.getByTestId('today-goal-value').props.children.join('')).toBe('0 of 10 lessons');
      expect(view.getByTestId('today-next-step').props.accessibilityLabel).toBe('Start lesson, A warm hello, about 4 min');
    });

    it('ends as soon as a lesson is started, and a 0-day streak then shows the chip', async () => {
      mockAppState.sceneProgress = { 'plan-essentials-01': { completions: 0, lastBeatIndex: 1 } };
      const view = await render(<HomeScreen />);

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

    expect(within(view.getByTestId('today-plan-catalog')).getByText('Plan 02')).toBeTruthy();
    expect(view.getByLabelText('Make a connection, plan 2 of 10, 0 of 10 lessons complete')).toBeTruthy();
  });

  it('prioritizes the most recently practiced unfinished lesson and its plan', async () => {
    mockAppState.phrases = [];
    mockAppState.sceneProgress = {
      'plan-essentials-03': { completions: 0, lastBeatIndex: 2, lastPracticedAt: '2026-07-20T12:00:00.000Z' },
      'plan-connection-02': { completions: 0, lastBeatIndex: 1, lastPracticedAt: '2026-07-21T12:00:00.000Z' },
    };
    const view = await render(<HomeScreen />);

    expect(view.getByText('STEP 1 OF 2 · CONTINUE LESSON')).toBeTruthy();
    expect(view.getByText('Say you are new')).toBeTruthy();
    expect(view.getByLabelText('Make a connection, plan 2 of 10, lesson 2 in progress, 0 of 10 lessons complete')).toBeTruthy();
    // The card sits where lesson 2 belongs on the path.
    expect((view.getByTestId('today-path').children[1] as unknown as { props: { testID?: string } }).props.testID).toBe('today-next-card');

    await fireEvent.press(view.getByTestId('today-next-step'));
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/scene/[id]', params: { id: 'plan-connection-02' } });
  });
});
