import { lessonPlans } from '@/data/lesson-plans';
import { scenes, type Scene, type SceneCategory } from '@/data/scenes';
import { dueLessonTargets, lessonReviewKey, lessonTargets } from '@/lib/lesson-review';
import { dateKey, previousDate } from '@/lib/storage';
import type { LearnerProfile, PhraseReview, PracticeDay, SavedPhrase, SceneProgress } from '@/state/app-state-types';

const goalCategories: Record<LearnerProfile['primaryGoal'], SceneCategory[]> = {
  conversation: ['Everyday', 'Social', 'Food'],
  travel: ['Travel', 'Food', 'Health'],
  family: ['Social', 'Everyday', 'Health'],
  work: ['Work', 'Everyday', 'Social'],
};

export function recommendedScenes(profile: LearnerProfile, progress: Record<string, SceneProgress>, limit = 3): Scene[] {
  const preferred = goalCategories[profile.primaryGoal];
  const levelRank = profile.level === 'intermediate'
    ? ['Intermediate', 'Beginner', 'Starter']
    : ['Starter', 'Beginner', 'Intermediate'];
  return [...scenes].sort((a, b) => {
    const aProgress = progress[a.id];
    const bProgress = progress[b.id];
    const aResume = Number((aProgress?.lastBeatIndex ?? 0) > 0);
    const bResume = Number((bProgress?.lastBeatIndex ?? 0) > 0);
    if (aResume !== bResume) return bResume - aResume;
    const aComplete = Number((aProgress?.completions ?? 0) > 0);
    const bComplete = Number((bProgress?.completions ?? 0) > 0);
    if (aComplete !== bComplete) return aComplete - bComplete;
    const aGoal = preferred.indexOf(a.category);
    const bGoal = preferred.indexOf(b.category);
    if (aGoal !== bGoal) return (aGoal < 0 ? 99 : aGoal) - (bGoal < 0 ? 99 : bGoal);
    return levelRank.indexOf(a.level) - levelRank.indexOf(b.level);
  }).slice(0, limit);
}

export function reviewCardMode(mastery: number, index: number, canListen: boolean): 'speak-first' | 'listen-first' {
  return mastery >= 3 && canListen && index % 2 === 1 ? 'listen-first' : 'speak-first';
}

export function duePhraseList(phrases: SavedPhrase[], reviews: Record<string, PhraseReview>, today = dateKey()) {
  return phrases.filter((phrase) => (reviews[phrase.hi]?.dueAt ?? today) <= today);
}

export function dueSavedPhrases(phrases: SavedPhrase[], reviews: Record<string, PhraseReview>, limit = 5, today = dateKey()) {
  return duePhraseList(phrases, reviews, today)
    .sort((a, b) => (reviews[a.hi]?.mastery ?? 0) - (reviews[b.hi]?.mastery ?? 0))
    .slice(0, limit);
}

/** One ordered queue for Today, Phrases, the widget and the review session. */
export function dueReviewPhrases(phrases: SavedPhrase[], reviews: Record<string, PhraseReview>, progress: Record<string, SceneProgress> = {}, today = dateKey()) {
  const targets = lessonTargets(progress);
  const missed = dueLessonTargets(progress, reviews, today, targets, phrases).map(({ phrase }) => phrase);
  return [...missed, ...dueSavedPhrases(phrases, reviews, Infinity, today).filter((phrase) => !targets.has(lessonReviewKey(phrase.hi, targets)))];
}

export function weeklyPractice(history: PracticeDay[], today = dateKey()) {
  const byDate = new Map(history.map((day) => [day.date, day]));
  const result: PracticeDay[] = [];
  let cursor = today;
  for (let index = 0; index < 7; index += 1) {
    result.unshift(byDate.get(cursor) ?? { date: cursor, seconds: 0, correct: 0, answers: 0, reviews: 0 });
    cursor = previousDate(cursor);
  }
  return result;
}

export function learningAccuracy(progress: Record<string, SceneProgress>) {
  const totals = Object.values(progress).reduce((sum, item) => ({
    correct: sum.correct + item.totalCorrect,
    answers: sum.answers + item.totalAnswers,
  }), { correct: 0, answers: 0 });
  return totals.answers > 0 ? Math.round(totals.correct / totals.answers * 100) : 0;
}

export const milestones = [
  { id: 'order-food', title: 'Order food', sceneIds: ['chai', 'restaurant'] },
  { id: 'navigate-station', title: 'Navigate a station', sceneIds: ['rickshaw', 'train'] },
  { id: 'meet-people', title: 'Meet someone new', sceneIds: ['friend'] },
  { id: 'handle-a-problem', title: 'Handle a problem', sceneIds: ['lost'] },
] as const;

export function milestoneProgress(progress: Record<string, SceneProgress>) {
  return milestones.map((milestone) => {
    const completed = milestone.sceneIds.filter((id) => (progress[id]?.completions ?? 0) > 0).length;
    return { ...milestone, completed, achieved: completed === milestone.sceneIds.length };
  });
}

const planLessonIds = new Set(lessonPlans.flatMap((plan) => plan.lessonIds));

/**
 * Lessons the learner has finished, counted the same way the plan rows count
 * them (only lessons that sit in a lesson plan), so every screen agrees.
 */
export function completedLessonCount(progress: Record<string, SceneProgress>) {
  return Object.entries(progress).filter(([id, item]) => planLessonIds.has(id) && item.completions > 0).length;
}
