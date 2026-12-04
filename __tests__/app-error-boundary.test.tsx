import { fireEvent, render } from '@testing-library/react-native';
import { Platform, StyleSheet, Text } from 'react-native';

const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  router: { replace: (...args: unknown[]) => mockReplace(...args) },
}));
jest.mock('@/lib/observability', () => ({ observe: jest.fn() }));
jest.mock('expo-splash-screen', () => ({
  hideAsync: jest.fn(async () => undefined),
  preventAutoHideAsync: jest.fn(async () => true),
}));

import * as SplashScreen from 'expo-splash-screen';

import { AppErrorBoundary, RouteErrorBoundary } from '../src/components/app-error-boundary';
import { observe } from '../src/lib/observability';
import * as splashScreen from '../src/lib/splash-screen';

const observeMock = observe as jest.MockedFunction<typeof observe>;
const hideSplashMock = SplashScreen.hideAsync as jest.MockedFunction<typeof SplashScreen.hideAsync>;

// React retries a failed render before committing the fallback, so the child has
// to keep throwing until the test explicitly clears the flag.
function Unstable({ failing }: { failing: { value: boolean } }) {
  if (failing.value) throw new Error('Render exploded.');
  return <Text>Recovered content</Text>;
}

describe('AppErrorBoundary', () => {
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('renders children while nothing throws', async () => {
    const view = await render(<AppErrorBoundary><Text>Healthy content</Text></AppErrorBoundary>);

    expect(view.getByText('Healthy content')).toBeTruthy();
    expect(view.queryByText('Bolo needs a fresh start')).toBeNull();
    expect(observeMock).not.toHaveBeenCalled();
    expect(hideSplashMock).not.toHaveBeenCalled();
  });

  it('shows an accessible fallback and reports the failure once a child throws', async () => {
    const view = await render(
      <AppErrorBoundary><Unstable failing={{ value: true }} /></AppErrorBoundary>,
    );

    expect(view.getByText('Bolo needs a fresh start').parent?.props.accessibilityRole).toBe('alert');
    expect(view.getByText(/Your saved progress is still on this device/u)).toBeTruthy();
    expect(observeMock).toHaveBeenCalledWith('runtime_error');
    // The first crash in this file is the first catch: it must let go of the native splash so
    // a failure before hydration can never leave the app stuck behind it.
    expect(hideSplashMock).toHaveBeenCalledTimes(1);
  });

  it('recovers the tree when the learner retries', async () => {
    const failing = { value: true };
    const view = await render(<AppErrorBoundary><Unstable failing={failing} /></AppErrorBoundary>);
    expect(view.getByText('Bolo needs a fresh start').parent?.props.accessibilityRole).toBe('alert');

    failing.value = false;
    await fireEvent.press(view.getByRole('button', { name: 'Try again' }));

    expect(view.getByText('Recovered content')).toBeTruthy();
    expect(view.queryByText('Bolo needs a fresh start')).toBeNull();
  });

  it('wraps the fallback in a centered ScrollView so buttons stay reachable at large text', async () => {
    const view = await render(
      <AppErrorBoundary><Unstable failing={{ value: true }} /></AppErrorBoundary>,
    );

    const scroll = view.getByTestId('error-fallback-scroll');
    expect(StyleSheet.flatten(scroll.props.contentContainerStyle)).toMatchObject({
      flexGrow: 1,
      justifyContent: 'center',
    });
  });
});

describe('RouteErrorBoundary', () => {
  let consoleError: jest.SpyInstance;
  let releaseSplashSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    releaseSplashSpy = jest.spyOn(splashScreen, 'releaseSplashScreen');
  });

  afterEach(() => {
    consoleError.mockRestore();
    releaseSplashSpy.mockRestore();
  });

  it('reports runtime_error, releases the splash screen, and navigates home + retries on Back to Today', async () => {
    const callOrder: string[] = [];
    mockReplace.mockImplementation(() => { callOrder.push('replace'); });
    const retry = jest.fn(async () => { callOrder.push('retry'); });
    const error = new Error('Tab exploded.');

    const view = await render(<RouteErrorBoundary error={error} retry={retry} />);

    expect(observeMock).toHaveBeenCalledWith('runtime_error');
    expect(releaseSplashSpy).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith(error);
    expect(view.getByTestId('error-fallback-scroll')).toBeTruthy();

    await fireEvent.press(view.getByRole('button', { name: 'Back to Today' }));

    expect(mockReplace).toHaveBeenCalledWith('/');
    expect(retry).toHaveBeenCalledTimes(1);
    expect(callOrder).toEqual(['replace', 'retry']);
  });

  it('omits the native-only accessible={false} prop on web', async () => {
    const platformSpy = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      const view = await render(<RouteErrorBoundary error={new Error('Web boom')} retry={jest.fn(async () => undefined)} />);
      const mark = view.getByText('ब', { includeHiddenElements: true }).parent;
      expect(mark?.props.accessible).toBeUndefined();
      expect(mark?.props['aria-hidden']).toBe(true);
    } finally {
      platformSpy.restore();
    }
  });
});
