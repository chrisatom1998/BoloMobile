import { fireEvent, render } from '@testing-library/react-native';

import { SayItTurn } from '../src/components/lesson/say-it-turn';
import { buildLessonGap, splitAtWord } from '../src/lib/lesson-gap';
import { beatPart, lessonMinutes, lessonParts } from '../src/lib/lesson-parts';
import { scoreTranscript, type TranscriptScore } from '../src/lib/pronunciation-score';
import type { Beat } from '../src/data/scenes';

type HookState = {
  attempt: ({ mode: 'auto' } & TranscriptScore) | { mode: 'self' } | null;
  microphoneBlock: 'blocked' | 'denied' | null;
  partial: string;
  phase: 'idle' | 'requesting' | 'recording' | 'processing' | 'result';
  recognizerReady: boolean;
};

const mockStart = jest.fn(async () => undefined);
const mockStop = jest.fn();
const mockReset = jest.fn();
let mockHookState: HookState;
const mockHookArgs = jest.fn();

jest.mock('lucide-react-native', () => ({
  Check: () => null, Eye: () => null, EyeOff: () => null, Keyboard: () => null, Mic: () => null, Square: () => null, Volume2: () => null,
}));

jest.mock('@/hooks/use-pronunciation-attempt', () => ({
  usePronunciationAttempt: (...args: unknown[]) => {
    mockHookArgs(...args);
    return {
      ...mockHookState, hasRecognizerModule: true, liveLevels: [0.2, 0.6], markWord: jest.fn(),
      reset: mockReset, start: mockStart, startSelfCheck: jest.fn(), stop: mockStop, switchToSelf: jest.fn(),
    };
  },
}));

const target = { hi: 'नमस्ते।', latin: 'Namaste.', en: 'Hello.' };
const like = { hi: 'मुझे यह पसंद है।', latin: 'Mujhe yah pasand hai.', en: 'I like this.' };
const noCash = { hi: 'मेरे पास नकद नहीं है।', latin: 'Mere paas nakad nahin hai.', en: 'I do not have cash.' };
const introduction = { hi: 'मेरा नाम Priya Sharma है।', latin: 'Mera naam Priya Sharma hai.', en: 'My name is Priya Sharma.' };

function setup(state: Partial<HookState> = {}, phrase = target) {
  mockHookState = { attempt: null, microphoneBlock: null, partial: '', phase: 'idle', recognizerReady: true, ...state };
  const onResolve = jest.fn();
  const onPlay = jest.fn();
  const onActivityChange = jest.fn();
  const element = () => (
    <SayItTurn audioDisabled={false} disabled={false} onActivityChange={onActivityChange} onPlay={onPlay} onResolve={onResolve} scriptPreference="both" slowRate={0.72} target={phrase} />
  );
  return { element, onActivityChange, onPlay, onResolve };
}

describe('SayItTurn', () => {
  beforeEach(() => jest.clearAllMocks());

  it('listens through the phone recognizer without saving a pronunciation score', async () => {
    const { element, onPlay, onResolve } = setup();
    const view = await render(element());

    // The lesson turn scores the attempt for itself only; the Pronunciation tab's history is left alone.
    expect(mockHookArgs).toHaveBeenCalledWith({ id: 'lesson:नमस्ते।', hi: 'नमस्ते।', ro: 'Namaste.' }, undefined, { saveProgress: false });
    expect(view.getByText('Tap the mic and say it.')).toBeTruthy();
    expect(view.queryByTestId('scene-say-it-self')).toBeNull();
    await fireEvent.press(view.getByLabelText('Hear the phrase'));
    await fireEvent.press(view.getByLabelText('Hear the phrase slowly'));
    expect(onPlay.mock.calls).toEqual([[1], [0.72]]);
    await fireEvent.press(view.getByLabelText('Hide the English'));
    expect(view.queryByTestId('scene-say-it-meaning')).toBeNull();
    await fireEvent.press(view.getByLabelText('Show the English'));
    expect(view.getByTestId('scene-say-it-meaning')).toBeTruthy();

    await fireEvent.press(view.getByLabelText('Start speaking'));
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(onResolve).not.toHaveBeenCalled();
  });

  it('removes the busy announcement and offers self-check after a permission refusal', async () => {
    const { element } = setup({ phase: 'requesting' });
    const view = await render(element());
    expect(view.getByTestId('scene-say-it-mic').props.accessibilityState.busy).toBe(true);
    mockHookState = { ...mockHookState, phase: 'idle', microphoneBlock: 'denied' };
    await view.rerender(element());
    expect(view.getByTestId('scene-say-it-mic').props.accessibilityState.busy).toBe(false);
    expect(view.getByTestId('scene-say-it-self')).toBeEnabled();
    expect(view.getByTestId('scene-say-it-skip')).toBeEnabled();
    expect(view.getByTestId('scene-say-it-type')).toBeEnabled();
  });

  it('shows what it hears while recording and holds other controls back', async () => {
    const { element, onActivityChange } = setup({ phase: 'recording', partial: 'nama' });
    const view = await render(element());

    expect(view.getByText('“nama”')).toBeTruthy();
    expect(onActivityChange).toHaveBeenLastCalledWith(true);
    expect(view.getByTestId('scene-say-it-skip').props.accessibilityState.disabled).toBe(true);
    expect(view.getByTestId('scene-say-it-listen').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(view.getByLabelText('Stop and check'));
    expect(mockStop).toHaveBeenCalledTimes(1);

    mockHookState = { ...mockHookState, phase: 'recording', partial: '' };
    await view.rerender(element());
    expect(view.getByText('Listening… say it now.')).toBeTruthy();
    mockHookState = { ...mockHookState, phase: 'processing' };
    await view.rerender(element());
    expect(view.getByText('Checking…')).toBeTruthy();
    await fireEvent.press(view.getByLabelText('Working'));
    expect(mockStart).not.toHaveBeenCalled();
    mockHookState = { ...mockHookState, phase: 'requesting' };
    await view.rerender(element());
    expect(view.getByText('Getting the microphone ready…')).toBeTruthy();
    await view.unmount();
    expect(onActivityChange).toHaveBeenLastCalledWith(false);
  });

  it.each([
    { phrase: like, transcript: 'मुझे यह', score: 50, result: 'incorrect' },
    { phrase: noCash, transcript: 'मेरे पास नकद है', score: 80, result: 'incorrect' },
    { phrase: like, transcript: 'मुझे यह नहीं पसंद है', score: 100, result: 'incorrect' },
    { phrase: target, transcript: 'nama', score: 50, result: 'incorrect' },
    { phrase: noCash, transcript: 'Mere pa nakad nahin hay', score: 80, result: 'correct' },
    { phrase: noCash, transcript: 'मेरे पास नकद नहीं है', score: 100, result: 'correct' },
    { phrase: introduction, transcript: 'मेरा नाम प्रिया शर्मा है', score: 100, result: 'correct' },
    { phrase: introduction, transcript: 'मेरा नाम पिया शर्मा है', score: 80, result: 'incorrect' },
    { phrase: introduction, transcript: 'मेरा नाम शर्मा है', score: 80, result: 'incorrect' },
  ])('marks “$transcript” $result once at $score%', async ({ phrase, transcript, score, result }) => {
    const scored = scoreTranscript({ hi: phrase.hi, ro: phrase.latin }, transcript)!;
    expect(scored.score).toBe(score);
    const { element, onResolve } = setup({ attempt: { mode: 'auto', ...scored }, phase: 'result' }, phrase);
    const view = await render(element());
    await view.rerender(element());

    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onResolve).toHaveBeenCalledWith(result, { via: 'voice', heard: transcript });
  });

  it('offers "I said it" when nothing was heard or access is refused', async () => {
    const { element, onResolve } = setup({ attempt: { mode: 'self' }, phase: 'result' });
    const view = await render(element());
    expect(view.getByText(/I couldn’t hear that/u)).toBeTruthy();

    mockHookState = { ...mockHookState, attempt: null, microphoneBlock: 'denied' };
    await view.rerender(element());
    expect(view.getByText(/Tap the mic to be asked again/u)).toBeTruthy();
    mockHookState = { ...mockHookState, microphoneBlock: 'blocked' };
    await view.rerender(element());
    expect(view.getByText(/Turn them on in Settings/u)).toBeTruthy();
    expect(view.getByTestId('scene-say-it-settings')).toBeTruthy();

    await fireEvent.press(view.getByTestId('scene-say-it-self'));
    expect(onResolve).toHaveBeenCalledWith('correct', { via: 'self' });
    // A settled turn ignores further taps.
    await fireEvent.press(view.getByTestId('scene-say-it-skip'));
    expect(onResolve).toHaveBeenCalledTimes(1);
  });

  it('checks a typed answer in either script and lets the learner skip', async () => {
    const typed = setup();
    const typedView = await render(typed.element());
    await fireEvent.press(typedView.getByLabelText('Type it instead'));
    expect(typedView.getByTestId('scene-say-it-check').props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(typedView.getByTestId('scene-say-it-input'), ' namaste ');
    await fireEvent.press(typedView.getByTestId('scene-say-it-check'));
    expect(typed.onResolve).toHaveBeenCalledWith('correct', { via: 'typed', heard: 'namaste' });
    await typedView.unmount();

    // An extra word can flip the meaning, so the right words plus "nahin" is still a miss.
    const extra = setup();
    const extraView = await render(extra.element());
    await fireEvent.press(extraView.getByLabelText('Type it instead'));
    await fireEvent.changeText(extraView.getByTestId('scene-say-it-input'), 'namaste nahin');
    await fireEvent.press(extraView.getByTestId('scene-say-it-check'));
    expect(extra.onResolve).toHaveBeenCalledWith('incorrect', { via: 'typed', heard: 'namaste nahin' });
    await extraView.unmount();

    // Leaving a word out is a miss too, even when the rest is spelled right.
    setup();
    const onShort = jest.fn();
    const shortView = await render(
      <SayItTurn audioDisabled={false} disabled={false} onPlay={jest.fn()} onResolve={onShort} scriptPreference="both" slowRate={0.72} target={{ hi: 'मेरे पास नकद नहीं है।', latin: 'Mere paas nakad nahin hai.', en: 'I do not have cash.' }} />,
    );
    await fireEvent.press(shortView.getByLabelText('Type it instead'));
    await fireEvent.changeText(shortView.getByTestId('scene-say-it-input'), 'Mere paas nakad hai');
    await fireEvent.press(shortView.getByTestId('scene-say-it-check'));
    expect(onShort).toHaveBeenCalledWith('incorrect', { via: 'typed', heard: 'Mere paas nakad hai' });
    await shortView.unmount();

    const skipped = setup();
    const skippedView = await render(skipped.element());
    await fireEvent.press(skippedView.getByLabelText('Type it instead'));
    await fireEvent.press(skippedView.getByLabelText('Close the keyboard'));
    expect(skippedView.queryByTestId('scene-say-it-input')).toBeNull();
    await fireEvent.press(skippedView.getByLabelText('Skip speaking'));
    expect(mockReset).toHaveBeenCalled();
    expect(skipped.onResolve).toHaveBeenCalledWith('skipped', { via: 'skip' });
  });

  it.each([
    ['मेरा नाम प्रिया शर्मा है', 'correct'],
    ['Mera naam Priya Sharma hai', 'correct'],
    ['मेरा नाम आशा शर्मा है', 'incorrect'],
    ['Mera naam Piya Sharma hai', 'incorrect'],
    ['मेरा नाम है', 'incorrect'],
  ])('checks the name in a typed introduction: %s', async (answer, result) => {
    const { element, onResolve } = setup({}, introduction);
    const view = await render(element());
    await fireEvent.press(view.getByLabelText('Type it instead'));
    await fireEvent.changeText(view.getByTestId('scene-say-it-input'), answer);
    await fireEvent.press(view.getByTestId('scene-say-it-check'));
    expect(onResolve).toHaveBeenCalledWith(result, { via: 'typed', heard: answer });
  });

  it('does nothing once the lesson has locked the turn', async () => {
    const { onResolve } = setup({ recognizerReady: false });
    const view = await render(
      <SayItTurn audioDisabled disabled onPlay={jest.fn()} onResolve={onResolve} scriptPreference="latin" slowRate={0.72} target={target} />,
    );
    await fireEvent.press(view.getByTestId('scene-say-it-mic'));
    expect(onResolve).not.toHaveBeenCalled();
    expect(view.getByTestId('scene-say-it-listen').props.accessibilityState.disabled).toBe(true);
  });
});

describe('lesson gap and parts helpers', () => {
  const choice = (hi: string, latin: string, en: string, correct = false) => ({ hi, latin, en, correct, reply: '' });

  it('lifts the longest word out of the reply and offers one stand-in per wrong answer', () => {
    const gap = buildLessonGap([
      choice('मुझे पानी चाहिए।', 'Mujhe paani chahiye.', 'I need water.', true),
      choice('आप कैसे हैं?', 'Aap kaise hain?', 'How are you?'),
      choice('नमस्ते।', 'Namaste.', 'Hello.'),
    ])!;
    expect(gap.word.hi).toBe('चाहिए');
    expect(gap.options.map((option) => option.latin)).toEqual(['chahiye', 'kaise', 'namaste']);
    expect(splitAtWord('मुझे पानी चाहिए।', gap.word.hi)).toEqual({ before: 'मुझे पानी ', after: '।' });
    expect(splitAtWord('Mujhe paani chahiye.', 'missing')).toBeNull();
  });

  it('has no gap without exactly one right answer', () => {
    expect(buildLessonGap([choice('नमस्ते।', 'Namaste.', 'Hello.'), choice('धन्यवाद।', 'Dhanyavaad.', 'Thanks.')])).toBeNull();
  });

  it('groups turns into the three parts and estimates the time', () => {
    const beat = (part?: Beat['part']) => ({ part } as Beat);
    // A hand-written scene turn has no part: it is a reply to Asha's line.
    expect(beatPart(beat())).toBe('chat');
    expect(beatPart(beat('say'))).toBe('say');
    const beats = [beat('hear'), beat('hear'), beat('say'), beat('chat')];
    expect(lessonParts(beats).map((part) => [part.part, part.turns])).toEqual([['hear', 2], ['say', 1], ['chat', 1]]);
    expect(lessonMinutes(beats)).toBeGreaterThanOrEqual(1);
  });
});
