import { act, fireEvent, render } from '@testing-library/react-native';
import { Dimensions, Platform, StyleSheet } from 'react-native';

import type { createLiveStyles } from '../src/app/(tabs)/live';
import { LiveComposer } from '../src/components/live-composer';
import { layout, spacing, type } from '../src/theme';

jest.mock('lucide-react-native', () => ({ Send: () => null }));
jest.mock('@/theme', () => {
  const actual = jest.requireActual('@/theme');
  return {
    ...actual,
    useTheme: () => ({ colors: { muted: '#777', white: '#fff' } }),
  };
});

const styles = {} as ReturnType<typeof createLiveStyles>;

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

function deferred() {
  let resolve!: (accepted: boolean) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<boolean>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

describe('typed message draft acknowledgement', () => {
  it.each(['declined', 'rejected'] as const)('retains the exact draft after a %s send and allows retry', async (outcome) => {
    const request = deferred();
    const onSend = jest.fn().mockReturnValueOnce(request.promise).mockResolvedValueOnce(true);
    const view = await render(<LiveComposer disabled={false} onSend={onSend} styles={styles} />);
    await fireEvent.changeText(view.getByLabelText('Message Asha'), '  Please keep my words.  ');
    await fireEvent.press(view.getByLabelText('Send message'));
    expect(view.getByLabelText('Message Asha').props.value).toBe('  Please keep my words.  ');
    expect(view.getByLabelText('Send message').props.accessibilityState.disabled).toBe(true);

    await act(async () => {
      if (outcome === 'declined') request.resolve(false);
      else request.reject(new Error('Offline'));
      await Promise.resolve();
    });
    expect(view.getByLabelText('Message Asha').props.value).toBe('  Please keep my words.  ');
    expect(view.getByLabelText('Send message').props.accessibilityState.disabled).toBe(false);

    await fireEvent.press(view.getByLabelText('Send message'));
    expect(onSend).toHaveBeenCalledTimes(2);
    expect(onSend).toHaveBeenLastCalledWith('Please keep my words.');
    expect(view.getByLabelText('Message Asha').props.value).toBe('');
  });

  it('lets Return add a new line instead of sending', async () => {
    const onSend = jest.fn(async () => true);
    const view = await render(<LiveComposer disabled={false} onSend={onSend} styles={styles} />);
    const input = view.getByLabelText('Message Asha');
    expect(input.props.multiline).toBe(true);
    expect(input.props.submitBehavior).toBe('newline');
    expect(input.props.onSubmitEditing).toBeUndefined();
    await fireEvent.changeText(input, 'First line\nSecond line');
    expect(onSend).not.toHaveBeenCalled();
    await fireEvent.press(view.getByLabelText('Send message'));
    expect(onSend).toHaveBeenCalledWith('First line\nSecond line');
  });

  it('blocks rapid duplicate sends before state updates', async () => {
    const request = deferred();
    const onSend = jest.fn(() => request.promise);
    const view = await render(<LiveComposer disabled={false} onSend={onSend} styles={styles} />);
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Send once.');
    const onPress = getOnPress(view.getByLabelText('Send message'));
    await act(async () => {
      onPress();
      onPress();
      await Promise.resolve();
    });
    expect(onSend).toHaveBeenCalledTimes(1);
    await act(async () => { request.resolve(true); });
    expect(view.getByLabelText('Message Asha').props.value).toBe('');
  });

  it.each([true, false])('preserves a newer native draft when the previous request resolves %s', async (accepted) => {
    const request = deferred();
    const view = await render(<LiveComposer disabled={false} onSend={() => request.promise} styles={styles} />);
    await fireEvent.changeText(view.getByLabelText('Message Asha'), 'Original question.');
    // Simulate a queued native edit delivered after the input becomes locked.
    const nativeChange = view.getByLabelText('Message Asha').props.onChangeText;
    await fireEvent.press(view.getByLabelText('Send message'));
    await act(async () => { nativeChange('My newer draft.'); });
    await act(async () => { request.resolve(accepted); });
    expect(view.getByLabelText('Message Asha').props.value).toBe('My newer draft.');
  });

  it('ignores an old completion after navigating away and opening another composer', async () => {
    const request = deferred();
    const previous = await render(<LiveComposer disabled={false} onSend={() => request.promise} styles={styles} />);
    await fireEvent.changeText(previous.getByLabelText('Message Asha'), 'Old question.');
    await fireEvent.press(previous.getByLabelText('Send message'));
    await previous.unmount();
    const current = await render(<LiveComposer disabled={false} onSend={jest.fn()} styles={styles} />);
    await fireEvent.changeText(current.getByLabelText('Message Asha'), 'New visit.');
    await act(async () => { request.resolve(true); });
    expect(current.getByLabelText('Message Asha').props.value).toBe('New visit.');
  });

  it('aligns the single-line input to 52pt at default scale and grows smoothly for larger text', async () => {
    const originalWindow = Dimensions.get('window');
    const originalScreen = Dimensions.get('screen');
    try {
      await act(async () => {
        const normal = { ...originalWindow, fontScale: 1 };
        Dimensions.set({ screen: normal, window: normal });
      });
      const normalView = await render(<LiveComposer disabled={false} onSend={jest.fn()} styles={styles} />);
      expect(StyleSheet.flatten(normalView.getByTestId('message-asha-input').props.style).minHeight).toBe(52);
      await normalView.unmount();

      await act(async () => {
        const medium = { ...originalWindow, fontScale: 1.3 };
        Dimensions.set({ screen: medium, window: medium });
      });
      const mediumView = await render(<LiveComposer disabled={false} onSend={jest.fn()} styles={styles} />);
      const mediumMinHeight = StyleSheet.flatten(mediumView.getByTestId('message-asha-input').props.style).minHeight as number;
      expect(mediumMinHeight).toBeGreaterThan(52);
      expect(mediumMinHeight).toBeLessThan(70);
      await mediumView.unmount();

      await act(async () => {
        const a11y = { ...originalWindow, fontScale: 2 };
        Dimensions.set({ screen: a11y, window: a11y });
      });
      const a11yView = await render(<LiveComposer disabled={false} onSend={jest.fn()} styles={styles} />);
      expect(StyleSheet.flatten(a11yView.getByTestId('message-asha-input').props.style).minHeight).toBe(
        type.body.lineHeight * 2 * layout.composerLines + spacing.lg * 2 + layout.composerLineSlack,
      );
      await a11yView.unmount();
    } finally {
      await act(async () => {
        Dimensions.set({ screen: originalScreen, window: originalWindow });
      });
    }
  });

  it('sets rows=1 on Web at default scale so textarea aligns to 52px and grows with newlines', async () => {
    const originalPlatform = Platform.OS;
    const originalWindow = Dimensions.get('window');
    const originalScreen = Dimensions.get('screen');
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    try {
      await act(async () => {
        const normal = { ...originalWindow, fontScale: 1, width: 320 };
        Dimensions.set({ screen: normal, window: normal });
      });
      const view = await render(<LiveComposer disabled={false} onSend={jest.fn()} styles={styles} />);
      const input = view.getByTestId('message-asha-input');
      expect(input.props.rows).toBe(1);
      expect(input.props.placeholder).toBe('Ask Asha…');
      expect(StyleSheet.flatten(input.props.style)).toMatchObject({ fieldSizing: 'content', minWidth: 0 });
      expect(StyleSheet.flatten(input.props.style).minHeight).toBe(52);

      await fireEvent.changeText(input, 'Line 1\nLine 2');
      expect(view.getByTestId('message-asha-input').props.rows).toBe(2);

      await fireEvent.changeText(input, 'Line 1\nLine 2\nLine 3\nLine 4');
      expect(view.getByTestId('message-asha-input').props.rows).toBe(layout.composerLines);
      await view.unmount();

      await act(async () => {
        const a11y = { ...originalWindow, fontScale: 2 };
        Dimensions.set({ screen: a11y, window: a11y });
      });
      const a11yView = await render(<LiveComposer disabled={false} onSend={jest.fn()} styles={styles} />);
      expect(a11yView.getByTestId('message-asha-input').props.rows).toBe(layout.composerLines);
      await a11yView.unmount();
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
      await act(async () => {
        Dimensions.set({ screen: originalScreen, window: originalWindow });
      });
    }
  });
});
