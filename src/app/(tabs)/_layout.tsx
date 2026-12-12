import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { useAppState } from '@/state/app-state';
import { useTheme } from '@/theme';

export { RouteErrorBoundary as ErrorBoundary } from '@/components/app-error-boundary';

const WEB_TAB_BAR_STYLE_ID = 'bolo-web-native-tabs-style';
// Expo Router's web NativeTabs CSS gives each tab 20px side padding, caps the pill at 90vw, and
// forwards numeric labelStyle.fontSize without a `px` unit (falling back to ~16px), which clips
// the 4th tab label ("Progress") on 375-390px viewports. Tighter horizontal padding and a valid
// px font size keep all four labels legible and unclipped without affecting native iOS/Android.
const WEB_TAB_BAR_CSS = [
  '[role="tablist"][aria-label="Main"] { max-width: calc(100vw - 16px); }',
  '[role="tablist"][aria-label="Main"] [role="tab"] { padding: 0 14px; flex-shrink: 0; }',
  '[role="tablist"][aria-label="Main"] [role="tab"] > span { font-size: 13px; }',
].join('\n');

/**
 * The learning loop is deliberately kept to four stable destinations. Keeping
 * the triggers static matters: native tabs remount if their route list changes.
 */
export default function PrimaryTabsLayout() {
  const { duePhrases } = useAppState();
  const { colors } = useTheme();
  const dueCount = duePhrases.length;

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || !document.head) return;
    let style = document.getElementById(WEB_TAB_BAR_STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = WEB_TAB_BAR_STYLE_ID;
      style.textContent = WEB_TAB_BAR_CSS;
      document.head.appendChild(style);
    }
    return () => {
      style?.remove();
    };
  }, []);

  return (
    <NativeTabs
      backgroundColor={colors.paperRaised}
      disableTransparentOnScrollEdge
      iconColor={{ default: colors.muted, selected: colors.brand }}
      indicatorColor={colors.brandSoft}
      labelStyle={{ fontSize: 11, fontWeight: '600' }} // Tab labels: platform tab-bar size, an exception to the type scale.
      labelVisibilityMode="labeled"
      minimizeBehavior="onScrollDown"
      shadowColor={colors.line}
      tintColor={colors.brand}
    >
      <NativeTabs.Trigger name="index" contentStyle={{ backgroundColor: colors.background }}>
        <NativeTabs.Trigger.Icon md="home" sf={{ default: 'house', selected: 'house.fill' }} />
        <NativeTabs.Trigger.Label>Today</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="live">
        <NativeTabs.Trigger.Icon md="graphic_eq" sf="waveform" />
        <NativeTabs.Trigger.Label>Asha</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="phrases">
        <NativeTabs.Trigger.Icon md="menu_book" sf={{ default: 'book.closed', selected: 'book.closed.fill' }} />
        <NativeTabs.Trigger.Label>Phrases</NativeTabs.Trigger.Label>
        {dueCount > 0 ? <NativeTabs.Trigger.Badge>{dueCount > 9 ? '9+' : String(dueCount)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="progress">
        <NativeTabs.Trigger.Icon md="bar_chart" sf={{ default: 'chart.bar', selected: 'chart.bar.fill' }} />
        <NativeTabs.Trigger.Label>Progress</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
