import { fireEvent, render } from '@testing-library/react-native';
import type { PropsWithChildren, ReactElement } from 'react';

import RootLayout from '@/app/_layout';

let mockHydrated = false;
let mockLoadFailure: 'progress' | 'chat' | null = null;
const mockRetryLoad = jest.fn();
const mockRouterReplace = jest.fn();
const mockDismissAll = jest.fn();
let mockClientId = 'existing-installation';

jest.mock('@/state/app-state', () => ({
  AppStateProvider: ({ children }: PropsWithChildren) => children,
  useAppState: () => ({ hydrated: mockHydrated, loadFailure: mockLoadFailure, retryLoad: mockRetryLoad, clientId: mockClientId }),
}));

jest.mock('@/hooks/use-practice-reminder-routing', () => ({
  usePracticeReminderRouting: jest.fn(),
}));

jest.mock('@/state/asha-voice-session', () => ({
  AshaVoiceSessionProvider: ({ children }: PropsWithChildren) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: PropsWithChildren) => children,
}));

jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const Screen = jest.fn(({ name }) => React.createElement(View, { testID: `stack-screen-${name}` }));
  const Stack = Object.assign(
    jest.fn(({ children }) => React.createElement(View, { testID: 'app-stack' }, children)),
    { Screen },
  );
  return {
    Stack,
    router: { replace: (...args: unknown[]) => mockRouterReplace(...args), canDismiss: () => true, dismissAll: () => mockDismissAll() },
  };
});

import { Stack } from 'expo-router';

describe('RootLayout hydration gate', () => {
  beforeEach(() => {
    mockHydrated = false;
    mockClientId = 'existing-installation';
    mockLoadFailure = null;
    jest.clearAllMocks();
  });

  it('offers a retry instead of setup when local data is temporarily unavailable', async () => {
    mockLoadFailure = 'progress';
    const screen = await render(<RootLayout />);
    expect(screen.queryByTestId('app-stack')).toBeNull();
    expect(screen.queryByText('Remove this chat and continue')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockRetryLoad).toHaveBeenCalledTimes(1);
    mockLoadFailure = 'chat';
    await screen.rerender(<RootLayout />);
    expect(screen.getByRole('button', { name: 'Remove this chat and continue' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('does not mount the navigator until persisted app state has hydrated', async () => {
    const screen = await render(<RootLayout />);

    expect(screen.getByTestId('app-hydration-loading')).toBeTruthy();
    // The brand glyph is decorative, so it stays out of the accessibility tree.
    expect(screen.queryByText('ब')).toBeNull();
    expect(screen.getByText('ब', { includeHiddenElements: true }).props.importantForAccessibility).toBe('no-hide-descendants');
    expect(screen.queryByTestId('app-stack')).toBeNull();
    expect(screen.queryByTestId('stack-screen-(tabs)')).toBeNull();

    mockHydrated = true;
    await screen.rerender(<RootLayout />);

    expect(screen.queryByTestId('app-hydration-loading')).toBeNull();
    expect(screen.getByTestId('app-stack')).toBeTruthy();
    expect(screen.getByTestId('stack-screen-(tabs)')).toBeTruthy();
    expect(screen.getByTestId('stack-screen-settings')).toBeTruthy();
    expect(screen.getByTestId('stack-screen-privacy')).toBeTruthy();
    expect(screen.getByTestId('stack-screen-last-session')).toBeTruthy();
    expect(screen.getByTestId('stack-screen-scene/[id]')).toBeTruthy();

    // Route group name "(tabs)" must never leak into iOS VoiceOver or Web Back labels.
    const screenMock = Stack.Screen as unknown as jest.Mock;
    const tabsCall = screenMock.mock.calls.find(([props]) => props.name === '(tabs)');
    expect(tabsCall?.[0]?.options).toMatchObject({
      headerShown: false,
      title: 'Bolo',
      headerBackTitle: 'Bolo',
    });
  });

  it('starts setup and removes old screens only after a hydrated installation is wiped', async () => {
    mockHydrated = true;
    const screen = await render(<RootLayout />);
    expect(mockRouterReplace).not.toHaveBeenCalled();
    mockClientId = 'new-installation';
    await screen.rerender(<RootLayout />);
    expect(mockDismissAll).toHaveBeenCalledTimes(1);
    expect(mockRouterReplace).toHaveBeenCalledWith('/onboarding');
    expect(mockDismissAll.mock.invocationCallOrder[0]).toBeLessThan(mockRouterReplace.mock.invocationCallOrder[0] ?? 0);
  });

  it('offers Done on linked pages only when there is no native Back button', async () => {
    mockHydrated = true;
    await render(<RootLayout />);
    const stack = Stack as unknown as jest.Mock;
    const options = stack.mock.calls[0][0].screenOptions;
    for (const name of ['settings', 'privacy', 'diagnostics', 'lesson-plans', 'pronunciation', 'chat-history', 'last-session']) {
      const route = { name };
      expect(options({ navigation: { canGoBack: () => true }, route }).headerRight).toBeUndefined();
      const cold = options({ navigation: { canGoBack: () => false }, route });
      const screen = await render(cold.headerRight());
      await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
      expect(mockRouterReplace).toHaveBeenLastCalledWith(name === 'chat-history' || name === 'last-session' ? '/live' : '/');
      await screen.unmount();
    }
  });

  it('routes Quick review header Done back when possible and replaces to Today on direct deep links', async () => {
    mockHydrated = true;
    await render(<RootLayout />);

    const screenMock = Stack.Screen as unknown as jest.Mock;
    const reviewCall = screenMock.mock.calls.find(([props]) => props.name === 'review');
    expect(reviewCall).toBeTruthy();
    const optionsFactory = reviewCall?.[0]?.options as (args: {
      navigation: { canGoBack: () => boolean; goBack: () => void };
    }) => { headerRight: () => ReactElement };

    const goBack = jest.fn();
    const withHistory = await render(optionsFactory({ navigation: { canGoBack: () => true, goBack } }).headerRight());
    await fireEvent.press(withHistory.getByRole('button', { name: 'Done' }));
    expect(goBack).toHaveBeenCalledTimes(1);
    expect(mockRouterReplace).not.toHaveBeenCalled();

    goBack.mockClear();
    const coldLink = await render(optionsFactory({ navigation: { canGoBack: () => false, goBack } }).headerRight());
    await fireEvent.press(coldLink.getByRole('button', { name: 'Done' }));
    expect(goBack).not.toHaveBeenCalled();
    expect(mockRouterReplace).toHaveBeenCalledWith('/');
  });
});
