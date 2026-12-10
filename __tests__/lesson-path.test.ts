import { currentLessonPlan, orderedLessonPlans, selectNextLesson } from '../src/lib/lesson-path';

const progressDone = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, {
  bestAccuracy: 100, bestScore: 0, completions: 1, lastBeatIndex: 0,
  lastPracticedAt: '2026-10-30T12:00:00.000Z', totalAnswers: 1, totalCorrect: 1, weakPhrases: [],
}]));

describe('lesson path from onboarding answers', () => {
  it('starts someone new to Hindi with the basics, then their goal', () => {
    const ids = orderedLessonPlans({ level: 'new', primaryGoal: 'travel' }).map((plan) => plan.id);
    expect(ids.slice(0, 2)).toEqual(['essentials', 'getting-around']);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('starts a beginner on the plan for their goal', () => {
    expect(orderedLessonPlans({ level: 'beginner', primaryGoal: 'work' })[0]!.id).toBe('work');
    expect(selectNextLesson({}, { level: 'intermediate', primaryGoal: 'family' })).toMatchObject({ mode: 'next', plan: { id: 'social-life' } });
  });

  it('moves on to the goal plan once the basics are done', () => {
    const essentials = orderedLessonPlans(null)[0]!;
    expect(essentials.id).toBe('essentials');
    const next = selectNextLesson(progressDone(essentials.lessonIds), { level: 'new', primaryGoal: 'family' });
    expect(next.plan.id).toBe('social-life');
    expect(next.lessonId).toBe(next.plan.lessonIds[0]);
  });

  it('puts a picked plan first until it is finished', () => {
    const profile = { level: 'new', primaryGoal: 'conversation', focusPlanId: 'food' } as const;
    const food = orderedLessonPlans(profile).find((plan) => plan.id === 'food')!;
    expect(selectNextLesson({}, profile)).toMatchObject({ mode: 'next', lessonId: food.lessonIds[0], plan: { id: 'food' } });
    expect(currentLessonPlan({}, profile).id).toBe('food');

    // A lesson left half done in another plan does not pull Today away from the picked plan.
    const halfDoneElsewhere = { 'plan-essentials-01': { ...progressDone(['x']).x!, completions: 0, lastBeatIndex: 2 } };
    expect(selectNextLesson(halfDoneElsewhere, profile)).toMatchObject({ mode: 'next', plan: { id: 'food' } });
    expect(selectNextLesson(halfDoneElsewhere, { ...profile, focusPlanId: undefined })).toMatchObject({ mode: 'continue', plan: { id: 'essentials' } });

    // A lesson left half done inside the picked plan is still the one to continue.
    const halfDoneInside = { [food.lessonIds[3]!]: { ...progressDone(['x']).x!, completions: 0, lastBeatIndex: 2 } };
    expect(selectNextLesson(halfDoneInside, profile)).toMatchObject({ mode: 'continue', lessonId: food.lessonIds[3], plan: { id: 'food' } });

    // Finished, or not a real plan: the usual path takes over again.
    expect(selectNextLesson(progressDone(food.lessonIds), profile).plan.id).toBe('essentials');
    expect(selectNextLesson({}, { ...profile, focusPlanId: 'no-such-plan' }).plan.id).toBe('essentials');
  });
});
