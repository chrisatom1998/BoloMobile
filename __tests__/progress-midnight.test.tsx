import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Dimensions, Platform, StyleSheet } from 'react-native';

import { layout, maxContentWidth, spacing } from '../src/theme';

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
import { showAppAlert } from '@/lib/app-alert';

const showAppAlertMock = showAppAlert as jest.MockedFunction<typeof showAppAlert>;

describe('ProgressScreen midnight rollover and web layout', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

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
      expect(StyleSheet.flatten(view.getByTestId('progress-content').props.style)).toMatchObject({ maxWidth: maxContentWidth });
    } finally {
      platformSpy.restore();
    }
  });

  it('stacks the 7-day heading and presents readable daily totals at accessibility text sizes', async () => {
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    jest.useFakeTimers({ now: new Date(2026, 9, 31, 23, 59, 59) });
    await act(async () => Dimensions.set({ screen: { ...screen, fontScale: 2 }, window: { ...window, fontScale: 2 } }));
    try {
      const view = await render(<ProgressScreen />);
      expect(StyleSheet.flatten(view.getByTestId('progress-week-heading').props.style)).toMatchObject({ flexDirection: 'column', alignItems: 'flex-start' });
      expect(StyleSheet.flatten(view.getByTestId('progress-week-total').props.style)).toMatchObject({ textAlign: 'left' });
      expect(view.getByTestId('progress-week-list')).toBeTruthy();
      expect(view.getByLabelText('Today, 10 minutes')).toBeTruthy();
      expect(view.getByText('10 min')).toBeTruthy();
      expect(view.queryAllByTestId('progress-day-bar')).toHaveLength(0);
      await view.unmount();
    } finally {
      await act(async () => Dimensions.set({ screen, window }));
    }
  });

  it('ignores AbortError when cancelling Web Share and falls back to clipboard when Web Share is unavailable', async () => {
    const platformSpy = jest.replaceProperty(Platform, 'OS', 'web');
    const originalNavigator = globalThis.navigator;
    try {
      // 1) Web Share cancel (AbortError): no error alert, no clipboard fallback.
      const abortError = Object.assign(new Error('Share canceled'), { name: 'AbortError' });
      const shareMock = jest.fn().mockRejectedValue(abortError);
      const writeTextMock = jest.fn().mockResolvedValue(undefined);
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { share: shareMock, clipboard: { writeText: writeTextMock } },
      });

      const view = await render(<ProgressScreen />);
      await fireEvent.press(view.getByLabelText('Share progress'));
      await waitFor(() => expect(shareMock).toHaveBeenCalledTimes(1));
      expect(writeTextMock).not.toHaveBeenCalled();
      expect(showAppAlertMock).not.toHaveBeenCalled();

      // 2) Web Share unavailable + clipboard succeeds: copies summary and shows inline confirmation, no alert.
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { clipboard: { writeText: writeTextMock } },
      });
      await fireEvent.press(view.getByLabelText('Share progress'));
      await waitFor(() => expect(writeTextMock).toHaveBeenCalledTimes(1));
      expect(writeTextMock).toHaveBeenCalledWith(expect.stringContaining('Bolo'));
      expect(view.getByTestId('progress-share-feedback')).toHaveTextContent('Progress copied to clipboard.');
      expect(showAppAlertMock).not.toHaveBeenCalled();

      // 3) Web Share unavailable + clipboard fails: alerts user.
      const failingWriteText = jest.fn().mockRejectedValue(new Error('Clipboard denied'));
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { clipboard: { writeText: failingWriteText } },
      });
      await fireEvent.press(view.getByLabelText('Share progress'));
      await waitFor(() => expect(showAppAlertMock).toHaveBeenCalledWith('Could not share your progress', 'Clipboard denied'));

      await view.unmount();
    } finally {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: originalNavigator });
      platformSpy.restore();
    }
  });
});
