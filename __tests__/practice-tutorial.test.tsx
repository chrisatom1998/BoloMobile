import { fireEvent, render } from '@testing-library/react-native';

import { PracticeTutorial } from '../src/components/practice-tutorial';

it('steps through the guide, closes early, restarts and finishes', async () => {
  const view = await render(<PracticeTutorial />);
  const press = (name: string) => fireEvent.press(view.getByRole('button', { name }));
  const open = 'How to practice with Asha';
  await press(open);
  await press('Next tip');
  expect(view.getByText('Try it out loud')).toBeTruthy();
  await press('Previous tip');
  expect(view.getByText('Hear the phrase')).toBeTruthy();
  await press('Next tip');
  await press('Close tutorial');
  await press(open);
  expect(view.getByText('Hear the phrase')).toBeTruthy();
  await press('Next tip');
  await press('Next tip');
  expect(view.getByText('Reply to Asha')).toBeTruthy();
  await press('Next tip');
  await press('Finish tutorial');
  expect(view.getByRole('button', { name: open }).props.accessibilityState.expanded).toBe(false);
});
