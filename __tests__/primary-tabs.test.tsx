import { render } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';

jest.mock('lucide-react-native', () => ({
  AudioLines: () => null,
  BarChart3: () => null,
  BookOpen: () => null,
  House: () => null,
}));

jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return { Tabs: Object.assign(
    ({ children, ...props }: PropsWithChildren<Record<string, unknown>>) => React.createElement(View, { testID: 'web-tabs', ...props }, children),
    { Screen: ({ name, options }: { name: string; options: unknown }) => React.createElement(View, { testID: `web-tab-${name}`, options }) },
  ) };
});

jest.mock('expo-router/unstable-native-tabs', () => {
  const React = jest.requireActual('react');
  const { Text, View } = jest.requireActual('react-native');
  const Trigger = ({ children, name }: PropsWithChildren<{ name: string }>) => React.createElement(View, { testID: `tab-${name}` }, children);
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

import { layout } from '../src/theme';
import WebTabsLayout from '../src/app/(tabs)/_layout.web';
import PrimaryTabsLayout from '../src/app/(tabs)/_layout';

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

  it('does not show an empty badge when nothing is due', async () => {
    mockDuePhrases = [];
    const view = await render(<PrimaryTabsLayout />);

    expect(view.queryByTestId('tab-badge')).toBeNull();
    mockDuePhrases = [{ en: 'Hello', hi: 'नमस्ते', latin: 'namaste' }];
  });

  it('uses the same four destinations and review badge in the web bottom bar', async () => {
    const view = await render(<WebTabsLayout />);

    expect(view.getByTestId('web-tabs').props.screenOptions).toMatchObject({
      tabBarLabelPosition: 'below-icon',
      tabBarStyle: { height: layout.webTabBarHeight },
    });
    expect(view.getByTestId('web-tab-index').props.options.title).toBe('Today');
    expect(view.getByTestId('web-tab-live').props.options.title).toBe('Asha');
    expect(view.getByTestId('web-tab-phrases').props.options).toMatchObject({ title: 'Phrases', tabBarBadge: 1 });
    expect(view.getByTestId('web-tab-progress').props.options.title).toBe('Progress');
  });
});
