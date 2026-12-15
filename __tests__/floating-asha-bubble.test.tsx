import { act, fireEvent, render } from '@testing-library/react-native';
import { Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AshaMinimizeButton, AshaMinimizedCover, AshaSwipeToMinimize } from '../src/components/asha-minimize-control';
import { FloatingAshaBubble } from '../src/components/floating-asha-bubble';
import * as floatingAshaLib from '../src/lib/floating-asha';
import { layout } from '../src/theme';

jest.mock('expo-image', () => {
  const React = jest.requireActual('react');
  const { View: NativeView } = jest.requireActual('react-native');
  return { Image: (props: { accessible?: boolean; alt?: string; testID?: string }) => React.createElement(NativeView, props) };
});

jest.mock('expo-router', () => ({
  usePathname: () => '/progress',
}));

jest.mock('@/state/app-state', () => ({
  useAppState: () => ({ motionPreference: 'reduced' }),
}));

jest.mock('lucide-react-native', () => {
  const React = jest.requireActual('react');
  const { View: NativeView } = jest.requireActual('react-native');
  return {
    ChevronDown: (props: Record<string, unknown>) => React.createElement(NativeView, { ...props, testID: 'asha-minimize-icon' }),
    Mic: () => React.createElement(NativeView, { testID: 'mic-on' }),
    MicOff: () => React.createElement(NativeView, { testID: 'mic-muted' }),
    X: () => null,
  };
});

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 59, right: 0, bottom: 34, left: 0 },
};

function Phone({ children }: { children: React.ReactNode }) {
  return <SafeAreaProvider initialMetrics={metrics}>{children}</SafeAreaProvider>;
}

describe('floating Asha controls', () => {
  it('minimizes from the header control and explains the resting screen', async () => {
    const onPress = jest.fn();
    const onExpand = jest.fn();
    const view = await render(
      <View>
        <AshaMinimizeButton onPress={onPress} />
        <AshaSwipeToMinimize onMinimize={onPress}>
          <View testID="asha-header" />
        </AshaSwipeToMinimize>
        <AshaMinimizedCover onExpand={onExpand} statusLabel="LISTENING" />
      </View>,
    );

    expect(view.getByTestId('asha-header')).toBeTruthy();
    expect(view.getByText('LISTENING')).toBeTruthy();
    expect(view.getByText('Asha is still with you')).toBeTruthy();
    await act(async () => {
      fireEvent.press(view.getByLabelText('Minimize Asha'));
    });
    expect(onPress).toHaveBeenCalledTimes(1);
    await act(async () => {
      fireEvent.press(view.getByLabelText('Bring Asha back'));
    });
    expect(onExpand).toHaveBeenCalledTimes(1);
  });

  it('shows Asha’s portrait and ends or expands from the bubble', async () => {
    const onEnd = jest.fn();
    const onExpand = jest.fn();
    const view = await render(
      <Phone>
        <FloatingAshaBubble isPlaying status="responding" onEnd={onEnd} onExpand={onExpand} />
      </Phone>,
    );

    expect(view.getByLabelText('Asha is speaking. Your microphone is muted. Tap to return to the conversation.')).toBeTruthy();
    expect(view.getByTestId('mic-muted')).toBeTruthy();
    expect(view.getByTestId('asha-bubble-speaking')).toBeTruthy();
    expect(view.getByTestId('asha-bubble-portrait')).toBeTruthy();
    await act(async () => {
      fireEvent.press(view.getByLabelText('End live voice session'));
    });
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(view.getByTestId('asha-bubble').props.accessible).toBe(true);
    await act(async () => {
      fireEvent(view.getByTestId('asha-bubble'), 'accessibilityTap');
    });
    expect(onExpand).toHaveBeenCalledTimes(1);
  });

  it('shows that the microphone is still on while Asha is speaking, and muted between turns', async () => {
    const view = await render(
      <Phone><FloatingAshaBubble isPlaying status="recording" onEnd={jest.fn()} onExpand={jest.fn()} /></Phone>,
    );
    expect(view.getByLabelText('Asha is speaking. Your microphone is on. Tap to return to the conversation.')).toBeTruthy();
    expect(view.getByTestId('mic-on')).toBeTruthy();
    await view.rerender(
      <Phone><FloatingAshaBubble isPlaying={false} status="ready" onEnd={jest.fn()} onExpand={jest.fn()} /></Phone>,
    );
    expect(view.getByLabelText(/Your microphone is muted/u)).toBeTruthy();
    expect(view.getByTestId('mic-muted')).toBeTruthy();
    expect(view.queryByTestId('mic-on')).toBeNull();
  });

  it('uses a quiet label when the session is not live', async () => {
    const view = await render(
      <Phone>
        <FloatingAshaBubble isPlaying={false} status="disconnected" onEnd={jest.fn()} onExpand={jest.fn()} />
      </Phone>,
    );
    expect(view.getByLabelText('Asha. Tap to return to the conversation.')).toBeTruthy();
    expect(view.queryByTestId('asha-bubble-speaking')).toBeNull();
  });

  it('omits accessible={false} on Web images and lucide icons to prevent React DOM warnings', async () => {
    const originalOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    try {
      const view = await render(
        <Phone>
          <AshaMinimizeButton onPress={jest.fn()} />
          <FloatingAshaBubble isPlaying={false} status="disconnected" onEnd={jest.fn()} onExpand={jest.fn()} />
        </Phone>,
      );
      const minimizeIcon = view.getByTestId('asha-minimize-icon', { includeHiddenElements: true });
      expect(minimizeIcon.props.accessible).toBeUndefined();
      expect(minimizeIcon.props['aria-hidden']).toBe(true);
      const portrait = view.getByTestId('asha-bubble-portrait');
      expect(portrait.props.accessible).toBeUndefined();
      expect(portrait.props.alt).toBe('');
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
    }
  });

  it('gives the End (X) control an unclipped 44x44pt touch target inside the slot and uses style.pointerEvents', async () => {
    const view = await render(
      <Phone>
        <FloatingAshaBubble isPlaying status="responding" onEnd={jest.fn()} onExpand={jest.fn()} />
      </Phone>,
    );
    const slot = view.getByTestId('asha-bubble-slot');
    const slotStyle = StyleSheet.flatten(slot.props.style);
    const end = view.getByTestId('asha-bubble-end');
    const endStyle = StyleSheet.flatten(end.props.style);

    expect(endStyle).toMatchObject({ width: layout.touchTarget, height: layout.touchTarget, top: 0, right: 0 });
    expect(end.props.hitSlop).toBeUndefined();
    expect(slotStyle.width).toBeGreaterThanOrEqual(floatingAshaLib.FLOATING_ASHA_BUBBLE_SIZE + 32);
    expect(slotStyle.height).toBeGreaterThanOrEqual(floatingAshaLib.FLOATING_ASHA_BUBBLE_SIZE + 32);
    expect(slot.props.pointerEvents).toBeUndefined();
    expect(slotStyle.pointerEvents).toBe('box-none');
    expect(view.getByTestId('asha-bubble-speaking').props.pointerEvents).toBeUndefined();
    expect(StyleSheet.flatten(view.getByTestId('asha-bubble-speaking').props.style).pointerEvents).toBe('none');
    expect(view.getByTestId('asha-bubble-live-dot').props.pointerEvents).toBeUndefined();
    expect(StyleSheet.flatten(view.getByTestId('asha-bubble-live-dot').props.style).pointerEvents).toBe('none');
  });

  it('reserves the Web top tab bar inset instead of bottom tab bar height when on Web tabs', async () => {
    const boundsSpy = jest.spyOn(floatingAshaLib, 'floatingAshaBounds');
    const platformSpy = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      await render(
        <Phone>
          <FloatingAshaBubble isPlaying={false} status="disconnected" onEnd={jest.fn()} onExpand={jest.fn()} />
        </Phone>,
      );
      expect(boundsSpy).toHaveBeenCalledWith(expect.objectContaining({
        topTabBarHeight: layout.webTabBarInset,
        tabBarHeight: 0,
      }));
    } finally {
      platformSpy.restore();
      boundsSpy.mockRestore();
    }
  });
});
