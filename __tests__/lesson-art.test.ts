import { plannedLessons } from '../src/data/lesson-plans';
import { bundledScenes } from '../src/data/scenes';
import { lessonArt } from '../src/lib/lesson-art';

const guided = plannedLessons.filter((lesson) => !lesson.id.startsWith('plan-creator-'));

describe('lesson illustrations', () => {
  it('bundles a distinct opener for every guided lesson and standalone conversation', () => {
    const lessons = [...guided, ...bundledScenes];
    const sources = lessons.map((lesson) => lessonArt(lesson.id));
    expect(sources).not.toContain(undefined);
    expect(new Set(sources).size).toBe(lessons.length);
  });

  it('matches the actual chat setting even when warming up with an earlier lesson', () => {
    const artBySetting = new Map(guided.map((lesson) => [lesson.setting, lessonArt(lesson.id)]));
    for (const lesson of guided) {
      const replies = lesson.beats.filter((beat) => beat.part === 'chat');
      expect(replies.length).toBeGreaterThan(0);
      for (const reply of replies) {
        expect(lessonArt(lesson.id, reply)).toBe(artBySetting.get(reply.translation));
      }
    }
  });

  it('keeps the existing Asha fallback available for an unmapped draft', () => {
    expect(lessonArt('unmapped-lesson')).toBeUndefined();
  });
});
