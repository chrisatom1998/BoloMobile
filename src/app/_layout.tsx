import '../../global.css';

import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { HeroUINativeProvider } from 'heroui-native/provider';
import { useEffect } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppErrorBoundary } from '@/components/app-error-boundary';
import { TapPressable } from '@/components/tap-pressable';
import { useHindiFont } from '@/hooks/use-hindi-font';
import { usePracticeReminderRouting } from '@/hooks/use-practice-reminder-routing';
import { observe } from '@/lib/observability';
import { releaseSplashScreen } from '@/lib/splash-screen';
import { AshaVoiceSessionProvider } from '@/state/asha-voice-session';
import { AppStateProvider, useAppState } from '@/state/app-state';
import { displayFont, hindiType, makeStyles, spacing, useTheme, type } from '@/theme';

// Keep the native splash up until persisted app state has hydrated; AppNavigator releases it.
// Module scope, per the expo-splash-screen docs: inside a component it can run after the splash is already gone.
SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  useHindiFont();
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <HeroUINativeProvider>
          <AppErrorBoundary>
            <AppStateProvider>
              <AshaVoiceSessionProvider>
                <AppNavigator />
              </AshaVoiceSessionProvider>
            </AppStateProvider>
          </AppErrorBoundary>
        </HeroUINativeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function AppNavigator() {
  const { hydrated } = useAppState();
  const { colors } = useTheme();
  const styles = useStyles();
  usePracticeReminderRouting(hydrated);

  useEffect(() => {
    if (!hydrated) return;
    releaseSplashScreen();
    observe('app_opened');
  }, [hydrated]);

  return (
    <>
      <StatusBar animated style="dark" />
      {hydrated ? (
        <Stack
          screenOptions={{
            headerBackButtonDisplayMode: 'minimal',
            headerShadowVisible: false,
            headerStyle: { backgroundColor: colors.background },
            headerTintColor: colors.ink,
            headerTitleStyle: { ...type.label, color: colors.ink },
            // Large titles use the same serif as the tab screens' own headings.
            headerLargeTitleShadowVisible: false,
            headerLargeStyle: { backgroundColor: colors.background },
            headerLargeTitleStyle: { color: colors.ink, fontFamily: displayFont, fontWeight: '700' },
            contentStyle: { backgroundColor: colors.background },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Bolo', headerBackTitle: 'Bolo' }} />
          <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />
          <Stack.Screen
            name="review"
            options={({ navigation }) => ({
              title: 'Quick review',
              // A short, self-contained session reads as an iOS sheet: swipe down or tap Done to leave.
              presentation: 'modal',
              headerRight: () => (
                <SheetDoneButton
                  onPress={() => {
                    if (navigation.canGoBack()) navigation.goBack();
                    else router.replace('/');
                  }}
                />
              ),
            })}
          />
          <Stack.Screen name="lesson-plans" options={{ title: 'Lesson plans', headerLargeTitle: true }} />
          <Stack.Screen name="settings" options={{ title: 'Settings', headerLargeTitle: true }} />
          <Stack.Screen name="diagnostics" options={{ title: 'Private diagnostics' }} />
          <Stack.Screen name="privacy" options={{ title: 'Privacy & data use' }} />
          <Stack.Screen name="chat-history" options={{ title: 'Chat history' }} />
          <Stack.Screen name="last-session" options={{ title: 'Last session' }} />
          <Stack.Screen name="live-translate" options={{ headerShown: false }} />
          <Stack.Screen name="scene/[id]" options={{ title: 'Lesson' }} />
          <Stack.Screen name="pronunciation" options={{ title: 'Pronunciation' }} />
        </Stack>
      ) : (
        <View accessibilityLabel="Loading Bolo" accessibilityLiveRegion="polite" accessibilityRole="progressbar" style={styles.loading} testID="app-hydration-loading">
          <Text accessibilityElementsHidden importantForAccessibility="no-hide-descendants" maxFontSizeMultiplier={1.2} style={styles.loadingMark}>ब</Text>
          <ActivityIndicator color={colors.brand} />
        </View>
      )}
    </>
  );
}

function SheetDoneButton({ onPress }: { onPress: () => void }) {
  const styles = useStyles();
  return (
    <TapPressable accessibilityLabel="Done" accessibilityRole="button" hitSlop={8} onPress={onPress} style={styles.sheetDone}>
      <Text style={styles.sheetDoneText}>Done</Text>
    </TapPressable>
  );
}

const useStyles = makeStyles((c) => ({
  sheetDone: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.xs },
  sheetDoneText: { ...type.label, color: c.brandText },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    backgroundColor: c.background,
  },
  loadingMark: {
    ...hindiType(48),
    color: c.brand,
  },
}));
