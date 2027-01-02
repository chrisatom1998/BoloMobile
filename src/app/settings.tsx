import Constants from 'expo-constants';
import { useRouter, type Href } from 'expo-router';
import { Activity, ArchiveRestore, Bell, ChevronRight, DatabaseBackup, ExternalLink, FileDown, FileText, Languages, LifeBuoy, LockKeyhole, ShieldCheck, Sparkles, Trash2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Linking, Platform, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AiConsentGate } from '@/components/ai-consent-gate';
import { BoloTutorial } from '@/components/bolo-tutorial';
import { SegmentedControl } from '@/components/segmented-control';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { useLargeTextLayout } from '@/hooks/use-large-text-layout';
import { showAppAlert } from '@/lib/app-alert';
import { openPublicPage, type PublicPage } from '@/lib/public-pages';
import { observe } from '@/lib/observability';
import { applyRestoredReminder, cancelOtherPracticeReminders, cancelPracticeReminder, NotificationPermissionError, schedulePracticeReminder, supportsPracticeReminders } from '@/lib/practice-reminder';
import { parseProgressBackup, progressBackupFileName, serializeProgressBackup, type ProgressBackup } from '@/lib/progress-backup';
import { pickProgressBackupText, ProgressBackupFileError, shareProgressBackup } from '@/lib/progress-backup-file';
import { pronunciationForBackup } from '@/lib/pronunciation-progress-store';
import { DEFAULT_MOTION_PREFERENCE, defaultLearnerProfile, defaultReminderSettings } from '@/lib/storage';
import { deleteBoloData, deletionInProgress, useDeletionInProgress } from '@/lib/data-deletion';
import { useAppState } from '@/state/app-state';
import type { MotionPreference, ReminderSettings } from '@/state/app-state-types';
import { makeStyles, radius, spacing, useSharedStyles, useTheme, type, buttons, lift } from '@/theme';

export function formatReminderTime(hour: number, minute = 0) {
  const normalizedHour = Math.min(23, Math.max(0, Math.round(hour)));
  const normalizedMinute = Math.min(59, Math.max(0, Math.round(minute)));
  return `${normalizedHour % 12 || 12}:${String(normalizedMinute).padStart(2, '0')} ${normalizedHour >= 12 ? 'PM' : 'AM'}`;
}

/** Morning, lunch, and evening choices; a non-preset time from a lesson offer or backup stays listed with its exact minutes. */
const reminderPresetHours = [7, 9, 12, 18, 19, 20, 21] as const;

type ReminderTimeOption = { hour: number; minute: number; value: string };

function normalizeReminderClock(hour: number, minute = 0) {
  return {
    hour: Math.min(23, Math.max(0, Math.round(hour))),
    minute: Math.min(59, Math.max(0, Math.round(minute))),
  };
}

function reminderTimeValue(hour: number, minute = 0) {
  const normalized = normalizeReminderClock(hour, minute);
  return `${normalized.hour}:${normalized.minute}`;
}

function reminderTimeOptions(saved?: { hour: number; minute: number }): ReminderTimeOption[] {
  const slots: ReminderTimeOption[] = reminderPresetHours.map((hour) => ({
    hour,
    minute: 0,
    value: reminderTimeValue(hour, 0),
  }));
  if (saved) {
    const normalized = normalizeReminderClock(saved.hour, saved.minute);
    const value = reminderTimeValue(normalized.hour, normalized.minute);
    if (!slots.some((slot) => slot.value === value)) {
      slots.push({ ...normalized, value });
    }
  }
  return slots.sort((a, b) => (a.hour * 60 + a.minute) - (b.hour * 60 + b.minute));
}

function parseReminderTimeValue(value: string): { hour: number; minute: number } | undefined {
  if (value === 'off') return undefined;
  const [hourPart, minutePart = '0'] = value.split(':');
  return normalizeReminderClock(Number(hourPart), Number(minutePart));
}

const motionDescriptions: Record<Exclude<MotionPreference, 'system'>, string> = {
  gentle: 'Uses calm, short transitions. This is Bolo’s default.',
  lively: 'Adds more movement to progress, feedback, captions, and the voice orb.',
  reduced: 'Turns off nonessential movement.',
};

function motionDescription(preference: MotionPreference) {
  if (preference === 'system') {
    if (Platform.OS === 'android') return 'Follows your Android device’s Remove animations setting.';
    if (Platform.OS === 'web') return 'Follows your browser or system’s Reduce Motion setting.';
    return 'Follows your iPhone’s Reduce Motion setting.';
  }
  return motionDescriptions[preference];
}

function motionPriorityCopy() {
  if (Platform.OS === 'android') return 'Your Android device’s Remove animations setting always takes priority.';
  if (Platform.OS === 'web') return 'Your browser or system’s Reduce Motion setting always takes priority.';
  return 'Your iPhone’s Reduce Motion setting always takes priority.';
}

export default function SettingsScreen() {
  const router = useRouter();
  const state = useAppState();
  const { colors } = useTheme();
  const sharedStyles = useSharedStyles();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { fontScale, width: windowWidth } = useWindowDimensions();
  const largeTextLayout = useLargeTextLayout();
  const { aiConsent, aiConsentWithdrawal, clearAllData, clientId, setAiConsent } = state;
  const learnerProfile = state.learnerProfile ?? { ...defaultLearnerProfile(), completed: true };
  const reminder = state.reminder ?? defaultReminderSettings();
  const remindersSupported = supportsPracticeReminders();
  const motionPreference = state.motionPreference ?? DEFAULT_MOTION_PREFERENCE;
  const stackMotionPreferences = fontScale >= 1.2 || windowWidth < 360;
  const { restoreProgress, setGoal, setMotionPreference, setReminder, updateLearnerProfile } = state;
  const [tourOpen, setTourOpen] = useState(false);
  const deleting = useDeletionInProgress();
  const [withdrawing, setWithdrawing] = useState(false);
  const savingWithdrawal = withdrawing || aiConsentWithdrawal === 'saving';
  const [savingReminder, setSavingReminder] = useState(false);
  const [backupBusy, setBackupBusy] = useState<'export' | 'restore' | null>(null);
  const backupInFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const savingReminderRef = useRef(false);
  const withdrawalInFlightRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  function withdraw() {
    if (withdrawing || aiConsentWithdrawal === 'saving') return;
    showAppAlert(
      'Withdraw AI processing consent?',
      'AI Listen, typed coaching, live voice, and pronunciation feedback will stop working until you consent again. Lessons, reviews and saved phrases still work offline.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Withdraw', style: 'destructive', onPress: () => void performWithdrawal() },
      ],
    );
  }

  async function performWithdrawal() {
    if (withdrawalInFlightRef.current) return;
    withdrawalInFlightRef.current = true;
    setWithdrawing(true);
    try {
      const saved = await setAiConsent(false);
      if (saved && mountedRef.current) {
        observe('consent_declined');
        showAppAlert('AI consent withdrawn', 'Connected AI features are now disabled.');
      }
    } finally {
      withdrawalInFlightRef.current = false;
      if (mountedRef.current) setWithdrawing(false);
    }
  }

  function openPage(page: PublicPage, title: string) {
    void openPublicPage(page).catch((error: unknown) => {
      showAppAlert(`Could not open ${title}`, error instanceof Error ? error.message : 'Check your connection and try again.');
    });
  }

  function confirmDeletion() {
    if (backupInFlightRef.current || deletionInProgress()) return;
    showAppAlert(
      'Delete your Bolo data?',
      'This permanently deletes reports tied to this installation, recent Asha chat history, saved phrases, practice progress, your consent choice, and the current random app identifier. Data on this device is deleted even if Bolo can’t reach the server.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete data', style: 'destructive', onPress: () => { if (!backupInFlightRef.current) void deleteBoloData(clientId, clearAllData); } },
      ],
    );
  }

  async function changeReminder(hour?: number, minute = 0) {
    if (!remindersSupported || savingReminderRef.current) return;
    savingReminderRef.current = true;
    setSavingReminder(true);
    try {
      // The current notification is only cancelled once the new setting is
      // stored: a failed save is already reported and rolls the setting back,
      // so the previous reminder must still be scheduled. A rejected save
      // counts as a failed one.
      if (hour === undefined) {
        const disabled = { ...reminder, enabled: false, notificationId: null };
        if (!(await setReminder(disabled).catch(() => false))) return;
        try {
          await cancelPracticeReminder(reminder);
          await cancelOtherPracticeReminders(null).catch(() => undefined);
        } catch (error) {
          // The notification is still scheduled, so put the saved setting back to match it.
          if (!(await setReminder(reminder).catch(() => false))) {
            throw new Error('The reminder may still be scheduled, but Bolo could not restore its setting. Check your reminder and try again.');
          }
          throw error;
        }
        return;
      }
      // Schedule the new time alongside the current notification rather than replacing it.
      const next = minute
        ? await schedulePracticeReminder({ ...reminder, notificationId: null }, hour, minute)
        : await schedulePracticeReminder({ ...reminder, notificationId: null }, hour);
      if (!(await setReminder(next).catch(() => false))) {
        await cancelPracticeReminder(next).catch(() => undefined);
        return;
      }
      if (reminder.notificationId && reminder.notificationId !== next.notificationId) {
        // A failure here is retried by the sweep below, which also knows the previous id.
        await cancelPracticeReminder(reminder).catch(() => undefined);
      }
      try {
        // Also removes marked reminders left behind by an earlier interrupted update.
        await cancelOtherPracticeReminders(next.notificationId, reminder.notificationId ? [reminder.notificationId] : []);
      } catch {
        // The new reminder is scheduled and saved, so keep it. Rolling back to the previous id is
        // unsafe: the sweep settles each cancellation separately, so it may already have removed
        // that reminder even though it reported a failure.
        throw new Error('A second reminder may still be scheduled. Check your reminders and try again.');
      }
    } catch (error) {
      if (mountedRef.current) {
        if (error instanceof NotificationPermissionError) {
          const actions = Platform.OS === 'web'
            ? [{ text: 'OK', style: 'cancel' as const }]
            : [
                { text: 'Not now', style: 'cancel' as const },
                { text: 'Open Settings', onPress: () => { void Linking.openSettings().catch(() => {}); } },
              ];
          showAppAlert('Could not update reminder', error.message, actions);
        } else {
          showAppAlert('Could not update reminder', error instanceof Error ? error.message : 'Try again from system settings.');
        }
      }
    } finally {
      savingReminderRef.current = false;
      if (mountedRef.current) setSavingReminder(false);
    }
  }

  function backupErrorMessage(error: unknown, fallback: string) {
    return error instanceof ProgressBackupFileError ? error.message : fallback;
  }

  async function exportProgress() {
    if (backupInFlightRef.current || deletionInProgress()) return;
    backupInFlightRef.current = true;
    setBackupBusy('export');
    try {
      const pronunciationProgress = await pronunciationForBackup().catch(() => {
        throw new ProgressBackupFileError('Bolo could not read your pronunciation scores. Try again in a moment.');
      });
      if (!mountedRef.current) return;
      await shareProgressBackup(serializeProgressBackup({ ...state, reminder, pronunciationProgress }), progressBackupFileName());
    } catch (error) {
      if (mountedRef.current) {
        showAppAlert('Could not export progress', backupErrorMessage(error, 'Bolo could not open the share sheet. Try again in a moment.'));
      }
    } finally {
      backupInFlightRef.current = false;
      if (mountedRef.current) setBackupBusy(null);
    }
  }

  async function chooseBackup() {
    if (backupInFlightRef.current || deletionInProgress()) return;
    backupInFlightRef.current = true;
    setBackupBusy('restore');
    let backup: ProgressBackup | null = null;
    try {
      const text = await pickProgressBackupText();
      if (text === null || !mountedRef.current) return;
      const parsed = parseProgressBackup(text);
      if (!parsed.ok) {
        showAppAlert('Could not restore progress', parsed.error);
        return;
      }
      backup = parsed.backup;
    } catch (error) {
      if (mountedRef.current) {
        showAppAlert('Could not restore progress', backupErrorMessage(error, 'Bolo could not open that file. Try again or choose a different backup.'));
      }
    } finally {
      backupInFlightRef.current = false;
      if (mountedRef.current) setBackupBusy(null);
    }
    if (backup && mountedRef.current) confirmRestore(backup);
  }

  function confirmRestore(backup: ProgressBackup) {
    // Shown after the picker guard is released: the web alert runs onPress synchronously.
    const exported = new Date(backup.exportedAt).toLocaleDateString();
    showAppAlert(
      'Replace progress on this device?',
      `Restoring the backup from ${exported} replaces the saved phrases, reviews, lesson progress, ${backup.data.pronunciationProgress ? 'pronunciation scores, ' : ''}streaks, goal, and learning preferences on this device. Your AI consent choice and Asha chat history are not changed.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Restore', style: 'destructive', onPress: () => void performRestore(backup) },
      ],
    );
  }

  // A failed reminder save rolls state back to the device's previous reminder, whose
  // notification applyRestoredReminder may already have cancelled. Drop the replacement
  // notification and reschedule the previous reminder so OS and saved state agree.
  async function revertRestoredReminder(replacement: ReminderSettings) {
    if (replacement.notificationId && replacement.notificationId !== reminder.notificationId) {
      await cancelPracticeReminder(replacement).catch(() => undefined);
    }
    if (!reminder.enabled) return;
    try {
      const rescheduled = await schedulePracticeReminder({ ...reminder, notificationId: null }, reminder.hour, reminder.minute);
      if (!(await setReminder(rescheduled))) await cancelPracticeReminder(rescheduled).catch(() => undefined);
    } catch {
      // Leave the reminder as it was saved; the alert asks the learner to check it.
    }
  }

  async function performRestore(backup: ProgressBackup) {
    if (backupInFlightRef.current || deletionInProgress()) return;
    backupInFlightRef.current = true;
    setBackupBusy('restore');
    try {
      const { reminder: backupReminder, ...progress } = backup.data;
      // restoreProgress reports and rolls back its own storage failures.
      if (!(await restoreProgress(progress))) return;
      const outcome = await applyRestoredReminder(reminder, backupReminder);
      if (!(await setReminder(outcome.reminder))) {
        await revertRestoredReminder(outcome.reminder);
        if (mountedRef.current) {
          showAppAlert('Progress restored', 'Your learning progress from the backup is now on this device, but Bolo could not save the practice reminder. Check your reminder below.');
        }
        return;
      }
      if (!mountedRef.current) return;
      const reminderNote = outcome.status === 'not-scheduled'
        ? ' Your practice reminder was restored as off because Bolo could not schedule it. Turn it on again below.'
        : outcome.status === 'unchanged'
          ? ' Your existing practice reminder was kept.'
          : '';
      showAppAlert('Progress restored', `Your learning progress from the backup is now on this device.${reminderNote}`);
    } finally {
      backupInFlightRef.current = false;
      if (mountedRef.current) setBackupBusy(null);
    }
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[styles.content, Platform.OS === 'android' && { paddingBottom: spacing.xxl + insets.bottom }]}
      style={sharedStyles.screen}
      testID="settings-scroll"
    >
      {/* Remeasure Settings text after a size change without remounting the tour, consent sheet or controls. */}
      {tourOpen ? <BoloTutorial onClose={() => setTourOpen(false)} scriptPreference={learnerProfile.scriptPreference} /> : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Quick tour" onPress={() => setTourOpen(true)} style={[styles.linkCard, largeTextLayout && styles.linkCardLarge]} testID="settings-tour">
        <View style={styles.icon}><LifeBuoy color={colors.brandText} size={22} /></View>
        <View key={fontScale} style={[styles.copy, largeTextLayout && styles.copyLarge]}><Text style={styles.title}>Quick tour</Text><Text style={styles.body}>Try a Hindi phrase and find your way around Bolo.</Text></View>
        <ChevronRight color={colors.muted} size={20} />
      </Pressable>
      <View style={styles.card}>
        <View style={[styles.row, largeTextLayout && styles.rowLarge]} testID="settings-learning-row">
          <View style={styles.icon}><Languages color={colors.ink} size={22} /></View>
          <View key={fontScale} style={[styles.copy, largeTextLayout && styles.copyLarge]} testID="settings-learning-copy"><Text accessibilityRole="header" style={styles.title}>Learning preferences</Text><Text style={styles.body}>Control script, Asha’s default reply language, and your daily goal</Text></View>
        </View>
        <Text key={`script-${fontScale}`} style={styles.choiceLabel}>Hindi display</Text>
        <SegmentedControl
          accessibilityLabel="Hindi display preference"
          onValueChange={(scriptPreference) => updateLearnerProfile({ scriptPreference })}
          options={[
            { label: 'Both', value: 'both' },
            { accessibilityLabel: 'Hindi script', label: 'हिन्दी', value: 'devanagari' },
            { label: 'Latin', value: 'latin' },
          ]}
          stackedAtLargeText
          value={learnerProfile.scriptPreference}
        />
        <Text key={`reply-${fontScale}`} style={styles.choiceLabel}>Asha replies</Text>
        <SegmentedControl
          accessibilityLabel="Asha reply language preference"
          onValueChange={(responseLanguage) => updateLearnerProfile({ responseLanguage })}
          options={[
            { label: 'English', value: 'en' },
            { label: 'Hindi', value: 'hi' },
          ]}
          stackedAtLargeText
          value={learnerProfile.responseLanguage}
        />
        <Text key={`goal-${fontScale}`} style={styles.choiceLabel}>Daily practice goal</Text>
        <SegmentedControl
          accessibilityLabel="Daily practice goal"
          onValueChange={(minutes) => setGoal(Number(minutes) as 5 | 10 | 15)}
          options={[
            { accessibilityLabel: '5 minutes a day', label: '5 min', value: '5' },
            { accessibilityLabel: '10 minutes a day', label: '10 min', value: '10' },
            { accessibilityLabel: '15 minutes a day', label: '15 min', value: '15' },
          ]}
          stackedAtLargeText
          testID="settings-daily-goal"
          value={String(state.goal ?? 10) as '5' | '10' | '15'}
        />
        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/onboarding', params: { mode: 'recalibrate' } })} style={styles.secondaryButton}><Text key={fontScale} style={styles.secondaryText}>Recalibrate my plan</Text></Pressable>
      </View>

      <View style={styles.card}>
        <View style={[styles.row, largeTextLayout && styles.rowLarge]}>
          <View style={styles.icon}><Sparkles color={colors.forest} size={22} /></View>
          <View key={fontScale} style={[styles.copy, largeTextLayout && styles.copyLarge]}><Text accessibilityRole="header" style={styles.title}>Motion</Text><Text style={styles.body}>Gentle movement, or almost none</Text></View>
        </View>
        <Text key={`motion-${fontScale}`} style={styles.choiceLabel}>Animation style</Text>
        <SegmentedControl
          accessibilityLabel="Movement preference"
          columnCount={2}
          compact
          onValueChange={setMotionPreference}
          options={[
            { label: 'Gentle', value: 'gentle' },
            { label: 'Reduced', value: 'reduced' },
            // Older builds offered System and Lively; keep whichever one is saved visible until it is changed.
            ...(motionPreference === 'system' ? [{ label: 'System', value: 'system' as const }] : []),
            ...(motionPreference === 'lively' ? [{ label: 'Lively', value: 'lively' as const }] : []),
          ]}
          stacked={stackMotionPreferences}
          stackedAtLargeText
          testID="motion-preference-control"
          value={motionPreference}
        />
        <Text key={`description-${fontScale}`} accessibilityLiveRegion="polite" style={styles.detail}>{motionDescription(motionPreference)}</Text>
        <Text key={`priority-${fontScale}`} style={styles.motionPriority}>{motionPriorityCopy()}</Text>
      </View>

      {remindersSupported ? (
        <View style={styles.card}>
          <View style={[styles.row, largeTextLayout && styles.rowLarge]}>
          <View style={styles.icon}><Bell color={colors.brand} size={22} /></View>
            <View key={fontScale} style={[styles.copy, largeTextLayout && styles.copyLarge]}><Text accessibilityRole="header" style={styles.title}>Practice reminder</Text><Text style={styles.body}>{reminder.enabled ? `Daily at ${formatReminderTime(reminder.hour, reminder.minute)}` : 'Off · reminders stay on this device'}</Text></View>
          </View>
          <SegmentedControl
            accessibilityLabel="Practice reminder time"
            columnCount={2}
            compact
            disabled={savingReminder}
            disabledHint="Bolo is updating your reminder."
            onValueChange={(next) => {
              const parsed = parseReminderTimeValue(next);
              void changeReminder(parsed?.hour, parsed?.minute);
            }}
            options={[
              { label: 'Off', value: 'off' },
              ...reminderTimeOptions(reminder.enabled ? { hour: reminder.hour, minute: reminder.minute } : undefined)
                .map(({ hour, minute, value }) => ({ label: formatReminderTime(hour, minute), value })),
            ]}
            stackedAtLargeText
            testID="practice-reminder-control"
            value={reminder.enabled ? reminderTimeValue(reminder.hour, reminder.minute) : 'off'}
          />
        </View>
      ) : null}

      {aiConsent || savingWithdrawal || aiConsentWithdrawal === 'failed' ? (
        <View style={styles.card}>
          <View style={[styles.row, largeTextLayout && styles.rowLarge]}>
            <View style={styles.icon}><ShieldCheck color={colors.forest} size={22} /></View>
            <View key={fontScale} style={[styles.copy, largeTextLayout && styles.copyLarge]}><Text accessibilityRole="header" style={styles.title}>AI coaching consent</Text><Text style={styles.body}>
              {savingWithdrawal ? 'AI is off. Saving your choice…' : aiConsentWithdrawal === 'failed' ? 'AI is off for this session. Save your choice again before closing Bolo.' : 'Enabled for the current privacy notice'}
            </Text></View>
          </View>
          <Text key={fontScale} style={styles.detail}>After consent, Listen text, typed messages, active live voice turns, and pronunciation recordings are processed by Bolo&apos;s backend and OpenAI for AI speech, transcription, or coaching.</Text>
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: savingWithdrawal }} disabled={savingWithdrawal} onPress={aiConsentWithdrawal === 'failed' ? () => void performWithdrawal() : withdraw} style={[styles.destructiveButton, savingWithdrawal && styles.disabled]}><Trash2 color={colors.danger} size={18} /><Text key={fontScale} style={styles.destructiveText}>{savingWithdrawal ? 'Saving…' : aiConsentWithdrawal === 'failed' ? 'Retry saving withdrawal' : 'Withdraw consent'}</Text></Pressable>
        </View>
      ) : (
        <AiConsentGate compact={{ body: 'Asha coaching is off. Lessons, reviews and saved-phrase audio all work offline without it.', label: 'Review and turn on Asha coaching' }}><View /></AiConsentGate>
      )}

      <Pressable accessibilityRole="button" onPress={() => router.push('/privacy')} style={[styles.linkCard, largeTextLayout && styles.linkCardLarge]} testID="settings-privacy-link">
        <View style={styles.icon}><LockKeyhole color={colors.ink} size={22} /></View>
        <View key={fontScale} style={[styles.copy, largeTextLayout && styles.copyLarge]}><Text style={styles.title}>Privacy & data use</Text><Text style={styles.body}>Read the in-app data summary</Text></View>
        <ChevronRight color={colors.muted} size={20} />
      </Pressable>

      <Pressable accessibilityRole="link" onPress={() => openPage('privacy', 'Privacy Policy')} style={[styles.linkCard, largeTextLayout && styles.linkCardLarge]}>
        <View style={styles.icon}><ExternalLink color={colors.ink} size={22} /></View>
        <View key={fontScale} style={[styles.copy, largeTextLayout && styles.copyLarge]}><Text style={styles.title}>Public Privacy Policy</Text><Text style={styles.body}>Open the current policy on the web</Text></View>
        <ChevronRight color={colors.muted} size={20} />
      </Pressable>

      <Pressable accessibilityRole="link" onPress={() => openPage('support', 'Support')} style={[styles.linkCard, largeTextLayout && styles.linkCardLarge]}>
        <View style={styles.icon}><LifeBuoy color={colors.ink} size={22} /></View>
        <View key={fontScale} style={[styles.copy, largeTextLayout && styles.copyLarge]}><Text style={styles.title}>Support</Text><Text style={styles.body}>Get help or make a privacy request</Text></View>
        <ChevronRight color={colors.muted} size={20} />
      </Pressable>

      <Pressable accessibilityRole="link" onPress={() => openPage('terms', 'Terms of Use')} style={[styles.linkCard, largeTextLayout && styles.linkCardLarge]}>
        <View style={styles.icon}><FileText color={colors.ink} size={22} /></View>
        <View key={fontScale} style={[styles.copy, largeTextLayout && styles.copyLarge]}><Text style={styles.title}>Terms of Use</Text><Text style={styles.body}>Read Bolo&apos;s public terms</Text></View>
        <ChevronRight color={colors.muted} size={20} />
      </Pressable>

      <Pressable accessibilityRole="button" onPress={() => router.push('/diagnostics' as Href)} style={[styles.linkCard, largeTextLayout && styles.linkCardLarge]}>
        <View style={styles.icon}><Activity color={colors.ink} size={22} /></View>
        <View key={fontScale} style={[styles.copy, largeTextLayout && styles.copyLarge]}><Text style={styles.title}>Diagnostics for support</Text><Text style={styles.body}>Simple counts that help us fix problems. Stays on this phone.</Text></View>
        <ChevronRight color={colors.muted} size={20} />
      </Pressable>

      <View style={styles.card} testID="settings-progress-backup">
        <View style={[styles.row, largeTextLayout && styles.rowLarge]}>
          <View style={styles.icon}><ArchiveRestore color={colors.forest} size={22} /></View>
          <View key={fontScale} style={[styles.copy, largeTextLayout && styles.copyLarge]}><Text accessibilityRole="header" style={styles.title}>Progress backup</Text><Text style={styles.body}>Keep your progress when you change phones</Text></View>
        </View>
        <Text key={fontScale} style={styles.detail}>Export saves your plan, saved phrases, reviews, lesson progress, streaks, and reminder time to a file you choose where to keep. It does not include your random app identifier, AI consent choice, or Asha chat history. The file is not encrypted.</Text>
        <View style={[styles.buttonRow, largeTextLayout && styles.buttonRowLarge]}>
          <Pressable
            accessibilityHint="Opens the share sheet to save a backup file"
            accessibilityLabel="Export progress"
            accessibilityRole="button"
            accessibilityState={{ disabled: deleting || backupBusy !== null, busy: backupBusy === 'export' }}
            disabled={deleting || backupBusy !== null}
            onPress={() => void exportProgress()}
            style={[styles.secondaryButton, styles.backupButton, (deleting || backupBusy !== null) && styles.disabled]}
            testID="settings-export-progress"
          >
            <FileDown color={colors.forestText} size={18} /><Text key={fontScale} style={[styles.secondaryText, styles.backupText]}>{backupBusy === 'export' ? 'Preparing…' : 'Export progress'}</Text>
          </Pressable>
          <Pressable
            accessibilityHint="Choose a backup file. You will confirm before progress is replaced."
            accessibilityLabel="Restore from backup"
            accessibilityRole="button"
            accessibilityState={{ disabled: deleting || backupBusy !== null, busy: backupBusy === 'restore' }}
            disabled={deleting || backupBusy !== null}
            onPress={() => void chooseBackup()}
            style={[styles.secondaryButton, styles.backupButton, (deleting || backupBusy !== null) && styles.disabled]}
            testID="settings-restore-progress"
          >
            <ArchiveRestore color={colors.forestText} size={18} /><Text key={fontScale} style={[styles.secondaryText, styles.backupText]}>{backupBusy === 'restore' ? 'Restoring…' : 'Restore from backup'}</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.card}>
        <View style={[styles.row, largeTextLayout && styles.rowLarge]}>
          <View style={styles.icon}><DatabaseBackup color={colors.danger} size={22} /></View>
          <View key={fontScale} style={[styles.copy, largeTextLayout && styles.copyLarge]}><Text accessibilityRole="header" style={styles.title}>Delete Bolo data</Text><Text style={styles.body}>Reports and this device&apos;s local data</Text></View>
        </View>
        <Text key={fontScale} style={styles.detail}>Deletes any reports you sent from this installation, then erases your phrases, progress, chat history, and settings on this device and replaces your random app identifier. If Bolo can’t reach the server, data on this device is still deleted and Bolo shows your old app ID so you can ask support to remove any remaining reports.</Text>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: deleting || backupBusy !== null }} disabled={deleting || backupBusy !== null} onPress={confirmDeletion} style={[styles.destructiveButton, (deleting || backupBusy !== null) && styles.disabled]}>
          <Trash2 color={colors.danger} size={18} /><Text key={fontScale} style={styles.destructiveText}>{deleting ? 'Deleting…' : 'Delete my Bolo data'}</Text>
        </Pressable>
      </View>

      <View key={fontScale} style={styles.about}>
        <Text style={sharedStyles.eyebrow}>Bolo {Constants.expoConfig?.version ?? '1.0.0'}</Text>
        <Text style={styles.aboutText}>A practical Hindi learning app with offline scenarios and optional AI coaching.</Text>
      </View>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.lg },
  card: { backgroundColor: c.paperRaised, ...lift(c), borderRadius: radius.lg, borderCurve: 'continuous', padding: spacing.lg, gap: spacing.lg },
  linkCard: { backgroundColor: c.paperRaised, ...lift(c), borderRadius: radius.lg, borderCurve: 'continuous', padding: spacing.lg, gap: spacing.md, flexDirection: 'row', alignItems: 'center' },
  linkCardLarge: { flexDirection: 'column', alignItems: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowLarge: { flexDirection: 'column', alignItems: 'flex-start' },
  icon: { width: 32, height: 44, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: spacing.xs },
  copyLarge: { flex: 0, width: '100%' },
  title: { ...type.label, color: c.ink, fontWeight: '700' },
  body: { ...type.caption, color: c.muted },
  detail: { ...type.caption, color: c.muted },
  motionPriority: { ...type.caption, color: c.muted },
  destructiveButton: { minHeight: 48, borderRadius: radius.md, borderCurve: 'continuous', borderWidth: 1, borderColor: c.dangerLine, backgroundColor: c.dangerSoft, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  destructiveText: { ...type.label, color: c.danger, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  choiceLabel: { ...type.eyebrow, color: c.muted },
  secondaryButton: buttons.secondary,
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  buttonRowLarge: { flexDirection: 'column' },
  backupButton: { flexGrow: 1, flexBasis: 160, flexDirection: 'row', gap: spacing.sm, paddingVertical: spacing.sm },
  secondaryText: buttons.secondaryText,
  backupText: { flexShrink: 1 },
  about: { padding: spacing.lg, gap: spacing.sm },
  aboutText: { ...type.caption, color: c.muted },
}));
