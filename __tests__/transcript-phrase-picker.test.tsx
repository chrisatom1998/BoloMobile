import { act, fireEvent, render } from '@testing-library/react-native';
import { Keyboard, Platform, StyleSheet } from 'react-native';

import { TranscriptPhrasePicker } from '../src/components/transcript-phrase-picker';

jest.mock('lucide-react-native', () => ({
  X: () => null,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

jest.mock('@/services/bolo-api', () => ({
  prepareSavedPhraseFromText: jest.fn(),
}));

describe('TranscriptPhrasePicker keyboard avoidance', () => {
  const originalOS = Platform.OS;

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
    jest.restoreAllMocks();
  });

  it('shrinks above the keyboard on Android and pads on iOS while keeping taps working', async () => {
    const listeners = new Map<string, (event?: unknown) => void>();
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, listener: (event?: unknown) => void) => {
      listeners.set(event, listener);
      return { remove: jest.fn() };
    }) as unknown as typeof Keyboard.addListener);

    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    const androidView = await render(
      <TranscriptPhrasePicker
        aiConsent
        clientId="client-12345678"
        message={{ id: 'msg-1', role: 'asha', text: 'नमस्ते' }}
        onClose={jest.fn()}
        onSave={jest.fn()}
        visible
      />,
    );

    await act(async () => {
      fireEvent(androidView.getByTestId('transcript-phrase-picker-keyboard-avoiding'), 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 800 } },
        persist: jest.fn(),
      });
      listeners.get('keyboardDidShow')?.({ endCoordinates: { height: 300, screenX: 0, screenY: 500, width: 390 } });
      await Promise.resolve();
    });
    expect(StyleSheet.flatten(androidView.getByTestId('transcript-phrase-picker-keyboard-avoiding').props.style).height).toBe(500);
    const scroll = androidView.getByTestId('transcript-phrase-picker-scroll');
    expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');
    expect(scroll.props.automaticallyAdjustKeyboardInsets).toBe(true);
    await androidView.unmount();

    listeners.clear();
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    const iosView = await render(
      <TranscriptPhrasePicker
        aiConsent
        clientId="client-12345678"
        message={{ id: 'msg-1', role: 'asha', text: 'नमस्ते' }}
        onClose={jest.fn()}
        onSave={jest.fn()}
        visible
      />,
    );
    await act(async () => {
      fireEvent(iosView.getByTestId('transcript-phrase-picker-keyboard-avoiding'), 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 800 } },
        persist: jest.fn(),
      });
      listeners.get('keyboardWillShow')?.({ endCoordinates: { height: 300, screenX: 0, screenY: 500, width: 390 } });
      await Promise.resolve();
    });
    expect(StyleSheet.flatten(iosView.getByTestId('transcript-phrase-picker-keyboard-avoiding').props.style).paddingBottom).toBe(300);
    await iosView.unmount();
  });
});
