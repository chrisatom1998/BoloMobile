import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Dimensions, Linking, Platform, StyleSheet } from 'react-native';

const mockPush = jest.fn();
const mockUseAppState = jest.fn();
const mockSetMotionPreference = jest.fn();
let mockSafeAreaInsets = { bottom: 0, left: 0, right: 0, top: 0 };

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => mockSafeAreaInsets,
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@/lib/voice', () => ({ isRealtimeVoiceSessionActive: () => false }));
jest.mock('@/lib/offline-voice-player', () => ({ playOfflineSpeech: jest.fn(async () => true) }));

jest.mock('lucide-react-native', () => ({
  Activity: () => null,
  X: () => null,
  Volume2: () => null,
  LanguagesIcon: () => null,
  Check: () => null,
  Mic: () => null,
  RotateCcw: () => null,
  ChevronLeft: () => null,
  AudioLines: () => null,
  BookOpen: () => null,
  ChartColumn: () => null,
  House: () => null,
  ArchiveRestore: () => null,
  Bell: () => null,
  ChevronRight: () => null,
  DatabaseBackup: () => null,
  ExternalLink: () => null,
  FileDown: () => null,
  FileText: () => null,
  LifeBuoy: () => null,
  LockKeyhole: () => null,
  Languages: () => null,
  ShieldCheck: () => null,
  Sparkles: () => null,
  Trash2: () => null,
}));

jest.mock('@/components/ai-consent-gate', () => ({
  AiConsentGate: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock('@/lib/app-alert', () => ({
  showAppAlert: jest.fn(),
}));

jest.mock('@/lib/public-pages', () => ({
  openPublicPage: jest.fn(async () => undefined),
}));

jest.mock('@/lib/practice-reminder', () => ({
  NotificationPermissionError: class NotificationPermissionError extends Error {},
  cancelOtherPracticeReminders: jest.fn(async () => undefined),
  cancelPracticeReminder: jest.fn(async (current) => ({ ...current, enabled: false, notificationId: null })),
  clearAllPracticeReminders: jest.fn(async () => undefined),
  schedulePracticeReminder: jest.fn(async (_current, hour, minute = 0) => ({
    enabled: true,
    hour,
    minute,
    notificationId: 'test-reminder',
  })),
  supportsPracticeReminders: jest.fn(() => true),
}));

jest.mock('@/services/bolo-api', () => ({
  deleteMobileData: jest.fn(),
}));

jest.mock('@/lib/sync-outbox', () => ({
  syncOutbox: { clear: jest.fn(async () => undefined) },
}));

jest.mock('@/state/app-state', () => ({
  useAppState: () => mockUseAppState(),
}));

import SettingsScreen, { formatReminderTime } from '../src/app/settings';
import * as segmentedControlModule from '../src/components/segmented-control';
import { showAppAlert } from '../src/lib/app-alert';
import { cancelOtherPracticeReminders, cancelPracticeReminder, clearAllPracticeReminders, NotificationPermissionError, schedulePracticeReminder, supportsPracticeReminders } from '../src/lib/practice-reminder';
import { syncOutbox } from '../src/lib/sync-outbox';
import { deleteMobileData } from '../src/services/bolo-api';

const showAppAlertMock = showAppAlert as jest.MockedFunction<typeof showAppAlert>;
const clearAllPracticeRemindersMock = clearAllPracticeReminders as jest.MockedFunction<typeof clearAllPracticeReminders>;
const cancelOtherPracticeRemindersMock = cancelOtherPracticeReminders as jest.MockedFunction<typeof cancelOtherPracticeReminders>;
const cancelPracticeReminderMock = cancelPracticeReminder as jest.MockedFunction<typeof cancelPracticeReminder>;
const schedulePracticeReminderMock = schedulePracticeReminder as jest.MockedFunction<typeof schedulePracticeReminder>;
const supportsPracticeRemindersMock = supportsPracticeReminders as jest.MockedFunction<typeof supportsPracticeReminders>;
const deleteMobileDataMock = deleteMobileData as jest.MockedFunction<typeof deleteMobileData>;

type AlertAction = {
  onPress?: () => void;
  style?: 'cancel' | 'default' | 'destructive';
  text: string;
};

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

function actionsFor(title: string): AlertAction[] {
  const call = showAppAlertMock.mock.calls.findLast(([alertTitle]) => alertTitle === title);
  expect(call).toBeDefined();
  return (call?.[2] ?? []) as AlertAction[];
}

function runAlertAction(title: string, actionText: string) {
  const action = actionsFor(title).find(({ text }) => text === actionText);
  expect(action?.onPress).toBeDefined();
  action?.onPress?.();
}

async function flushMicrotasks() {
  await act(async () => {
    for (let index = 0; index < 8; index += 1) await Promise.resolve();
  });
}

describe('SettingsScreen lifecycle and UI', () => {
  let clearAllData: jest.MockedFunction<() => Promise<void>>;
  let setAiConsent: jest.MockedFunction<(consent: boolean) => Promise<boolean>>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockSafeAreaInsets = { bottom: 0, left: 0, right: 0, top: 0 };
    clearAllData = jest.fn(async () => undefined);
    setAiConsent = jest.fn(async (_consent: boolean) => true);
    mockUseAppState.mockReturnValue({
      aiConsent: true,
      clearAllData,
      clientId: 'client-12345678',
      motionPreference: 'gentle',
      setAiConsent,
      setMotionPreference: mockSetMotionPreference,
    });
    deleteMobileDataMock.mockResolvedValue({ deleted: true });
  });

  it('formats midnight and noon using twelve-hour clock labels', () => {
    expect(formatReminderTime(0)).toBe('12:00 AM');
    expect(formatReminderTime(12)).toBe('12:00 PM');
  });

  it('replays the tour and returns to Settings when finished', async () => {
    const view = await render(<SettingsScreen />);
    await fireEvent.press(view.getByTestId('settings-tour'));
    await fireEvent.press(view.getByTestId('tutorial-next'));
    await fireEvent.press(view.getByTestId('tutorial-next'));
    await fireEvent.press(view.getByTestId('tutorial-done'));
    expect(view.queryByTestId('tutorial')).toBeNull();
    expect(view.getByTestId('settings-tour')).toBeEnabled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('remeasures Settings when the learner enlarges text in the tour and shrinks it again', async () => {
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    const resize = async (fontScale: number) => act(async () => Dimensions.set({
      screen: { ...screen, fontScale }, window: { ...window, width: 375, height: 667, fontScale },
    }));
    try {
      await resize(1);
      const view = await render(<SettingsScreen />);
      const scroll = view.getByTestId('settings-scroll');
      const tourButton = view.getByTestId('settings-tour');
      const intro = view.getByText('Try a Hindi phrase and find your way around Bolo.');
      const copy = view.getByTestId('settings-learning-copy');
      await fireEvent.press(tourButton);
      await fireEvent.press(view.getByTestId('tutorial-next'));
      await resize(3);
      expect(view.getByTestId('tutorial-step-title')).toHaveTextContent('Try a reply');
      await fireEvent.press(view.getByTestId('tutorial-close'));
      expect(StyleSheet.flatten(view.getByTestId('settings-learning-copy').props.style).width).toBe('100%');
      await resize(1);
      expect(view.getByTestId('settings-scroll')).toBe(scroll);
      expect(view.getByTestId('settings-tour')).toBe(tourButton);
      expect(view.getByText('Try a Hindi phrase and find your way around Bolo.')).not.toBe(intro);
      expect(view.getByTestId('settings-learning-copy')).not.toBe(copy);
      expect(StyleSheet.flatten(view.getByTestId('settings-learning-copy').props.style).width).toBeUndefined();
      const goal = view.getByLabelText('Daily practice goal: 10 minutes a day');
      const goalText = view.getByText('10 min');
      await resize(1.2);
      expect(view.getByLabelText('Daily practice goal: 10 minutes a day')).toBe(goal);
      expect(view.getByText('10 min')).not.toBe(goalText);
      expect(view.queryByTestId('tutorial')).toBeNull();
      expect(setAiConsent).not.toHaveBeenCalled();
      expect(mockSetMotionPreference).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
    } finally {
      await act(async () => Dimensions.set({ screen, window }));
    }
  });

  it('offers two plain movement choices and saves the selected option', async () => {
    const view = await render(<SettingsScreen />);
    const gentle = view.getByLabelText('Movement preference: Gentle');
    const reduced = view.getByLabelText('Movement preference: Reduced');

    expect(gentle.props.accessibilityState).toEqual({ disabled: false, selected: true });
    expect(StyleSheet.flatten(reduced.props.style).minHeight).toBeGreaterThanOrEqual(44);
    expect(view.queryByLabelText('Movement preference: Lively')).toBeNull();
    expect(view.queryByLabelText('Movement preference: System')).toBeNull();
    expect(view.getByText('Your iPhone’s Reduce Motion setting always takes priority.')).toBeTruthy();

    await fireEvent.press(reduced);
    expect(mockSetMotionPreference).toHaveBeenCalledWith('reduced');
  });

  it('keeps Asha’s reply language and the daily practice goal editable', async () => {
    const view = await render(<SettingsScreen />);

    expect(view.getByLabelText('Asha reply language preference: English')).toBeTruthy();
    expect(view.getByLabelText('Asha reply language preference: Hindi')).toBeTruthy();
    expect(view.getByLabelText('Daily practice goal: 5 minutes a day')).toBeTruthy();
    expect(view.getByLabelText('Daily practice goal: 10 minutes a day')).toBeTruthy();
    expect(view.getByLabelText('Daily practice goal: 15 minutes a day')).toBeTruthy();
  });

  it('keeps a previously saved Lively choice visible so it can be changed', async () => {
    mockUseAppState.mockReturnValue({ ...mockUseAppState(), motionPreference: 'lively' });
    const view = await render(<SettingsScreen />);
    expect(view.getByLabelText('Movement preference: Lively').props.accessibilityState).toEqual({ disabled: false, selected: true });
    expect(view.queryByLabelText('Movement preference: System')).toBeNull();
  });

  describe('reminder changes stay consistent with the scheduled notification', () => {
    const current = { enabled: true, hour: 19, minute: 0, notificationId: 'old-reminder' };

    async function renderWithReminder(setReminder: jest.Mock) {
      mockUseAppState.mockReturnValue({ ...mockUseAppState(), reminder: current, setReminder });
      return render(<SettingsScreen />);
    }

    it('keeps the previous notification when saving a new time fails', async () => {
      const setReminder = jest.fn(async () => false);
      const view = await renderWithReminder(setReminder);

      await fireEvent.press(view.getByLabelText('Practice reminder time: 7:00 AM'));
      await flushMicrotasks();

      // Scheduled alongside the current notification, never replacing it.
      expect(schedulePracticeReminderMock).toHaveBeenCalledWith({ ...current, notificationId: null }, 7);
      expect(setReminder).toHaveBeenCalledWith({ enabled: true, hour: 7, minute: 0, notificationId: 'test-reminder' });
      // Only the orphaned replacement is cancelled; the saved setting rolled back to the old one, which still fires.
      expect(cancelPracticeReminderMock.mock.calls.map(([settings]) => settings.notificationId)).toEqual(['test-reminder']);
    });

    it('cancels the previous notification only after the new time is stored', async () => {
      const setReminder = jest.fn(async () => true);
      const view = await renderWithReminder(setReminder);

      await fireEvent.press(view.getByLabelText('Practice reminder time: 7:00 AM'));
      await flushMicrotasks();

      expect(setReminder).toHaveBeenCalledWith({ enabled: true, hour: 7, minute: 0, notificationId: 'test-reminder' });
      expect(cancelPracticeReminderMock).toHaveBeenCalledTimes(1);
      expect(cancelPracticeReminderMock).toHaveBeenCalledWith(current);
      expect(cancelOtherPracticeRemindersMock).toHaveBeenCalledWith('test-reminder', ['old-reminder']);
      expect(setReminder.mock.invocationCallOrder[0]).toBeLessThan(cancelPracticeReminderMock.mock.invocationCallOrder[0] ?? 0);
    });

    it('sweeps the old notification when its first cancellation attempt fails', async () => {
      const setReminder = jest.fn(async () => true);
      cancelPracticeReminderMock.mockRejectedValueOnce(new Error('first cancel failed'));
      const view = await renderWithReminder(setReminder);

      await fireEvent.press(view.getByLabelText('Practice reminder time: 7:00 AM'));
      await flushMicrotasks();

      expect(cancelOtherPracticeRemindersMock).toHaveBeenCalledWith('test-reminder', ['old-reminder']);
      expect(setReminder).toHaveBeenCalledTimes(1);
      expect(showAppAlertMock).not.toHaveBeenCalledWith('Could not update reminder', expect.any(String));
    });

    it('keeps the saved replacement when the old reminder cannot be confirmed gone', async () => {
      const setReminder = jest.fn(async () => true);
      cancelPracticeReminderMock.mockRejectedValueOnce(new Error('old cancel failed'));
      // The sweep settles each cancellation on its own, so a rejection does not mean
      // the previous reminder survived. Rolling back to its id could point at nothing.
      cancelOtherPracticeRemindersMock.mockRejectedValueOnce(new Error('sweep failed'));
      const view = await renderWithReminder(setReminder);

      await fireEvent.press(view.getByLabelText('Practice reminder time: 7:00 AM'));
      await flushMicrotasks();

      expect(cancelPracticeReminderMock.mock.calls.map(([settings]) => settings.notificationId)).toEqual(['old-reminder']);
      expect(setReminder).toHaveBeenCalledTimes(1);
      expect(setReminder).toHaveBeenCalledWith({ enabled: true, hour: 7, minute: 0, notificationId: 'test-reminder' });
      expect(showAppAlertMock).toHaveBeenCalledWith(
        'Could not update reminder',
        'A second reminder may still be scheduled. Check your reminders and try again.',
      );
    });

    it('leaves the notification scheduled when saving the off setting fails', async () => {
      const setReminder = jest.fn(async () => false);
      const view = await renderWithReminder(setReminder);

      await fireEvent.press(view.getByLabelText('Practice reminder time: Off'));
      await flushMicrotasks();

      expect(setReminder).toHaveBeenCalledWith({ ...current, enabled: false, notificationId: null });
      expect(cancelPracticeReminderMock).not.toHaveBeenCalled();
      expect(schedulePracticeReminderMock).not.toHaveBeenCalled();
    });

    it('cancels the notification once the off setting is stored', async () => {
      const setReminder = jest.fn(async () => true);
      const view = await renderWithReminder(setReminder);

      await fireEvent.press(view.getByLabelText('Practice reminder time: Off'));
      await flushMicrotasks();

      expect(setReminder).toHaveBeenCalledWith({ ...current, enabled: false, notificationId: null });
      expect(cancelPracticeReminderMock).toHaveBeenCalledWith(current);
      expect(cancelOtherPracticeRemindersMock).toHaveBeenCalledWith(null);
    });

    it('restores the saved reminder when the notification cannot be cancelled after turning off', async () => {
      const setReminder = jest.fn(async () => true);
      cancelPracticeReminderMock.mockRejectedValueOnce(new Error('native failure'));
      const view = await renderWithReminder(setReminder);

      await fireEvent.press(view.getByLabelText('Practice reminder time: Off'));
      await flushMicrotasks();

      await waitFor(() => expect(showAppAlertMock).toHaveBeenCalledWith('Could not update reminder', 'native failure'));
      expect(setReminder).toHaveBeenNthCalledWith(1, { ...current, enabled: false, notificationId: null });
      expect(setReminder).toHaveBeenNthCalledWith(2, current);
    });

    it('warns when turning off fails and the saved reminder cannot be restored', async () => {
      const setReminder = jest.fn()
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false);
      cancelPracticeReminderMock.mockRejectedValueOnce(new Error('native failure'));
      const view = await renderWithReminder(setReminder);

      await fireEvent.press(view.getByLabelText('Practice reminder time: Off'));
      await flushMicrotasks();

      expect(showAppAlertMock).toHaveBeenCalledWith(
        'Could not update reminder',
        'The reminder may still be scheduled, but Bolo could not restore its setting. Check your reminder and try again.',
      );
    });
  });

  it('gives reminder choices balanced rows of two at default iPhone text size', async () => {
    const originalWindow = Dimensions.get('window');
    const originalScreen = Dimensions.get('screen');
    const defaultIPhone = { fontScale: 1, height: 852, scale: 3, width: 393 };
    try {
      Dimensions.set({ screen: defaultIPhone, window: defaultIPhone });
      const view = await render(<SettingsScreen />);

      expect(view.getByTestId('practice-reminder-control-row-1').children).toHaveLength(2);
      expect(view.getByTestId('practice-reminder-control-row-2').children).toHaveLength(2);

      for (const label of [
        'Movement preference: Gentle',
        'Movement preference: Reduced',
        'Practice reminder time: 7:00 AM',
        'Practice reminder time: 9:00 AM',
        'Practice reminder time: 7:00 PM',
        'Practice reminder time: 8:00 PM',
      ]) {
        expect(StyleSheet.flatten(view.getByLabelText(label).props.style).minHeight).toBeGreaterThanOrEqual(44);
      }

      await view.unmount();
    } finally {
      Dimensions.set({ screen: originalScreen, window: originalWindow });
    }
  });

  it('stacks the movement choices at moderate Dynamic Type on a narrow phone', async () => {
    const originalWindow = Dimensions.get('window');
    const originalScreen = Dimensions.get('screen');
    const narrow = { fontScale: 1.25, height: 844, scale: 1, width: 320 };
    try {
      Dimensions.set({ screen: narrow, window: narrow });
      const view = await render(<SettingsScreen />);

      const reduced = view.getByLabelText('Movement preference: Reduced');
      expect(StyleSheet.flatten(reduced.props.style).minHeight).toBeGreaterThanOrEqual(48);
      expect(view.queryByTestId('motion-preference-control-row-1')).toBeNull();
      expect(view.getByTestId('motion-preference-control').children).toHaveLength(2);
      await view.unmount();
    } finally {
      Dimensions.set({ screen: originalScreen, window: originalWindow });
    }
  });

  it('deletes remote reports before local data, then reports success', async () => {
    const remoteDeletion = deferred<{ deleted: true }>();
    deleteMobileDataMock.mockReturnValue(remoteDeletion.promise);
    const view = await render(<SettingsScreen />);

    await fireEvent.press(view.getByRole('button', { name: 'Delete my Bolo data' }));
    await act(async () => runAlertAction('Delete your Bolo data?', 'Delete data'));

    expect(deleteMobileDataMock).toHaveBeenCalledTimes(1);
    expect(deleteMobileDataMock).toHaveBeenCalledWith('client-12345678');
    // Queued reports are dropped first, so no retry can file one after the server deletion.
    expect(syncOutbox.clear).toHaveBeenCalledTimes(1);
    expect((syncOutbox.clear as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan(deleteMobileDataMock.mock.invocationCallOrder[0]!);
    expect(clearAllData).not.toHaveBeenCalled();
    expect(view.getByRole('button', { name: 'Deleting…' }).props.accessibilityState).toEqual({ disabled: true });

    remoteDeletion.resolve({ deleted: true });
    await waitFor(() => expect(clearAllData).toHaveBeenCalledTimes(1));
    expect(clearAllPracticeRemindersMock).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(showAppAlertMock).toHaveBeenCalledWith(
      'Bolo data deleted',
      expect.stringContaining('new random app identifier'),
    ));
    expect(view.getByRole('button', { name: 'Delete my Bolo data' }).props.accessibilityState).toEqual({ disabled: false });
  });

  it('deletes local data and warns that the server copy may remain when remote deletion fails', async () => {
    deleteMobileDataMock.mockRejectedValueOnce(new Error('Deletion service unavailable.'));
    const view = await render(<SettingsScreen />);

    await fireEvent.press(view.getByRole('button', { name: 'Delete my Bolo data' }));
    await act(async () => runAlertAction('Delete your Bolo data?', 'Delete data'));

    await waitFor(() => expect(showAppAlertMock).toHaveBeenCalledWith(
      'Deleted from this device',
      'Your data on this device was deleted. Bolo couldn’t reach the server, so your reports may still be stored there. To have them deleted, contact support with this old app ID: client-12345678.',
    ));
    expect(deleteMobileDataMock).toHaveBeenCalledWith('client-12345678');
    expect(clearAllPracticeRemindersMock).toHaveBeenCalledTimes(1);
    expect(clearAllData).toHaveBeenCalledTimes(1);
    expect(view.getByRole('button', { name: 'Delete my Bolo data' }).props.accessibilityState).toEqual({ disabled: false });
  });

  it('continues the local wipe when clearing practice reminders fails', async () => {
    const warning = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    clearAllPracticeRemindersMock.mockRejectedValueOnce(new Error('Reminder cancellation failed.'));
    const view = await render(<SettingsScreen />);

    await fireEvent.press(view.getByRole('button', { name: 'Delete my Bolo data' }));
    await act(async () => runAlertAction('Delete your Bolo data?', 'Delete data'));

    await waitFor(() => expect(clearAllData).toHaveBeenCalledTimes(1));
    expect(showAppAlertMock).toHaveBeenCalledWith('Bolo data deleted', expect.any(String));
    expect(warning).toHaveBeenCalledWith('Bolo could not clear every practice reminder before deletion.', expect.any(Error));
  });

  it('keeps the old app ID in the error when both server and local deletion fail', async () => {
    deleteMobileDataMock.mockRejectedValueOnce(new Error('Deletion service unavailable.'));
    clearAllData.mockRejectedValueOnce(new Error('Local data was left in place.'));
    const view = await render(<SettingsScreen />);

    await fireEvent.press(view.getByRole('button', { name: 'Delete my Bolo data' }));
    await act(async () => runAlertAction('Delete your Bolo data?', 'Delete data'));

    await waitFor(() => expect(showAppAlertMock).toHaveBeenCalledWith(
      'Could not delete data',
      'Local data was left in place. Bolo also couldn’t reach the server, so your reports may still be stored there. To have them deleted, contact support with this old app ID: client-12345678.',
    ));
  });

  it('surfaces a local-clear failure without claiming deletion succeeded', async () => {
    clearAllData.mockRejectedValueOnce(new Error('Local data was left in place.'));
    const view = await render(<SettingsScreen />);

    await fireEvent.press(view.getByRole('button', { name: 'Delete my Bolo data' }));
    await act(async () => runAlertAction('Delete your Bolo data?', 'Delete data'));

    await waitFor(() => expect(clearAllData).toHaveBeenCalledTimes(1));
    expect(deleteMobileDataMock).toHaveBeenCalledTimes(1);
    expect(showAppAlertMock).toHaveBeenCalledWith('Could not delete data', 'Local data was left in place.');
    expect(showAppAlertMock).not.toHaveBeenCalledWith('Bolo data deleted', expect.any(String));
    expect(view.getByRole('button', { name: 'Delete my Bolo data' }).props.accessibilityState).toEqual({ disabled: false });
  });

  it('locks duplicate deletion submissions while the first request is pending', async () => {
    const remoteDeletion = deferred<{ deleted: true }>();
    deleteMobileDataMock.mockReturnValue(remoteDeletion.promise);
    const view = await render(<SettingsScreen />);

    await fireEvent.press(view.getByRole('button', { name: 'Delete my Bolo data' }));
    const submit = actionsFor('Delete your Bolo data?').find(({ text }) => text === 'Delete data')?.onPress;
    expect(submit).toBeDefined();
    await act(async () => {
      submit?.();
      submit?.();
      await Promise.resolve();
    });

    expect(deleteMobileDataMock).toHaveBeenCalledTimes(1);
    remoteDeletion.resolve({ deleted: true });
    await waitFor(() => expect(clearAllData).toHaveBeenCalledTimes(1));
  });

  it.each([true, false])('finishes a confirmed wipe after leaving Settings (server reachable: %s)', async (online) => {
    const remote = deferred<{ deleted: true }>();
    deleteMobileDataMock.mockReturnValueOnce(remote.promise);
    const view = await render(<SettingsScreen />);
    await fireEvent.press(view.getByRole('button', { name: 'Delete my Bolo data' }));
    await act(async () => runAlertAction('Delete your Bolo data?', 'Delete data'));
    await view.unmount();
    const reopened = await render(<SettingsScreen />);
    expect(reopened.getByRole('button', { name: 'Deleting…' })).toBeDisabled();
    expect(reopened.getByRole('button', { name: 'Restore from backup' })).toBeDisabled();
    await reopened.unmount();
    if (online) remote.resolve({ deleted: true });
    else remote.reject(new Error('offline'));
    await flushMicrotasks();
    expect(deleteMobileDataMock).toHaveBeenCalledTimes(1);
    expect(clearAllPracticeRemindersMock).toHaveBeenCalledTimes(1);
    expect(clearAllData).toHaveBeenCalledTimes(1);
    expect(showAppAlertMock).toHaveBeenCalledWith(
      online ? 'Bolo data deleted' : 'Deleted from this device',
      online ? expect.stringContaining('new random app identifier') : expect.stringContaining('client-12345678'),
    );
  });

  it('persists consent withdrawal before reporting success and exposes its pending state', async () => {
    const withdrawal = deferred<boolean>();
    setAiConsent.mockReturnValue(withdrawal.promise);
    const view = await render(<SettingsScreen />);

    await fireEvent.press(view.getByRole('button', { name: 'Withdraw consent' }));
    await act(async () => runAlertAction('Withdraw AI processing consent?', 'Withdraw'));

    expect(setAiConsent).toHaveBeenCalledWith(false);
    const pending = view.getByRole('button', { name: 'Saving…' });
    expect(pending.props.accessibilityState).toEqual({ disabled: true });
    expect(StyleSheet.flatten(pending.props.style).minHeight).toBeGreaterThanOrEqual(44);
    expect(showAppAlertMock).not.toHaveBeenCalledWith('AI consent withdrawn', expect.any(String));

    withdrawal.resolve(true);
    await waitFor(() => expect(showAppAlertMock).toHaveBeenCalledWith(
      'AI consent withdrawn',
      'Connected AI features are now disabled.',
    ));
    expect(view.getByRole('button', { name: 'Withdraw consent' }).props.accessibilityState).toEqual({ disabled: false });
  });

  it('locks duplicate consent withdrawals while the first save is pending', async () => {
    const withdrawal = deferred<boolean>();
    setAiConsent.mockReturnValue(withdrawal.promise);
    const view = await render(<SettingsScreen />);

    await fireEvent.press(view.getByRole('button', { name: 'Withdraw consent' }));
    const submit = actionsFor('Withdraw AI processing consent?').find(({ text }) => text === 'Withdraw')?.onPress;
    expect(submit).toBeDefined();
    await act(async () => {
      submit?.();
      submit?.();
      await Promise.resolve();
    });

    expect(setAiConsent).toHaveBeenCalledTimes(1);
    withdrawal.resolve(true);
    await waitFor(() => expect(showAppAlertMock).toHaveBeenCalledWith(
      'AI consent withdrawn',
      'Connected AI features are now disabled.',
    ));
  });

  it('does not claim consent was withdrawn when persistence fails', async () => {
    setAiConsent.mockResolvedValueOnce(false);
    const view = await render(<SettingsScreen />);

    await fireEvent.press(view.getByRole('button', { name: 'Withdraw consent' }));
    await act(async () => runAlertAction('Withdraw AI processing consent?', 'Withdraw'));
    await flushMicrotasks();

    expect(setAiConsent).toHaveBeenCalledWith(false);
    expect(showAppAlertMock).not.toHaveBeenCalledWith('AI consent withdrawn', expect.any(String));
    expect(view.getByRole('button', { name: 'Withdraw consent' }).props.accessibilityState).toEqual({ disabled: false });
  });

  it('exposes core navigation roles and 44 point destructive actions', async () => {
    const view = await render(<SettingsScreen />);
    const withdraw = view.getByRole('button', { name: 'Withdraw consent' });
    const deletion = view.getByRole('button', { name: 'Delete my Bolo data' });

    expect(StyleSheet.flatten(withdraw.props.style).minHeight).toBeGreaterThanOrEqual(44);
    expect(StyleSheet.flatten(deletion.props.style).minHeight).toBeGreaterThanOrEqual(44);
    expect(view.getByRole('button', { name: /Privacy & data use/u })).toBeTruthy();
    expect(view.getByRole('link', { name: /Public Privacy Policy/u })).toBeTruthy();
    expect(view.getByRole('link', { name: /Support/u })).toBeTruthy();
    expect(view.getByRole('link', { name: /Terms of Use/u })).toBeTruthy();

    await fireEvent.press(view.getByRole('button', { name: /Privacy & data use/u }));
    expect(mockPush).toHaveBeenCalledWith('/privacy');
  });

  it('hides the practice reminder card when reminders are unsupported on web', async () => {
    supportsPracticeRemindersMock.mockReturnValueOnce(false);
    const view = await render(<SettingsScreen />);

    expect(view.queryByTestId('practice-reminder-control')).toBeNull();
    expect(view.queryByText('Practice reminder')).toBeNull();
  });

  it('guards Linking.openSettings rejections when notification permission is denied', async () => {
    const originalOS = Platform.OS;
    const openSettingsSpy = jest.spyOn(Linking, 'openSettings').mockRejectedValueOnce(new Error('cannot open'));
    schedulePracticeReminderMock.mockRejectedValueOnce(new NotificationPermissionError('Notification permission is off.'));
    try {
      const view = await render(<SettingsScreen />);
      await fireEvent.press(view.getByLabelText('Practice reminder time: 7:00 AM'));
      await flushMicrotasks();

      expect(() => runAlertAction('Could not update reminder', 'Open Settings')).not.toThrow();
      await flushMicrotasks();
      expect(openSettingsSpy).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
      openSettingsSpy.mockRestore();
    }
  });

  it('describes offline local deletion truthfully in the Delete Bolo data card', async () => {
    const view = await render(<SettingsScreen />);

    expect(view.getByText(/data on this device is still deleted and Bolo shows your old app ID/u)).toBeTruthy();
    expect(view.queryByText(/nothing is erased/u)).toBeNull();
  });

  it('stacks settings rows and keeps link-card copy full width at accessibility text sizes', async () => {
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    await act(async () => Dimensions.set({ screen: { ...screen, fontScale: 2 }, window: { ...window, fontScale: 2 } }));

    try {
      const view = await render(<SettingsScreen />);
      expect(StyleSheet.flatten(view.getByTestId('settings-learning-row').props.style)).toMatchObject({ alignItems: 'flex-start', flexDirection: 'column' });
      expect(StyleSheet.flatten(view.getByTestId('settings-learning-copy').props.style)).toMatchObject({ flex: 0, width: '100%' });
      expect(StyleSheet.flatten(view.getByTestId('settings-privacy-link').props.style)).toMatchObject({ alignItems: 'flex-start', flexDirection: 'column' });
    }
    finally {
      await act(async () => Dimensions.set({ screen, window }));
    }
  });

  it('shows exact non-zero saved reminder minutes without falsely selecting the :00 preset', async () => {
    const setReminder = jest.fn(async () => true);
    mockUseAppState.mockReturnValue({
      ...mockUseAppState(),
      reminder: { enabled: true, hour: 19, minute: 42, notificationId: 'offer-reminder' },
      setReminder,
    });

    const view = await render(<SettingsScreen />);
    expect(view.getByText('Daily at 7:42 PM')).toBeTruthy();
    expect(view.getByLabelText('Practice reminder time: 7:42 PM').props.accessibilityState).toEqual({ disabled: false, selected: true });
    expect(view.getByLabelText('Practice reminder time: 7:00 PM').props.accessibilityState).toEqual({ disabled: false, selected: false });

    await fireEvent.press(view.getByLabelText('Practice reminder time: 7:00 PM'));
    await flushMicrotasks();
    expect(schedulePracticeReminderMock).toHaveBeenCalledWith(
      { enabled: true, hour: 19, minute: 42, notificationId: null },
      19,
    );
  });

  it('lists a non-preset non-zero reminder time directly without adding its :00 hour', async () => {
    const setReminder = jest.fn(async () => true);
    mockUseAppState.mockReturnValue({
      ...mockUseAppState(),
      reminder: { enabled: true, hour: 14, minute: 15, notificationId: 'backup-reminder' },
      setReminder,
    });

    const view = await render(<SettingsScreen />);
    expect(view.getByLabelText('Practice reminder time: 2:15 PM').props.accessibilityState).toEqual({ disabled: false, selected: true });
    expect(view.queryByLabelText('Practice reminder time: 2:00 PM')).toBeNull();

    await fireEvent.press(view.getByLabelText('Practice reminder time: 2:15 PM'));
    await flushMicrotasks();
    expect(schedulePracticeReminderMock).toHaveBeenCalledWith(
      { enabled: true, hour: 14, minute: 15, notificationId: null },
      14,
      15,
    );
  });

  it('blocks rapid double-taps on practice reminder updates before React state commits', async () => {
    const firstSchedule = deferred<{ enabled: boolean; hour: number; minute: number; notificationId: string }>();
    schedulePracticeReminderMock.mockReturnValueOnce(firstSchedule.promise);
    const setReminder = jest.fn(async () => true);
    mockUseAppState.mockReturnValue({
      ...mockUseAppState(),
      reminder: { enabled: false, hour: 19, minute: 0, notificationId: null },
      setReminder,
    });

    let reminderOnValueChange: ((value: string) => void) | undefined;
    const originalSegmentedControl = segmentedControlModule.SegmentedControl;
    jest.spyOn(segmentedControlModule, 'SegmentedControl').mockImplementation(((props: Parameters<typeof originalSegmentedControl>[0]) => {
      if (props.testID === 'practice-reminder-control') {
        reminderOnValueChange = props.onValueChange;
      }
      return originalSegmentedControl(props);
    }) as typeof originalSegmentedControl);

    await render(<SettingsScreen />);
    expect(reminderOnValueChange).toBeDefined();
    await act(async () => {
      reminderOnValueChange?.('7:0');
      reminderOnValueChange?.('9:0');
      await Promise.resolve();
    });

    expect(schedulePracticeReminderMock).toHaveBeenCalledTimes(1);
    expect(schedulePracticeReminderMock).toHaveBeenCalledWith(
      { enabled: false, hour: 19, minute: 0, notificationId: null },
      7,
    );

    firstSchedule.resolve({ enabled: true, hour: 7, minute: 0, notificationId: 'test-reminder' });
    await flushMicrotasks();
  });

  it('adds Android bottom safe-area inset to the Settings scroll container', async () => {
    const originalOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    mockSafeAreaInsets = { bottom: 48, left: 0, right: 0, top: 0 };
    try {
      const view = await render(<SettingsScreen />);
      expect(StyleSheet.flatten(view.getByTestId('settings-scroll').props.contentContainerStyle).paddingBottom).toBe(80);
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
    }
  });

  it('shows platform-appropriate motion priority and system descriptions on Web and Android', async () => {
    const originalOS = Platform.OS;
    mockUseAppState.mockReturnValue({ ...mockUseAppState(), motionPreference: 'system' });
    try {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
      const webView = await render(<SettingsScreen />);
      expect(webView.getByText('Follows your browser or system’s Reduce Motion setting.')).toBeTruthy();
      expect(webView.getByText('Your browser or system’s Reduce Motion setting always takes priority.')).toBeTruthy();
      await webView.unmount();

      Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
      const androidView = await render(<SettingsScreen />);
      expect(androidView.getByText('Follows your Android device’s Remove animations setting.')).toBeTruthy();
      expect(androidView.getByText('Your Android device’s Remove animations setting always takes priority.')).toBeTruthy();
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
    }
  });
});
