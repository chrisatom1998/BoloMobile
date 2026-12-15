// Keep built-in journey fixtures independent of locally imported lessons.
jest.mock('../src/data/creator-lessons', () => ({ creatorLessons: [] }));

import { render, within } from '@testing-library/react-native';
import { Dimensions, Platform, StyleSheet } from 'react-native';

import { layout, spacing } from '../src/theme';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));

let mockSafeAreaInsets = { bottom: 0, left: 0, right: 0, top: 59 };

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => mockSafeAreaInsets,
}));

let mockFirstRun = false;
let mockLargeText = false;

jest.mock('@/hooks/use-large-text-layout', () => ({
  useLargeTextLayout: () => mockLargeText,
}));

jest.mock('@/state/app-state', () => ({
  useAppState: () => ({
    duePhrases: [],
    goal: 5,
    hydrated: true,
    phrases: [],
    practice: { chaiDone: false, date: '2026-07-14', liveDone: false, seconds: 0 },
    // A past practice day keeps this fixture out of the first-run state, so the streak pill and ring render at 0.
    practiceHistory: mockFirstRun ? [] : [{ answers: 0, correct: 0, date: '2026-07-13', reviews: 0, seconds: 120 }],
    setGoal: jest.fn(),
    streak: 0,
  }),
}));

jest.mock('@/state/asha-voice-session', () => ({
  useAshaVoiceSession: () => ({ available: false, expand: jest.fn(), minimized: false, status: 'disconnected' }),
}));

import HomeScreen from '../src/app/(tabs)/index';

describe('home accessibility', () => {
  beforeEach(() => {
    const phone = { ...Dimensions.get('window'), width: 393, height: 852, fontScale: 1 };
    jest.spyOn(Dimensions, 'get').mockReturnValue(phone);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    mockFirstRun = false;
    mockLargeText = false;
  });

  it('gives every control on Today a 44 point target and a button role', async () => {
    const view = await render(<HomeScreen />);

    for (const id of ['today-plan-catalog', 'today-streak', 'today-settings', 'today-talk-with-asha', 'today-preview', 'today-next-step', 'today-path-lesson-1', 'today-all-lessons', 'today-current-plan']) {
      const control = view.getByTestId(id);
      const style = StyleSheet.flatten(control.props.style);
      expect(control.props.accessibilityRole).toBe('button');
      expect(style.minHeight ?? style.height).toBeGreaterThanOrEqual(layout.touchTarget);
    }
    expect(view.getByTestId('today-path').props.accessibilityRole).toBe('list');
  });

  it('hides the decorative progress ring from assistive tech and keeps the caption readable', async () => {
    const view = await render(<HomeScreen />);

    expect(view.queryByTestId('today-plan-segments')).toBeNull();
    const track = view.getByTestId('today-plan-segments', { includeHiddenElements: true });
    expect(track.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(StyleSheet.flatten(view.getByTestId('today-goal-value').props.style).fontSize).toBeGreaterThanOrEqual(12);
  });

  it('caps the top bar chips so large text cannot push Settings off screen', async () => {
    const view = await render(<HomeScreen />);

    expect(view.getByText('Plans').props.maxFontSizeMultiplier).toBe(layout.headerFontScaleCap);
    expect(StyleSheet.flatten(view.getByTestId('today-topbar').props.style).flexWrap).toBe('wrap');
  });

  it('drops the stagger at accessibility text sizes so each pill gets the full width', async () => {
    mockLargeText = true;
    const view = await render(<HomeScreen />);
    const connectors = view.getAllByTestId(/^today-path-connector-\d+$/, { includeHiddenElements: true });
    const offsets = connectors.map((node) => StyleSheet.flatten(node.props.style).marginLeft);
    expect(new Set(offsets).size).toBe(1);

    for (const index of [1, 2, 3]) {
      expect(StyleSheet.flatten(view.getByTestId(`today-path-lesson-${index}`).props.style)).toMatchObject({ marginLeft: 0, width: '100%' });
    }
  });

  it('places Asha in the toolbar without shrinking the lesson at large text sizes', async () => {
    mockLargeText = true;
    const view = await render(<HomeScreen />);
    const listStyle = StyleSheet.flatten(view.getByTestId('today-guided-plan-list').props.style);
    const shortcut = within(view.getByTestId('today-topbar')).getByTestId('today-talk-with-asha');
    expect(StyleSheet.flatten(shortcut.props.style)).toMatchObject({ width: layout.touchTarget, height: layout.touchTarget });
    expect(listStyle.marginBottom ?? 0).toBe(0);
  });

  it('keeps the iOS top padding at the list token with no tab bar inset', async () => {
    const view = await render(<HomeScreen />);
    expect(Platform.OS).toBe('ios');
    expect(StyleSheet.flatten(view.getByTestId('today-guided-plan-list').props.contentContainerStyle).paddingTop).toBe(spacing.lg);
  });

  it('insets Today below the fixed top tab bar on web and omits native-only accessible={false} props', async () => {
    const platformSpy = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      const view = await render(<HomeScreen />);
      const listStyle = StyleSheet.flatten(view.getByTestId('today-guided-plan-list').props.contentContainerStyle);
      expect(listStyle.paddingTop).toBe(spacing.lg + layout.webTabBarInset);
      // Room for the floating Asha button under the last pill.
      const viewport = StyleSheet.flatten(view.getByTestId('today-guided-plan-list').props.style);
      expect((viewport.marginBottom ?? 0) + listStyle.paddingBottom).toBeGreaterThan(spacing.xxl);

      const portrait = view.getByTestId('today-asha-portrait', { includeHiddenElements: true });
      expect(portrait.props.accessible).toBeUndefined();
      expect(portrait.props['aria-hidden']).toBe(true);
    } finally {
      platformSpy.restore();
    }
  });

  it.each([49, 83])('avoids counting the %ipt iOS tab bar twice when it is already in the safe area', async (bottom) => {
    const previous = mockSafeAreaInsets;
    mockSafeAreaInsets = { ...previous, bottom };
    try {
      const view = await render(<HomeScreen />);
      const bubble = StyleSheet.flatten(view.getByTestId('today-talk-with-asha').props.style);
      expect(bubble.bottom).toBeGreaterThanOrEqual(bottom);
      expect(bubble.bottom).toBeLessThanOrEqual(bottom + spacing.xxl);
    } finally {
      mockSafeAreaInsets = previous;
    }
  });

  it('adds bottom tab-bar and safe-area clearance on iOS and Android so bottom controls stay reachable', async () => {
    mockSafeAreaInsets = { bottom: 34, left: 0, right: 0, top: 59 };
    try {
      const iosView = await render(<HomeScreen />);
      const iosList = iosView.getByTestId('today-guided-plan-list').props;
      expect((StyleSheet.flatten(iosList.style).marginBottom ?? 0) + StyleSheet.flatten(iosList.contentContainerStyle).paddingBottom).toBeGreaterThanOrEqual(34 + 64 + spacing.xxl);

      const androidSpy = jest.replaceProperty(Platform, 'OS', 'android');
      mockSafeAreaInsets = { bottom: 48, left: 0, right: 0, top: 24 };
      try {
        const androidView = await render(<HomeScreen />);
        const androidList = androidView.getByTestId('today-guided-plan-list').props;
        expect((StyleSheet.flatten(androidList.style).marginBottom ?? 0) + StyleSheet.flatten(androidList.contentContainerStyle).paddingBottom).toBeGreaterThanOrEqual(48 + 64 + spacing.xxl);
      } finally {
        androidSpy.restore();
      }
    } finally {
      mockSafeAreaInsets = { bottom: 0, left: 0, right: 0, top: 59 };
    }
  });

  it('shows only the Settings button beside the plan chip on first run', async () => {
    mockFirstRun = true;
    const view = await render(<HomeScreen />);

    expect(view.queryByTestId('today-streak')).toBeNull();
    expect(view.getByTestId('today-topbar-actions').children).toHaveLength(1);
  });
});
