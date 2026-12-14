import { getScene, type Scene } from '@/data/scenes';
import { dateKey, defaultPhraseReview, sanitizePhraseReviews, type PersistedState } from '@/lib/storage';
import type { PhraseReview, SavedPhrase, SceneProgress } from '@/state/app-state-types';

type Progress = Record<string, SceneProgress>;
type Reviews = Record<string, PhraseReview>;
type ReviewState = Pick<PersistedState, 'sceneProgress' | 'phraseReviews' | 'phrases'>;
type LessonTarget = { scene: Scene; phrase: SavedPhrase };

const intervals = [0, 1, 3, 7, 14, 30];
export const introduction = 'मेरा नाम ... है।';

export function introductionName(hi: string) {
  const line = hi.trim().replace(/[।.!?…]+$/u, '').trimEnd();
  const name = (/^मेरा नाम (.+) है$/u.exec(line) ?? /^mera naam (.+) hai$/iu.exec(line))?.[1];
  return name && name !== '...' && name !== '…' ? name : undefined;
}

/** A personalized bookmark and its curriculum template share one review while relearning. */
export function lessonReviewKey(hi: string, targets: Map<string, LessonTarget>) {
  return targets.has(introduction) && introductionName(hi) ? introduction : hi;
}

export function reviewSchedule(previous: PhraseReview, remembered: boolean, today: string) {
  const mastery = remembered ? Math.min(5, previous.mastery + 1) : Math.max(0, previous.mastery - 1);
  const intervalDays = remembered ? intervals[mastery] ?? 0 : 0;
  const day = new Date(`${today}T12:00:00`);
  day.setDate(day.getDate() + intervalDays);
  return { mastery, intervalDays, dueAt: dateKey(day) };
}

/** Never turn arbitrary strings from a checkpoint or backup into prompts for Asha. */
export function lessonTargets(progress: Progress) {
  const targets = new Map<string, LessonTarget>();
  for (const [id, record] of Object.entries(progress)) {
    if (!record.weakPhrases?.length || !record.completions) continue;
    const scene = getScene(id);
    if (!scene) continue;
    for (const hi of record.weakPhrases) {
      if (targets.has(hi)) continue;
      for (const beat of scene.beats) {
        const answer = beat.choices.find((choice) => choice.correct && choice.hi === hi);
        if (!answer) continue;
        targets.set(hi, { scene, phrase: { hi, latin: answer.latin, en: answer.en } });
        break;
      }
    }
  }
  return targets;
}

/** Older versions stored the name used in a completed introduction lesson.
 * Migrate that miss and its schedule together, keeping explicit bookmarks intact. */
export function readLessonReviews(phrases: SavedPhrase[], progress: Progress, rawReviews: string | null) {
  const sceneProgress = { ...progress };
  const aliases = new Set<string>();
  for (const [id, record] of Object.entries(progress)) {
    if (!record.completions || !record.weakPhrases.some(introductionName)) continue;
    const scene = getScene(id);
    if (!scene?.beats.some((beat) => beat.choices.some((answer) => answer.correct && answer.hi === introduction))) continue;
    const normalized = record.weakPhrases.map((hi) => {
      if (!introductionName(hi)) return hi;
      aliases.add(hi);
      return introduction;
    });
    sceneProgress[id] = { ...record, weakPhrases: [...new Set(normalized)] };
  }
  const active = new Set([...phrases.map((phrase) => phrase.hi), ...lessonTargets(sceneProgress).keys()]);
  const phraseReviews = sanitizePhraseReviews(rawReviews, new Set([...active, ...aliases]));
  // An existing template schedule is authoritative. Otherwise keep the most
  // recently reviewed introduction if the learner used several names.
  if (!phraseReviews[introduction]) {
    const schedules = [...aliases].flatMap((hi) => phraseReviews[hi] ?? []);
    const latest = schedules.sort((a, b) => (b.lastReviewedAt ?? '').localeCompare(a.lastReviewedAt ?? ''))[0];
    if (latest) phraseReviews[introduction] = latest;
  }
  for (const hi of aliases) if (!active.has(hi)) delete phraseReviews[hi];
  return { sceneProgress, phraseReviews, active, migrated: aliases.size > 0 };
}

/** The learner's bookmarks stay separate. A repeated phrase has only one schedule. */
export function dueLessonTargets(progress: Progress, reviews: Reviews = {}, today = dateKey(), targets = lessonTargets(progress), bookmarks: SavedPhrase[] = []) {
  // Older releases pooled skips with misses and kept them indefinitely. Bring
  // those unscheduled cards back a few at a time, after genuine scheduled work.
  let legacy = 0;
  const saved = new Set(bookmarks.map(({ hi }) => lessonReviewKey(hi, targets)));
  return [...targets.values()]
    .filter(({ phrase }) => (reviews[phrase.hi]?.dueAt ?? today) <= today)
    .sort((a, b) => {
      const first = reviews[a.phrase.hi];
      const second = reviews[b.phrase.hi];
      return Number(!first) - Number(!second)
        || (first?.mastery ?? 0) - (second?.mastery ?? 0)
        || (first?.dueAt ?? today).localeCompare(second?.dueAt ?? today)
        || (progress[b.scene.id]?.lastPracticedAt ?? '').localeCompare(progress[a.scene.id]?.lastPracticedAt ?? '');
    })
    .filter(({ phrase }) => reviews[phrase.hi] || saved.has(phrase.hi) || ++legacy <= 3);
}

/** Clear a recovered phrase in every lesson that used it, retaining any bookmark. */
export function retireLessonTarget(state: ReviewState, hi: string) {
  const sceneProgress = { ...state.sceneProgress };
  for (const [id, record] of Object.entries(sceneProgress)) {
    if (record.weakPhrases.includes(hi)) {
      sceneProgress[id] = { ...record, weakPhrases: record.weakPhrases.filter((phrase) => phrase !== hi) };
    }
  }
  const phraseReviews = { ...state.phraseReviews };
  if (hi === introduction && phraseReviews[hi]) {
    const { mastery, dueAt, intervalDays } = phraseReviews[hi];
    for (const saved of state.phrases) {
      if (!introductionName(saved.hi)) continue;
      const previous = phraseReviews[saved.hi] ?? defaultPhraseReview();
      if (previous.dueAt < dueAt) phraseReviews[saved.hi] = { ...previous, mastery, dueAt, intervalDays };
    }
  }
  if (!state.phrases.some((phrase) => phrase.hi === hi)) delete phraseReviews[hi];
  return { ...state, sceneProgress, phraseReviews };
}

/** A successful fix or clean replay earns spacing, without a second score or extra minutes. */
export function practiceLessonTarget(state: ReviewState, hi: string) {
  const previous = state.phraseReviews[hi] ?? defaultPhraseReview();
  if (previous.dueAt > dateKey() || !lessonTargets(state.sceneProgress).has(hi)) return state;
  const schedule = reviewSchedule(previous, true, dateKey());
  const next = {
    ...state,
    phraseReviews: {
      ...state.phraseReviews,
      [hi]: { ...previous, ...schedule },
    },
  };
  return schedule.mastery >= 2 ? retireLessonTarget(next, hi) : next;
}

/** A new miss reopens the schedule. Only a full, graded pass proves a previous miss was learned. */
export function updateLessonTargets(state: ReviewState, sceneId: string, missed: string[], graded: number) {
  const scene = getScene(sceneId);
  if (!scene) return state;
  const targets = new Set(scene.beats.flatMap((beat) => beat.choices.filter((choice) => choice.correct).map((choice) => choice.hi)));
  let next = { ...state, phraseReviews: { ...state.phraseReviews } };
  for (const hi of targets) {
    if (missed.includes(hi)) {
      const previous = next.phraseReviews[hi] ?? defaultPhraseReview();
      next.phraseReviews[hi] = { ...previous, mastery: 0, intervalDays: 0, dueAt: dateKey() };
    } else if (graded === scene.beats.length) {
      next = practiceLessonTarget(next, hi);
    }
  }
  return next;
}
