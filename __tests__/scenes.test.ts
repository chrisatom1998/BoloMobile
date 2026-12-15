// Validate the fixed bundled catalog separately from the creator extension.
jest.mock('../src/data/creator-lessons', () => ({ creatorLessons: [] }));

import { sceneCategories, scenes } from '../src/data/scenes';
import { offlineHindiAudio } from '../src/data/offline-hindi-audio';
import { lessonPlans } from '../src/data/lesson-plans';
import { lessonNotes } from '../src/data/lesson-notes';
import { buildLessonGap, splitAtWord } from '../src/lib/lesson-gap';
import { lessonMinutes, lessonParts } from '../src/lib/lesson-parts';
import type { Beat } from '../src/data/scenes';

const plannedScenes = scenes.filter((scene) => scene.id.startsWith('plan-'));
const correctChoice = (beat: Beat) => beat.choices.find((choice) => choice.correct)!;
// 87 turns in the 30 hand-written scenes, plus 10 plans of one 3-turn lesson and nine 7-turn lessons.
const BEAT_COUNT = 87 + 10 * (3 + 9 * 7);

describe('Bolo scenario catalog', () => {
  it('contains the complete, categorized lesson catalog', () => {
    const categoryCounts = scenes.reduce<Record<string, number>>((counts, scene) => {
      counts[scene.category] = (counts[scene.category] ?? 0) + 1;
      return counts;
    }, {});

    expect(scenes).toHaveLength(130);
    expect(new Set(scenes.map((scene) => scene.id)).size).toBe(130);
    expect(sceneCategories).toEqual(['All', 'Food', 'Travel', 'Everyday', 'Health', 'Social', 'Work']);
    expect(categoryCounts).toEqual({
      Food: 15,
      Travel: 28,
      Social: 34,
      Everyday: 26,
      Health: 14,
      Work: 13,
    });
    expect(lessonPlans).toHaveLength(10);
    expect(lessonPlans.map((plan) => plan.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(lessonPlans.flatMap((plan) => plan.lessonIds)).toHaveLength(100);
    expect(scenes.filter((scene) => scene.id.startsWith('plan-'))).toHaveLength(100);
  });

  it('keeps every turn playable and unambiguous', () => {
    const beats = scenes.flatMap((scene) => scene.beats);

    expect(beats).toHaveLength(BEAT_COUNT);
    // Each plan opens with a three-turn lesson; every later lesson has seven turns.
    expect(plannedScenes.every((scene, index) => scene.beats.length === (index % 10 === 0 ? 3 : 7))).toBe(true);
    for (const beat of beats) {
      expect(beat.npc.trim()).not.toBe('');
      expect(beat.translation.trim()).not.toBe('');
      expect(beat.choices).toHaveLength(3);
      expect(beat.choices.filter((choice) => choice.correct)).toHaveLength(1);
      expect(new Set(beat.choices.map((choice) => choice.hi)).size).toBe(3);
    }
  });

  it('keeps every rotated blank playable in both scripts, including one-word replies', () => {
    const turns = plannedScenes.flatMap((scene) => scene.beats.filter((beat) => beat.mode === 'chatGap'));
    let varied = 0;
    for (const beat of turns) {
      const target = correctChoice(beat);
      const first = buildLessonGap(beat.choices)!;
      const second = buildLessonGap(beat.choices, 1)!;
      if (first.word.hi !== second.word.hi) varied += 1;
      for (let i = 0; i <= target.hi.split(/\s+/u).length; i++) {
        const gap = buildLessonGap(beat.choices, i)!;
        expect(splitAtWord(target.hi, gap.word.hi)).not.toBeNull();
        expect(splitAtWord(target.latin, gap.word.latin)).not.toBeNull();
        expect(gap.options[beat.choices.indexOf(target)]).toEqual(gap.word);
        expect(new Set(gap.options.map((tile) => tile.hi)).size).toBe(3);
        expect(new Set(gap.options.map((tile) => tile.latin.toLowerCase())).size).toBe(3);
        expect(gap.word.hi).not.toMatch(/…|\.\.\./u);
      }
    }
    expect(varied).toBeGreaterThan(turns.length * 0.8);
  });

  it('gives all 100 planned lessons the hear it, say it, reply to Asha shape', () => {
    expect(plannedScenes).toHaveLength(100);
    for (const [sceneIndex, scene] of plannedScenes.entries()) {
      const first = sceneIndex % 10 === 0;
      expect(scene.setting?.trim()).toBeTruthy();
      expect(scene.beats.map((beat) => beat.part)).toEqual(first ? ['hear', 'say', 'chat'] : ['hear', 'hear', 'hear', 'say', 'say', 'chat', 'chat']);
      expect(scene.beats.map((beat) => beat.mode ?? 'choice')).toEqual(first
        ? ['choice', 'sayAloud', 'chatGap']
        : ['choice', 'meaning', 'choice', 'sayAloud', 'sayAloud', 'chatGap', 'chatGap']);
      // No lesson falls back to the older turn types.
      expect(scene.beats.some((beat) => beat.mode === 'wordOrder' || beat.mode === 'recallReveal')).toBe(false);
      expect(new Set(scene.beats.map((beat) => beat.prompt)).size).toBe(scene.beats.length);
      expect(lessonParts(scene.beats).map((part) => part.part)).toEqual(['hear', 'say', 'chat']);
      expect(lessonMinutes(scene.beats)).toBeGreaterThanOrEqual(3);

      // The lesson opens by ear, on its titled phrase, and ends by using that phrase in a reply.
      expect(scene.beats[0]!.hearFirst).toBe(true);
      expect(correctChoice(scene.beats[0]!).en).toBe(scene.subtitle);
      expect(correctChoice(scene.beats.at(-1)!).en).toBe(scene.subtitle);

      for (const beat of scene.beats) {
        const target = correctChoice(beat);
        expect(`${beat.prompt} ${beat.tip}`).not.toMatch(/microphone check|record yourself/iu);
        // Every turn carries a "Good to know" note for its phrase.
        expect(beat.note).toBe(lessonNotes[target.hi]);
        expect(beat.note?.trim()).toBeTruthy();
        if (beat.part === 'chat') {
          // A chat turn sets a moment in English, and one word of the reply can always be lifted out.
          const gap = buildLessonGap(beat.choices);
          expect(gap).not.toBeNull();
          expect(gap!.options).toHaveLength(3);
          expect(new Set(gap!.options.map((option) => option.hi)).size).toBe(3);
          expect(splitAtWord(target.hi, gap!.word.hi)).not.toBeNull();
          expect(splitAtWord(target.latin, gap!.word.latin)).not.toBeNull();
        } else {
          // In a hear or say turn Asha speaks the phrase itself.
          expect(beat.npc).toBe(target.hi);
        }
      }
    }
  });

  it('only practices phrases the plan has already taught', () => {
    for (let planIndex = 0; planIndex < lessonPlans.length; planIndex += 1) {
      const planScenes = plannedScenes.slice(planIndex * 10, planIndex * 10 + 10);
      const titledPhrases = planScenes.map((scene) => correctChoice(scene.beats[0]!).hi);
      for (const [lessonIndex, scene] of planScenes.entries()) {
        const practiced = new Set<string>();
        for (const beat of scene.beats) {
          const target = correctChoice(beat);
          const targetIndex = titledPhrases.indexOf(target.hi);
          // Nothing is tested before the lesson that teaches it.
          expect(targetIndex).toBeGreaterThanOrEqual(0);
          expect(targetIndex).toBeLessThanOrEqual(lessonIndex);
          practiced.add(target.hi);
          for (const wrong of beat.choices.filter((choice) => !choice.correct)) {
            expect(titledPhrases).toContain(wrong.hi);
          }
        }
        if (lessonIndex > 0) expect(practiced.size).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('has a note for every planned phrase and nothing else', () => {
    const phrases = new Set(plannedScenes.map((scene) => correctChoice(scene.beats[0]!).hi));
    expect(Object.keys(lessonNotes).sort()).toEqual([...phrases].sort());
  });

  it('bundles offline audio for every playable Hindi line', () => {
    const spokenLines = scenes.flatMap((scene) => [
      ...scene.words,
      ...scene.beats.flatMap((beat) => [
        beat.npc,
        ...(beat.opener ? [beat.opener.hi] : []),
        ...beat.choices.flatMap((choice) => [choice.hi, choice.reply]),
      ]),
    ]);

    for (const line of spokenLines) {
      expect(offlineHindiAudio[line]).toBeDefined();
    }
    expect(Object.keys(offlineHindiAudio).sort()).toEqual([...new Set(spokenLines)].sort());
  });
});
