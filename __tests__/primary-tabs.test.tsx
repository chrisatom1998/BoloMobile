import { render } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { Platform } from 'react-native';

jest.mock('expo-router/unstable-native-tabs', () => {
  const React = jest.requireActual('react');
  const { Text, View } = jest.requireActual('react-native');
  const Trigger = ({ children, name, ...props }: PropsWithChildren<{ name: string }>) => React.createElement(View, { testID: `tab-${name}`, ...props }, children);
  Trigger.Icon = () => null;
  Trigger.Label = ({ children }: PropsWithChildren) => React.createElement(Text, null, children);
  Trigger.Badge = ({ children }: PropsWithChildren) => React.createElement(Text, { testID: 'tab-badge' }, children);
  const NativeTabs = Object.assign(
    ({ children, ...props }: PropsWithChildren<Record<string, unknown>>) => React.createElement(View, { testID: 'native-tabs', ...props }, children),
    { Trigger },
  );
  return { NativeTabs };
});

let mockDuePhrases = [{ en: 'Hello', hi: 'नमस्ते', latin: 'namaste' }];

jest.mock('@/state/app-state', () => ({
  useAppState: () => ({ duePhrases: mockDuePhrases }),
}));

import PrimaryTabsLayout from '../src/app/(tabs)/_layout';
import { colors } from '../src/theme';

describe('primary tab navigation', () => {
  it('keeps the learning loop visible and surfaces due phrase count without changing tab routes', async () => {
    const view = await render(<PrimaryTabsLayout />);

    expect(view.getByTestId('native-tabs')).toBeTruthy();
    expect(view.getByTestId('tab-index')).toBeTruthy();
    expect(view.getByTestId('tab-live')).toBeTruthy();
    expect(view.getByTestId('tab-phrases')).toBeTruthy();
    expect(view.getByTestId('tab-progress')).toBeTruthy();
    expect(view.getByText('Today')).toBeTruthy();
    expect(view.getByText('Asha')).toBeTruthy();
    expect(view.getByText('Phrases')).toBeTruthy();
    expect(view.getByText('Progress')).toBeTruthy();
    expect(view.getByTestId('tab-badge').props.children).toBe('1');
    expect(view.getByTestId('native-tabs').props.disableTransparentOnScrollEdge).toBe(true);
  });

  it('keeps the paper background under the Today list and floating portrait', async () => {
    const view = await render(<PrimaryTabsLayout />);
    expect(view.getByTestId('tab-index').props.contentStyle?.backgroundColor).toBe(colors.background);
  });

  it('does not show an empty badge when nothing is due', async () => {
    mockDuePhrases = [];
    const view = await render(<PrimaryTabsLayout />);

    expect(view.queryByTestId('tab-badge')).toBeNull();
    mockDuePhrases = [{ en: 'Hello', hi: 'नमस्ते', latin: 'namaste' }];
  });

  it('injects and cleans up compact web tab bar CSS so the 4th tab label never clips on narrow viewports', async () => {
    const platformSpy = jest.replaceProperty(Platform, 'OS', 'web');
    const styleEl = { id: '', textContent: '', remove: jest.fn() };
    const appendChild = jest.fn();
    const getElementById = jest.fn(() => null);
    const createElement = jest.fn(() => styleEl);
    const originalDocument = (globalThis as { document?: unknown }).document;
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { head: { appendChild }, getElementById, createElement },
    });

    try {
      const view = await render(<PrimaryTabsLayout />);
      expect(createElement).toHaveBeenCalledWith('style');
      expect(styleEl.id).toBe('bolo-web-native-tabs-style');
      expect(styleEl.textContent).toContain('max-width: calc(100vw - 16px)');
      expect(styleEl.textContent).toContain('padding: 0 14px');
      expect(styleEl.textContent).toContain('font-size: 13px');
      expect(appendChild).toHaveBeenCalledWith(styleEl);

      await view.unmount();
      expect(styleEl.remove).toHaveBeenCalledTimes(1);
    } finally {
      platformSpy.restore();
      if (originalDocument === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        Object.defineProperty(globalThis, 'document', { configurable: true, value: originalDocument });
      }
    }
  });
});
