import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Linking, Platform } from 'react-native';

const mockCancelPracticeReminder = jest.fn();
const mockSchedulePracticeReminder = jest.fn();
const mockShowAppAlert = jest.fn();

jest.mock('@/lib/app-alert', () => ({
  showAppAlert: (...args: unknown[]) => mockShowAppAlert(...args),
}));

jest.mock('@/lib/practice-reminder', () => {
  class NotificationPermissionError extends Error {
    constructor(message = 'Notification permission is off. You can enable it in system settings.') {
      super(message);
      this.name = 'NotificationPermissionError';
    }
  }
  const { Platform: RNPlatform } = jest.requireActual('react-native') as typeof import('react-native');
  return {
    cancelPracticeReminder: (...args: unknown[]) => mockCancelPracticeReminder(...args),
    NotificationPermissionError,
    schedulePracticeReminder: (...args: unknown[]) => mockSchedulePracticeReminder(...args),
    supportsPracticeReminders: () => RNPlatform.OS !== 'web',
  };
});

import { LessonReminderOffer } from '../src/components/lesson-reminder-offer';
import { NotificationPermissionError } from '../src/lib/practice-reminder';
import type { ReminderSettings } from '../src/state/app-state-types';

const baseReminder: ReminderSettings = {
  enabled: false,
  hour: 19,
  minute: 0,
  notificationId: null,
  offerAnswered: false,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

describe('LessonReminderOffer', () => {
  const originalOS = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    mockCancelPracticeReminder.mockResolvedValue({ ...baseReminder, enabled: false, notificationId: null });
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
  });

  it('does not render on web where daily local reminders are unsupported', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    const view = await render(<LessonReminderOffer onAnswered={jest.fn()} reminder={baseReminder} />);

    expect(view.queryByTestId('lesson-reminder-offer')).toBeNull();
  });

  it('guards Linking.openSettings rejections when notification permission is denied', async () => {
    const openSettingsSpy = jest.spyOn(Linking, 'openSettings').mockRejectedValueOnce(new Error('cannot open settings'));
    mockSchedulePracticeReminder.mockRejectedValueOnce(new NotificationPermissionError());
    const view = await render(<LessonReminderOffer onAnswered={jest.fn()} reminder={baseReminder} />);

    await fireEvent.press(view.getByTestId('lesson-reminder-yes'));

    await waitFor(() => expect(mockShowAppAlert).toHaveBeenCalledWith(
      'Could not set your reminder',
      'Notification permission is off. You can enable it in system settings.',
      expect.any(Array),
    ));
    const actions = mockShowAppAlert.mock.calls[0]?.[2] as { onPress?: () => void; text: string }[];
    const openSettingsAction = actions.find((action) => action.text === 'Open Settings');
    expect(openSettingsAction).toBeDefined();
    expect(() => openSettingsAction?.onPress?.()).not.toThrow();
    await act(async () => { await Promise.resolve(); });
    expect(openSettingsSpy).toHaveBeenCalledTimes(1);
    openSettingsSpy.mockRestore();
  });

  it('skips callbacks, alerts, and state updates if unmounted while scheduling is in flight', async () => {
    const onAnswered = jest.fn();
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const resolving = deferred<ReminderSettings>();
    mockSchedulePracticeReminder.mockReturnValueOnce(resolving.promise);
    const first = await render(<LessonReminderOffer onAnswered={onAnswered} reminder={baseReminder} />);
    await fireEvent.press(first.getByTestId('lesson-reminder-yes'));
    await first.unmount();
    await act(async () => {
      resolving.resolve({ ...baseReminder, enabled: true, notificationId: 'rem-1', offerAnswered: true });
      await Promise.resolve();
    });
    expect(onAnswered).not.toHaveBeenCalled();

    const rejecting = deferred<ReminderSettings>();
    mockSchedulePracticeReminder.mockReturnValueOnce(rejecting.promise);
    const second = await render(<LessonReminderOffer onAnswered={onAnswered} reminder={baseReminder} />);
    await fireEvent.press(second.getByTestId('lesson-reminder-yes'));
    await second.unmount();
    await act(async () => {
      rejecting.reject(new Error('native error'));
      await Promise.resolve();
    });
    expect(mockShowAppAlert).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('cancels an orphaned scheduled reminder if unmounted while scheduling is in flight', async () => {
    const onAnswered = jest.fn();
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const pending = deferred<ReminderSettings>();
    const scheduled: ReminderSettings = {
      ...baseReminder,
      enabled: true,
      notificationId: 'rem-orphan',
      offerAnswered: true,
    };
    mockSchedulePracticeReminder.mockReturnValueOnce(pending.promise);
    mockCancelPracticeReminder.mockRejectedValueOnce(new Error('cancel failed'));

    const view = await render(<LessonReminderOffer onAnswered={onAnswered} reminder={baseReminder} />);
    await fireEvent.press(view.getByTestId('lesson-reminder-yes'));
    await view.unmount();

    await act(async () => {
      pending.resolve(scheduled);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockCancelPracticeReminder).toHaveBeenCalledTimes(1);
    expect(mockCancelPracticeReminder).toHaveBeenCalledWith(scheduled);
    expect(onAnswered).not.toHaveBeenCalled();
    expect(mockShowAppAlert).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
