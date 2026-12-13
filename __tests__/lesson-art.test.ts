import { creatorLessons } from '../src/data/creator-lessons';
import { plannedLessons, situationLessonId } from '../src/data/lesson-plans';
import { bundledScenes, getScene } from '../src/data/scenes';
import { lessonArt } from '../src/lib/lesson-art';

const guided = plannedLessons.filter((scene) => !scene.id.startsWith('plan-creator-'));

describe('lesson illustrations', () => {
  it('shows Asha for the greeting exchange and a neighbor for the stairwell', () => {
    const scene = getScene('plan-essentials-01')!;
    const pictures = scene.beats.map((beat) => lessonArt(scene, beat));
    expect(pictures.map(({ portrait }) => portrait)).toEqual([true, true, false]);
    expect(pictures[2]?.source).toBe(require('../assets/images/lessons/plan-essentials-01.webp'));
  });

  it('gives each guided situation and each conversation its own bundled artwork', () => {
    const sources = new Set<number>();
    for (const scene of [...guided, ...bundledScenes]) {
      const firstSituation = scene.beats.find((beat) => !beat.hearFirst)!;
      const art = lessonArt(scene, firstSituation);
      expect(art.portrait).toBe(false);
      sources.add(art.source);
    }
    expect(sources.size).toBe(guided.length + bundledScenes.length);
  });

  it('follows the actual situation, including mixed practice and imported exercises', () => {
    const byCue = new Map(guided.map((scene) => {
      const beat = scene.beats.find((item) => !item.hearFirst)!;
      expect(situationLessonId(beat.npc)).toBe(scene.id);
      return [beat.translation, lessonArt(scene, beat).source];
    }));
    for (const scene of [...guided, ...creatorLessons]) {
      for (const beat of scene.beats) {
        if (beat.hearFirst) continue;
        expect(lessonArt(scene, beat).source).toBe(byCue.get(beat.translation));
      }
    }
  });

  it('uses a neutral Asha portrait for an unknown situation', () => {
    const scene = bundledScenes[0];
    const art = lessonArt({ ...scene, id: 'new-lesson' }, scene.beats[0]!);
    expect(art.portrait).toBe(true);
  });
});
