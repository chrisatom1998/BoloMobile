import { fireEvent, render } from '@testing-library/react-native';
import { createElement } from 'react';
import { Pressable, Text } from 'react-native';

import { SceneSpeakSheet } from '../src/components/scene-speak-sheet';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

const mockPronunciationRecorder = jest.fn(({ onActivityChange }: { onActivityChange?: (active: boolean) => void }) => (
  createElement(
    Pressable,
    { accessibilityLabel: 'Toggle recording activity', onPress: () => onActivityChange?.(true), testID: 'pronunciation-recorder' },
    createElement(Text, null, 'Record pronunciation'),
  )
));

jest.mock('@/components/pronunciation-recorder', () => ({
  PronunciationRecorder: (props: { onActivityChange?: (active: boolean) => void }) => mockPronunciationRecorder(props),
}));

const sampleTarget = {
  en: 'One tea, please.',
  hi: 'एक चाय दीजिए।',
  latin: 'Ek chai dijiye.',
};

describe('SceneSpeakSheet', () => {
  beforeEach(() => jest.clearAllMocks());

  it('renders the target phrase, mounts PronunciationRecorder, and closes via Done', async () => {
    const onClose = jest.fn();
    const onActivityChange = jest.fn();

    const view = await render(
      <SceneSpeakSheet
        lessonTitle="Chai at the corner stall"
        onActivityChange={onActivityChange}
        onClose={onClose}
        scriptPreference="both"
        target={sampleTarget}
        visible
      />,
    );

    expect(view.getByText('Practice speaking')).toBeTruthy();
    expect(view.getByText(sampleTarget.hi)).toBeTruthy();
    expect(view.getByText(sampleTarget.latin)).toBeTruthy();
    expect(view.getByText(sampleTarget.en)).toBeTruthy();
    expect(view.getByTestId('pronunciation-recorder')).toBeTruthy();

    await fireEvent.press(view.getByLabelText('Toggle recording activity'));
    expect(onActivityChange).toHaveBeenCalledWith(true);

    await fireEvent.press(view.getByLabelText('Done, close speaking practice'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('hides Devanagari when scriptPreference is latin', async () => {
    const view = await render(
      <SceneSpeakSheet
        lessonTitle="Chai at the corner stall"
        onClose={jest.fn()}
        scriptPreference="latin"
        target={sampleTarget}
        visible
      />,
    );

    expect(view.queryByText(sampleTarget.hi)).toBeNull();
    expect(view.getByText(sampleTarget.latin)).toBeTruthy();
  });
});
