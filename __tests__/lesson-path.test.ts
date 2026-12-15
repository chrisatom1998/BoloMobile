import { getScene } from '../src/data/scenes';
import { currentLessonPlan, orderedLessonPlans, selectNextLesson } from '../src/lib/lesson-path';
import { defaultSceneProgress } from '../src/lib/storage';
import type { SceneProgress } from '../src/state/app-state-types';

const progressDone = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, {
  bestAccuracy: 100, bestScore: 0, completions: 1, lastBeatIndex: 0,
  lastPracticedAt: '2026-10-30T12:00:00.000Z', totalAnswers: 1, totalCorrect: 1, weakPhrases: [],
}]));

function attempted(id: string, index: number, total = index): SceneProgress {
  return {
    ...defaultSceneProgress(), lastBeatIndex: index, lastPracticedAt: '2026-10-30T12:00:00.000Z',
    attempt: {
      id: 'attempt', total, correct: total, score: total * 50, seconds: 20,
      weakPhrases: [], answeredBeatIndex: total ? total - 1 : null, turns: getScene(id)!.beats.length,
    },
  };
}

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
    const halfDoneElsewhere = { 'plan-essentials-01': attempted('plan-essentials-01', 2) };
    expect(selectNextLesson(halfDoneElsewhere, profile)).toMatchObject({ mode: 'next', plan: { id: 'food' } });
    expect(selectNextLesson(halfDoneElsewhere, { ...profile, focusPlanId: undefined })).toMatchObject({ mode: 'continue', plan: { id: 'essentials' } });

    // A lesson left half done inside the picked plan is still the one to continue.
    const halfDoneInside = { [food.lessonIds[3]!]: attempted(food.lessonIds[3]!, 2) };
    expect(selectNextLesson(halfDoneInside, profile)).toMatchObject({ mode: 'continue', lessonId: food.lessonIds[3], plan: { id: 'food' } });

    // Finished, or not a real plan: the usual path takes over again.
    expect(selectNextLesson(progressDone(food.lessonIds), profile).plan.id).toBe('essentials');
    expect(selectNextLesson({}, { ...profile, focusPlanId: 'no-such-plan' }).plan.id).toBe('essentials');
  });

  it('resumes an answered first turn before Continue, but ignores a lesson only opened', () => {
    const id = 'plan-connection-02';
    expect(selectNextLesson({ [id]: attempted(id, 0, 1) }, null)).toMatchObject({ mode: 'continue', lessonId: id });
    expect(selectNextLesson({ [id]: attempted(id, 0) }, null)).toMatchObject({ mode: 'next', lessonId: 'plan-essentials-01' });
  });

  it('ignores position-only and obsolete attempts when choosing where to resume', () => {
    const id = 'plan-connection-02';
    const saved = attempted(id, 2);
    for (const attempt of [undefined, { ...saved.attempt!, turns: 10 }, { ...saved.attempt!, total: 0 }]) {
      const progress = { [id]: { ...saved, attempt } };
      expect(currentLessonPlan(progress, null).id).toBe('essentials');
      expect(selectNextLesson(progress, null)).toMatchObject({ mode: 'next', lessonId: 'plan-essentials-01' });
    }
  });
});
