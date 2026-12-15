import '../../global.css';

import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { HeroUINativeProvider } from 'heroui-native/provider';
import { useEffect, useRef } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppErrorBoundary } from '@/components/app-error-boundary';
import { TapPressable } from '@/components/tap-pressable';
import { useHindiFont } from '@/hooks/use-hindi-font';
import { usePracticeReminderRouting } from '@/hooks/use-practice-reminder-routing';
import { showAppAlert } from '@/lib/app-alert';
import { observe } from '@/lib/observability';
import { releaseSplashScreen } from '@/lib/splash-screen';
import { AshaVoiceSessionProvider } from '@/state/asha-voice-session';
import { AppStateProvider, useAppState } from '@/state/app-state';
import { buttons, displayFont, hindiType, makeStyles, maxContentWidth, spacing, useTheme, type } from '@/theme';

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

const standaloneScreens = new Set(['settings', 'privacy', 'diagnostics', 'lesson-plans', 'pronunciation', 'chat-history', 'last-session']);

function AppNavigator() {
  const { hydrated, loadFailure, retryLoad, removeUnreadableChat, phrases, duePhrases, clientId } = useAppState();
  const previousClientId = useRef<string | undefined>(undefined);
  const { colors } = useTheme();
  const styles = useStyles();
  usePracticeReminderRouting(hydrated, Boolean(phrases?.length || duePhrases?.length));

  // Deleting a profile rotates its ID, even if the learner already left Settings.
  // Remove old screens and drafts from the stack before starting fresh.
  useEffect(() => {
    if (!hydrated) return;
    const previous = previousClientId.current;
    previousClientId.current = clientId;
    if (!previous || previous === clientId) return;
    if (router.canDismiss()) router.dismissAll();
    router.replace('/onboarding');
  }, [clientId, hydrated]);

  useEffect(() => {
    if (!hydrated && !loadFailure) return;
    releaseSplashScreen();
    if (hydrated) observe('app_opened');
  }, [hydrated, loadFailure]);

  if (loadFailure) {
    const chat = loadFailure === 'chat';
    return (
      <ScrollView contentContainerStyle={styles.recovery} contentInsetAdjustmentBehavior="automatic">
        <View style={styles.recoveryBody}>
          <Text accessibilityRole="header" style={styles.recoveryTitle}>
            {chat ? 'Couldn’t open your current chat' : 'Couldn’t load your progress'}
          </Text>
          <Text accessibilityRole="alert" style={styles.recoveryText}>
            {chat
              ? 'Unlock your device and try again. Your chat and progress are still saved.'
              : 'Bolo paused setup to protect your saved lessons. Check your device storage and try again.'}
          </Text>
          <TapPressable accessibilityRole="button" onPress={retryLoad} style={buttons.primary}>
            <Text style={buttons.primaryText}>Try again</Text>
          </TapPressable>
          {chat ? (
            <TapPressable accessibilityRole="button" onPress={() => showAppAlert(
              'Remove the current chat?',
              'This permanently removes only the chat Bolo couldn’t open. Your past chats, phrases and lesson progress will stay on this device.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Remove chat', style: 'destructive', onPress: () => void removeUnreadableChat() },
              ],
            )} style={buttons.quiet}>
              <Text style={styles.removeChat}>Remove this chat and continue</Text>
            </TapPressable>
          ) : null}
        </View>
      </ScrollView>
    );
  }

  return (
    <>
      <StatusBar animated style="dark" />
      {hydrated ? (
        <Stack
          screenOptions={({ navigation, route }) => ({
            // Standalone links have no native Back button. Keep normal navigation unchanged.
            ...(standaloneScreens.has(route.name) && !navigation.canGoBack() ? {
              headerRight: () => (
                <SheetDoneButton onPress={() => router.replace(route.name === 'chat-history' || route.name === 'last-session' ? '/live' : '/')} />
              ),
            } : {}),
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
          })}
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
  recovery: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.background, padding: spacing.xl, paddingVertical: spacing.xxl * 2 },
  recoveryBody: { width: '100%', maxWidth: maxContentWidth, gap: spacing.lg },
  recoveryTitle: { ...type.title, color: c.ink },
  recoveryText: { ...type.body, color: c.muted },
  removeChat: { ...buttons.quietText, color: c.danger },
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
