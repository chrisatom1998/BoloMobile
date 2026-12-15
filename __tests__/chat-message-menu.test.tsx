import { act, fireEvent, render, within } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ChatMessageMenu, type ChatMessageMenuItem } from '../src/components/chat-message-menu';
import { SHEET_EXIT_FALLBACK_MS } from '../src/components/sheet-exit';

const baseMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, right: 0, bottom: 34, left: 0 },
};

function makeItems(count: number, onSelect: (key: string) => void): ChatMessageMenuItem[] {
  return Array.from({ length: count }, (_, index) => ({
    key: `candidate-${index}`,
    label: `Save phrase ${index + 1}`,
    detail: `मेरा नाम और लंबा उदाहरण वाक्य ${index + 1}`,
    detailLanguage: 'hi-IN',
    onPress: () => onSelect(`candidate-${index}`),
  }));
}

describe('ChatMessageMenu (#37 scrollable sheet)', () => {
  const originalWindow = Dimensions.get('window');
  const originalScreen = Dimensions.get('screen');

  afterEach(() => {
    Dimensions.set({ screen: originalScreen, window: originalWindow });
    jest.restoreAllMocks();
  });

  it('constrains sheet maxHeight and wraps action items in a ScrollView while keeping title and Cancel outside', async () => {
    const phone = { width: 390, height: 844, scale: 3, fontScale: 1 };
    Dimensions.set({ screen: phone, window: phone });
    const onSelect = jest.fn();
    const onClose = jest.fn();
    const items = makeItems(12, onSelect);

    const view = await render(
      <SafeAreaProvider initialMetrics={baseMetrics}>
        <ChatMessageMenu
          items={items}
          onClose={onClose}
          reducedMotion
          testID="tall-menu"
          title="Which phrase do you want to save?"
          visible
        />
      </SafeAreaProvider>,
    );

    const sheet = view.getByTestId('tall-menu-sheet');
    const sheetStyle = StyleSheet.flatten(sheet.props.style);
    expect(sheetStyle.maxHeight).toBe(Math.round(844 * 0.85));

    const scroll = view.getByTestId('tall-menu-scroll');
    expect(scroll.type).toBe('RCTScrollView');
    expect(StyleSheet.flatten(scroll.props.style)).toMatchObject({ flexGrow: 0, flexShrink: 1 });
    expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');

    // All 12 items live inside the ScrollView, while title and Cancel remain pinned outside it.
    expect(within(scroll).getByTestId('tall-menu-candidate-0')).toBeTruthy();
    expect(within(scroll).getByTestId('tall-menu-candidate-11')).toBeTruthy();
    expect(within(scroll).queryByRole('header')).toBeNull();
    expect(within(scroll).queryByTestId('tall-menu-cancel')).toBeNull();

    expect(within(sheet).getByRole('header')).toHaveTextContent('Which phrase do you want to save?');
    expect(within(sheet).getByTestId('tall-menu-cancel')).toBeTruthy();
    await view.unmount();
  });

  it('respects top safe-area insets when capping maxHeight on short viewports', async () => {
    const shortViewport = { width: 390, height: 400, scale: 3, fontScale: 1 };
    Dimensions.set({ screen: shortViewport, window: shortViewport });
    const onClose = jest.fn();
    const view = await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 400 },
          insets: { top: 120, right: 0, bottom: 20, left: 0 },
        }}
      >
        <ChatMessageMenu
          items={makeItems(8, jest.fn())}
          onClose={onClose}
          reducedMotion
          testID="short-menu"
          title="Actions"
          visible
        />
      </SafeAreaProvider>,
    );

    const sheetStyle = StyleSheet.flatten(view.getByTestId('short-menu-sheet').props.style);
    expect(sheetStyle.maxHeight).toBe(400 - 120 - 16);
    await view.unmount();
  });

  it('still runs the selected scrollable item action only after dismissal completes', async () => {
    jest.useFakeTimers();
    try {
      const onSelect = jest.fn();
      const onDismissed = jest.fn();
      const items = makeItems(6, onSelect);
      let visible = true;
      const onClose = jest.fn(() => {
        visible = false;
      });

      const renderMenu = () => (
        <SafeAreaProvider initialMetrics={baseMetrics}>
          <ChatMessageMenu
            items={items}
            onClose={onClose}
            onDismissed={onDismissed}
            reducedMotion
            testID="action-menu"
            title="Choose phrase"
            visible={visible}
          />
        </SafeAreaProvider>
      );

      const view = await render(renderMenu());
      await fireEvent.press(view.getByTestId('action-menu-candidate-5'));
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(onSelect).not.toHaveBeenCalled();

      await view.rerender(renderMenu());
      await act(async () => {
        jest.advanceTimersByTime(SHEET_EXIT_FALLBACK_MS);
      });

      expect(onDismissed).toHaveBeenCalledTimes(1);
      expect(onSelect).toHaveBeenCalledWith('candidate-5');
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });
});
