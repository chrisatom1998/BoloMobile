import { lessonPose } from '../src/lib/lesson-pose';

describe('contextual Asha poses', () => {
  it('matches greeting, introduction and farewell lessons', () => {
    expect(lessonPose('plan-essentials-01')).toBe('greetings');
    expect(lessonPose('plan-essentials-02')).toBe('introductions');
    expect(lessonPose('plan-essentials-09')).toBe('goodbyes');
    expect(lessonPose('plan-essentials-10')).toBe('goodbyes');
  });
  it('matches food, transit, directions, market and family topics independently of position', () => {
    expect(lessonPose('plan-food-01')).toBe('food');
    expect(lessonPose('plan-food-08')).toBe('food');
    expect(lessonPose('plan-getting-around-01')).toBe('travel');
    expect(lessonPose('plan-directions-02')).toBe('directions');
    expect(lessonPose('plan-shopping-06')).toBe('market');
    expect(lessonPose('plan-social-life-08')).toBe('family');
  });
  it('uses a neutral conversation portrait for unknown lessons', () => {
    expect(lessonPose('custom-lesson')).toBe('everyday');
    expect(lessonPose('plan-food-99')).toBe('everyday');
  });
});
