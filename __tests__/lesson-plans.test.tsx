import { act, fireEvent, render } from '@testing-library/react-native';
import { Dimensions, Platform, StyleSheet } from 'react-native';

import LessonPlansScreen from '../src/app/lesson-plans';
import type { SceneAttempt } from '../src/state/app-state-types';

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
// Keep built-in journey fixtures independent of locally imported lessons.
jest.mock('../src/data/creator-lessons', () => ({ creatorLessons: [] }));

let mockSafeAreaInsets = { bottom: 0, left: 0, right: 0, top: 0 };

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => mockSafeAreaInsets,
}));

const mockRouterPush = jest.fn();
const mockRouterReplace = jest.fn();
let mockPlanId: string | undefined = 'essentials';
let mockFocusPlanId: string | undefined;
let mockSceneProgress: Record<string, {
  attempt?: SceneAttempt;
  completions: number;
  lastBeatIndex?: number;
  lastPracticedAt?: string | null;
}> = {};

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ planId: mockPlanId }),
  useRouter: () => ({ back: jest.fn(), canGoBack: () => false, push: mockRouterPush, replace: mockRouterReplace }),
}));

jest.mock('@/components/journal-chrome', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { Text, View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    JournalDisplay: ({ children, ...props }: { children: React.ReactNode }) => React.createElement(Text, props, children),
    JournalKicker: ({ children, ...props }: { children: React.ReactNode }) => React.createElement(Text, props, children),
    JournalMotif: ({ accessibilityLabel }: { accessibilityLabel?: string }) => React.createElement(View, { accessibilityLabel }),
  };
});

jest.mock('@/state/app-state', () => ({
  useAppState: () => ({ learnerProfile: { focusPlanId: mockFocusPlanId }, sceneProgress: mockSceneProgress }),
}));

function attempt(total: number, turns = 7): SceneAttempt {
  return { id: 'attempt', total, correct: total, score: total * 50, seconds: 30, weakPhrases: [], answeredBeatIndex: total - 1, turns };
}

describe('lesson plan navigation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSafeAreaInsets = { bottom: 0, left: 0, right: 0, top: 0 };
    mockPlanId = 'essentials';
    mockFocusPlanId = undefined;
    mockSceneProgress = {};
  });

  it('opens a plan and exposes its ten ordered lessons', async () => {
    const view = await render(<LessonPlansScreen />);

    expect(view.getByText('Start speaking')).toBeTruthy();
    expect(view.getByText('A warm hello')).toBeTruthy();
    expect(view.getByLabelText('A warm hello, lesson 1 of 10, Next lesson')).toBeTruthy();

    await fireEvent.press(view.getByLabelText('A warm hello, lesson 1 of 10, Next lesson'));
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/scene/[id]', params: { id: 'plan-essentials-01' } });

    await fireEvent.press(view.getByLabelText('Back to all lesson plans'));
    expect(mockRouterReplace).toHaveBeenCalledWith('/lesson-plans');
  });

  it('shows plans on the index and routes plan selection to its detail screen', async () => {
    mockPlanId = undefined;
    const view = await render(<LessonPlansScreen />);

    expect(view.getByLabelText('10 ordered lesson plans')).toBeTruthy();
    expect(view.getByText('Plan 01 · Up next')).toBeTruthy();
    expect(view.getByText('Start plan →')).toBeTruthy();
    expect(view.getByTestId('lesson-plan-essentials').props.accessibilityState).toMatchObject({ selected: true });
    expect(view.getByTestId('lesson-plan-connection').props.accessibilityState).toMatchObject({ selected: false });
    expect(view.queryByText(/Open lessons · next is/u)).toBeNull();
    await fireEvent.press(view.getByLabelText('Start speaking, plan 1 of 10, Up next, 0 of 10 lessons complete'));
    expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/lesson-plans', params: { planId: 'essentials' } });
  });

  it('marks the plan containing the active lesson as in progress and offers Continue plan', async () => {
    mockPlanId = undefined;
    mockSceneProgress = {
      'plan-connection-02': {
        attempt: attempt(3),
        completions: 0,
        lastBeatIndex: 3,
        lastPracticedAt: '2026-07-28T12:00:00.000Z',
      },
    };

    const view = await render(<LessonPlansScreen />);

    expect(view.getByText('Plan 02 · In progress · Lesson 2')).toBeTruthy();
    expect(view.getByText('Continue plan →')).toBeTruthy();
    expect(view.getByTestId('lesson-plan-connection').props.accessibilityState).toMatchObject({ selected: true });
    expect(view.getByLabelText('Make a connection, plan 2 of 10, In progress · Lesson 2, 0 of 10 lessons complete')).toBeTruthy();
  });

  it('returns an active lesson to its saved in-progress row on plan detail', async () => {
    mockSceneProgress = {
      'plan-essentials-02': {
        attempt: attempt(2),
        completions: 0,
        lastBeatIndex: 2,
        lastPracticedAt: '2026-07-28T12:00:00.000Z',
      },
    };

    const view = await render(<LessonPlansScreen />);

    expect(view.getByText('Continue: lesson 2 · Say your name')).toBeTruthy();
    expect(view.getByLabelText('Say your name, lesson 2 of 10, In progress')).toBeTruthy();
  });

  it('shows the selected plan’s saved turn even after practicing elsewhere more recently', async () => {
    mockPlanId = undefined;
    mockFocusPlanId = 'essentials';
    mockSceneProgress = {
      'plan-essentials-02': { completions: 0, lastBeatIndex: 0, attempt: attempt(1), lastPracticedAt: '2026-07-27T12:00:00.000Z' },
      'plan-connection-02': { completions: 0, lastBeatIndex: 2, attempt: attempt(2), lastPracticedAt: '2026-07-28T12:00:00.000Z' },
    };
    const view = await render(<LessonPlansScreen />);
    expect(view.getByText('Plan 01 · In progress · Lesson 2')).toBeTruthy();
    expect(view.getByText('Continue plan →')).toBeTruthy();

    mockPlanId = 'essentials';
    await view.rerender(<LessonPlansScreen />);
    expect(view.getByText('Continue: lesson 2 · Say your name')).toBeTruthy();
  });

  it('does not mark outdated or position-only saves as resumable', async () => {
    mockSceneProgress = {
      'plan-essentials-02': { completions: 0, lastBeatIndex: 2, attempt: attempt(2, 10) },
      'plan-essentials-03': { completions: 0, lastBeatIndex: 1 },
    };
    const view = await render(<LessonPlansScreen />);
    expect(view.getByText('Next: lesson 1 · A warm hello')).toBeTruthy();
    expect(view.queryByText(/^Continue:/u)).toBeNull();
  });

  it('stacks list and detail headings at accessibility text sizes', async () => {
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    await act(async () => Dimensions.set({ screen: { ...screen, fontScale: 2 }, window: { ...window, fontScale: 2 } }));

    try {
      mockPlanId = undefined;
      const view = await render(<LessonPlansScreen />);
      expect(StyleSheet.flatten(view.getByTestId('lesson-plans-heading').props.style)).toMatchObject({ alignItems: 'stretch', flexDirection: 'column' });
      expect(StyleSheet.flatten(view.getByText('One path, 100 small wins.').props.style).maxWidth).toBe('100%');

      mockPlanId = 'essentials';
      await view.rerender(<LessonPlansScreen />);
      expect(StyleSheet.flatten(view.getByTestId('lesson-plan-detail-heading').props.style)).toMatchObject({ alignItems: 'stretch', flexDirection: 'column' });
      expect(StyleSheet.flatten(view.getByText('Start speaking').props.style).maxWidth).toBe('100%');
    }
    finally {
      await act(async () => Dimensions.set({ screen, window }));
    }
  });

  it('adds Android bottom safe-area inset on both Lesson Plans index and detail scroll views', async () => {
    const originalOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    mockSafeAreaInsets = { bottom: 48, left: 0, right: 0, top: 0 };
    try {
      mockPlanId = undefined;
      const view = await render(<LessonPlansScreen />);
      expect(StyleSheet.flatten(view.getByTestId('lesson-plans-scroll').props.contentContainerStyle).paddingBottom).toBe(80);

      mockPlanId = 'essentials';
      await view.rerender(<LessonPlansScreen />);
      expect(StyleSheet.flatten(view.getByTestId('lesson-plan-detail-scroll').props.contentContainerStyle).paddingBottom).toBe(80);
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
    }
  });
});
