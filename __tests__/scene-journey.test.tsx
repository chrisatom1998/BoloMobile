import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { Alert, Dimensions, Platform, ScrollView, StyleSheet } from 'react-native';

import SceneScreen from '../src/app/scene/[id]';
import { wordOrderTokens } from '../src/components/practice-mode';
import { lessonPlans } from '../src/data/lesson-plans';
import { getScene, scenes } from '../src/data/scenes';
import { romanizeDevanagari } from '../src/lib/devanagari-romanization';
import { lessonHindiLabel } from '../src/lib/lesson-display';
import * as shuffleChoiceModule from '../src/lib/shuffle-choices';
import { speakText, stopSpeaking } from '../src/lib/speech';
import type { SceneAttempt, ScriptPreference } from '../src/state/app-state-types';
import { lift, lightColors, type } from '../src/theme';

let mockSceneId = 'chai';
let mockEntry: string | undefined;
const mockRouterReplace = jest.fn();
const mockRouterDismissTo = jest.fn();
const mockRouterPush = jest.fn();
const mockRouterBack = jest.fn();
const mockRouterCanGoBack = jest.fn(() => true);
const mockElapsedSeconds = jest.fn(() => 42);
const mockResetTimer = jest.fn();
const mockTouchTimer = jest.fn();
const mockCheckpointScene = jest.fn();
const mockMarkSceneComplete = jest.fn();
const mockSetReminder = jest.fn(async () => true);
const mockCancelNotification = jest.fn(async (..._args: unknown[]) => undefined);
const mockGetNotificationPermissions = jest.fn();
const mockRequestNotificationPermissions = jest.fn();
const mockScheduleNotification = jest.fn();
const mockTogglePhrase = jest.fn(async (..._args: unknown[]) => 'saved' as 'saved' | 'removed' | 'full' | 'failed');
const mockWordDefinitionSheet = jest.fn((_props: unknown) => null);
const mockAddPracticeSeconds = jest.fn();
const mockAppState = {
  addPracticeSeconds: mockAddPracticeSeconds,
  aiConsent: true,
  checkpointScene: mockCheckpointScene,
  clientId: 'client-12345678',
  learnerProfile: { scriptPreference: 'both' as ScriptPreference, displayName: '' } as { scriptPreference: ScriptPreference; displayName: string; ashaNamePlayback?: boolean },
  updateLearnerProfile: jest.fn(),
  markSceneComplete: mockMarkSceneComplete,
  motionPreference: 'gentle' as 'gentle' | 'lively' | 'reduced',
  phrases: [] as { en: string; hi: string; latin: string }[],
  reminder: { enabled: false, hour: 19, minute: 0, notificationId: null as string | null, offerAnswered: undefined as boolean | undefined },
  sceneProgress: {} as Record<string, { attempt?: SceneAttempt; completions?: number; lastBeatIndex: number }>,
  setReminder: mockSetReminder,
  togglePhrase: mockTogglePhrase,
};

jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  IosAuthorizationStatus: { PROVISIONAL: 3 },
  SchedulableTriggerInputTypes: { DAILY: 'daily' },
  cancelScheduledNotificationAsync: (...args: unknown[]) => mockCancelNotification(...args),
  getPermissionsAsync: (...args: unknown[]) => mockGetNotificationPermissions(...args),
  requestPermissionsAsync: (...args: unknown[]) => mockRequestNotificationPermissions(...args),
  scheduleNotificationAsync: (...args: unknown[]) => mockScheduleNotification(...args),
  setNotificationChannelAsync: jest.fn(async () => undefined),
}));

let mockSafeAreaInsets = { bottom: 0, left: 0, right: 0, top: 0 };

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => mockSafeAreaInsets,
}));

jest.mock('expo-crypto', () => ({ randomUUID: jest.fn(() => 'new-attempt') }));

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: mockSceneId, entry: mockEntry }),
  useRouter: () => ({ back: mockRouterBack, canGoBack: mockRouterCanGoBack, dismissTo: mockRouterDismissTo, push: mockRouterPush, replace: mockRouterReplace }),
}));

jest.mock('lucide-react-native', () => ({
  Bookmark: () => null,
  Check: () => null,
  ChevronRight: () => null,
  Eye: () => null,
  Heart: () => null,
  HelpCircle: () => null,
  Mic: () => null,
  RotateCcw: () => null,
  Sparkles: () => null,
  Star: () => null,
  Volume1: () => null,
  Volume2: () => null,
  ChevronDown: () => null,
  ChevronUp: () => null,
  X: () => null,
  EyeOff: () => null,
  Flame: () => null,
  Headphones: () => null,
  Keyboard: () => null,
  Languages: () => null,
  MessageCircle: () => null,
  SkipForward: () => null,
  Square: () => null,
}));

// The lesson's speaking turn runs without a speech recognizer here, so the learner confirms it themselves.
jest.mock('@/hooks/use-pronunciation-attempt', () => ({
  usePronunciationAttempt: () => ({
    attempt: null, hasRecognizerModule: false, liveLevels: [], markWord: jest.fn(), microphoneBlock: null, partial: '',
    phase: 'idle', recognizerReady: false, reset: jest.fn(), start: jest.fn(), startSelfCheck: jest.fn(), stop: jest.fn(), switchToSelf: jest.fn(),
  }),
}));

jest.mock('@/components/ai-consent-gate', () => ({
  AiConsentGate: ({ children }: PropsWithChildren) => children,
}));

jest.mock('@/components/pronunciation-recorder', () => ({
  PronunciationRecorder: () => null,
}));

jest.mock('@/components/word-definition-sheet', () => ({
  WordDefinitionSheet: (props: unknown) => mockWordDefinitionSheet(props),
}));

jest.mock('@/hooks/use-foreground-timer', () => ({
  useForegroundTimer: () => ({ elapsedSeconds: mockElapsedSeconds, reset: mockResetTimer, touch: mockTouchTimer }),
}));

jest.mock('@/lib/speech', () => ({
  hasOfflineSpeech: jest.fn(() => true),
  speakText: jest.fn(async () => undefined),
  stopSpeaking: jest.fn(async () => undefined),
}));

jest.mock('@/state/app-state', () => ({
  useAppState: () => mockAppState,
}));

const speakTextMock = speakText as jest.MockedFunction<typeof speakText>;
const stopSpeakingMock = stopSpeaking as jest.MockedFunction<typeof stopSpeaking>;
const ALTERNATE_COACH_HINDI = 'करीब है—फिर से कोशिश कीजिए।';

type ChoiceForLabel = { correct: boolean; en: string; hi: string; latin: string };

/** Pass the learner's pick to get the post-answer label, which names the correct answer and a wrong pick. */
function choiceAccessibilityLabel(choice: ChoiceForLabel, picked?: ChoiceForLabel) {
  const hindiLabel = lessonHindiLabel(choice.hi, mockAppState.learnerProfile.scriptPreference, choice.latin);
  if (!picked) return hindiLabel;
  const status = choice.correct ? ', correct answer' : choice.hi === picked.hi ? ', your answer, incorrect' : '';
  return `${hindiLabel} ${choice.en}${status}`;
}

function choiceLabel(sceneId: string, beatIndex: number, sourceIndex = 0, pickedIndex?: number) {
  const choices = getScene(sceneId)?.beats[beatIndex]?.choices;
  const choice = choices?.[sourceIndex];
  if (!choice) throw new Error(`No choice #${sourceIndex} for ${sceneId} beat ${beatIndex}.`);
  return choiceAccessibilityLabel(choice, pickedIndex === undefined ? undefined : choices[pickedIndex]);
}

function collectTestIds(node: unknown, ids: string[] = []) {
  if (!node || typeof node === 'string' || typeof node === 'number') return ids;
  if (Array.isArray(node)) {
    node.forEach((child) => collectTestIds(child, ids));
    return ids;
  }
  const testNode = node as { children?: unknown[]; props?: { testID?: string } };
  if (testNode.props?.testID) ids.push(testNode.props.testID);
  testNode.children?.forEach((child) => collectTestIds(child, ids));
  return ids;
}

function resumeAt(lastBeatIndex: number, overrides: Partial<SceneAttempt> = {}) {
  return { lastBeatIndex, attempt: { id: 'resume-attempt', score: 0, correct: 0, total: lastBeatIndex, weakPhrases: [], seconds: 0, answeredBeatIndex: null, turns: getScene(mockSceneId)?.beats.length, ...overrides } };
}

/** Height a Pressable responds to: the label's line box plus hitSlop above and below (minHeight when set). */
function tapTargetHeight(pressable: { props: { hitSlop?: number | { top?: number; bottom?: number }; style?: unknown } }, label: { props: { style?: unknown } }) {
  const hitSlop = pressable.props.hitSlop;
  const slop = typeof hitSlop === 'number' ? hitSlop * 2 : (hitSlop?.top ?? 0) + (hitSlop?.bottom ?? 0);
  const text = StyleSheet.flatten(label.props.style) as { lineHeight?: number; fontSize?: number } | undefined;
  // Without an explicit lineHeight, iOS lays a 13pt label out at roughly 1.2x its font size.
  const lineHeight = text?.lineHeight ?? Math.round((text?.fontSize ?? 14) * 1.2);
  const minHeight = (StyleSheet.flatten(pressable.props.style) as { minHeight?: number } | undefined)?.minHeight ?? 0;
  return Math.max(minHeight, lineHeight + slop);
}

/** Opens the lesson and taps through its "Before you start" page, when it has one. */
async function openLesson() {
  const view = await render(<SceneScreen />);
  const start = view.queryByTestId('lesson-intro-start');
  if (start) await fireEvent.press(start);
  return view;
}

describe('SceneScreen primary journey', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSafeAreaInsets = { bottom: 0, left: 0, right: 0, top: 0 };
    mockSceneId = 'chai';
    mockEntry = undefined;
    mockAppState.aiConsent = true;
    mockAppState.learnerProfile = { scriptPreference: 'both', displayName: '' };
    mockAppState.motionPreference = 'gentle';
    mockAppState.phrases = [];
    mockAppState.reminder = { enabled: false, hour: 19, minute: 0, notificationId: null, offerAnswered: undefined };
    mockAppState.sceneProgress = {};
    mockGetNotificationPermissions.mockResolvedValue({ granted: false, ios: { status: 1 } });
    mockRequestNotificationPermissions.mockResolvedValue({ granted: true, ios: { status: 2 } });
    mockScheduleNotification.mockResolvedValue('reminder-1');
    mockElapsedSeconds.mockReturnValue(42);
    speakTextMock.mockResolvedValue(true);
  });

  it('locks answers after a wrong choice, completes a correct final turn, and replays', async () => {
    const view = await openLesson();
    const wrong = view.getByLabelText(choiceLabel('chai', 0, 1));

    await fireEvent.press(wrong);
    expect(view.getByText('Not that one.')).toBeTruthy();
    // The right answer stays hidden after a miss, so the learner can try again or ask for it.
    expect(view.queryByLabelText(choiceLabel('chai', 0, 0, 1))).toBeNull();
    expect(view.queryByRole('button', { name: 'Continue' })).toBeNull();
    await fireEvent.press(view.getByRole('button', { name: 'Show answer' }));
    expect(view.getByText('Here’s the natural answer.')).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(view.getByLabelText(choiceLabel('chai', 0, 1, 1)).props.accessibilityState).toEqual({ disabled: true, selected: true });
    expect(view.getByLabelText(choiceLabel('chai', 0, 0, 1)).props.accessibilityState).toEqual({ disabled: true, selected: false });

    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));
    expect(view.getByLabelText('Turn 2 of 2')).toBeTruthy();
    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 1)));
    expect(view.getByText('Sahi! That’s right.')).toBeTruthy();
    expect(view.queryByText('50')).toBeNull();

    // The lesson finishes on its last turn; the missed phrase is offered as an optional round afterwards.
    await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
    expect(mockMarkSceneComplete).toHaveBeenCalledTimes(1);
    expect(mockMarkSceneComplete).toHaveBeenCalledWith('chai', 42, {
      attemptId: expect.any(String),
      correct: 1,
      score: 50,
      total: 2,
      weakPhrases: ['एक चाय दीजिए।'],
    });
    expect(view.getByTestId('scene-completion-scroll')).toBeTruthy();
    expect(view.queryByTestId('scene-scroll')).toBeNull();
    // The missed phrase and the one answered right are sorted into their own groups.
    expect(within(view.getByTestId('scene-completion-phrase-again')).getByText('एक चाय दीजिए।')).toBeTruthy();
    expect(within(view.getByTestId('scene-completion-phrase-good')).getByText('चीनी कम, कृपया।')).toBeTruthy();
    expect(view.getByText('1 of 2')).toBeTruthy();
    expect(view.getByText('Scene complete')).toBeTruthy();
    const completion = view.getByTestId('scene-completion-motion');
    expect(within(completion).getByTestId('scene-completion-headline').props.accessibilityLanguage).toBe('hi-IN');
    expect(within(completion).getByTestId('scene-completion-gloss').props.children).toBe('You did it!');
    const completionTestIds = collectTestIds(view.toJSON());
    expect(completionTestIds.indexOf('scene-completion-headline') + 1)
      .toBe(completionTestIds.indexOf('scene-completion-gloss'));
    expect(completionTestIds.indexOf('scene-completion-gloss'))
      .toBeLessThan(completionTestIds.indexOf('scene-completion-title'));

    await fireEvent.press(view.getByRole('button', { name: 'Fix my 1 mistake' }));
    expect(view.getByLabelText('Review 1 of 1')).toBeTruthy();
    expect(view.getByTestId('scene-review-note')).toBeTruthy();
    // The dots now count review turns, and the one in progress is not filled until it is answered.
    const reviewDot = () => StyleSheet.flatten(view.getByTestId('scene-beat-segment-0', { includeHiddenElements: true }).props.style).backgroundColor;
    expect(view.queryByTestId('scene-beat-segment-1', { includeHiddenElements: true })).toBeNull();
    const openDot = reviewDot();
    mockTouchTimer.mockClear();
    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 0)));
    // Review answers are not scored, but they keep the active-time timer running.
    expect(mockTouchTimer).toHaveBeenCalledTimes(1);
    expect(reviewDot()).not.toBe(openDot);
    expect(view.getByText('Sahi! That’s right.')).toBeTruthy();
    expect(view.queryByTestId('scene-streak')).toBeNull();

    // The round ends back on the finish screen: the score is unchanged and the phrase has moved to "Got it".
    mockElapsedSeconds.mockReturnValue(60);
    await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
    mockElapsedSeconds.mockReturnValue(42);
    expect(mockMarkSceneComplete).toHaveBeenCalledTimes(1);
    // Its 18 seconds still count as practice time, without a second lesson completion.
    expect(mockAddPracticeSeconds).toHaveBeenCalledTimes(1);
    expect(mockAddPracticeSeconds).toHaveBeenCalledWith(18);
    expect(view.getByText('1 of 2')).toBeTruthy();
    expect(view.queryByTestId('scene-completion-phrase-again')).toBeNull();
    expect(view.queryByTestId('scene-completion-fix')).toBeNull();

    await fireEvent.press(view.getByRole('button', { name: 'Back to Today' }));
    expect(mockRouterReplace).toHaveBeenCalledWith('/');

    mockResetTimer.mockClear();
    await fireEvent.press(view.getByRole('button', { name: 'Practice again' }));
    expect(mockResetTimer).toHaveBeenCalledTimes(1);
    expect(view.getByLabelText('Turn 1 of 2')).toBeTruthy();
  });

  it('plays the answer slowly, counts answers in a row, and replays practiced phrases on the finish screen', async () => {
    const view = await openLesson();
    await fireEvent.press(view.getByLabelText('Hear Asha slowly'));
    expect(speakTextMock).toHaveBeenLastCalledWith(getScene('chai')!.beats[0]!.npc, undefined, 0.72);
    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 0)));
    expect(view.queryByTestId('scene-streak')).toBeNull();
    const firstTarget = getScene('chai')!.beats[0]!.choices.find((choice) => choice.correct)!;
    await fireEvent.press(view.getByLabelText('Hear the answer slowly'));
    expect(speakTextMock).toHaveBeenLastCalledWith(firstTarget.hi, undefined, 0.72);
    // A hand-written scene keeps its usage tip as the "Good to know" note.
    expect(view.getByTestId('scene-note')).toBeTruthy();
    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));
    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 1)));
    expect(view.getByLabelText('2 in a row. Keep going!')).toBeTruthy();
    await fireEvent.press(view.getByRole('button', { name: 'Finish' }));

    const phrases = within(view.getByTestId('scene-completion-phrases'));
    // Nothing was missed, so there is no "Practice again" group and no mistakes round.
    expect(phrases.getAllByTestId('scene-completion-phrase-good')).toHaveLength(2);
    expect(phrases.queryByTestId('scene-completion-phrase-again')).toBeNull();
    expect(view.queryByTestId('scene-completion-fix')).toBeNull();
    await fireEvent.press(phrases.getByLabelText(`Hear ${firstTarget.latin}`));
    expect(speakTextMock).toHaveBeenLastCalledWith(firstTarget.hi);
  });

  async function finishChaiLesson() {
    const view = await openLesson();
    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 0)));
    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));
    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 1)));
    await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
    return view;
  }

  it('offers a practice reminder once on the first finished lesson and asks permission only after yes', async () => {
    const view = await finishChaiLesson();

    expect(view.getByText('Remind me tomorrow at this time?')).toBeTruthy();
    expect(mockRequestNotificationPermissions).not.toHaveBeenCalled();

    await fireEvent.press(view.getByRole('button', { name: 'Not now' }));
    expect(mockRequestNotificationPermissions).not.toHaveBeenCalled();
    expect(mockScheduleNotification).not.toHaveBeenCalled();
    expect(mockSetReminder).toHaveBeenCalledWith(expect.objectContaining({ enabled: false, offerAnswered: true }));
    expect(view.queryByText('Remind me tomorrow at this time?')).toBeNull();

    await fireEvent.press(view.getByRole('button', { name: 'Practice again' }));
    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 0)));
    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));
    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 1)));
    await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
    expect(view.queryByText('Remind me tomorrow at this time?')).toBeNull();
    expect(mockRequestNotificationPermissions).not.toHaveBeenCalled();
  });

  it('requests notification permission only when the first-lesson reminder is accepted', async () => {
    const view = await finishChaiLesson();
    await fireEvent.press(view.getByRole('button', { name: /Yes, remind me at/ }));

    await waitFor(() => expect(mockRequestNotificationPermissions).toHaveBeenCalledTimes(1));
    expect(mockScheduleNotification).toHaveBeenCalledTimes(1);
    expect(mockSetReminder).toHaveBeenCalledWith(expect.objectContaining({
      enabled: true,
      notificationId: 'reminder-1',
      offerAnswered: true,
    }));
    expect(view.queryByText('Remind me tomorrow at this time?')).toBeNull();
  });

  it('cancels the newly scheduled reminder when saving it fails', async () => {
    mockSetReminder.mockResolvedValueOnce(false);
    const view = await finishChaiLesson();
    await fireEvent.press(view.getByRole('button', { name: /Yes, remind me at/ }));

    await waitFor(() => expect(mockCancelNotification).toHaveBeenCalledWith('reminder-1'));
    expect(mockScheduleNotification).toHaveBeenCalledTimes(1);
  });

  it('keeps the scheduled reminder when saving it succeeds', async () => {
    const view = await finishChaiLesson();
    await fireEvent.press(view.getByRole('button', { name: /Yes, remind me at/ }));

    await waitFor(() => expect(mockSetReminder).toHaveBeenCalled());
    await act(async () => {
      await mockSetReminder.mock.results[0]?.value;
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(mockCancelNotification).not.toHaveBeenCalled();
  });

  it('cancels the newly scheduled reminder when saving it throws', async () => {
    mockSetReminder.mockRejectedValueOnce(new Error('storage full'));
    const view = await finishChaiLesson();
    await fireEvent.press(view.getByRole('button', { name: /Yes, remind me at/ }));

    await waitFor(() => expect(mockCancelNotification).toHaveBeenCalledWith('reminder-1'));
  });

  it('does not offer a reminder after a lesson was already finished or the offer was answered', async () => {
    mockAppState.sceneProgress = { friend: { completions: 1, lastBeatIndex: 0 } };
    const finished = await finishChaiLesson();
    expect(finished.queryByText('Remind me tomorrow at this time?')).toBeNull();

    mockAppState.sceneProgress = {};
    mockAppState.reminder = { enabled: true, hour: 19, minute: 0, notificationId: 'reminder-1', offerAnswered: undefined };
    const enabled = await finishChaiLesson();
    expect(enabled.queryByText('Remind me tomorrow at this time?')).toBeNull();

    mockAppState.reminder = { enabled: false, hour: 19, minute: 0, notificationId: null, offerAnswered: true };
    const answered = await finishChaiLesson();
    expect(answered.queryByText('Remind me tomorrow at this time?')).toBeNull();
  });

  it('closes the lesson from its own header button', async () => {
    const view = await openLesson();

    await fireEvent.press(view.getByRole('button', { name: 'Close lesson' }));
    expect(mockRouterBack).toHaveBeenCalledTimes(1);
    expect(mockRouterReplace).not.toHaveBeenCalled();

    mockRouterCanGoBack.mockReturnValueOnce(false);
    await fireEvent.press(view.getByRole('button', { name: 'Close lesson' }));
    expect(mockRouterBack).toHaveBeenCalledTimes(1);
    expect(mockRouterReplace).toHaveBeenCalledWith('/');
  });

  /** No bundled lesson uses the older turn types any more, so switch a tea-stall turn over for the check. */
  async function withBeatModes(modes: ('wordOrder' | 'recallReveal' | undefined)[], run: () => Promise<void>) {
    const beats = getScene('chai')!.beats;
    const original = beats.map((beat) => beat.mode);
    modes.forEach((mode, index) => { beats[index]!.mode = mode; });
    try {
      await run();
    } finally {
      original.forEach((mode, index) => { beats[index]!.mode = mode; });
    }
  }

  it('integrates word-order and recall-reveal beats with the shared scene journey', async () => {
    await withBeatModes(['wordOrder', 'recallReveal'], async () => {
      const [wordBeat, recallBeat] = getScene('chai')!.beats;
      const wordTarget = wordBeat!.choices.find((choice) => choice.correct)!;
      const recallTarget = recallBeat!.choices.find((choice) => choice.correct)!;
      const view = await openLesson();

      expect(view.getByTestId('scene-word-order')).toBeTruthy();
      expect(view.queryByTestId('scene-choices')).toBeNull();
      // The older turn types keep Asha's line in one row above them, with nothing docked at the bottom.
      expect(view.getByTestId('scene-asha-card')).toBeTruthy();
      expect(view.queryByTestId('scene-answer-dock')).toBeNull();
      for (const [index] of wordOrderTokens(wordTarget.hi).entries()) {
        await fireEvent.press(view.getByTestId(`scene-word-order-tile-${index}`));
      }
      await fireEvent.press(view.getByLabelText('Check my sentence'));
      expect(view.getByText('Sahi! That’s right.')).toBeTruthy();
      await fireEvent.press(view.getByRole('button', { name: 'Continue' }));
      expect(mockCheckpointScene).toHaveBeenCalledWith('chai', 1, expect.objectContaining({ answeredBeatIndex: 0, correct: 1 }));

      expect(view.getByTestId('scene-recall-reveal')).toBeTruthy();
      expect(view.queryByText(recallTarget.hi)).toBeNull();
      await fireEvent.press(view.getByLabelText('Reveal the Hindi answer'));
      await fireEvent.press(view.getByLabelText('Needs work'));
      expect(view.getByText('Keep practicing this phrase.')).toBeTruthy();
      await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
      expect(mockMarkSceneComplete).toHaveBeenCalledWith('chai', 42, {
        attemptId: expect.any(String),
        correct: 1,
        score: 50,
        total: 2,
        weakPhrases: [recallTarget.hi],
      });
      // The missed recall turn comes back in the mistakes round as the same kind of practice.
      await fireEvent.press(view.getByRole('button', { name: 'Fix my 1 mistake' }));
      expect(view.getByLabelText('Review 1 of 1')).toBeTruthy();
      await fireEvent.press(view.getByLabelText('Reveal the Hindi answer'));
      await fireEvent.press(view.getByLabelText('Needs work'));
      await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
      // Still missed, so the round stays on offer.
      expect(view.getByRole('button', { name: 'Fix my 1 mistake' })).toBeTruthy();
      expect(mockMarkSceneComplete).toHaveBeenCalledTimes(1);
      await view.unmount();
    });
  });

  it('falls back to choice instructions for a one-token word-order target', async () => {
    // No bundled lesson asks for word order on a one-word phrase any more, so make one for this check.
    mockSceneId = 'plan-essentials-01';
    const beat = getScene(mockSceneId)!.beats[0]!;
    const originalMode = beat.mode;
    beat.mode = 'wordOrder';
    try {
      const target = beat.choices.find((choice) => choice.correct)!;
      const view = await openLesson();

      expect(view.getByTestId('scene-choices')).toBeTruthy();
      expect(view.queryByTestId('scene-word-order')).toBeNull();
      expect(view.getByText(`Choose the Hindi response that means “${target.en}”`)).toBeTruthy();
      expect(view.queryByText(beat.prompt)).toBeNull();

      await fireEvent.press(view.getByLabelText('Show Asha’s hint'));
      expect(view.getByText(`Look for “${target.latin},” the Hindi response for “${target.en}”`)).toBeTruthy();
      expect(view.queryByText(beat.tip)).toBeNull();
      await view.unmount();
    } finally {
      beat.mode = originalMode;
    }
  });

  it('runs the opening lesson as hear it, say it out loud, reply to Asha', async () => {
    mockSceneId = 'plan-essentials-01';
    mockAppState.aiConsent = false;
    const scene = getScene(mockSceneId)!;
    const target = scene.beats[0]!.choices.find((choice) => choice.correct)!;
    // Default text size, so the answers dock at the bottom edge.
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    await act(async () => Dimensions.set({ screen: { ...screen, fontScale: 1 }, window: { ...window, width: 393, height: 852, fontScale: 1 } }));
    try {
    const view = await render(<SceneScreen />);

    // Before you start: the lesson's three parts, its phrase with a play button, and one way in.
    expect(view.getByTestId('lesson-intro')).toBeTruthy();
    const neighbor = require('../assets/images/lessons/plan-essentials-01.webp');
    expect(view.getByTestId('lesson-intro-illustration', { includeHiddenElements: true }).props.source).toEqual([neighbor]);
    expect(within(view.getByTestId('lesson-intro')).getByText('Lesson 1 of 10')).toBeTruthy();
    const parts = within(view.getByTestId('lesson-intro-parts'));
    for (const part of ['Hear it', 'Say it out loud', 'Reply to Asha']) expect(parts.getByText(part)).toBeTruthy();
    expect(speakTextMock).not.toHaveBeenCalled();
    await fireEvent.press(view.getByTestId('lesson-intro-play-0'));
    expect(speakTextMock).toHaveBeenLastCalledWith(target.hi);
    speakTextMock.mockClear();
    await fireEvent.press(view.getByRole('button', { name: /Start lesson/u }));

    // Hear it: Asha's greeting plays as the turn opens, and its text stays hidden until answered.
    expect(view.getByLabelText('Turn 1 of 3')).toBeTruthy();
    expect(view.getByTestId('scene-part').props.children).toBe('Hear it');
    await act(async () => { await Promise.resolve(); });
    expect(speakTextMock).toHaveBeenCalledWith('नमस्ते।');
    expect(view.getByTestId('scene-asha-listen-only')).toBeTruthy();
    expect(within(view.getByTestId('scene-asha-card')).queryByText(/नमस्ते/u)).toBeNull();
    // The answers wait in the dock at the bottom edge, outside the scrolling lesson.
    expect(within(view.getByTestId('scene-answer-dock')).getByTestId('scene-choices')).toBeTruthy();
    expect(within(view.getByTestId('scene-scroll')).queryByTestId('scene-choices')).toBeNull();
    await fireEvent.press(view.getByLabelText(choiceAccessibilityLabel(target)));
    expect(within(view.getByTestId('scene-asha-recap')).getByText(/नमस्ते/u)).toBeTruthy();
    expect(view.queryByTestId('scene-answer-dock')).toBeNull();
    // A planned lesson teaches with its own note instead of an in-character reply.
    expect(view.getByTestId('scene-note')).toBeTruthy();
    expect(view.queryByTestId('scene-result-reply')).toBeNull();
    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));

    // Say it out loud: with nothing able to listen here, the learner confirms it themselves.
    expect(view.getByText('Say it back: greet Asha out loud.')).toBeTruthy();
    expect(view.getByTestId('scene-say-it')).toBeTruthy();
    expect(view.queryByTestId('scene-choices')).toBeNull();
    await fireEvent.press(view.getByLabelText('Hear the phrase slowly'));
    expect(speakTextMock).toHaveBeenLastCalledWith(target.hi, undefined, 0.72);
    await fireEvent.press(view.getByTestId('scene-say-it-mic'));
    expect(view.getByText('Nicely said!')).toBeTruthy();
    expect(view.getByLabelText('2 in a row. Keep going!')).toBeTruthy();
    expect(view.queryByTestId('scene-speak')).toBeNull();
    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));

    // Reply to Asha: a chat with one word of the reply missing, and three word tiles at the bottom.
    expect(view.getByLabelText('Turn 3 of 3')).toBeTruthy();
    expect(view.getByTestId('scene-chat')).toBeTruthy();
    expect(view.getByTestId('scene-chat-illustration', { includeHiddenElements: true }).props.source).toEqual([neighbor]);
    expect(view.getByTestId('scene-chat-scene').props.children).toBe(scene.beats[2]!.translation);
    expect(view.getByTestId('scene-chat-opener')).toBeTruthy();
    expect(view.getByTestId('scene-chat-reply')).toBeTruthy();
    const tray = within(within(view.getByTestId('scene-answer-dock')).getByTestId('scene-gap-tray'));
    expect(tray.getAllByRole('button')).toHaveLength(3);
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    expect(view.getByTestId('scene-chat-reply-done')).toBeTruthy();
    expect(view.getByTestId('scene-chat-praise')).toBeTruthy();
    await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
    expect(mockMarkSceneComplete).toHaveBeenCalledWith(mockSceneId, 42, expect.objectContaining({ correct: 3, total: 3, weakPhrases: [] }));
    expect(view.getByText('3 of 3')).toBeTruthy();
    expect(view.getByText('Lesson complete')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Chat with Asha about it' })).toBeTruthy();
    await view.unmount();
    } finally {
      await act(async () => Dimensions.set({ screen, window }));
    }
  });

  it('restarts a planned lesson saved before its turns were rebuilt', async () => {
    mockSceneId = 'plan-food-02';
    // Saved by the older ten-turn lesson: a valid-looking position, but no turn count.
    mockAppState.sceneProgress = { [mockSceneId]: { lastBeatIndex: 6, attempt: { id: 'old-attempt', score: 300, correct: 6, total: 6, weakPhrases: [], seconds: 90, answeredBeatIndex: null } } };
    const old = await openLesson();
    expect(old.getByLabelText('Turn 1 of 7')).toBeTruthy();
    expect(old.getByText(/This saved lesson no longer matches its turns/)).toBeTruthy();
    await old.unmount();

    // The same position saved by the rebuilt lesson resumes where it left off.
    mockAppState.sceneProgress = { [mockSceneId]: resumeAt(6) };
    const current = await openLesson();
    expect(current.getByLabelText('Turn 7 of 7')).toBeTruthy();
    expect(current.queryByText(/This saved lesson no longer matches its turns/)).toBeNull();
    // A lesson whose turn count has changed since it was saved restarts too.
    await current.unmount();
    mockAppState.sceneProgress = { [mockSceneId]: resumeAt(6, { turns: 10 }) };
    const changed = await openLesson();
    expect(changed.getByLabelText('Turn 1 of 7')).toBeTruthy();
  });

  it('starts directly from Today without bypassing the name step', async () => {
    mockEntry = 'start';
    mockSceneId = 'plan-essentials-01';
    const view = await render(<SceneScreen />);
    expect(view.queryByTestId('lesson-intro')).toBeNull();
    expect(view.getByLabelText('Turn 1 of 3')).toBeTruthy();
    await view.unmount();
    mockSceneId = 'plan-essentials-02';
    const next = await render(<SceneScreen />);
    expect(next.getByTestId('scene-name-step')).toBeTruthy();
  });

  it('previews a saved lesson without changing the checkpoint, then continues with earlier practice time intact', async () => {
    mockEntry = 'preview';
    mockSceneId = 'plan-essentials-01';
    mockAppState.sceneProgress = { [mockSceneId]: resumeAt(1, { correct: 1, seconds: 31 }) };
    const preview = await render(<SceneScreen />);
    expect(preview.getByTestId('lesson-intro')).toBeTruthy();
    await preview.unmount();
    expect(mockCheckpointScene).not.toHaveBeenCalled();
    const view = await render(<SceneScreen />);
    await fireEvent.press(view.getByText('Continue'));
    expect(view.getByLabelText('Turn 2 of 3')).toBeTruthy();
    await view.unmount();
    expect(mockCheckpointScene).toHaveBeenCalledWith(mockSceneId, 1, expect.objectContaining({ id: 'resume-attempt', correct: 1, seconds: 73 }));
  });

  it('saves nothing while the Before you start page is up', async () => {
    mockSceneId = 'plan-essentials-01';
    const view = await render(<SceneScreen />);
    expect(view.getByTestId('lesson-intro')).toBeTruthy();
    await view.unmount();
    // Looking at a lesson and closing it leaves no checkpoint and no practice time behind.
    expect(mockCheckpointScene).not.toHaveBeenCalled();
  });

  it('resumes after a skip, excludes it from accuracy, and still offers the speaking turn for practice', async () => {
    mockSceneId = 'plan-essentials-01';
    mockAppState.sceneProgress = { [mockSceneId]: resumeAt(1, { correct: 1, score: 50 }) };
    const start = await openLesson();
    await fireEvent.press(start.getByTestId('scene-say-it-skip'));
    await fireEvent.press(start.getByRole('button', { name: 'Continue' }));
    const attempt = mockCheckpointScene.mock.lastCall![2] as SceneAttempt;
    expect(attempt).toMatchObject({ total: 1, correct: 1, weakPhrases: [], skippedBeats: [1] });
    await start.unmount();
    mockAppState.sceneProgress = { [mockSceneId]: { lastBeatIndex: 2, attempt } };
    const view = await openLesson();
    expect(view.getByLabelText('Turn 3 of 3')).toBeTruthy();
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
    expect(mockMarkSceneComplete).toHaveBeenCalledWith(mockSceneId, expect.any(Number),
      expect.objectContaining({ correct: 2, total: 2, score: 100, weakPhrases: [] }));
    expect(view.getByText('2 of 2')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Practice 1 phrase' })).toBeTruthy();
    await fireEvent.press(view.getByTestId('scene-completion-fix'));
    expect(view.getByTestId('scene-say-it')).toBeTruthy();
    expect(view.getByTestId('scene-review-note').props.children).not.toMatch(/missed/u);
  });

  it('continues from Preview after a skip without losing earlier practice or counting the skip', async () => {
    mockEntry = 'preview';
    mockSceneId = 'plan-essentials-01';
    mockAppState.sceneProgress = { [mockSceneId]: resumeAt(2, { total: 1, correct: 1, skippedBeats: [1], seconds: 31 }) };
    const view = await render(<SceneScreen />);
    expect(view.getByTestId('lesson-intro')).toBeTruthy();
    await fireEvent.press(view.getByText('Continue'));
    expect(view.getByLabelText('Turn 3 of 3')).toBeTruthy();
    await view.unmount();
    expect(mockCheckpointScene).toHaveBeenCalledWith(mockSceneId, 2, expect.objectContaining({
      seconds: 73, total: 1, skippedBeats: [1],
    }));
  });

  it('prioritizes the actual missed turn when the same phrase was skipped earlier', async () => {
    mockSceneId = 'plan-essentials-01';
    mockAppState.sceneProgress = { [mockSceneId]: resumeAt(2, { total: 1, correct: 1, skippedBeats: [1] }) };
    const view = await openLesson();
    await fireEvent.press(view.getByTestId('scene-choice-1'));
    await fireEvent.press(view.getByRole('button', { name: 'Show answer' }));
    await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
    await fireEvent.press(view.getByTestId('scene-completion-fix'));
    expect(view.getByTestId('scene-gap-tray')).toBeTruthy();
  });

  it('changes the gap on a repeat but holds it steady for a retry', async () => {
    mockSceneId = 'plan-essentials-04';
    mockAppState.sceneProgress = { [mockSceneId]: resumeAt(6) };
    const first = await openLesson();
    const firstLabel = first.getByTestId('scene-chat-reply').props.accessibilityLabel;
    await first.unmount();
    mockAppState.sceneProgress = { [mockSceneId]: { ...resumeAt(6), completions: 1 } };
    const view = await openLesson();
    const nextLabel = view.getByTestId('scene-chat-reply').props.accessibilityLabel;
    expect(nextLabel).not.toBe(firstLabel);
    await fireEvent.press(view.getByTestId('scene-choice-1'));
    await fireEvent.press(view.getByRole('button', { name: 'Try again' }));
    expect(view.getByTestId('scene-chat-reply').props.accessibilityLabel).toBe(nextLabel);
  });

  it('keeps an unfinished answer and its turn when text size changes during a lesson', async () => {
    mockSceneId = 'plan-essentials-01';
    mockAppState.sceneProgress = { [mockSceneId]: resumeAt(1, { correct: 1 }) };
    const screen = Dimensions.get('screen');
    const window = Dimensions.get('window');
    const resize = async (fontScale: number) => act(async () => Dimensions.set({
      screen: { ...screen, fontScale }, window: { ...window, fontScale },
    }));
    try {
      await resize(1);
      const view = await openLesson();
      await fireEvent.press(view.getByTestId('scene-say-it-type'));
      await fireEvent.changeText(view.getByTestId('scene-say-it-input'), 'namast');
      for (const scale of [2, 1]) {
        await resize(scale);
        const input = view.getByTestId('scene-say-it-input');
        expect(input.props.value).toBe('namast');
        expect(StyleSheet.flatten(input.parent?.props.style).flexDirection).toBe(scale === 2 ? 'column' : 'row');
        expect(view.getByLabelText('Turn 2 of 3')).toBeTruthy();
      }
      await fireEvent.changeText(view.getByTestId('scene-say-it-input'), 'namaste');
      await fireEvent.press(view.getByTestId('scene-say-it-check'));
      expect(view.getByTestId('scene-continue')).toBeTruthy();
    } finally {
      await act(async () => Dimensions.set({ screen, window }));
    }
  });

  it('lets the learner skip or type the speaking turn, and retry a typed miss', async () => {
    mockSceneId = 'plan-essentials-01';
    mockAppState.sceneProgress = { [mockSceneId]: resumeAt(1, { correct: 1 }) };
    const target = getScene(mockSceneId)!.beats[1]!.choices.find((choice) => choice.correct)!;
    const view = await openLesson();

    // A saved lesson picks up at its turn without showing the "Before you start" page again.
    expect(view.queryByTestId('lesson-intro')).toBeNull();
    await fireEvent.press(view.getByTestId('scene-say-it-type'));
    await fireEvent.changeText(view.getByTestId('scene-say-it-input'), 'shukriya');
    await fireEvent.press(view.getByTestId('scene-say-it-check'));
    expect(view.getByText('Not quite.')).toBeTruthy();
    expect(view.getByTestId('scene-result-feedback').props.children).toContain('shukriya');
    await fireEvent.press(view.getByRole('button', { name: 'Try again' }));
    expect(view.queryByTestId('scene-feedback-sheet')).toBeNull();

    await fireEvent.press(view.getByTestId('scene-say-it-skip'));
    expect(view.getByText('Skipped for now.')).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Try again' })).toBeNull();
    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));
    expect(mockCheckpointScene).toHaveBeenLastCalledWith(mockSceneId, 2, expect.objectContaining({ answeredBeatIndex: 1, correct: 1, weakPhrases: [target.hi] }));
  });

  it('walks a seven-turn lesson through a meaning turn and a missed chat reply', async () => {
    mockSceneId = 'plan-essentials-02';
    mockAppState.learnerProfile = { ...mockAppState.learnerProfile, ashaNamePlayback: true, displayName: 'Chris' };
    const scene = getScene(mockSceneId)!;
    const view = await openLesson();
    expect(view.getByLabelText('Turn 1 of 7')).toBeTruthy();
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));

    // What does Asha mean? The line is on screen, the answers are in English, and Translate is held back.
    expect(view.getByText(scene.beats[1]!.prompt)).toBeTruthy();
    expect(speakTextMock).toHaveBeenLastCalledWith({ lessonName: 'Chris' });
    expect(view.getByTestId('scene-asha-line')).toBeTruthy();
    expect(view.queryByTestId('scene-translate')).toBeNull();
    await fireEvent.press(view.getByTestId('scene-choice-1'));
    expect(view.getByTestId('scene-result-feedback').props.children).toMatch(/^That one would be/u);
    await fireEvent.press(view.getByRole('button', { name: 'Try again' }));
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    for (let turn = 3; turn <= 5; turn += 1) {
      await fireEvent.press(view.getByRole('button', { name: 'Continue' }));
      const mic = view.queryByTestId('scene-say-it-mic');
      await fireEvent.press(mic ?? view.getByTestId('scene-choice-0'));
    }
    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));

    // A wrong word sits in the gap until the learner tries again or asks for the answer.
    expect(view.getByLabelText('Turn 6 of 7')).toBeTruthy();
    // A screen reader hears the reply with its gap in place, then the word that did not fit.
    expect(view.getByTestId('scene-chat-reply').props.accessibilityLabel).toMatch(/^Your reply: .*blank.* It means: /u);
    await fireEvent.press(view.getByTestId('scene-choice-1'));
    expect(view.getByTestId('scene-chat-reply').props.accessibilityLabel).toMatch(/does not fit\. It means: /u);
    expect(view.getByTestId('scene-result-feedback').props.children).toMatch(/^That word comes from/u);
    expect(view.queryByTestId('scene-chat-reply-done')).toBeNull();
    await fireEvent.press(view.getByRole('button', { name: 'Show answer' }));
    expect(view.getByTestId('scene-chat-reply-done')).toBeTruthy();
    expect(view.queryByTestId('scene-chat-praise')).toBeNull();
    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));

    // The earlier exchange stays above the new one, so the chat reads as one conversation.
    expect(view.getByTestId('scene-chat-history-0')).toBeTruthy();
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
    expect(mockMarkSceneComplete).toHaveBeenCalledWith(mockSceneId, 42, expect.objectContaining({ correct: 5, total: 7 }));
    await fireEvent.press(view.getByLabelText('Hear Mera naam Chris hai.'));
    expect(speakTextMock).toHaveBeenLastCalledWith({ lessonName: 'Chris' });
    expect(view.getByRole('button', { name: 'Fix my 2 mistakes' })).toBeTruthy();
    expect(view.getByRole('button', { name: /^Next: / })).toBeTruthy();
  });

  it('reveals natural word order across a no-score retry', async () => {
    await withBeatModes(['wordOrder'], async () => {
    const target = getScene('chai')!.beats[0]!.choices.find((choice) => choice.correct)!;
    const view = await openLesson();
    const initialTileOrder = within(view.getByTestId('scene-word-order-choices'))
      .getAllByRole('button')
      .map((button) => String(button.props.accessibilityLabel));

    for (const index of wordOrderTokens(target.hi).map((_, index) => index).reverse()) {
      await fireEvent.press(view.getByTestId(`scene-word-order-tile-${index}`));
    }
    await fireEvent.press(view.getByLabelText('Check my sentence'));

    const solution = within(view.getByTestId('scene-word-order-solution'));
    expect(solution.getByText('NATURAL ORDER')).toBeTruthy();
    expect(solution.getByText(target.hi)).toBeTruthy();
    expect(solution.getByText(target.latin)).toBeTruthy();
    expect(solution.queryByText(ALTERNATE_COACH_HINDI)).toBeNull();
    // Asha's generic "close, try again" note was retired; the natural order above is the coaching.
    expect(view.queryByTestId('scene-alternate-coach-note')).toBeNull();
    const recoveryActions = within(view.getByTestId('scene-answer-actions'));
    expect(recoveryActions.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(recoveryActions.getByRole('button', { name: 'Continue' })).toBeTruthy();
    const incorrectTestIds = collectTestIds(view.toJSON());
    // The answer sheet is pinned under the scrolling lesson, with feedback, save, tools, and actions in order.
    expect(incorrectTestIds.indexOf('scene-feedback'))
      .toBeLessThan(incorrectTestIds.indexOf('scene-tool-strip'));
    expect(incorrectTestIds.indexOf('scene-tool-strip'))
      .toBeLessThan(incorrectTestIds.indexOf('scene-answer-actions'));
    expect(within(view.getByTestId('scene-scroll')).queryByTestId('scene-feedback-sheet')).toBeNull();

    await fireEvent.press(view.getByRole('button', { name: 'Try again' }));
    expect(view.queryByTestId('scene-word-order-solution')).toBeNull();
    expect(view.getByText('Your sentence appears here')).toBeTruthy();
    expect(within(view.getByTestId('scene-word-order-choices'))
      .getAllByRole('button')
      .map((button) => String(button.props.accessibilityLabel))).toEqual(initialTileOrder);

    for (const [index] of wordOrderTokens(target.hi).entries()) {
      await fireEvent.press(view.getByTestId(`scene-word-order-tile-${index}`));
    }
    await fireEvent.press(view.getByLabelText('Check my sentence'));
    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));
    expect(mockCheckpointScene).toHaveBeenCalledWith('chai', 1, expect.objectContaining({ answeredBeatIndex: 0, correct: 0 }));
    await view.unmount();
    });
  });

  it('keeps choice order on Try again and cannot add score after the first miss', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0);
    const beat = getScene('chai')!.beats[0]!;
    const target = beat.choices.find((choice) => choice.correct)!;
    const wrong = beat.choices.find((choice) => !choice.correct)!;
    const view = await openLesson();
    const initialOrder = within(view.getByTestId('scene-choices'))
      .getAllByRole('button')
      .map((button) => String(button.props.accessibilityLabel));

    await fireEvent.press(view.getByLabelText(choiceAccessibilityLabel(wrong)));
    await fireEvent.press(view.getByRole('button', { name: 'Try again' }));
    expect(within(view.getByTestId('scene-choices'))
      .getAllByRole('button')
      .map((button) => String(button.props.accessibilityLabel))).toEqual(initialOrder);

    await fireEvent.press(view.getByLabelText(choiceAccessibilityLabel(target)));
    expect(view.queryByText('50')).toBeNull();
    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));
    expect(mockCheckpointScene).toHaveBeenCalledWith('chai', 1, expect.objectContaining({ correct: 0, total: 1 }));
  });

  it('shows target-specific English coaching after a wrong planned-lesson choice', async () => {
    mockSceneId = 'plan-essentials-01';
    const beat = getScene(mockSceneId)!.beats[0]!;
    const wrong = beat.choices.find((choice) => !choice.correct)!;
    expect(wrong.feedback).toBeTruthy();
    const view = await openLesson();

    expect(view.queryByTestId('scene-result-feedback')).toBeNull();
    await fireEvent.press(view.getByLabelText(choiceAccessibilityLabel(wrong)));
    expect(view.getByTestId('scene-result-feedback').props.children)
      .toBe(`That line means “${wrong.en.replace(/[.!?。]+$/, '')}.” Try once more, or show the answer.`);

    await fireEvent.press(view.getByRole('button', { name: 'Show answer' }));
    expect(view.getByTestId('scene-result-feedback').props.children).toBe(wrong.feedback);
  });

  it('pins the unified feedback sheet outside the scroll view and compacts Asha’s prompt after answering', async () => {
    const view = await openLesson();
    expect(view.getByTestId('scene-asha-card')).toBeTruthy();
    expect(view.queryByTestId('scene-asha-recap')).toBeNull();
    expect(view.queryByTestId('scene-feedback-sheet')).toBeNull();

    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 0, 1)));

    expect(view.queryByTestId('scene-asha-card')).toBeNull();
    expect(view.getByTestId('scene-asha-recap')).toBeTruthy();
    expect(view.getByTestId('scene-feedback-sheet')).toBeTruthy();
    expect(within(view.getByTestId('scene-scroll')).queryByTestId('scene-feedback-sheet')).toBeNull();
    expect(within(view.getByTestId('scene-scroll')).queryByTestId('scene-answer-actions')).toBeNull();
  });

  it('includes the complete lesson when resuming and starts a new attempt on replay', async () => {
    mockAppState.sceneProgress = { chai: resumeAt(1) };
    const view = await openLesson();
    expect(view.getByLabelText('Turn 2 of 2')).toBeTruthy();

    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 1)));
    await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
    expect(mockMarkSceneComplete).toHaveBeenCalledWith('chai', 42, {
      attemptId: expect.any(String),
      correct: 1,
      score: 50,
      total: 2,
      weakPhrases: [],
    });

    await fireEvent.press(view.getByRole('button', { name: 'Practice again' }));
    expect(view.getByLabelText('Turn 1 of 2')).toBeTruthy();
    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 0)));
    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));
    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 1)));
    await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
    expect(mockMarkSceneComplete).toHaveBeenLastCalledWith('chai', 42, {
      attemptId: expect.any(String),
      correct: 2,
      score: 100,
      total: 2,
      weakPhrases: [],
    });
  });

  it('ignores a repeated Finish press from the same scene beat', async () => {
    mockAppState.sceneProgress = { chai: resumeAt(1) };
    const view = await openLesson();
    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 1)));
    const finish = view.getByRole('button', { name: 'Finish' });

    await fireEvent.press(finish);
    await fireEvent.press(finish);

    expect(mockMarkSceneComplete).toHaveBeenCalledTimes(1);
  });

  it('shows a safe not-found route and returns to the scene catalog', async () => {
    mockSceneId = 'missing-scene';
    const view = await openLesson();

    expect(view.getByText('Lesson not found')).toBeTruthy();
    await fireEvent.press(view.getByRole('button', { name: 'Back to Today' }));
    expect(mockRouterReplace).toHaveBeenCalledWith('/');
  });

  it('keeps the natural answer hidden until the learner answers', async () => {
    const view = await openLesson();

    expect(view.queryByLabelText('Save phrase')).toBeNull();
    expect(view.queryByTestId('scene-tool-strip')).toBeNull();
    expect(view.queryByRole('button', { name: 'Continue' })).toBeNull();
    expect(view.getAllByText('Ask for one cup of tea.')).toHaveLength(1);
    expect(view.queryByText('Use “एक” for one and “दीजिए” to make the request polite.')).toBeNull();

    await fireEvent.press(view.getByLabelText('Show Asha’s hint'));
    expect(view.getByText('Use “एक” for one and “दीजिए” to make the request polite.')).toBeTruthy();
    expect(view.getByLabelText('Hide Asha’s hint').props.accessibilityState).toEqual({ expanded: true });

    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 0, 1)));
    // On a first miss, answer tools stay hidden until the learner retries or taps Show answer.
    expect(view.queryByLabelText('Save phrase')).toBeNull();
    expect(view.queryByTestId('scene-tool-strip')).toBeNull();
    await fireEvent.press(view.getByRole('button', { name: 'Show answer' }));
    expect(view.getByLabelText('Save phrase')).toBeTruthy();
    expect(view.getByTestId('scene-unpack-words')).toBeTruthy();
    expect(view.getByTestId('scene-speak')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Continue' }).props.style).toEqual(expect.objectContaining({
      minHeight: 52,
      width: '100%',
    }));
    const testIds = collectTestIds(view.toJSON());
    expect(testIds.indexOf('scene-feedback')).toBeLessThan(testIds.indexOf('scene-save'));
    expect(testIds.indexOf('scene-save')).toBeLessThan(testIds.indexOf('scene-tool-strip'));
    expect(testIds.indexOf('scene-tool-strip')).toBeLessThan(testIds.indexOf('scene-answer-actions'));
  });

  it('shows Devanagari and Romanized Hindi before a choice and reveals English for every option once the answer is shown', async () => {
    const beat = getScene('chai')!.beats[0]!;
    const view = await openLesson();
    const choicesBefore = view.getByTestId('scene-choices');
    const buttonsBefore = within(choicesBefore).getAllByRole('button');
    const initialChoiceOrder = buttonsBefore.map((button) => String(button.props.accessibilityLabel));

    expect(buttonsBefore).toHaveLength(3);
    expect([...initialChoiceOrder].sort()).toEqual(beat.choices.map((choice) => choiceAccessibilityLabel(choice)).sort());
    for (const choice of beat.choices) {
      expect(view.getByLabelText(choiceAccessibilityLabel(choice))).toBeTruthy();
      expect(within(choicesBefore).getAllByText(choice.hi)).toHaveLength(1);
      expect(within(choicesBefore).getAllByText(choice.latin)).toHaveLength(1);
      expect(within(choicesBefore).queryAllByText(choice.en)).toHaveLength(0);
    }

    await fireEvent.press(view.getByLabelText(choiceAccessibilityLabel(beat.choices[1]!)));
    // Before the answer is shown, only the learner's own pick explains itself in English.
    const choicesMissed = view.getByTestId('scene-choices');
    for (const choice of beat.choices) {
      expect(within(choicesMissed).queryAllByText(choice.en)).toHaveLength(choice === beat.choices[1] ? 1 : 0);
    }
    await fireEvent.press(view.getByRole('button', { name: 'Show answer' }));

    const choicesAfter = view.getByTestId('scene-choices');
    const buttonsAfter = within(choicesAfter).getAllByRole('button');
    expect(StyleSheet.flatten(view.getAllByTestId('scene-choice-copy')[0]!.props.style)).toMatchObject({
      flexDirection: 'row',
      flexWrap: 'wrap',
    });
    expect(buttonsAfter.map((button) => String(button.props.accessibilityLabel))).toEqual(
      initialChoiceOrder.map((label) => {
        const choice = beat.choices.find((candidate) => choiceAccessibilityLabel(candidate) === label)!;
        return choiceAccessibilityLabel(choice, beat.choices[1]);
      }),
    );
    for (const choice of beat.choices) {
      expect(within(choicesAfter).getAllByText(choice.hi)).toHaveLength(1);
      expect(within(choicesAfter).getAllByText(choice.latin)).toHaveLength(1);
      expect(within(choicesAfter).getAllByText(choice.en)).toHaveLength(1);
      expect(view.getByLabelText(choiceAccessibilityLabel(choice, beat.choices[1]))).toBeTruthy();
      expect(view.queryByLabelText(choiceAccessibilityLabel(choice))).toBeNull();
    }
  });

  it('presents Asha’s prompt in a flat lifted card and answers as outlined white cards with distinct correct and wrong states', async () => {
    const beat = getScene('chai')!.beats[0]!;
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    await act(async () => Dimensions.set({ screen: { ...screen, fontScale: 1 }, window: { ...window, fontScale: 1 } }));
    try {
      const view = await openLesson();
      // Asha's line sits in a flat white speech bubble lifted by a soft shadow, with no outline.
      const ashaCard = StyleSheet.flatten(view.getByTestId('scene-asha-bubble').props.style);
      expect(ashaCard).toMatchObject({ backgroundColor: lightColors.paperRaised, boxShadow: lift(lightColors).boxShadow });
      expect(StyleSheet.flatten(view.getByTestId('scene-speaker-buttons').props.style)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
      expect(ashaCard.borderWidth).toBeUndefined();
    } finally {
      await act(async () => Dimensions.set({ screen, window }));
    }

    const view = await openLesson();
    const wrongChoice = beat.choices.find((choice) => !choice.correct)!;
    const correctChoice = beat.choices.find((choice) => choice.correct)!;
    expect(StyleSheet.flatten(view.getByLabelText(choiceAccessibilityLabel(wrongChoice)).props.style)).toMatchObject({
      backgroundColor: lightColors.paperRaised,
      borderColor: lightColors.lineStrong,
    });

    await fireEvent.press(view.getByLabelText(choiceAccessibilityLabel(wrongChoice)));
    await fireEvent.press(view.getByRole('button', { name: 'Show answer' }));

    expect(StyleSheet.flatten(view.getByLabelText(choiceAccessibilityLabel(wrongChoice, wrongChoice)).props.style)).toMatchObject({
      backgroundColor: lightColors.dangerSoft,
      borderColor: lightColors.danger,
    });
    expect(StyleSheet.flatten(view.getByLabelText(choiceAccessibilityLabel(correctChoice, wrongChoice)).props.style)).toMatchObject({
      backgroundColor: lightColors.forest,
    });
  });

  it('keeps a shuffled order stable and maps a displayed distractor back to its authored result', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0);
    const beat = getScene('chai')!.beats[0]!;
    const target = beat.choices[0]!;
    const selectedDistractor = beat.choices[1]!;
    const view = await openLesson();
    const displayOrder = within(view.getByTestId('scene-choices'))
      .getAllByRole('button')
      .map((button) => String(button.props.accessibilityLabel));

    expect(displayOrder).toEqual([
      choiceAccessibilityLabel(beat.choices[1]!),
      choiceAccessibilityLabel(beat.choices[2]!),
      choiceAccessibilityLabel(target),
    ]);
    await view.rerender(<SceneScreen />);
    expect(within(view.getByTestId('scene-choices'))
      .getAllByRole('button')
      .map((button) => String(button.props.accessibilityLabel))).toEqual(displayOrder);

    await fireEvent.press(view.getByLabelText(choiceAccessibilityLabel(selectedDistractor)));
    expect(view.getByText('Not that one.')).toBeTruthy();
    await fireEvent.press(view.getByRole('button', { name: 'Show answer' }));

    expect(view.getByLabelText(choiceAccessibilityLabel(selectedDistractor, selectedDistractor)).props.accessibilityState)
      .toEqual({ disabled: true, selected: true });
    expect(view.getByLabelText(choiceAccessibilityLabel(target, selectedDistractor)).props.accessibilityState)
      .toEqual({ disabled: true, selected: false });
    expect(view.getByText('Here’s the natural answer.')).toBeTruthy();
    await fireEvent.press(view.getByLabelText('Save phrase'));
    expect(mockTogglePhrase).toHaveBeenCalledWith(target);
  });

  it('creates one shuffle per presentation while ordinary rerenders and reveal keep it stable', async () => {
    const shuffleSpy = jest.spyOn(shuffleChoiceModule, 'shuffleChoices');
    const view = await openLesson();
    expect(shuffleSpy).toHaveBeenCalledTimes(1);

    await fireEvent.press(view.getByLabelText('Show Asha’s hint'));
    await view.rerender(<SceneScreen />);
    expect(shuffleSpy).toHaveBeenCalledTimes(1);

    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 0)));
    expect(shuffleSpy).toHaveBeenCalledTimes(1);
    await fireEvent.press(view.getByRole('button', { name: 'Continue' }));
    expect(shuffleSpy).toHaveBeenCalledTimes(2);
  });

  it('reshuffles a one-turn lesson on replay even though its beat index stays zero', async () => {
    const activeScene = getScene('chai')!;
    const originalBeats = activeScene.beats;
    const shuffleSpy = jest.spyOn(shuffleChoiceModule, 'shuffleChoices');
    activeScene.beats = [originalBeats[0]!];

    try {
      const view = await openLesson();
      expect(shuffleSpy).toHaveBeenCalledTimes(1);
      await fireEvent.press(view.getByLabelText(choiceLabel('chai', 0)));
      await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
      await fireEvent.press(view.getByRole('button', { name: 'Practice again' }));

      expect(view.getByLabelText('Turn 1 of 1')).toBeTruthy();
      expect(shuffleSpy).toHaveBeenCalledTimes(2);
      await view.unmount();
    } finally {
      activeScene.beats = originalBeats;
    }
  });

  it('continues from a completed guided lesson to its next sibling', async () => {
    mockSceneId = 'plan-essentials-01';
    mockAppState.sceneProgress = { [mockSceneId]: resumeAt(2) };
    const view = await openLesson();

    await fireEvent.press(view.getByTestId('scene-choice-0'));
    await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
    // One clear next step first, then practice, then the quieter chat link.
    const completionTestIds = collectTestIds(view.toJSON());
    expect(completionTestIds.indexOf('scene-completion-primary')).toBeLessThan(completionTestIds.indexOf('scene-completion-secondary'));
    expect(completionTestIds.indexOf('scene-completion-secondary')).toBeLessThan(completionTestIds.indexOf('scene-completion-chat'));
    await fireEvent.press(view.getByRole('button', { name: 'Chat with Asha about it' }));
    expect(mockRouterPush).toHaveBeenCalledWith('/live');
    // Asha is handed the lesson and its phrase as the learner's opening message.
    const { takePendingLessonChat } = jest.requireActual('../src/lib/lesson-chat-handoff') as typeof import('../src/lib/lesson-chat-handoff');
    expect(takePendingLessonChat()).toMatch(/^I just finished the lesson “A warm hello”\. .*नमस्ते। \(Hello\)\.$/u);
    const nextTitle = getScene('plan-essentials-02')!.title;
    await fireEvent.press(view.getByRole('button', { name: `Next: ${nextTitle}` }));

    expect(mockRouterReplace).toHaveBeenCalledWith({
      pathname: '/scene/[id]',
      params: { id: 'plan-essentials-02' },
    });
  });

  it('works a past missed phrase into lesson chat without giving away its answer', async () => {
    mockSceneId = 'plan-essentials-01';
    const chai = { completions: 1, lastBeatIndex: 0, weakPhrases: ['Private text', 'एक चाय दीजिए।'] };
    mockAppState.sceneProgress = { [mockSceneId]: resumeAt(2), chai };
    const view = await openLesson();
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
    await fireEvent.press(view.getByRole('button', { name: 'Chat with Asha about it' }));
    const { takePendingLessonChat } = jest.requireActual('../src/lib/lesson-chat-handoff') as typeof import('../src/lib/lesson-chat-handoff');
    const opener = takePendingLessonChat();
    expect(opener).toMatch(/A warm hello.*new situation.*tea.*नमस्ते/u);
    expect(opener).not.toMatch(/Private text|एक चाय दीजिए/u);
  });

  it.each(['Alex', ''])('restores a missed introduction after the profile name changes to "%s"', async (displayName) => {
    mockSceneId = 'plan-essentials-02';
    mockAppState.sceneProgress = { [mockSceneId]: resumeAt(6, { weakPhrases: ['मेरा नाम Priya है।'], missedBeats: [0] }) };
    mockAppState.learnerProfile = { ...mockAppState.learnerProfile, displayName, ashaNamePlayback: false };
    const view = await openLesson();
    if (view.queryByTestId('scene-name-step')) {
      await fireEvent.changeText(view.getByTestId('scene-practice-name'), 'Sam');
      await fireEvent.press(view.getByTestId('scene-name-offline'));
    }
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
    expect(mockMarkSceneComplete).toHaveBeenCalledWith(mockSceneId, expect.any(Number),
      expect.objectContaining({ weakPhrases: ['मेरा नाम ... है।'] }));
    expect(view.getByRole('button', { name: 'Fix my 1 mistake' })).toBeTruthy();
  });

  it('does not include the personalized answer in an introduction challenge', async () => {
    mockSceneId = 'plan-essentials-02';
    const entry = { ...resumeAt(6), completions: 1, weakPhrases: ['मेरा नाम ... है।'] };
    mockAppState.sceneProgress = { [mockSceneId]: entry };
    mockAppState.learnerProfile = { ...mockAppState.learnerProfile, ashaNamePlayback: true, displayName: 'Priya' };
    const view = await openLesson();
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
    await fireEvent.press(view.getByRole('button', { name: 'Chat with Asha about it' }));
    const { takePendingLessonChat } = jest.requireActual('../src/lib/lesson-chat-handoff') as typeof import('../src/lib/lesson-chat-handoff');
    const opener = takePendingLessonChat();
    expect(opener).toContain('introduce myself');
    expect(opener).not.toMatch(/Priya|मेरा नाम/u);
  });

  it.each([
    { finish: 'plan-essentials-10', completed: [], next: 'plan-essentials-01' },
    { finish: 'plan-essentials-01', completed: ['plan-essentials-02'], next: 'plan-essentials-03' },
  ])('offers the next unfinished lesson $next after finishing $finish out of order', async ({ finish, completed, next }) => {
    mockSceneId = finish;
    mockAppState.sceneProgress = {
      ...Object.fromEntries(completed.map((id) => [id, { completions: 1, lastBeatIndex: 0 }])),
      [finish]: resumeAt(getScene(finish)!.beats.length - 1),
    };
    const view = await openLesson();
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    await fireEvent.press(view.getByRole('button', { name: 'Finish' }));

    expect(view.queryByText('View completed plan')).toBeNull();
    await fireEvent.press(view.getByRole('button', { name: `Next: ${getScene(next)!.title}` }));
    expect(mockRouterReplace).toHaveBeenCalledWith({ pathname: '/scene/[id]', params: { id: next } });
  });

  it.each(['plan-essentials-10', 'plan-essentials-06'])('returns to the completed plan when %s is the only lesson left', async (finish) => {
    mockSceneId = finish;
    const plan = lessonPlans.find(({ id }) => id === 'essentials')!;
    mockAppState.sceneProgress = {
      ...Object.fromEntries(plan.lessonIds.map((id) => [id, { completions: 1, lastBeatIndex: 0 }])),
      [finish]: resumeAt(getScene(finish)!.beats.length - 1),
    };
    const view = await openLesson();

    await fireEvent.press(view.getByTestId('scene-choice-0'));
    await fireEvent.press(view.getByRole('button', { name: 'Finish' }));
    await fireEvent.press(view.getByRole('button', { name: 'View completed plan' }));

    expect(mockRouterDismissTo).toHaveBeenCalledWith({
      pathname: '/lesson-plans',
      params: { planId: 'essentials' },
    });
  });

  it('saves and removes the current natural answer', async () => {
    const target = scenes[0]?.beats[0]?.choices.find((choice) => choice.correct)!;
    const view = await openLesson();
    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 0)));

    const save = view.getByLabelText('Save phrase');
    expect(save.props.accessibilityState).toEqual({ selected: false });
    await fireEvent.press(save);
    expect(mockTogglePhrase).toHaveBeenCalledWith(target);

    mockAppState.phrases = [target];
    await view.rerender(<SceneScreen />);
    const remove = view.getByLabelText('Remove saved phrase');
    expect(remove.props.accessibilityState).toEqual({ selected: true });
    await fireEvent.press(remove);
    expect(mockTogglePhrase).toHaveBeenLastCalledWith(target);
  });

  it('explains a full saved-phrase collection instead of silently dropping the save', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockTogglePhrase.mockResolvedValueOnce('full');
    const target = scenes[0]?.beats[0]?.choices.find((choice) => choice.correct)!;
    const view = await openLesson();
    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 0)));

    await fireEvent.press(view.getByLabelText('Save phrase'));
    expect(mockTogglePhrase).toHaveBeenCalledWith(target);
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Saved phrases full', 'You have 100 saved phrases. Remove one in Phrases to save another.'));
    alert.mockRestore();
  });

  it('opens the word definition sheet on demand from Unpack words and hides it without AI consent', async () => {
    mockAppState.learnerProfile.scriptPreference = 'latin';
    mockAppState.aiConsent = false;
    const view = await openLesson();
    await fireEvent.press(view.getByLabelText(choiceLabel('chai', 0)));

    // Word-by-word meanings are Asha coaching, so the answer sheet only offers them once coaching is on.
    expect(view.queryByTestId('scene-unpack-words')).toBeNull();
    expect(view.queryByTestId('scene-speak')).toBeNull();
    expect(view.getByTestId('scene-answer-listen')).toBeTruthy();
    expect(mockWordDefinitionSheet).toHaveBeenLastCalledWith(expect.objectContaining({ visible: false }));

    mockAppState.aiConsent = true;
    await view.rerender(<SceneScreen />);
    await fireEvent.press(view.getByTestId('scene-unpack-words'));
    expect(mockWordDefinitionSheet).toHaveBeenLastCalledWith(expect.objectContaining({
      initialWord: null,
      phrase: 'एक चाय दीजिए।',
      scriptPreference: 'latin',
      visible: true,
    }));
    const opened = mockWordDefinitionSheet.mock.calls.at(-1)?.[0] as { onClose: () => void; onDismissed: () => void };
    await act(async () => opened.onClose());
    expect(mockWordDefinitionSheet).toHaveBeenLastCalledWith(expect.objectContaining({
      phrase: 'एक चाय दीजिए।',
      visible: false,
    }));
    const closing = mockWordDefinitionSheet.mock.calls.at(-1)?.[0] as { onDismissed: () => void };
    await act(async () => closing.onDismissed());
    expect(mockWordDefinitionSheet).toHaveBeenLastCalledWith(expect.objectContaining({
      initialWord: null,
      visible: false,
    }));
  });

  it('renders AI playback failures as alerts and stops playback on unmount', async () => {
    const view = await openLesson();

    // Consume the situation's auto-play before arming the manual-playback failure.
    await waitFor(() => expect(speakTextMock).toHaveBeenCalled());
    expect(view.queryByRole('alert')).toBeNull();

    speakTextMock.mockRejectedValueOnce(new Error('AI voice is unavailable.'));
    await fireEvent.press(view.getByLabelText('Hear Asha'));
    await waitFor(() => expect(view.getByRole('alert').props.children).toBe('AI voice is unavailable.'));

    await view.unmount();
    expect(stopSpeakingMock).toHaveBeenCalled();
  });

  it('sets a guided chat turn in English and keeps its Hindi narration behind Listen', async () => {
    mockSceneId = 'plan-essentials-03';
    mockAppState.sceneProgress = { [mockSceneId]: resumeAt(5) };
    const beat = getScene(mockSceneId)!.beats[5]!;
    const view = await openLesson();
    expect(view.getByText(beat.translation)).toBeTruthy();
    expect(view.queryByText(beat.npc)).toBeNull();
    await act(async () => { await Promise.resolve(); });
    expect(speakTextMock).not.toHaveBeenCalled();
    await fireEvent.press(view.getByLabelText('Hear Asha'));
    expect(speakTextMock).toHaveBeenCalledTimes(1);
  });

  it.each([0, 2])('keeps the question and answers together on a short phone at turn index %i', async (turn) => {
    mockSceneId = 'plan-essentials-01';
    if (turn) mockAppState.sceneProgress = { [mockSceneId]: resumeAt(turn, { correct: turn }) };
    const phone = { ...Dimensions.get('window'), width: 375, height: 667, fontScale: 1 };
    const dimensions = jest.spyOn(Dimensions, 'get').mockReturnValue(phone);
    try {
      const view = await openLesson();
      expect(view.queryByTestId('scene-answer-dock')).toBeNull();
      const page = within(view.getByTestId('scene-scroll'));
      expect(page.getByTestId(turn ? 'scene-gap-tray' : 'scene-choices')).toBeTruthy();
      await fireEvent.press(page.getByTestId('scene-choice-0'));
      expect(view.getByTestId('scene-feedback-sheet')).toBeTruthy();
    } finally {
      dimensions.mockRestore();
    }
  });

  it('stacks the scene HUD, answer choices, and follow-up controls at accessibility text sizes', async () => {
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    await act(async () => Dimensions.set({ screen: { ...screen, fontScale: 2 }, window: { ...window, fontScale: 2 } }));

    try {
      const view = await openLesson();
      expect(StyleSheet.flatten(view.getByTestId('scene-progress-header').props.style)).toMatchObject({ flexDirection: 'column' });
      // At large text the answers scroll with the lesson instead of being pinned over it.
      expect(view.queryByTestId('scene-answer-dock')).toBeNull();
      expect(within(view.getByTestId('scene-scroll')).getByTestId('scene-choices')).toBeTruthy();
      expect(StyleSheet.flatten(view.getByLabelText(choiceLabel('chai', 0)).props.style)).toMatchObject({ alignItems: 'stretch', flexDirection: 'column' });

      await fireEvent.press(view.getByLabelText(choiceLabel('chai', 0)));
      expect(StyleSheet.flatten(view.getByRole('button', { name: 'Continue' }).props.style)).toMatchObject({ alignSelf: 'stretch', justifyContent: 'center' });
    }
    finally {
      await act(async () => Dimensions.set({ screen, window }));
    }
  });
});

describe('lesson audit regressions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSafeAreaInsets = { bottom: 0, left: 0, right: 0, top: 0 };
    mockSceneId = 'chai';
    mockAppState.aiConsent = true;
    mockAppState.sceneProgress = {};
    mockAppState.learnerProfile = { scriptPreference: 'latin', displayName: '' };
    mockElapsedSeconds.mockReturnValue(12);
    mockCheckpointScene.mockImplementation((sceneId: string, lastBeatIndex: number, attempt: SceneAttempt) => {
      mockAppState.sceneProgress[sceneId] = { lastBeatIndex, attempt };
    });
  });

  afterEach(() => mockCheckpointScene.mockReset());

  it('keeps a wrong first attempt, weak phrase and elapsed time through retry, reload and completion', async () => {
    const first = await openLesson();
    await fireEvent.press(first.getByTestId('scene-choice-1'));
    expect(mockAppState.sceneProgress.chai?.attempt).toMatchObject({ correct: 0, total: 1, weakPhrases: ['एक चाय दीजिए।'], seconds: 12 });
    await fireEvent.press(first.getByTestId('scene-try-again'));
    await first.unmount();
    mockElapsedSeconds.mockReturnValue(8);
    const resumed = await openLesson();
    await fireEvent.press(resumed.getByTestId('scene-choice-0'));
    await fireEvent.press(resumed.getByTestId('scene-continue'));
    await resumed.unmount();
    mockElapsedSeconds.mockReturnValue(7);
    const final = await openLesson();
    expect(final.getByLabelText('Turn 2 of 2')).toBeTruthy();
    await fireEvent.press(final.getByTestId('scene-choice-0'));
    await fireEvent.press(final.getByTestId('scene-continue'));
    expect(mockMarkSceneComplete).toHaveBeenCalledWith('chai', 27, {
      attemptId: 'new-attempt', correct: 1, total: 2, score: 50, weakPhrases: ['एक चाय दीजिए।'],
    });
    expect(final.getByText('right first try')).toBeTruthy();
    expect(final.queryByText('points')).toBeNull();
    // The phrase missed before the reloads is still offered as a mistakes round.
    expect(final.getByRole('button', { name: 'Fix my 1 mistake' })).toBeTruthy();
  });

  it('does not count a correct answer twice when reloading before Continue', async () => {
    const first = await openLesson();
    await fireEvent.press(first.getByTestId('scene-choice-0'));
    await first.unmount();
    const resumed = await openLesson();
    await fireEvent.press(resumed.getByTestId('scene-choice-0'));
    expect(mockAppState.sceneProgress.chai?.attempt).toMatchObject({ correct: 1, total: 1, score: 50 });
  });

  it('explains why an old position-only checkpoint restarts without inventing previous scores', async () => {
    mockAppState.sceneProgress.chai = { lastBeatIndex: 1 };
    const view = await openLesson();
    expect(view.getByLabelText('Turn 1 of 2')).toBeTruthy();
    expect(view.getByText(/This older saved lesson has no answer history/)).toBeTruthy();
  });

  it.each(['latin', 'devanagari', 'both'] as ScriptPreference[])('uses %s for situations and choices while retaining source Hindi for saved answers', async (preference) => {
    mockAppState.learnerProfile.scriptPreference = preference;
    const view = await openLesson();
    const beat = getScene('chai')!.beats[0]!;
    const stage = within(view.getByTestId('scene-asha-card'));
    expect(Boolean(stage.queryByText(beat.npc))).toBe(preference !== 'latin');
    expect(Boolean(stage.queryByText(romanizeDevanagari(beat.npc)))).toBe(preference !== 'devanagari');
    const choices = within(view.getByTestId('scene-choices'));
    expect(Boolean(choices.queryByText(beat.choices[0]!.hi))).toBe(preference !== 'latin');
    expect(Boolean(choices.queryByText(beat.choices[0]!.latin))).toBe(preference !== 'devanagari');
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    await fireEvent.press(view.getByLabelText('Save phrase'));
    expect(mockTogglePhrase).toHaveBeenCalledWith(beat.choices[0]);
    await fireEvent.press(view.getByTestId('scene-unpack-words'));
    expect(mockWordDefinitionSheet).toHaveBeenLastCalledWith(expect.objectContaining({
      initialWord: null,
      phrase: beat.choices[0]!.hi,
      scriptPreference: preference,
      visible: true,
    }));
  });

  it.each([
    { position: -1, total: 1 },
    { position: 2, total: 2 },
    { position: 99, total: 99 },
    { position: 0, total: 2 },
    { position: 1, total: 0 },
  ])('resets an incompatible checkpoint at $position with $total answers without carrying its score forward', async ({ position, total }) => {
    mockAppState.sceneProgress.chai = resumeAt(position, { total, correct: total, score: total * 50, seconds: 99 });
    const view = await openLesson();
    expect(view.getByLabelText('Turn 1 of 2')).toBeTruthy();
    expect(view.getByText(/This saved lesson no longer matches its turns/)).toBeTruthy();
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    await fireEvent.press(view.getByTestId('scene-continue'));
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    await fireEvent.press(view.getByTestId('scene-continue'));
    expect(mockMarkSceneComplete).toHaveBeenCalledWith('chai', 12, expect.objectContaining({ correct: 2, total: 2, score: 100 }));
  });

  it('drops the mismatched-checkpoint warning after Practice again starts a fresh run', async () => {
    mockAppState.sceneProgress.chai = resumeAt(1, { total: 0, correct: 0, score: 0, seconds: 99 });
    const view = await openLesson();
    expect(view.getByText(/This saved lesson no longer matches its turns/)).toBeTruthy();
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    await fireEvent.press(view.getByTestId('scene-continue'));
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    await fireEvent.press(view.getByTestId('scene-continue'));
    await fireEvent.press(view.getByRole('button', { name: 'Practice again' }));
    expect(view.getByLabelText('Turn 1 of 2')).toBeTruthy();
    expect(view.queryByText(/This saved lesson no longer matches its turns/)).toBeNull();
    expect(view.queryByText(/This older saved lesson has no answer history/)).toBeNull();
  });

  it('drops the legacy-checkpoint warning after Practice again starts a fresh run', async () => {
    mockAppState.sceneProgress.chai = { lastBeatIndex: 1 };
    const view = await openLesson();
    expect(view.getByText(/This older saved lesson has no answer history/)).toBeTruthy();
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    await fireEvent.press(view.getByTestId('scene-continue'));
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    await fireEvent.press(view.getByTestId('scene-continue'));
    await fireEvent.press(view.getByRole('button', { name: 'Practice again' }));
    expect(view.queryByText(/This older saved lesson has no answer history/)).toBeNull();
  });

  it('asks for the name on its own step, then keeps it in the answer', async () => {
    mockSceneId = 'plan-essentials-02';
    const view = await openLesson();
    expect(view.queryByTestId('scene-word-order')).toBeNull();
    expect(view.getByTestId('scene-name-continue').props.accessibilityState.disabled).toBe(true);
    expect(speakTextMock).not.toHaveBeenCalled();
    await fireEvent.changeText(view.getByTestId('scene-practice-name'), ' Chris ');
    await fireEvent.press(view.getByTestId('scene-name-continue'));
    expect(mockAppState.updateLearnerProfile).toHaveBeenCalledWith({ displayName: 'Chris', ashaNamePlayback: true });
    expect(speakTextMock).toHaveBeenCalledWith({ lessonName: 'Chris' });
    expect(view.queryByTestId('scene-name-step')).toBeNull();
    expect(view.getByText('Practicing as Chris')).toBeTruthy();
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    // Asha's own line shows the name too, once the answer is out.
    expect(within(view.getByTestId('scene-asha-recap')).getByText('My name is Chris')).toBeTruthy();
    await fireEvent.press(view.getByLabelText('Save phrase'));
    expect(mockTogglePhrase).toHaveBeenCalledWith(expect.objectContaining({ hi: 'मेरा नाम Chris है।', latin: 'Mera naam Chris hai.', en: 'My name is Chris' }));
  });

  it('skips the name step when a name is saved and lets the learner change it', async () => {
    mockSceneId = 'plan-essentials-02';
    mockAppState.learnerProfile = { ...mockAppState.learnerProfile, ashaNamePlayback: true, displayName: 'Asha' };
    const view = await openLesson();
    expect(view.queryByTestId('scene-name-step')).toBeNull();
    expect(view.getByTestId('scene-choice-0').props.accessibilityState.disabled).toBe(false);
    await fireEvent.press(view.getByTestId('scene-change-name'));
    expect(speakTextMock).toHaveBeenLastCalledWith({ lessonName: 'Asha' });
    expect(view.getByTestId('scene-practice-name').props.value).toBe('Asha');
    await fireEvent.changeText(view.getByTestId('scene-practice-name'), 'Chris');
    await fireEvent.press(view.getByTestId('scene-name-continue'));
    expect(view.getByText('Practicing as Chris')).toBeTruthy();
    expect(speakTextMock).toHaveBeenLastCalledWith({ lessonName: 'Chris' });
  });

  it('keeps Continue reachable above the keyboard on the name step', async () => {
    mockSceneId = 'plan-essentials-02';
    const phone = { ...Dimensions.get('window'), width: 393, height: 852, fontScale: 1 };
    const dimensions = jest.spyOn(Dimensions, 'get').mockReturnValue(phone);
    try {
      const view = await openLesson();
      // iOS: a padding KeyboardAvoidingView shrinks the step above the keyboard. Continue is a footer
      // sibling of the scroll view at standard sizes, so the name scrolls inside the step and the
      // button stays on screen. KeyboardAvoidingView keeps `behavior` on the composite element; its host
      // View only shows the padding branch through a paddingBottom entry (0 while the keyboard is hidden).
      const avoider = view.getByTestId('scene-name-step-keyboard');
      const avoiderStyle = StyleSheet.flatten(avoider.props.style);
      expect(avoiderStyle.paddingBottom).toBe(0);
      expect(avoiderStyle.flex).toBe(1);
      expect(avoiderStyle.backgroundColor).toBe(lightColors.background);
      const nameStep = view.getByTestId('scene-name-step');
      expect(nameStep.parent).toBe(avoider);
      expect(nameStep.props.automaticallyAdjustKeyboardInsets).toBeUndefined();
      expect(StyleSheet.flatten(nameStep.props.style).flex).toBe(1);
      // A tap on Continue must land while the keyboard is up instead of only dismissing it.
      expect(nameStep.props.keyboardShouldPersistTaps).toBe('handled');
      const continueButton = view.getByTestId('scene-name-continue');
      expect(continueButton.parent?.parent).toBe(avoider);
      expect(continueButton.parent).not.toBe(nameStep);
    } finally {
      dimensions.mockRestore();
    }
  });

  it.each([
    { height: 667, fontScale: 1, scroll: false },
    { height: 568, fontScale: 1, scroll: true },
    { height: 667, fontScale: 1.2, scroll: true },
    { height: 874, fontScale: 2, scroll: true },
  ])('keeps name entry and both playback choices reachable at $height points and $fontScale text scale', async ({ height, fontScale, scroll }) => {
    mockSceneId = 'plan-essentials-02';
    const phone = { ...Dimensions.get('window'), width: 375, height, fontScale };
    const dimensions = jest.spyOn(Dimensions, 'get').mockReturnValue(phone);
    try {
      const view = await openLesson();
      const content = within(view.getByTestId('scene-name-step'));
      expect(content.queryByTestId('scene-close')).toBeNull();
      expect(view.getByLabelText('Close lesson')).toBeTruthy();
      expect(StyleSheet.flatten(content.getByRole('header').props.style).fontSize).toBe(type.title.fontSize);
      const input = content.getByTestId('scene-practice-name');
      expect(input.props.autoFocus).toBe(!scroll);
      const notice = /Bolo sends the sentence with your name to OpenAI/;
      expect(view.getByText(notice)).toBeTruthy();
      expect(Boolean(content.queryByText(notice))).toBe(scroll);
      expect(Boolean(content.queryByTestId('scene-name-continue'))).toBe(scroll);
      expect(Boolean(content.queryByTestId('scene-name-offline'))).toBe(scroll);
      await fireEvent.changeText(input, 'Rina');
      expect(speakTextMock).not.toHaveBeenCalled();
      await fireEvent.press(view.getByTestId('scene-name-offline'));
      expect(speakTextMock).toHaveBeenLastCalledWith('मेरा नाम ... है।');
    } finally {
      dimensions.mockRestore();
    }
  });

  it('keeps the offline name and Continue together at larger text sizes without consent', async () => {
    mockSceneId = 'plan-essentials-02';
    mockAppState.aiConsent = false;
    const phone = { ...Dimensions.get('window'), width: 375, height: 667, fontScale: 1.2 };
    const dimensions = jest.spyOn(Dimensions, 'get').mockReturnValue(phone);
    try {
      const view = await openLesson();
      const content = within(view.getByTestId('scene-name-step'));
      expect(content.getByText('Offline, say your name in the pause.')).toBeTruthy();
      expect(view.queryByText('Hear my name with Asha')).toBeNull();
      await fireEvent.changeText(content.getByTestId('scene-practice-name'), 'Rina');
      await fireEvent.press(content.getByTestId('scene-name-continue'));
      expect(view.getByText('Practicing as Rina')).toBeTruthy();
      expect(speakTextMock).toHaveBeenLastCalledWith('मेरा नाम ... है।');
    } finally {
      dimensions.mockRestore();
    }
  });

  it('gives the Change name link a 44pt tap target without growing the text', async () => {
    mockSceneId = 'plan-essentials-02';
    mockAppState.learnerProfile = { ...mockAppState.learnerProfile, ashaNamePlayback: true, displayName: 'Asha' };
    const view = await openLesson();
    const change = view.getByTestId('scene-change-name');
    expect(tapTargetHeight(change, view.getByText('Change'))).toBeGreaterThanOrEqual(44);
    expect(StyleSheet.flatten(change.props.style)?.minHeight).toBeGreaterThanOrEqual(44);
    expect(StyleSheet.flatten(view.getByText('Change').props.style).fontSize).toBe(type.caption.fontSize);
  });

  it('gives the Add Asha coaching control a 44pt tap target without growing the text', async () => {
    mockAppState.aiConsent = false;
    const view = await render(<SceneScreen />);
    const details = view.getByTestId('scene-ai-details');
    expect(tapTargetHeight(details, view.getByText('Works offline · Add Asha coaching'))).toBeGreaterThanOrEqual(44);
    expect(StyleSheet.flatten(details.props.style)?.minHeight).toBeGreaterThanOrEqual(44);
    expect(StyleSheet.flatten(view.getByText('Works offline · Add Asha coaching').props.style).fontSize).toBe(type.caption.fontSize);
  });

  it('works offline by default and keeps the consent details optional', async () => {
    mockAppState.aiConsent = false;
    const view = await render(<SceneScreen />);
    // The offer sits on the "Before you start" page; the lesson itself stays free of it.
    expect(view.getByTestId('scene-ai-details').props.accessibilityState.expanded).toBe(false);
    expect(view.getByText('Works offline · Add Asha coaching')).toBeTruthy();
    expect(view.queryByTestId('scene-offline-continue')).toBeNull();
    await fireEvent.press(view.getByTestId('scene-ai-details'));
    expect(view.getByTestId('scene-ai-details').props.accessibilityState.expanded).toBe(true);
    await fireEvent.press(view.getByTestId('lesson-intro-start'));
    expect(view.queryByTestId('scene-ai-details')).toBeNull();
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    expect(view.getByTestId('scene-continue')).toBeTruthy();
  });

  it('uses padding keyboard avoidance on Android for the name step', async () => {
    const originalOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    mockSceneId = 'plan-essentials-02';
    try {
      const view = await openLesson();
      const avoider = view.getByTestId('scene-name-step-keyboard');
      expect(StyleSheet.flatten(avoider.props.style).paddingBottom).toBe(0);
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
    }
  });

  it('asks before sending a previously local name and honors the offline choice', async () => {
    mockSceneId = 'plan-essentials-02';
    mockAppState.learnerProfile.displayName = 'Priya Sharma';
    const view = await openLesson();
    expect(view.getByTestId('scene-practice-name').props.value).toBe('Priya Sharma');
    expect(speakTextMock).not.toHaveBeenCalled();
    await fireEvent.press(view.getByTestId('scene-name-offline'));
    expect(speakTextMock).toHaveBeenCalledWith('मेरा नाम ... है।');
    await fireEvent.press(view.getByTestId('scene-listen-slow'));
    expect(speakTextMock).toHaveBeenLastCalledWith('मेरा नाम ... है।', undefined, 0.72);
    await fireEvent.press(view.getByTestId('scene-change-name'));
    await fireEvent.press(view.getByTestId('scene-name-continue'));
    expect(speakTextMock).toHaveBeenLastCalledWith({ lessonName: 'Priya Sharma' });
  });

  it('reuses a saved offline name without asking for connected playback', async () => {
    mockSceneId = 'plan-essentials-02';
    mockAppState.aiConsent = false;
    mockAppState.learnerProfile.displayName = 'Priya Sharma';
    const view = await openLesson();
    expect(view.queryByTestId('scene-name-step')).toBeNull();
    expect(view.getByText('Practicing as Priya Sharma')).toBeTruthy();
    expect(speakTextMock).toHaveBeenCalledWith('मेरा नाम ... है।');
  });

  it('keeps offline Listen and Slow when connected coaching is off even for an approved name', async () => {
    mockSceneId = 'plan-essentials-02';
    mockAppState.aiConsent = false;
    mockAppState.learnerProfile = { scriptPreference: 'both', displayName: 'Priya Sharma', ashaNamePlayback: true };
    const view = await openLesson();
    expect(speakTextMock).toHaveBeenCalledWith('मेरा नाम ... है।');
    await fireEvent.press(view.getByTestId('scene-choice-0'));
    await fireEvent.press(view.getByLabelText('Hear the answer'));
    expect(speakTextMock).toHaveBeenLastCalledWith('मेरा नाम ... है।');
    await fireEvent.press(view.getByLabelText('Hear the answer slowly'));
    expect(speakTextMock).toHaveBeenLastCalledWith('मेरा नाम ... है।', undefined, 0.72);
  });

  it('uses an approved name for Asha playback before and after answering', async () => {
    const speech = jest.requireMock('../src/lib/speech') as { hasOfflineSpeech: jest.Mock };
    const phrase = 'मेरा नाम Priya Sharma है।';
    speech.hasOfflineSpeech.mockImplementation((text: string) => text === phrase);
    mockAppState.aiConsent = true;
    mockSceneId = 'plan-essentials-02';
    mockAppState.learnerProfile = { ...mockAppState.learnerProfile, ashaNamePlayback: true, displayName: 'Priya Sharma' };

    const view = await render(<SceneScreen />);
    await fireEvent.press(view.getByTestId('lesson-intro-play-0'));
    expect(speakTextMock).toHaveBeenCalledWith({ lessonName: 'Priya Sharma' });
    speakTextMock.mockClear();
    await fireEvent.press(view.getByTestId('lesson-intro-start'));
    expect(speakTextMock).toHaveBeenCalledWith({ lessonName: 'Priya Sharma' });
    await fireEvent.press(view.getByTestId('scene-listen-slow'));
    expect(speakTextMock).toHaveBeenLastCalledWith({ lessonName: 'Priya Sharma' }, undefined, 0.72);
    await fireEvent.press(view.getByTestId('scene-listen'));
    expect(speakTextMock).toHaveBeenLastCalledWith({ lessonName: 'Priya Sharma' });

    await fireEvent.press(view.getByTestId('scene-choice-0'));
    speakTextMock.mockClear();
    await fireEvent.press(view.getByTestId('scene-recap-listen'));
    expect(speakTextMock).toHaveBeenCalledWith({ lessonName: 'Priya Sharma' });

    const answerAudio = view.getByTestId('scene-tool-strip');
    const listen = within(answerAudio).getByRole('button', { name: 'Hear the answer' });
    const slow = within(answerAudio).getByRole('button', { name: 'Hear the answer slowly' });
    expect(listen.props.accessibilityState).toEqual({ disabled: false });
    expect(slow.props.accessibilityState).toEqual({ disabled: false });

    await fireEvent.press(slow);
    expect(speakTextMock).toHaveBeenLastCalledWith({ lessonName: 'Priya Sharma' }, undefined, 0.72);
    await fireEvent.press(listen);
    expect(speakTextMock).toHaveBeenLastCalledWith({ lessonName: 'Priya Sharma' });
    speech.hasOfflineSpeech.mockReturnValue(true);
  });

  it('speaks the saved name on resuming the Say it turn and replaying it slowly', async () => {
    mockSceneId = 'plan-essentials-02';
    mockAppState.learnerProfile = { ...mockAppState.learnerProfile, ashaNamePlayback: true, displayName: 'प्रिया' };
    mockAppState.sceneProgress = { [mockSceneId]: resumeAt(3) };
    const view = await openLesson();
    expect(speakTextMock).toHaveBeenCalledWith({ lessonName: 'प्रिया' });
    await fireEvent.press(view.getByTestId('scene-say-it-slow'));
    expect(speakTextMock).toHaveBeenLastCalledWith({ lessonName: 'प्रिया' }, undefined, 0.72);
    await fireEvent.press(view.getByTestId('scene-say-it-listen'));
    expect(speakTextMock).toHaveBeenLastCalledWith({ lessonName: 'प्रिया' });
  });

  it('omits accessible={false} and uses aria-hidden on decorative portraits on web', async () => {
    const originalOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    mockSceneId = 'plan-essentials-02';
    try {
      const nameView = await openLesson();
      const namePortrait = nameView.getByTestId('scene-name-asha-portrait', { includeHiddenElements: true });
      expect(namePortrait.props.accessible).toBeUndefined();
      expect(namePortrait.props['aria-hidden']).toBe(true);

      await fireEvent.changeText(nameView.getByTestId('scene-practice-name'), 'Priya');
      await fireEvent.press(nameView.getByTestId('scene-name-continue'));
      const ashaPortrait = nameView.getByTestId('scene-asha-portrait', { includeHiddenElements: true });
      expect(ashaPortrait.props.accessible).toBeUndefined();
      expect(ashaPortrait.props['aria-hidden']).toBe(true);
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
    }
  });

  it('closes only the mid-lesson Change-name step when tapping X, and updates weakPhrases when the name changes', async () => {
    mockSceneId = 'plan-essentials-02';
    mockAppState.learnerProfile = { ...mockAppState.learnerProfile, ashaNamePlayback: true, displayName: 'Asha' };
    const view = await openLesson();

    // Tapping X during mid-lesson Change returns to the turn instead of exiting the lesson.
    await fireEvent.press(view.getByTestId('scene-change-name'));
    expect(view.getByTestId('scene-name-step')).toBeTruthy();
    await fireEvent.press(view.getByRole('button', { name: 'Close name change' }));
    expect(view.queryByTestId('scene-name-step')).toBeNull();
    expect(mockRouterBack).not.toHaveBeenCalled();
    expect(mockRouterReplace).not.toHaveBeenCalled();

    // Miss beat 0 ("मेरा नाम Asha है।") with a wrong pick, then retry and change name.
    await fireEvent.press(view.getByTestId('scene-choice-1'));
    expect(mockCheckpointScene).toHaveBeenLastCalledWith(
      'plan-essentials-02',
      0,
      expect.objectContaining({ weakPhrases: ['मेरा नाम Asha है।'] }),
    );

    await fireEvent.press(view.getByTestId('scene-try-again'));
    await fireEvent.press(view.getByTestId('scene-change-name'));
    await fireEvent.changeText(view.getByTestId('scene-practice-name'), 'Chris');
    await fireEvent.press(view.getByTestId('scene-name-continue'));

    expect(mockCheckpointScene).toHaveBeenLastCalledWith(
      'plan-essentials-02',
      0,
      expect.objectContaining({ weakPhrases: ['मेरा नाम Chris है।'] }),
    );
  });

  it('speaks only the Hindi phrase when tapping Listen on a hearFirst turn with AI consent', async () => {
    mockSceneId = 'plan-essentials-01';
    mockAppState.aiConsent = true;
    const view = await openLesson();
    await waitFor(() => expect(speakTextMock).toHaveBeenCalledWith('नमस्ते।'));
    speakTextMock.mockClear();

    await fireEvent.press(view.getByLabelText('Hear Asha'));
    expect(speakTextMock).toHaveBeenCalledWith('नमस्ते।');
    expect(speakTextMock).not.toHaveBeenCalledWith(expect.stringContaining('Asha greets you'));
  });

  it('resets scroll position on next() across an initial run and after replay()', async () => {
    const scrollToSpy = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => {});
    try {
      const view = await openLesson();
      await fireEvent.press(view.getByTestId('scene-choice-0'));

      scrollToSpy.mockClear();
      await fireEvent.press(view.getByTestId('scene-continue'));
      expect(scrollToSpy).toHaveBeenCalledWith({ animated: false, y: 0 });

      await fireEvent.press(view.getByTestId('scene-choice-0'));
      await fireEvent.press(view.getByTestId('scene-continue'));
      await fireEvent.press(view.getByRole('button', { name: 'Practice again' }));

      await fireEvent.press(view.getByTestId('scene-choice-0'));
      scrollToSpy.mockClear();
      await fireEvent.press(view.getByTestId('scene-continue'));
      expect(scrollToSpy).toHaveBeenCalledWith({ animated: false, y: 0 });
    } finally {
      scrollToSpy.mockRestore();
    }
  });

  it('pins StatusBarScrim outside scene ScrollViews and wraps the Asha speaker row', async () => {
    mockSafeAreaInsets = { bottom: 0, left: 0, right: 0, top: 44 };
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    await act(async () => Dimensions.set({ screen: { ...screen, fontScale: 1 }, window: { ...window, width: 393, height: 852, fontScale: 1 } }));
    try {
      const view = await openLesson();

      expect(view.getByTestId('status-bar-scrim')).toBeTruthy();
      expect(within(view.getByTestId('scene-scroll')).queryByTestId('status-bar-scrim')).toBeNull();
      expect(StyleSheet.flatten(view.getByTestId('scene-speaker-buttons').props.style)).toMatchObject({
        flexDirection: 'row',
        flexWrap: 'wrap',
      });
      // The answer dock is a sibling of the scrolling lesson, like the scrim.
      expect(within(view.getByTestId('scene-scroll')).queryByTestId('scene-answer-dock')).toBeNull();
      expect(view.getByTestId('scene-answer-dock')).toBeTruthy();
    } finally {
      await act(async () => Dimensions.set({ screen, window }));
    }
  });
});
