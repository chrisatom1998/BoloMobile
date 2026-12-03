import { act, render } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';

import { layout, spacing } from '../src/theme';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

jest.mock('@/lib/app-alert', () => ({ showAppAlert: jest.fn() }));

const mockAppState = {
  learnerProfile: {
    completed: true,
    level: 'new',
    microphoneTested: false,
    primaryGoal: 'conversation',
    responseLanguage: 'en',
    scriptPreference: 'both',
  },
  phrases: [],
  practiceHistory: [
    // 2026-10-25 is the 7th day of the window on 2026-10-31, and drops out on 2026-11-01.
    { date: '2026-10-25', seconds: 300, correct: 2, answers: 2, reviews: 1 },
    { date: '2026-10-31', seconds: 600, correct: 4, answers: 4, reviews: 2 },
  ],
  reviewStreak: 1,
  sceneProgress: {},
  streak: 1,
};

jest.mock('@/state/app-state', () => ({
  useAppStateValue: () => mockAppState,
}));

import ProgressScreen from '../src/app/(tabs)/progress';

describe('ProgressScreen midnight rollover and web layout', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('recomputes the 7-day chart and weekly totals once the calendar day rolls over while mounted', async () => {
    jest.useFakeTimers({ now: new Date(2026, 9, 31, 23, 59, 59) });
    const view = await render(<ProgressScreen />);

    // On 2026-10-31, both 2026-10-25 (5 min) and 2026-10-31 (10 min) fall in the 7-day window.
    expect(view.getByTestId('progress-week-total').props.accessibilityLabel).toBe('15 minutes practiced in the last 7 days');
    expect(view.getByText('3 phrase reviews')).toBeTruthy();

    // The calendar-day hook refreshes one second after midnight into 2026-11-01.
    await act(async () => {
      jest.advanceTimersByTime(3_000);
    });

    // 2026-10-25 has now fallen outside the 7-day window, leaving only 2026-10-31's 10 min and 2 reviews.
    expect(view.getByTestId('progress-week-total').props.accessibilityLabel).toBe('10 minutes practiced in the last 7 days');
    expect(view.getByText('2 phrase reviews')).toBeTruthy();

    await view.unmount();
  });

  it('insets Progress below the fixed top tab bar on web and omits native-only accessible={false}', async () => {
    const platformSpy = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      const view = await render(<ProgressScreen />);
      const scrollStyle = StyleSheet.flatten(view.getByTestId('progress-scroll').props.contentContainerStyle);
      expect(scrollStyle.paddingTop).toBe(spacing.lg + layout.webTabBarInset);

      const watermark = view.getByText('बोलो', { includeHiddenElements: true });
      expect(watermark.props.accessible).toBeUndefined();
      expect(watermark.props['aria-hidden']).toBe(true);
    } finally {
      platformSpy.restore();
    }
  });
});
