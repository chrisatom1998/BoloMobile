// Checks the lessons really added to the app (src/data/added-lessons.json). `npm run lesson:check` runs this.
jest.mock('../src/data/creator-lessons', () => ({ creatorLessons: [] }));
// Other tests see an empty list (jest.config.cjs); this one reads the real file.
jest.mock('../src/data/added-lessons.json', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { readFileSync } = require('fs');
  return JSON.parse(readFileSync(`${process.cwd()}/src/data/added-lessons.json`, 'utf8'));
});

import { addedLessons, addedPlans } from '../src/data/added-lessons';
import { lessonPlans } from '../src/data/lesson-plans';
import { scenes } from '../src/data/scenes';
import { buildLessonGap } from '../src/lib/lesson-gap';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { execFileSync } = require('child_process');

describe('lessons added with npm run lesson:add', () => {
  it('pass the plain-words checks, including an Asha recording for every new line', () => {
    let output = '';
    try {
      output = String(execFileSync('node', [`${process.cwd()}/scripts/add-lesson.mjs`, 'check', '--quick'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
    } catch (error) {
      output = String((error as { stdout?: string }).stdout ?? error);
    }
    expect(output).toContain('All good:');
  });

  it('each become a playable lesson in their plan', () => {
    const problems: string[] = [];
    for (const plan of addedPlans) {
      if (!lessonPlans.some((candidate) => candidate.id === plan.id)) problems.push(`The plan “${plan.title}” does not show in the app yet.`);
    }
    for (const added of addedLessons) {
      const lesson = scenes.find((scene) => scene.id.startsWith(`plan-${added.plan}-`) && scene.title === added.title && scene.subtitle === added.en);
      if (!lesson) {
        problems.push(`The lesson “${added.title}” does not show in the app.`);
        continue;
      }
      for (const [index, beat] of lesson.beats.entries()) {
        const turn = `“${added.title}”, turn ${index + 1}`;
        if (new Set(beat.choices.map((choice) => choice.hi)).size !== 3) problems.push(`${turn}: two of the three answers are the same phrase.`);
        if (!beat.note?.trim()) problems.push(`${turn}: there is no “Good to know” note.`);
        if (beat.part === 'chat' && !buildLessonGap(beat.choices)) {
          problems.push(`${turn}: the fill-the-gap reply cannot be built because the phrase shares all its words with another answer. Reword the phrase.`);
        }
      }
    }
    expect([...new Set(problems)]).toEqual([]);
  });
});
