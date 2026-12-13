import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

jest.mock('lucide-react-native', () => ({
  Check: () => null,
  Eye: () => null,
  RotateCcw: () => null,
  Volume2: () => null,
}));

jest.mock('@/lib/haptics', () => ({
  hapticSelect: jest.fn(),
  hapticSuccess: jest.fn(),
  hapticWarning: jest.fn(),
}));

import { RecallRevealPractice } from '../src/components/recall-reveal-practice';
import { hapticSuccess, hapticWarning } from '../src/lib/haptics';

const hapticSuccessMock = hapticSuccess as jest.MockedFunction<typeof hapticSuccess>;
const hapticWarningMock = hapticWarning as jest.MockedFunction<typeof hapticWarning>;

function renderPractice(onResolve = jest.fn(), disabled = false) {
  return render(
    <RecallRevealPractice
      disabled={disabled}
      onResolve={onResolve}
      targetEn="I am well."
      targetHi="मैं ठीक हूँ।"
      targetLatin="Main theek hoon."
    />,
  );
}

describe('RecallRevealPractice', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('keeps the Hindi hidden until the learner explicitly reveals it', async () => {
    const view = await renderPractice();

    expect(view.getByText('I am well.')).toBeTruthy();
    expect(view.queryByTestId('scene-recall-reveal-answer')).toBeNull();
    expect(view.queryByText('मैं ठीक हूँ।')).toBeNull();
    expect(view.queryByText('Main theek hoon.')).toBeNull();
    expect(view.queryByLabelText('Needs work')).toBeNull();
    // The screen's prompt is the only instruction; the practice adds none of its own.
    expect(view.queryByText(/Silently rebuild|out loud from memory|Answer hidden|Grade yourself honestly/)).toBeNull();

    await fireEvent.press(view.getByLabelText('Reveal the Hindi answer'));

    expect(view.getByTestId('scene-recall-reveal-answer')).toBeTruthy();
    expect(view.getByText('I am well.')).toBeTruthy();
    expect(view.getByText('मैं ठीक हूँ।')).toBeTruthy();
    expect(view.getByText('Main theek hoon.')).toBeTruthy();
    expect(view.getByLabelText('Needs work')).toBeTruthy();
    expect(view.getByLabelText('Got it')).toBeTruthy();
    expect(view.getByText('“Needs work” adds this phrase to review.')).toBeTruthy();
    expect(view.queryByLabelText('Reveal the Hindi answer')).toBeNull();
  });

  it('offers Listen and 0.75× on the revealed answer only when the screen supplies playback', async () => {
    const onPlay = jest.fn();
    const view = await render(
      <RecallRevealPractice onPlay={onPlay} onResolve={jest.fn()} targetEn="I am well." targetHi="मैं ठीक हूँ।" targetLatin="Main theek hoon." />,
    );
    expect(view.queryByLabelText('Hear the phrase')).toBeNull();

    await fireEvent.press(view.getByLabelText('Reveal the Hindi answer'));
    await fireEvent.press(view.getByLabelText('Hear the phrase'));
    expect(onPlay).toHaveBeenLastCalledWith(1);
    await fireEvent.press(view.getByLabelText('Hear the phrase slowly'));
    expect(onPlay).toHaveBeenLastCalledWith(0.75);

    const withoutAudio = await renderPractice();
    await fireEvent.press(withoutAudio.getByLabelText('Reveal the Hindi answer'));
    expect(withoutAudio.queryByLabelText('Hear the phrase')).toBeNull();
  });

  it('scores Got it exactly once and locks both grades', async () => {
    const onResolve = jest.fn();
    const view = await renderPractice(onResolve);

    await fireEvent.press(view.getByLabelText('Reveal the Hindi answer'));
    await fireEvent.press(view.getByLabelText('Got it'));
    await fireEvent.press(view.getByLabelText('Needs work'));

    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onResolve).toHaveBeenCalledWith('correct');
    expect(hapticSuccessMock).toHaveBeenCalledTimes(1);
    expect(hapticWarningMock).not.toHaveBeenCalled();
    expect(view.getByLabelText('Got it').props.accessibilityState).toEqual({ disabled: true });
    expect(view.getByLabelText('Needs work').props.accessibilityState).toEqual({ disabled: true });
  });

  it('reports Needs work as an incorrect result', async () => {
    const onResolve = jest.fn();
    const view = await renderPractice(onResolve);

    await fireEvent.press(view.getByLabelText('Reveal the Hindi answer'));
    await fireEvent.press(view.getByLabelText('Needs work'));

    expect(onResolve).toHaveBeenCalledWith('incorrect');
    expect(hapticWarningMock).toHaveBeenCalledTimes(1);
    expect(hapticSuccessMock).not.toHaveBeenCalled();
  });

  it('cannot reveal or score while the parent disables the practice', async () => {
    const onResolve = jest.fn();
    const view = await renderPractice(onResolve, true);
    const reveal = view.getByLabelText('Reveal the Hindi answer');

    expect(reveal.props.accessibilityState).toEqual({ disabled: true });
    await fireEvent.press(reveal);

    expect(view.queryByTestId('scene-recall-reveal-answer')).toBeNull();
    expect(view.queryByText('मैं ठीक हूँ।')).toBeNull();
    expect(onResolve).not.toHaveBeenCalled();
  });

  it('wraps and shrinks grade buttons so large text does not overflow horizontally', async () => {
    const view = await renderPractice();
    await fireEvent.press(view.getByLabelText('Reveal the Hindi answer'));

    expect(StyleSheet.flatten(view.getByTestId('scene-recall-reveal-grade-row').props.style)).toMatchObject({
      flexDirection: 'row',
      flexWrap: 'wrap',
    });
    for (const testId of ['scene-recall-reveal-needs-work', 'scene-recall-reveal-got-it']) {
      const style = StyleSheet.flatten(view.getByTestId(testId).props.style);
      expect(style.flexGrow).toBe(1);
      expect(style.flexShrink).toBe(1);
      expect(style.flex).toBeUndefined();
    }
  });
});

it.each(['latin', 'devanagari', 'both'] as const)('reveals only the selected %s script', async (preference) => {
  const view = await render(<RecallRevealPractice scriptPreference={preference} targetHi="मैं ठीक हूँ।" targetLatin="Main theek hoon." targetEn="I am well." onResolve={jest.fn()} />);
  await fireEvent.press(view.getByTestId('scene-recall-reveal-show'));
  expect(Boolean(view.queryByText('मैं ठीक हूँ।'))).toBe(preference !== 'latin');
  expect(Boolean(view.queryByText('Main theek hoon.'))).toBe(preference !== 'devanagari');
});
