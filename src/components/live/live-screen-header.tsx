import { Settings } from 'lucide-react-native';
import { Platform, Text, useWindowDimensions, View } from 'react-native';

import { AshaMinimizeButton, AshaSwipeToMinimize } from '@/components/asha-minimize-control';
import { JournalDisplay } from '@/components/journal-chrome';
import type { LiveScreenViewProps } from '@/components/live/live-screen-types';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { hapticSelect } from '@/lib/haptics';
import { layout, spacing } from '@/theme';

export function LiveScreenHeader({
  accessibilityCompact,
  activeMode,
  aiConsent,
  changeResponseLanguage,
  colors,
  composingAtLargeText,
  floatingAsha,
  insets,
  languageControlLocked,
  realtimeStatus,
  reflowHeaderLayout,
  responseLanguage,
  router,
  setActiveMode,
  styles,
  wrapHeaderForMinimize,
}: LiveScreenViewProps) {
  const narrow = useWindowDimensions().width < layout.headerStackBelow;
  const nextLanguage = responseLanguage === 'hi' ? 'en' : 'hi';
  const languageLabel = responseLanguage === 'hi'
    ? 'Asha voice language: Hindi. Switch to English'
    : 'Asha voice language: English. Switch to Hindi';
  const canMinimize = floatingAsha.available && aiConsent && realtimeStatus !== 'disconnected';
  const wrapControls = accessibilityCompact || (!reflowHeaderLayout && (narrow || (canMinimize && wrapHeaderForMinimize)));

  const selectMode = (mode: 'voice' | 'chat') => {
    if (mode === activeMode) return;
    hapticSelect();
    setActiveMode(mode);
  };

  const headerTopbar = (
    <View
      style={[
        styles.topbar,
        reflowHeaderLayout && !accessibilityCompact && styles.topbarLarge,
        wrapControls && styles.topbarCompact,
      ]}
      testID="asha-header-topbar"
    >
      <View style={[styles.headerIdentity, reflowHeaderLayout && styles.headerIdentityLarge]}>
        <View style={[styles.headerCopy, reflowHeaderLayout && styles.headerCopyStacked]}>
          <JournalDisplay maxFontSizeMultiplier={layout.headerFontScaleCap} style={styles.headerTitle}>Asha</JournalDisplay>
        </View>
      </View>

      {aiConsent && !composingAtLargeText ? (
        <View accessibilityLabel="Asha mode" style={styles.modeToggle} testID="asha-mode-toggle">
          <Pressable
            accessibilityLabel="Voice mode"
            accessibilityRole="button"
            accessibilityState={{ selected: activeMode === 'voice' }}
            onPress={() => selectMode('voice')}
            style={[styles.modeToggleTab, activeMode === 'voice' && styles.modeToggleTabActive]}
            testID="asha-mode-voice"
          >
            <Text maxFontSizeMultiplier={layout.headerFontScaleCap} style={[styles.modeToggleText, activeMode === 'voice' && styles.modeToggleTextActive]}>Voice</Text>
          </Pressable>
          <Pressable
            accessibilityLabel="Chat mode"
            accessibilityRole="button"
            accessibilityState={{ selected: activeMode === 'chat' }}
            onPress={() => selectMode('chat')}
            style={[styles.modeToggleTab, activeMode === 'chat' && styles.modeToggleTabActive]}
            testID="asha-mode-chat"
          >
            <Text maxFontSizeMultiplier={layout.headerFontScaleCap} style={[styles.modeToggleText, activeMode === 'chat' && styles.modeToggleTextActive]}>Chat</Text>
          </Pressable>
        </View>
      ) : null}

      {composingAtLargeText ? null : (
        <View style={[styles.headerActions, reflowHeaderLayout && !accessibilityCompact && styles.headerActionsStacked]}>
          {aiConsent ? (
            <Pressable
              accessibilityHint={languageControlLocked ? 'End the current request or live voice session to change Asha voice language.' : 'Switches Asha between Hindi and English.'}
              accessibilityLabel={languageLabel}
              accessibilityRole="button"
              accessibilityState={{ disabled: languageControlLocked }}
              disabled={languageControlLocked}
              onPress={() => {
                hapticSelect();
                changeResponseLanguage(nextLanguage);
              }}
              style={[styles.languageChip, languageControlLocked && styles.disabled]}
              testID="asha-language-pill"
            >
              <Text maxFontSizeMultiplier={layout.headerFontScaleCap} style={styles.languageChipText}>
                {responseLanguage === 'hi' ? 'HI' : 'EN'}
              </Text>
            </Pressable>
          ) : null}
          {canMinimize ? (
            <AshaMinimizeButton onPress={floatingAsha.minimize} />
          ) : null}
          <Pressable
            accessibilityLabel="Settings"
            accessibilityRole="button"
            onPress={() => router.push('/settings')}
            style={styles.headerSettings}
            testID="asha-settings"
          >
            <Settings aria-hidden color={colors.ink} size={20} strokeWidth={2} />
          </Pressable>
        </View>
      )}
    </View>
  );

  // On web, Expo's NativeTabs pill bar is fixed at the top of the viewport (y=24..64px),
  // so Asha's header starts below it rather than sitting behind the tab bar.
  const headerTopPadding = Platform.OS === 'web'
    ? insets.top + layout.webTabBarInset + spacing.sm
    : insets.top + spacing.xs;

  return (
    <View style={[styles.screenHeader, narrow && styles.screenHeaderNarrow, { paddingTop: headerTopPadding }]} testID="asha-screen-header">
      {canMinimize
        ? <AshaSwipeToMinimize onMinimize={floatingAsha.minimize}>{headerTopbar}</AshaSwipeToMinimize>
        : headerTopbar}
    </View>
  );
}
