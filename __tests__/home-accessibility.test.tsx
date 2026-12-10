// Keep built-in journey fixtures independent of locally imported lessons.
jest.mock('../src/data/creator-lessons', () => ({ creatorLessons: [] }));

import { act, fireEvent, render, within } from '@testing-library/react-native';
import { Dimensions, Platform, StyleSheet } from 'react-native';

import { colors, layout, spacing } from '../src/theme';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));

let mockSafeAreaInsets = { bottom: 0, left: 0, right: 0, top: 59 };

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => mockSafeAreaInsets,
}));

let mockFirstRun = false;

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
  it('provides 44 point targets and selected state for compact controls', async () => {
    const view = await render(<HomeScreen />);
    const settings = view.getByLabelText('Settings');
    const streak = view.getByLabelText('0 day practice streak');
    const portrait = view.getByTestId('today-asha-portrait');
    const talk = view.getByTestId('today-talk-with-asha');
    const nextRow = view.getByTestId('today-next-row');
    const nextToggle = view.getByTestId('today-next-toggle');
    const topbar = view.getByTestId('today-topbar');

    expect(StyleSheet.flatten(settings.props.style).minHeight).toBeGreaterThanOrEqual(44);
    expect(StyleSheet.flatten(settings.props.style).minWidth).toBeGreaterThanOrEqual(44);
    expect(StyleSheet.flatten(streak.props.style).minHeight).toBeGreaterThanOrEqual(44);
    expect(portrait.props.accessibilityRole).toBeUndefined();
    expect(talk.props.accessibilityRole).toBe('button');
    expect(StyleSheet.flatten(talk.props.style).minHeight).toBeGreaterThanOrEqual(44);
    // The row body is the step action; the chevron beside it is a separate 44pt expand control.
    expect(StyleSheet.flatten(nextRow.props.style).minHeight).toBe(layout.nextRowMinHeight);
    expect(StyleSheet.flatten(nextRow.props.style).minHeight).toBeGreaterThanOrEqual(44);
    expect(nextRow.props.accessibilityRole).toBe('button');
    expect(nextRow.props.accessibilityState?.expanded).toBeUndefined();
    expect(nextRow.props.accessibilityLabel).toBe('Start lesson, A warm hello, 0 of 5 min today');
    expect(nextRow.props.accessibilityHint).toBe('Starts the lesson');
    expect(StyleSheet.flatten(nextToggle.props.style).width).toBeGreaterThanOrEqual(44);
    expect(StyleSheet.flatten(nextToggle.props.style).height).toBeGreaterThanOrEqual(44);
    expect(nextToggle.props.accessibilityRole).toBe('button');
    expect(nextToggle.props.accessibilityState).toEqual({ expanded: false });
    expect(nextToggle.props.accessibilityLabel).toBe('Next lesson, A warm hello, collapsed');
    // The ring is hidden from assistive tech, so queries must opt in to see it.
    const dial = view.getByTestId('today-goal-dial', { includeHiddenElements: true });
    expect(dial.props.accessibilityRole).toBe('progressbar');
    expect(dial.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 0 });
    expect(dial.props.accessibilityLabel).toBe('0 percent of daily goal complete');
    // No READY pill while no session is live; the title alone says Asha is ready.
    expect(view.queryByTestId('today-asha-status')).toBeNull();
    expect(view.queryByText('READY')).toBeNull();
    expect(view.queryByText('Tap Asha to start talking with her.')).toBeNull();
    expect(view.getByText('Ready when you are').props.accessibilityLiveRegion).toBe('polite');
    // The 44pt goal ring carries no text at all: it only shows progress, and the row's caption carries the minutes.
    expect(within(dial).queryAllByRole('text', { includeHiddenElements: true })).toEqual([]);
    expect(view.queryByText('0', { includeHiddenElements: true })).toBeNull();
    expect(view.queryByTestId('today-goal-check', { includeHiddenElements: true })).toBeNull();
    // Three lines in the row: kicker, title, and one caption of step context plus minutes. No action word, so "Start" is not repeated.
    const practice = view.getByTestId('today-next-practice');
    expect(within(practice).getAllByRole('text').map((node) => node.props.children)).toEqual(['STEP 1 OF 2 · NEXT LESSON', 'A warm hello', 'Lesson 1 of 10 · 0 of 5 min today']);
    expect(view.getByTestId('today-goal-value').props.children).toBe('Lesson 1 of 10 · 0 of 5 min today');
    // The caption wraps and scales like the row's title, so it never truncates at large Dynamic Type.
    expect(view.getByTestId('today-goal-value').props.numberOfLines).toBeUndefined();
    expect(view.getByTestId('today-goal-value').props.maxFontSizeMultiplier).toBeUndefined();
    // The minutes caption never drops below 12pt; it uses a type role, not an ad-hoc size.
    expect(StyleSheet.flatten(view.getByTestId('today-goal-value').props.style).fontSize).toBeGreaterThanOrEqual(12);
    expect(view.queryByText('of 5 min')).toBeNull();
    const affordance = view.getByTestId('today-next-start', { includeHiddenElements: true });
    expect(affordance.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(within(affordance).getByText('Start lesson', { includeHiddenElements: true })).toBeTruthy();
    expect(nextRow.props.accessibilityLabel).toContain('Start lesson');
    expect(within(nextRow).queryByTestId('today-next-toggle')).toBeNull();
    const cardRowIds: string[] = [];
    const collect = (node: { children?: unknown[]; props?: { testID?: string } }) => {
      if (node.props?.testID) cardRowIds.push(node.props.testID);
      for (const child of node.children ?? []) {
        if (child && typeof child === 'object') collect(child as { children?: unknown[]; props?: { testID?: string } });
      }
    };
    collect(view.getByTestId('today-next-card'));
    expect(cardRowIds.indexOf('today-next-practice')).toBeLessThan(cardRowIds.indexOf('today-next-toggle'));
    // The ring is hidden from VoiceOver inside the row so the minutes are not announced twice.
    expect(dial.props.accessible).toBe(false);
    expect(dial.props.accessibilityElementsHidden).toBe(true);
    expect(dial.props.importantForAccessibility).toBe('no-hide-descendants');
    const leakedAccessibilityProps: string[] = [];
    const visit = (node: { children?: unknown; props?: Record<string, unknown> }) => {
      if (node.props?.accessibilityElementsHidden || node.props?.importantForAccessibility) {
        leakedAccessibilityProps.push(String(node.props.accessibilityElementsHidden ?? node.props.importantForAccessibility));
      }
      if (!Array.isArray(node.children)) return;
      for (const child of node.children) {
        if (child && typeof child === 'object') visit(child as { children?: unknown; props?: Record<string, unknown> });
      }
    };
    for (const child of dial.children) {
      if (child && typeof child === 'object') visit(child as { children?: unknown; props?: Record<string, unknown> });
    }
    expect(leakedAccessibilityProps).toEqual([]);
    expect(view.getByText('0 days')).toBeTruthy();
    expect(StyleSheet.flatten(topbar.props.style)).toMatchObject({ justifyContent: 'space-between' });

    await fireEvent.press(nextToggle);
    expect(view.getByTestId('today-next-toggle').props.accessibilityState).toEqual({ expanded: true });
    expect(view.getByTestId('today-next-toggle').props.accessibilityLabel).toBe('Next lesson, A warm hello, expanded');
    const firstPlan = view.getByLabelText('Start speaking, plan 1 of 10, 0 of 10 lessons complete');
    const nextStep = view.getByTestId('today-next-step');
    expect(StyleSheet.flatten(nextStep.props.style).minHeight).toBeGreaterThanOrEqual(layout.touchTarget);
    // An outline button on the shared 1pt secondary border: the rust fill stays with Talk with Asha, so the panel's action still reads as secondary.
    expect(StyleSheet.flatten(nextStep.props.style)).toMatchObject({ backgroundColor: 'transparent', borderColor: colors.brand, borderWidth: 1 });
    expect(nextStep.props.accessibilityLabel).toBe('Start lesson');
    for (const tile of ['today-plan-catalog']) {
      expect(StyleSheet.flatten(view.getByTestId(tile).props.style).minHeight).toBeGreaterThanOrEqual(44);
    }
    for (const step of ['review', 'lesson', 'asha']) {
      const row = view.queryByTestId(`today-step-${step}`);
      if (row) expect(row.props.accessibilityLabel).toMatch(/^Step \d of [23], /);
    }
    expect(view.getByTestId('today-step-lesson')).toBeTruthy();
    expect(StyleSheet.flatten(firstPlan.props.style).minHeight).toBeGreaterThanOrEqual(48);

    const list = view.getByTestId('today-guided-plan-list');
    expect(StyleSheet.flatten(list.props.contentContainerStyle)).toMatchObject({ alignItems: 'stretch', width: '100%' });
    expect(StyleSheet.flatten(list.props.contentContainerStyle).paddingTop).toBe(16);
    expect(list.props.contentInsetAdjustmentBehavior).toBe('never');
  });

  it('reflows the Today header, next row, hero portrait and details footer at accessibility text sizes', async () => {
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    await act(async () => Dimensions.set({ screen: { ...screen, fontScale: 2 }, window: { ...window, fontScale: 2 } }));

    try {
      const view = await render(<HomeScreen />);
      // Header: the greeting is capped like the Asha header title, and the streak pill and gear get their own left-aligned row under it.
      const topbar = view.getByTestId('today-topbar');
      expect(StyleSheet.flatten(topbar.props.style)).toMatchObject({ alignItems: 'stretch', flexDirection: 'column', minHeight: 0 });
      expect(view.getByText('Namaste').props.maxFontSizeMultiplier).toBe(layout.headerFontScaleCap);
      expect(view.getByText('नमस्ते').props.maxFontSizeMultiplier).toBe(layout.headerFontScaleCap);
      const topbarChildren = topbar.children.map((child) => (typeof child === 'object' ? child.props.testID : undefined));
      expect(topbarChildren.indexOf('today-topbar-actions')).toBe(topbarChildren.length - 1);
      const actions = view.getByTestId('today-topbar-actions');
      expect(StyleSheet.flatten(actions.props.style)).toMatchObject({ alignSelf: 'flex-start', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start' });
      expect(within(actions).getByTestId('today-streak')).toBeTruthy();
      expect(within(actions).getByTestId('today-settings')).toBeTruthy();

      // Large type gets the full card width below the goal and details controls.
      const row = view.getByTestId('today-next-row');
      expect(row.props.accessibilityRole).toBe('button');
      expect(row.props.accessibilityLabel).toBe('Start lesson, A warm hello, 0 of 5 min today');
      expect(row.props.accessibilityHint).toBe('Starts the lesson');
      expect(StyleSheet.flatten(view.getByTestId('today-next-practice').props.style)).toMatchObject({ marginRight: 0, paddingTop: layout.touchTarget });
      const toggle = view.getByTestId('today-next-toggle');
      expect(within(row).queryByTestId('today-next-toggle')).toBeNull();
      expect(toggle.props.accessibilityRole).toBe('button');
      expect(toggle.props.accessibilityState).toEqual({ expanded: false });
      expect(toggle.props.accessibilityLabel).toBe('Next lesson, A warm hello, collapsed');
      expect(StyleSheet.flatten(toggle.props.style)).toMatchObject({ width: layout.touchTarget, height: layout.touchTarget, position: 'absolute', top: spacing.md, right: spacing.md });

      expect(StyleSheet.flatten(view.getByTestId('today-talk-with-asha').props.style).minHeight).toBeGreaterThanOrEqual(layout.touchTarget);
      await fireEvent.press(view.getByTestId('today-next-toggle'));
      expect(view.getByTestId('today-next-toggle').props.accessibilityState).toEqual({ expanded: true });
      expect(StyleSheet.flatten(view.getByTestId('today-hero-footer').props.style)).toMatchObject({ alignItems: 'stretch', flexDirection: 'column' });
    }
    finally {
      await act(async () => Dimensions.set({ screen, window }));
    }
  });

  it('keeps the default-text header on one wrapping row and clears the card controls', async () => {
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    await act(async () => Dimensions.set({ screen: { ...screen, fontScale: 1 }, window: { ...window, fontScale: 1 } }));

    try {
      const view = await render(<HomeScreen />);
      // The top bar wraps rather than overlapping: a streak-and-gear row that no longer fits drops below the greeting.
      expect(StyleSheet.flatten(view.getByTestId('today-topbar').props.style)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' });
      expect(StyleSheet.flatten(view.getByTestId('today-topbar-actions').props.style).alignSelf).toBeUndefined();
      expect(view.getByText('Namaste').props.maxFontSizeMultiplier).toBe(layout.headerFontScaleCap);
      expect(StyleSheet.flatten(view.getByTestId('today-next-practice').props.style)).toMatchObject({ marginRight: layout.touchTarget * 2 + spacing.sm });
      expect(StyleSheet.flatten(view.getByTestId('today-next-toggle').props.style).position).toBe('absolute');
    }
    finally {
      await act(async () => Dimensions.set({ screen, window }));
    }
  });

  it('keeps the iOS top padding at the list token with no tab bar inset', async () => {
    const view = await render(<HomeScreen />);
    expect(Platform.OS).toBe('ios');
    expect(StyleSheet.flatten(view.getByTestId('today-guided-plan-list').props.contentContainerStyle).paddingTop).toBe(spacing.lg);
  });

  it('uses standard spacing with the bottom tabs on web and omits native-only accessible={false} props', async () => {
    const platformSpy = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      const view = await render(<HomeScreen />);
      const listStyle = StyleSheet.flatten(view.getByTestId('today-guided-plan-list').props.contentContainerStyle);
      expect(listStyle.paddingTop).toBe(spacing.lg);
      expect(listStyle.paddingBottom).toBe(spacing.xxl);

      // On web, decorative expo-image and container views omit `accessible={false}` to prevent React DOM warnings.
      const portraitFrame = view.getByTestId('today-asha-portrait');
      const portraitImage = portraitFrame.children[0] as { props: Record<string, unknown> };
      expect(portraitImage.props.accessible).toBeUndefined();
      expect(portraitImage.props['aria-hidden']).toBe(true);
      const dial = view.getByTestId('today-goal-dial', { includeHiddenElements: true });
      expect(dial.props.accessible).toBeUndefined();
      const startAffordance = view.getByTestId('today-next-start', { includeHiddenElements: true });
      expect(startAffordance.props.accessible).toBeUndefined();
    } finally {
      platformSpy.restore();
    }
  });

  it('adds bottom tab-bar and safe-area clearance on iOS and Android so bottom controls stay reachable', async () => {
    mockSafeAreaInsets = { bottom: 34, left: 0, right: 0, top: 59 };
    try {
      const iosView = await render(<HomeScreen />);
      const iosStyle = StyleSheet.flatten(iosView.getByTestId('today-guided-plan-list').props.contentContainerStyle);
      expect(iosStyle.paddingBottom).toBeGreaterThanOrEqual(34 + 64 + spacing.xxl);

      const androidSpy = jest.replaceProperty(Platform, 'OS', 'android');
      mockSafeAreaInsets = { bottom: 48, left: 0, right: 0, top: 24 };
      try {
        const androidView = await render(<HomeScreen />);
        const androidStyle = StyleSheet.flatten(androidView.getByTestId('today-guided-plan-list').props.contentContainerStyle);
        expect(androidStyle.paddingBottom).toBeGreaterThanOrEqual(48 + 64 + spacing.xxl);
      } finally {
        androidSpy.restore();
      }
    } finally {
      mockSafeAreaInsets = { bottom: 0, left: 0, right: 0, top: 59 };
    }
  });

  it('stacks the greeting and keeps the Asha card tappable on narrow phones', async () => {
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    await act(async () => Dimensions.set({ screen: { ...screen, fontScale: 1, width: 360 }, window: { ...window, fontScale: 1, width: 360 } }));

    try {
      const view = await render(<HomeScreen />);
      expect(StyleSheet.flatten(view.getByTestId('today-topbar').props.style)).toMatchObject({ alignItems: 'stretch', flexDirection: 'column', minHeight: 0, paddingRight: 0 });
      expect(StyleSheet.flatten(view.getByTestId('today-talk-with-asha').props.style).minHeight).toBeGreaterThanOrEqual(layout.touchTarget);
    }
    finally {
      await act(async () => Dimensions.set({ screen, window }));
    }
  });

  it('prevents Namaste from colliding with the streak pill at 1.15-1.39x font scale on >380pt widths', async () => {
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    await act(async () => Dimensions.set({ screen: { ...screen, fontScale: 1.25, width: 393 }, window: { ...window, fontScale: 1.25, width: 393 } }));

    try {
      const phoneView = await render(<HomeScreen />);
      expect(StyleSheet.flatten(phoneView.getByTestId('today-topbar').props.style)).toMatchObject({ flexDirection: 'column', alignItems: 'stretch' });
      expect(StyleSheet.flatten(phoneView.getByTestId('today-greeting-copy').props.style)).toMatchObject({ flexGrow: 0, flexBasis: 'auto', width: '100%' });
      await phoneView.unmount();

      await act(async () => Dimensions.set({ screen: { ...screen, fontScale: 1.25, width: 520 }, window: { ...window, fontScale: 1.25, width: 520 } }));
      const wideView = await render(<HomeScreen />);
      expect(StyleSheet.flatten(wideView.getByTestId('today-topbar').props.style)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
      const greetingCopyStyle = StyleSheet.flatten(wideView.getByTestId('today-greeting-copy').props.style);
      expect(greetingCopyStyle.flexBasis).toBe('auto');
      expect(greetingCopyStyle.minWidth).toBeGreaterThanOrEqual(180);
    } finally {
      await act(async () => Dimensions.set({ screen, window }));
    }
  });

  it('keeps the lone Settings gear on the first row on narrow <=380pt first-run screens', async () => {
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    mockFirstRun = true;
    await act(async () => Dimensions.set({ screen: { ...screen, fontScale: 1, width: 375 }, window: { ...window, fontScale: 1, width: 375 } }));

    try {
      const view = await render(<HomeScreen />);
      expect(view.queryByTestId('today-streak')).toBeNull();
      expect(StyleSheet.flatten(view.getByTestId('today-topbar').props.style)).toMatchObject({ flexDirection: 'row', justifyContent: 'space-between' });
      expect(StyleSheet.flatten(view.getByTestId('today-topbar-actions').props.style).alignSelf).toBeUndefined();
    } finally {
      mockFirstRun = false;
      await act(async () => Dimensions.set({ screen, window }));
    }
  });
});
