import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, Dimensions, Platform, ScrollView, StyleSheet } from 'react-native';

const mockPlayOfflineSpeech = jest.fn();
const mockRealtimeActive = jest.fn();

jest.mock('@/lib/voice', () => ({ isRealtimeVoiceSessionActive: () => mockRealtimeActive() }));

jest.mock('lucide-react-native', () => ({
  AudioLines: () => null, BookOpen: () => null, ChartColumn: () => null, Check: () => null, ChevronLeft: () => null,
  ChevronRight: () => null, House: () => null, Keyboard: () => null, Languages: () => null, Mic: () => null,
  RotateCcw: () => null, ShieldCheck: () => null, Volume2: () => null, X: () => null,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 34, left: 0, right: 0, top: 47 }),
}));

jest.mock('@/lib/offline-voice-player', () => ({
  playOfflineSpeech: (...args: unknown[]) => mockPlayOfflineSpeech(...args),
}));

// The portrait is decorative art; a plain view keeps expo-image out of the test.
jest.mock('@/components/asha-pose-image', () => {
  const React = require('react');
  const { View } = require('react-native');
  return { AshaPoseImage: ({ style, testID }: { style?: unknown; testID?: string }) => React.createElement(View, { style, testID }) };
});

import { BoloTutorial } from '../src/components/bolo-tutorial';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

const THANKS = 'बहुत धन्यवाद।';

async function open(scriptPreference: 'both' | 'devanagari' | 'latin' = 'both') {
  const onClose = jest.fn();
  const view = await render(<BoloTutorial onClose={onClose} scriptPreference={scriptPreference} />);
  return { onClose, view };
}

describe('BoloTutorial', () => {
  const realFetch = globalThis.fetch;
  let fetchMock: jest.Mock;
  let announce: jest.SpyInstance;

  beforeEach(() => {
    mockPlayOfflineSpeech.mockResolvedValue(true);
    mockRealtimeActive.mockReturnValue(false);
    fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('opens on step 1 with Asha’s bundled phrase and plays nothing by itself', async () => {
    const { onClose, view } = await open();

    expect(view.getByTestId('tutorial-step-title')).toHaveTextContent('Hear it first');
    expect(view.getByTestId('tutorial-step-label')).toHaveTextContent('Step 1 of 3');
    expect(view.getByTestId('tutorial-progress').props.accessibilityValue).toMatchObject({ min: 1, max: 3, now: 1 });
    expect(view.getByText(THANKS)).toBeTruthy();
    expect(view.getByText('Bahut dhanyavaad.')).toBeTruthy();
    expect(view.getByTestId('scene-listen')).toBeTruthy();
    expect(view.getByTestId('scene-listen-slow')).toBeTruthy();
    expect(view.getByTestId('scene-translate')).toBeTruthy();
    expect(view.getByTestId('tutorial-audio-status')).toHaveTextContent('Translate shows or hides English.');
    expect(view.queryByTestId('tutorial-back')).toBeNull();
    expect(view.getByTestId('tutorial-next')).toBeTruthy();
    expect(view.queryByTestId('tutorial-done')).toBeNull();
    expect(mockPlayOfflineSpeech).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(announce).toHaveBeenCalledWith('Step 1 of 3. Hear it first');
  });

  it('plays the phrase at normal and 0.75× speed and translates it on request', async () => {
    const { view } = await open();

    await fireEvent.press(view.getByTestId('scene-listen'));
    await waitFor(() => expect(view.getByTestId('tutorial-audio-status')).toHaveTextContent('Tap 0.75× to hear it more slowly.'));
    expect(mockPlayOfflineSpeech).toHaveBeenLastCalledWith(THANKS, expect.any(AbortSignal), 1, 'playback');

    await fireEvent.press(view.getByTestId('scene-listen-slow'));
    await waitFor(() => expect(mockPlayOfflineSpeech).toHaveBeenCalledTimes(2));
    expect(mockPlayOfflineSpeech).toHaveBeenLastCalledWith(THANKS, expect.any(AbortSignal), 0.75, 'playback');

    expect(view.queryByTestId('scene-asha-translation')).toBeNull();
    await fireEvent.press(view.getByTestId('scene-translate'));
    expect(view.getByTestId('scene-asha-translation')).toHaveTextContent('Thank you very much.');
  });

  it('keeps a minimized call recording at both playback speeds and checks again after End', async () => {
    const { view } = await open();
    mockRealtimeActive.mockReturnValue(true);
    await fireEvent.press(view.getByTestId('scene-listen'));
    expect(mockPlayOfflineSpeech).toHaveBeenLastCalledWith(THANKS, expect.any(AbortSignal), 1, 'realtimePlayback');
    await fireEvent.press(view.getByTestId('scene-listen-slow'));
    expect(mockPlayOfflineSpeech).toHaveBeenLastCalledWith(THANKS, expect.any(AbortSignal), 0.75, 'realtimePlayback');
    mockRealtimeActive.mockReturnValue(false);
    await fireEvent.press(view.getByTestId('scene-listen'));
    expect(mockPlayOfflineSpeech).toHaveBeenLastCalledWith(THANKS, expect.any(AbortSignal), 1, 'playback');
  });

  it('cancels the first clip when another one starts and ignores its late result', async () => {
    const first = deferred<boolean>();
    mockPlayOfflineSpeech.mockReturnValueOnce(first.promise);
    const { view } = await open();

    await fireEvent.press(view.getByTestId('scene-listen'));
    const firstSignal = mockPlayOfflineSpeech.mock.calls[0]![1] as AbortSignal;
    expect(view.getByTestId('tutorial-audio-status')).toHaveTextContent('Playing…');

    await fireEvent.press(view.getByTestId('scene-listen-slow'));
    expect(firstSignal.aborted).toBe(true);
    await waitFor(() => expect(view.getByTestId('tutorial-audio-status')).toHaveTextContent('Tap Listen to hear it at normal speed.'));

    // The stopped clip finishing late must not overwrite the newer status.
    await act(async () => first.resolve(false));
    expect(view.getByTestId('tutorial-audio-status')).toHaveTextContent('Tap Listen to hear it at normal speed.');
  });

  it('stops the audio when the learner leaves the step, and shows no stale result on return', async () => {
    const clip = deferred<boolean>();
    mockPlayOfflineSpeech.mockReturnValueOnce(clip.promise);
    const { view } = await open();

    await fireEvent.press(view.getByTestId('scene-listen'));
    const signal = mockPlayOfflineSpeech.mock.calls[0]![1] as AbortSignal;
    expect(signal.aborted).toBe(false);

    await fireEvent.press(view.getByTestId('tutorial-next'));
    expect(signal.aborted).toBe(true);
    await act(async () => clip.resolve(true));
    expect(view.getByTestId('tutorial-step-title')).toHaveTextContent('Try a reply');

    await fireEvent.press(view.getByTestId('tutorial-back'));
    expect(view.getByTestId('tutorial-audio-status')).toHaveTextContent('Translate shows or hides English.');
    expect(mockPlayOfflineSpeech).toHaveBeenCalledTimes(1);
  });

  it('stops the audio when skipped, closed from the system, or unmounted', async () => {
    mockPlayOfflineSpeech.mockImplementation(() => new Promise<boolean>(() => {}));
    const { onClose, view } = await open();

    await fireEvent.press(view.getByTestId('scene-listen'));
    const skipped = mockPlayOfflineSpeech.mock.calls[0]![1] as AbortSignal;
    await fireEvent.press(view.getByTestId('tutorial-close'));
    expect(skipped.aborted).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);

    await fireEvent.press(view.getByTestId('scene-listen'));
    const requested = mockPlayOfflineSpeech.mock.calls[1]![1] as AbortSignal;
    // The Android back button and the iOS dismiss gesture arrive as a Modal close request.
    await fireEvent(view.getByTestId('tutorial-modal'), 'requestClose');
    expect(requested.aborted).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(2);

    await fireEvent.press(view.getByTestId('scene-listen'));
    const unmounted = mockPlayOfflineSpeech.mock.calls[2]![1] as AbortSignal;
    await view.unmount();
    expect(unmounted.aborted).toBe(true);
  });

  it('says so, and keeps the step usable, when no clip plays', async () => {
    mockPlayOfflineSpeech.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('The audio device is busy.'));
    const { view } = await open();

    await fireEvent.press(view.getByTestId('scene-listen'));
    await waitFor(() => expect(view.getByTestId('tutorial-audio-status')).toHaveTextContent(/^Audio is not available right now\./u));

    // A clip that throws is handled the same way as one that is missing.
    await fireEvent.press(view.getByTestId('scene-listen-slow'));
    await waitFor(() => expect(mockPlayOfflineSpeech).toHaveBeenCalledTimes(2));
    await act(async () => undefined);
    expect(view.getByTestId('tutorial-audio-status')).toHaveTextContent(/^Audio is not available right now\./u);
    // The error text is not shown to the learner, and the step still works.
    expect(view.queryByText('The audio device is busy.')).toBeNull();
    await fireEvent.press(view.getByTestId('scene-translate'));
    expect(view.getByTestId('scene-asha-translation')).toBeTruthy();
    await fireEvent.press(view.getByTestId('tutorial-next'));
    expect(view.getByTestId('tutorial-step-title')).toHaveTextContent('Try a reply');
  });

  it('follows the learner’s script choice', async () => {
    const devanagari = await open('devanagari');
    expect(devanagari.view.getByText(THANKS)).toBeTruthy();
    expect(devanagari.view.queryByText('Bahut dhanyavaad.')).toBeNull();
    await fireEvent.press(devanagari.view.getByTestId('tutorial-next'));
    expect(devanagari.view.getByText('मैं ठीक हूँ।')).toBeTruthy();
    expect(devanagari.view.queryByText('Main theek hoon.')).toBeNull();
    await devanagari.view.unmount();

    const latin = await open('latin');
    expect(latin.view.queryByText(THANKS)).toBeNull();
    expect(latin.view.getByText('Bahut dhanyavaad.')).toBeTruthy();
    await fireEvent.press(latin.view.getByTestId('tutorial-next'));
    expect(latin.view.queryByText('मैं ठीक हूँ।')).toBeNull();
    expect(latin.view.getByText('Main theek hoon.')).toBeTruthy();
  });

  it('lets the learner try a wrong reply, hears a gentle cue, then repairs it', async () => {
    const { view } = await open();
    await fireEvent.press(view.getByTestId('tutorial-next'));

    expect(view.getByTestId('tutorial-step-title')).toHaveTextContent('Try a reply');
    expect(view.getByTestId('tutorial-step-label')).toHaveTextContent('Step 2 of 3');
    expect(announce).toHaveBeenCalledWith('Step 2 of 3. Try a reply');
    expect(view.getByTestId('tutorial-question')).toBeTruthy();
    expect(view.queryByTestId('tutorial-reply-feedback')).toBeNull();

    await fireEvent.press(view.getByTestId('tutorial-reply-goodbye'));
    const feedback = view.getByTestId('tutorial-reply-feedback');
    expect(within(feedback).getByText('Not quite.')).toBeTruthy();
    expect(within(feedback).getByText('Try again')).toBeTruthy();
    expect(within(feedback).getByText(/means “Goodbye\.” Try the other reply\./u)).toBeTruthy();
    expect(announce).toHaveBeenCalledWith('Not quite. That one means goodbye. Try the other reply.');

    // Retry clears the answer; nothing was graded or kept.
    await fireEvent.press(view.getByTestId('tutorial-reply-retry'));
    expect(view.queryByTestId('tutorial-reply-feedback')).toBeNull();

    await fireEvent.press(view.getByTestId('tutorial-reply-fine'));
    expect(within(view.getByTestId('tutorial-reply-feedback')).getByText('That’s right.')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Practice again' })).toHaveTextContent('Practice again');
    expect(view.queryByText('Try again')).toBeNull();
    expect(view.getByText(/“I am well” answers Asha’s question\./u)).toBeTruthy();

    // After the right reply the other one no longer responds.
    await fireEvent.press(view.getByTestId('tutorial-reply-goodbye'));
    expect(within(view.getByTestId('tutorial-reply-feedback')).getByText('That’s right.')).toBeTruthy();
  });

  it('explains all three speaking options without requesting the mic', async () => {
    const { view } = await open();
    await fireEvent.press(view.getByTestId('tutorial-next'));

    const guide = view.getByTestId('tutorial-speaking-guide');
    expect(within(guide).getByText(/mic to speak, the keyboard to type, or Skip to move on/u)).toBeTruthy();
    expect(within(guide).queryByRole('button')).toBeNull();
  });

  it('walks back and forward, and the last step ends with Done', async () => {
    const { onClose, view } = await open();

    await fireEvent.press(view.getByTestId('tutorial-next'));
    await fireEvent.press(view.getByTestId('tutorial-next'));
    expect(view.getByTestId('tutorial-step-title')).toHaveTextContent('Where to go next');
    expect(view.getByTestId('tutorial-progress').props.accessibilityValue).toMatchObject({ now: 3 });
    expect(view.queryByTestId('tutorial-next')).toBeNull();
    expect(view.getByTestId('tutorial-close')).toHaveProp('accessibilityLabel', 'Close tour');

    await fireEvent.press(view.getByTestId('tutorial-back'));
    expect(view.getByTestId('tutorial-step-title')).toHaveTextContent('Try a reply');
    await fireEvent.press(view.getByTestId('tutorial-back'));
    expect(view.getByTestId('tutorial-step-title')).toHaveTextContent('Hear it first');
    expect(view.queryByTestId('tutorial-back')).toBeNull();

    await fireEvent.press(view.getByTestId('tutorial-next'));
    await fireEvent.press(view.getByTestId('tutorial-next'));
    expect(onClose).not.toHaveBeenCalled();
    await fireEvent.press(view.getByTestId('tutorial-done'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('skips from any step with one tap and nothing else happens', async () => {
    const { onClose, view } = await open();
    expect(view.getByTestId('tutorial-close')).toHaveProp('accessibilityLabel', 'Skip tour');

    await fireEvent.press(view.getByTestId('tutorial-next'));
    await fireEvent.press(view.getByTestId('tutorial-close'));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows one practical tip per tab and explains consent and replay', async () => {
    const { view } = await open();
    await fireEvent.press(view.getByTestId('tutorial-next'));
    await fireEvent.press(view.getByTestId('tutorial-next'));

    const tabs = view.getByTestId('tutorial-tabs');
    expect(view.getByTestId('tutorial-tab-today')).toBeTruthy();
    expect(view.getByTestId('tutorial-tab-asha')).toBeTruthy();
    expect(view.getByTestId('tutorial-tab-phrases')).toBeTruthy();
    expect(view.getByTestId('tutorial-tab-progress')).toBeTruthy();
    expect(within(tabs).getAllByRole('tab')).toHaveLength(4);
    expect(within(tabs).getByRole('tab', { selected: true })).toHaveProp('accessibilityLabel', 'Today');
    expect(within(view.getByTestId('tutorial-tab-tip')).getByText('Today')).toBeTruthy();
    expect(view.getByText(/hear it, say it, then reply to Asha/u)).toBeTruthy();

    await fireEvent.press(view.getByTestId('tutorial-tab-asha'));
    expect(within(view.getByTestId('tutorial-tab-tip')).getByText('Asha')).toBeTruthy();
    expect(view.queryByText(/hear it, say it, then reply to Asha/u)).toBeNull();
    expect(view.getByText(/Talk or type with Asha/u)).toBeTruthy();
    expect(within(tabs).getByRole('tab', { selected: true })).toHaveProp('accessibilityLabel', 'Asha');

    await fireEvent.press(view.getByTestId('tutorial-tab-phrases'));
    expect(view.getByText(/A number on the tab means some are ready to review/u)).toBeTruthy();
    await fireEvent.press(view.getByTestId('tutorial-tab-progress'));
    expect(view.getByText(/See your week and the lessons you have finished/u)).toBeTruthy();

    expect(view.getByText(/start only after you say yes/u)).toBeTruthy();
    expect(view.getByText('Replay this tour anytime in Settings.')).toBeTruthy();
    // It is a guide: pressing a tab never leaves the tour.
    expect(view.getByTestId('tutorial-step-title')).toHaveTextContent('Where to go next');
  });

  it('starts fresh on replay: step 1, no reply, no audio status, first tab', async () => {
    const first = await open();
    await fireEvent.press(first.view.getByTestId('scene-listen'));
    await fireEvent.press(first.view.getByTestId('tutorial-next'));
    await fireEvent.press(first.view.getByTestId('tutorial-reply-fine'));
    await fireEvent.press(first.view.getByTestId('tutorial-next'));
    await fireEvent.press(first.view.getByTestId('tutorial-tab-progress'));
    await fireEvent.press(first.view.getByTestId('tutorial-done'));
    await first.view.unmount();

    const replay = await open();
    expect(replay.view.getByTestId('tutorial-step-title')).toHaveTextContent('Hear it first');
    expect(replay.view.getByTestId('tutorial-audio-status')).toHaveTextContent('Translate shows or hides English.');
    expect(replay.view.queryByTestId('scene-asha-translation')).toBeNull();
    await fireEvent.press(replay.view.getByTestId('tutorial-next'));
    expect(replay.view.queryByTestId('tutorial-reply-feedback')).toBeNull();
    await fireEvent.press(replay.view.getByTestId('tutorial-next'));
    expect(within(replay.view.getByTestId('tutorial-tabs')).getByRole('tab', { selected: true })).toHaveProp('accessibilityLabel', 'Today');
  });

  it('never touches the network while the tour is open', async () => {
    const { view } = await open();
    await fireEvent.press(view.getByTestId('scene-listen'));
    await fireEvent.press(view.getByTestId('tutorial-next'));
    await fireEvent.press(view.getByTestId('tutorial-reply-fine'));
    await fireEvent.press(view.getByTestId('tutorial-next'));
    await fireEvent.press(view.getByTestId('tutorial-done'));

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is announced as a modal dialog on the web', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      const { view } = await open();
      const dialog = view.getByTestId('tutorial');
      // View may pass the aria-* props on as written or fold them into their accessibility* twins.
      expect(dialog.props.role).toBe('dialog');
      expect(dialog.props['aria-modal'] ?? dialog.props.accessibilityViewIsModal).toBe(true);
      expect(dialog.props['aria-label'] ?? dialog.props.accessibilityLabel).toBe('Bolo quick tour');
    } finally {
      platform.restore();
    }
  });

  it('keeps the controls pinned and sized for touch on a 375×667 phone', async () => {
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    await act(async () => Dimensions.set({ screen: { ...screen, width: 375, height: 667, fontScale: 1 }, window: { ...window, width: 375, height: 667, fontScale: 1 } }));
    try {
      const { view } = await open();
      // The footer sits outside the scrolling content, so Back and Next never scroll away.
      expect(within(view.getByTestId('tutorial-scroll')).queryByTestId('tutorial-next')).toBeNull();
      expect(StyleSheet.flatten(view.getByTestId('tutorial-next').props.style).minHeight).toBeGreaterThanOrEqual(44);
      expect(StyleSheet.flatten(view.getByTestId('tutorial-close').props.style).minHeight).toBeGreaterThanOrEqual(44);
      // The short screen gets the small portrait.
      expect(StyleSheet.flatten(view.getByTestId('scene-asha-portrait').props.style).width).toBe(96);
    } finally {
      await act(async () => Dimensions.set({ screen, window }));
    }
  });

  it('shows the start of long feedback and brings the replies back into view on retry', async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => {});
    try {
      const { view } = await open();
      await fireEvent.press(view.getByTestId('tutorial-next'));
      await fireEvent(view.getByTestId('tutorial-replies'), 'layout', { nativeEvent: { layout: { y: 940 } } });
      await fireEvent.press(view.getByTestId('tutorial-reply-goodbye'));
      await fireEvent(view.getByTestId('tutorial-reply-feedback'), 'layout', { nativeEvent: { layout: { y: 1740 } } });
      expect(scrollTo).toHaveBeenLastCalledWith({ animated: false, y: 1740 });
      await fireEvent.press(view.getByTestId('tutorial-reply-retry'));
      expect(scrollTo).toHaveBeenLastCalledWith({ animated: false, y: 940 });
    } finally {
      scrollTo.mockRestore();
    }
  });

  it('remeasures pinned labels without losing the translation, reply or tab when the text size changes', async () => {
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    const resize = async (fontScale: number) => act(async () => Dimensions.set({
      screen: { ...screen, fontScale }, window: { ...window, width: 402, height: 874, fontScale },
    }));
    try {
      await resize(1);
      const { view, onClose } = await open();
      const skip = view.getByTestId('tutorial-close');
      const next = view.getByTestId('tutorial-next');
      const label = view.getByTestId('tutorial-step-label');
      const skipText = within(skip).getByText('Skip');
      const nextText = within(next).getByText('Next');
      const scroll = view.getByTestId('tutorial-scroll');
      const translate = view.getByTestId('scene-translate');
      await fireEvent.press(translate);
      await resize(3);
      expect(view.getByTestId('tutorial-close')).toBe(skip);
      expect(view.getByTestId('tutorial-next')).toBe(next);
      expect(view.getByTestId('tutorial-scroll')).toBe(scroll);
      expect(view.getByTestId('scene-translate')).toBe(translate);
      expect(within(skip).getByText('Skip')).not.toBe(skipText);
      expect(within(next).getByText('Next')).not.toBe(nextText);
      expect(view.getByTestId('tutorial-step-label')).not.toBe(label);
      expect(view.getByTestId('scene-asha-translation')).toHaveTextContent('Thank you very much.');

      await fireEvent.press(view.getByTestId('tutorial-next'));
      const fine = view.getByTestId('tutorial-reply-fine');
      await fireEvent.press(fine);
      await resize(1.2);
      expect(view.getByTestId('tutorial-reply-fine')).toBe(fine);
      expect(within(view.getByTestId('tutorial-reply-feedback')).getByText('That’s right.')).toBeTruthy();
      await fireEvent.press(view.getByTestId('tutorial-next'));
      const phrases = view.getByTestId('tutorial-tab-phrases');
      await fireEvent.press(phrases);
      const done = view.getByTestId('tutorial-done');
      const doneText = within(done).getByText('Done');
      await resize(1.35);
      expect(view.getByTestId('tutorial-tab-phrases')).toBe(phrases);
      expect(view.getByTestId('tutorial-done')).toBe(done);
      expect(within(done).getByText('Done')).not.toBe(doneText);
      expect(view.getByRole('tab', { selected: true })).toHaveProp('accessibilityLabel', 'Phrases');
      expect(view.getByTestId('tutorial-tab-tip')).toHaveTextContent(/Find phrases you saved\./u);
      expect(onClose).not.toHaveBeenCalled();
      await fireEvent.press(view.getByTestId('tutorial-done'));
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => Dimensions.set({ screen, window }));
    }
  });

  it('keeps both controls reachable in a single row and scrolls the guide at accessibility sizes', async () => {
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    await act(async () => Dimensions.set({ screen: { ...screen, width: 402, height: 874, fontScale: 2 }, window: { ...window, width: 402, height: 874, fontScale: 2 } }));
    try {
      const { view } = await open();
      await fireEvent.press(view.getByTestId('tutorial-next'));

      expect(StyleSheet.flatten(view.getByTestId('tutorial-next').props.style).flex).toBe(2);
      expect(view.getByRole('button', { name: 'Back' })).toBeEnabled();
      expect(StyleSheet.flatten(view.getByTestId('tutorial-back').props.style).minWidth).toBeGreaterThanOrEqual(44);
      expect(view.getByTestId('tutorial-scroll')).toBeTruthy();
      expect(StyleSheet.flatten(view.getByTestId('tutorial-close').props.style).minHeight).toBeGreaterThanOrEqual(44);

      await fireEvent.press(view.getByTestId('tutorial-next'));
      expect(StyleSheet.flatten(view.getByTestId('tutorial-done').props.style).flex).toBe(2);
      expect(StyleSheet.flatten(view.getByTestId('tutorial-tab-progress').props.style).flexBasis).toBe('100%');
    } finally {
      await act(async () => Dimensions.set({ screen, window }));
    }
  });
});
