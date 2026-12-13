jest.mock('../src/data/added-lesson-art', () => ({ addedLessonArt: { 'plan-food-11': 4242 } }));

import { lessonArt } from '../src/lib/lesson-art';

describe('pictures for added lessons in the app', () => {
  it('shows an added lesson its own picture, and in the chat turn that revisits it', () => {
    expect(lessonArt('plan-food-11')).toBe(4242);
    expect(lessonArt('plan-food-12', { situationId: 'plan-food-11' } as Parameters<typeof lessonArt>[1])).toBe(4242);
  });

  it('keeps the built-in picture and the Asha fallback', () => {
    expect(lessonArt('plan-food-01')).toBeDefined();
    expect(lessonArt('plan-food-01')).not.toBe(4242);
    expect(lessonArt('plan-food-12')).toBeUndefined();
  });
});
