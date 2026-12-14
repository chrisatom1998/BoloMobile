import type { Beat, LessonPart, Scene } from '@/data/scenes';
import type { SceneProgress } from '@/state/app-state-types';

/** Today and the lesson must agree on whether a saved turn is still playable. */
export function lessonCheckpoint(scene: Scene | undefined, progress: SceneProgress | undefined) {
  if (!scene || !progress?.attempt) return undefined;
  const { attempt, lastBeatIndex: index } = progress;
  if (!Number.isInteger(index) || index < 0 || index >= scene.beats.length) return undefined;
  // Skipping a speaking turn advances the lesson without adding a graded answer.
  const skipped = attempt.skippedBeats ?? [];
  const visited = attempt.total + skipped.length;
  if (!Number.isInteger(attempt.total) || attempt.total < 0 || visited < index || visited > index + 1) return undefined;
  if (skipped.some((turn) => turn >= visited || scene.beats[turn]?.mode !== 'sayAloud')) return undefined;
  // Planned lessons saved before the rebuild have no turn count and their positions no longer match.
  if (attempt.turns === undefined ? scene.id.startsWith('plan-') : attempt.turns !== scene.beats.length) return undefined;
  return { attempt, index, started: visited > 0 };
}

export type LessonPartSummary = { part: LessonPart; label: string; turns: number; minutes: number };

const PART_ORDER: readonly LessonPart[] = ['hear', 'say', 'chat'];

export const lessonPartLabels: Record<LessonPart, string> = {
  hear: 'Hear it',
  say: 'Say it out loud',
  chat: 'Reply to Asha',
};

/** Rough seconds a turn takes, used only for the "about N min" lines before a lesson starts. */
const SECONDS_PER_TURN: Record<LessonPart, number> = { hear: 25, say: 40, chat: 40 };

/** A turn with no part is a hand-authored reply to Asha's line. */
export function beatPart(beat: Pick<Beat, 'part'>): LessonPart {
  return beat.part ?? 'chat';
}

/** The parts a lesson has, in the order they run, with how many turns and about how long each takes. */
export function lessonParts(beats: readonly Pick<Beat, 'part'>[]): LessonPartSummary[] {
  return PART_ORDER.flatMap((part) => {
    const turns = beats.filter((beat) => beatPart(beat) === part).length;
    if (!turns) return [];
    return [{ part, label: lessonPartLabels[part], turns, minutes: Math.max(1, Math.round((turns * SECONDS_PER_TURN[part]) / 60)) }];
  });
}

export function lessonMinutes(beats: readonly Pick<Beat, 'part'>[]) {
  return lessonParts(beats).reduce((sum, summary) => sum + summary.minutes, 0);
}
