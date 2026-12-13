import added from './added-lessons.json';
import type { SceneCategory } from './scenes';

/**
 * Lessons added with `npm run lesson:add`. See docs/adding-lessons.md.
 *
 * A lesson is one phrase. The app builds its turns (hear it, say it, reply to Asha), the
 * "before you start" page and the finish screen from that one entry, the same way it does for the
 * built-in lessons, so nothing here describes screens.
 */
export type AddedLesson = {
  /** The id of the plan this lesson joins: a built-in plan or one from `plans` in the same file. */
  plan: string;
  title: string;
  /** The moment the phrase is for, in English. */
  cue: string;
  /** The same moment in Hindi. Asha says it aloud in the chat part. */
  cueHi: string;
  hi: string;
  latin: string;
  en: string;
  /** The "Good to know" line on the answer sheet. */
  note: string;
  /** Optional picture for the lesson: a file name in assets/images/lessons/added/. */
  image?: string;
};

export type AddedPlan = {
  id: string;
  category: SceneCategory;
  title: string;
  subtitle: string;
  level: string;
  place: string;
  words: [string, string, string];
};

type PhraseSeed = Omit<AddedLesson, 'plan' | 'note' | 'image'>;
type PlanSeed = AddedPlan & { color: string; lessons: PhraseSeed[] };

const file = added as { plans: AddedPlan[]; lessons: AddedLesson[] };

export const addedPlans: readonly AddedPlan[] = file.plans;
export const addedLessons: readonly AddedLesson[] = file.lessons;

/** Notes for added phrases, keyed by the phrase's Hindi like the built-in notes. */
export const addedLessonNotes: Record<string, string> = Object.fromEntries(
  addedLessons.map((lesson) => [lesson.hi, lesson.note]),
);

/** A new plan borrows one of Bolo's existing plan colors, in turn. */
const planColors = ['#a85a43', '#7b5fa7', '#285b47'] as const;

/** A turn shows the phrase beside two others from its plan, so a plan needs at least three lessons. */
export const MIN_LESSONS_IN_NEW_PLAN = 3;

/**
 * Puts added plans after the built-in ones and each added lesson at the end of its plan.
 * A lesson whose plan does not exist, or a new plan that is still too short to play, is left out;
 * `npm run lesson:check` reports both.
 */
export function mergeAddedLessons<Plan extends { id: string; lessons: PhraseSeed[] }>(
  plans: (Plan | PlanSeed)[],
  source: { plans: readonly AddedPlan[]; lessons: readonly AddedLesson[] } = file,
) {
  const lessonCount = (planId: string) => source.lessons.filter((lesson) => lesson.plan === planId).length;
  for (const [index, plan] of source.plans.entries()) {
    if (plans.some((existing) => existing.id === plan.id) || lessonCount(plan.id) < MIN_LESSONS_IN_NEW_PLAN) continue;
    plans.push({ ...plan, color: planColors[index % planColors.length]!, lessons: [] });
  }
  for (const { plan: planId, note: _note, image: _image, ...phrase } of source.lessons) {
    plans.find((plan) => plan.id === planId)?.lessons.push(phrase);
  }
  return plans;
}
