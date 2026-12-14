import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Dimensions, StyleSheet, Text } from 'react-native';

let mockAiConsent = false;
const mockSetAiConsent = jest.fn();

jest.mock('lucide-react-native', () => ({
  ShieldCheck: () => null,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

jest.mock('@/lib/app-alert', () => ({
  showAppAlert: jest.fn(),
}));

jest.mock('@/lib/public-pages', () => ({
  openPublicPage: jest.fn(async () => undefined),
}));

jest.mock('@/state/app-state', () => ({
  useAppState: () => ({ aiConsent: mockAiConsent, setAiConsent: mockSetAiConsent }),
}));

import { AiConsentGate } from '../src/components/ai-consent-gate';
import { showAppAlert } from '../src/lib/app-alert';
import { openPublicPage } from '../src/lib/public-pages';

const showAppAlertMock = showAppAlert as jest.MockedFunction<typeof showAppAlert>;
const openPublicPageMock = openPublicPage as jest.MockedFunction<typeof openPublicPage>;

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

type FiberNode = {
  memoizedProps?: Record<string, unknown>;
  return: FiberNode | null;
};

function getOnPress(instance: unknown) {
  let fiber: FiberNode | null | undefined = (instance as { unstable_fiber?: FiberNode }).unstable_fiber;
  while (fiber) {
    const onPress = fiber.memoizedProps?.onPress;
    if (typeof onPress === 'function') return onPress as () => void;
    fiber = fiber.return;
  }
  throw new Error('The rendered element does not have an onPress callback.');
}

describe('AiConsentGate', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAiConsent = false;
    mockSetAiConsent.mockResolvedValue(true);
    openPublicPageMock.mockResolvedValue();
  });

  it('remeasures the compact notice and preserves the expanded notice without consenting when text size changes', async () => {
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    const resize = async (fontScale: number) => act(async () => Dimensions.set({
      screen: { ...screen, fontScale }, window: { ...window, width: 375, height: 667, fontScale },
    }));
    try {
      await resize(1);
      const view = await render(<AiConsentGate compact={{ body: 'Optional coaching' }} />);
      const card = view.getByTestId('consent-compact');
      await resize(1.25);
      expect(view.getByTestId('consent-compact')).not.toBe(card);
      await fireEvent.press(view.getByTestId('consent-compact-open'));
      await fireEvent.press(view.getByTestId('consent-notice-toggle'));
      await resize(2);
      expect(view.getByText(/WebRTC media stream/u)).toBeTruthy();
      expect(view.getByRole('button', { name: 'I agree and want to continue' })).toBeTruthy();
      expect(mockSetAiConsent).not.toHaveBeenCalled();
    } finally {
      await act(async () => Dimensions.set({ screen, window }));
    }
  });

  it('deduplicates acceptance, exposes pending accessibility state, and reveals children after consent', async () => {
    const saving = deferred<boolean>();
    mockSetAiConsent.mockReturnValue(saving.promise);
    const view = await render(<AiConsentGate><Text>Connected feature</Text></AiConsentGate>);
    const privacyLink = view.getByRole('link', { name: 'Read the public Privacy Policy' });
    const accept = view.getByRole('button', { name: 'I agree and want to continue' });

    expect(view.queryByText('Connected feature')).toBeNull();
    expect(StyleSheet.flatten(privacyLink.props.style).minHeight).toBeGreaterThanOrEqual(44);
    expect(StyleSheet.flatten(accept.props.style).minHeight).toBeGreaterThanOrEqual(44);
    const acceptPress = getOnPress(accept);
    await act(async () => {
      acceptPress();
      acceptPress();
      await Promise.resolve();
    });

    expect(mockSetAiConsent).toHaveBeenCalledTimes(1);
    expect(mockSetAiConsent).toHaveBeenCalledWith(true);
    const pending = view.getByRole('button', { name: 'Saving privacy choice…' });
    expect(pending.props.accessibilityState).toEqual({ disabled: true });

    saving.resolve(true);
    await waitFor(() => expect(view.getByRole('button', { name: 'I agree and want to continue' }).props.accessibilityState)
      .toEqual({ disabled: false }));
    mockAiConsent = true;
    await view.rerender(<AiConsentGate><Text>Connected feature</Text></AiConsentGate>);
    expect(view.getByText('Connected feature')).toBeTruthy();
  });

  it('keeps the gate available after a failed save and permits retry', async () => {
    mockSetAiConsent.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const view = await render(<AiConsentGate><Text>Connected feature</Text></AiConsentGate>);

    await fireEvent.press(view.getByRole('button', { name: 'I agree and want to continue' }));
    await waitFor(() => expect(view.getByRole('button', { name: 'I agree and want to continue' }).props.accessibilityState)
      .toEqual({ disabled: false }));
    expect(view.queryByText('Connected feature')).toBeNull();

    await fireEvent.press(view.getByRole('button', { name: 'I agree and want to continue' }));
    await waitFor(() => expect(mockSetAiConsent).toHaveBeenCalledTimes(2));
  });

  it('opens the privacy policy and surfaces link failures', async () => {
    const view = await render(<AiConsentGate><Text>Connected feature</Text></AiConsentGate>);

    await fireEvent.press(view.getByRole('link', { name: 'Read the public Privacy Policy' }));
    expect(openPublicPageMock).toHaveBeenCalledWith('privacy');

    openPublicPageMock.mockRejectedValueOnce(new Error('Browser unavailable.'));
    await fireEvent.press(view.getByRole('link', { name: 'Read the public Privacy Policy' }));
    await waitFor(() => expect(showAppAlertMock).toHaveBeenCalledWith('Could not open Privacy Policy', 'Browser unavailable.'));
  });

  it('keeps the full notice in a sheet and records agreement only from that notice', async () => {
    const view = await render(
      <AiConsentGate actionLabel="Enable live practice" onCloseSheet={jest.fn()} presentation="sheet" sheetVisible={false} title="Before your first live conversation">
        <Text>Connected feature</Text>
      </AiConsentGate>,
    );

    expect(view.queryByText('Connected feature')).toBeNull();
    expect(view.queryByRole('button', { name: 'Enable live practice' })).toBeNull();
    expect(view.queryByText(/WebRTC/u)).toBeNull();

    await view.rerender(
      <AiConsentGate actionLabel="Enable live practice" onCloseSheet={jest.fn()} presentation="sheet" sheetVisible title="Before your first live conversation">
        <Text>Connected feature</Text>
      </AiConsentGate>,
    );

    expect(view.getByTestId('consent-sheet')).toBeTruthy();
    expect(view.getByText('Before your first live conversation')).toBeTruthy();
    expect(view.queryByText(/WebRTC/u)).toBeNull();
    await fireEvent.press(view.getByTestId('consent-notice-toggle'));
    expect(view.getByText(/WebRTC media stream/u)).toBeTruthy();
    expect(view.getByText(/AI data-use consent notice version/u)).toBeTruthy();

    await fireEvent.press(view.getByRole('button', { name: 'Close consent notice' }));
    expect(mockSetAiConsent).not.toHaveBeenCalled();

    await fireEvent.press(view.getByRole('button', { name: 'Enable live practice' }));
    await waitFor(() => expect(mockSetAiConsent).toHaveBeenCalledWith(true));
    mockAiConsent = true;
    await view.rerender(
      <AiConsentGate actionLabel="Enable live practice" presentation="sheet" sheetVisible title="Before your first live conversation">
        <Text>Connected feature</Text>
      </AiConsentGate>,
    );
    expect(view.getByText('Connected feature')).toBeTruthy();
    expect(view.queryByTestId('consent-sheet')).toBeNull();
  });

  it('supports screen-specific consent wording without changing the shared defaults', async () => {
    const view = await render(<AiConsentGate actionLabel="Enable live practice" title="Before your first live turn" />);

    expect(view.getByText('Before your first live turn')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Enable live practice' })).toBeTruthy();
    expect(view.queryByText('Before using Asha')).toBeNull();
  });
});
