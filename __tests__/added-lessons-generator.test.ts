// The lesson generator: entries in added-lessons.json become full lessons in the new lesson design.
jest.mock('../src/data/creator-lessons', () => ({ creatorLessons: [] }));
jest.mock('../src/data/added-lessons.json', () => require('./fixtures/added-lessons.json'));

import { mergeAddedLessons } from '../src/data/added-lessons';
import { lessonPlans } from '../src/data/lesson-plans';
import { scenes } from '../src/data/scenes';
import { buildLessonGap } from '../src/lib/lesson-gap';
import { lessonParts } from '../src/lib/lesson-parts';

/* eslint-disable @typescript-eslint/no-require-imports */
const { execFileSync } = require('child_process');
const { copyFileSync, mkdtempSync, readFileSync, writeFileSync } = require('fs');
const { tmpdir } = require('os');
const { join, resolve } = require('path');
/* eslint-enable @typescript-eslint/no-require-imports */

const fixture: string = resolve(process.cwd(), '__tests__/fixtures/added-lessons.json');
const script: string = resolve(process.cwd(), 'scripts/add-lesson.mjs');
const sceneById = (id: string) => scenes.find((scene) => scene.id === id)!;

function run(args: string[], input = '') {
  try {
    return { ok: true, output: String(execFileSync('node', [script, ...args], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })) };
  } catch (error) {
    return { ok: false, output: String((error as { stdout?: string }).stdout ?? '') };
  }
}

function temporaryCopy(content?: unknown): string {
  const file = join(mkdtempSync(join(tmpdir(), 'bolo-lessons-')), 'added-lessons.json');
  if (content === undefined) copyFileSync(fixture, file);
  else writeFileSync(file, JSON.stringify(content));
  return file;
}

describe('added lessons in the app', () => {
  it('adds a lesson to the end of a built-in plan', () => {
    const food = lessonPlans.find((plan) => plan.id === 'food')!;
    expect(food.lessonIds).toHaveLength(11);
    const lesson = sceneById('plan-food-11');
    expect(lesson.title).toBe('Ask for a little more');
    expect(lesson.subtitle).toBe('A little more, please.');
    expect(lesson.place).toContain('Lesson 11 of 11');
    expect(sceneById('plan-food-01').place).toContain('Lesson 1 of 11');
  });

  it('adds a new plan after the built-in ones', () => {
    const temple = lessonPlans.at(-1)!;
    expect(temple).toMatchObject({ id: 'at-the-temple', title: 'At the temple', order: 11, category: 'Everyday' });
    expect(temple.color).toMatch(/^#[0-9a-f]{6}$/u);
    expect(temple.lessonIds).toEqual(['plan-at-the-temple-01', 'plan-at-the-temple-02', 'plan-at-the-temple-03']);
  });

  it('builds every added lesson in the new lesson design', () => {
    for (const id of ['plan-food-11', 'plan-at-the-temple-01', 'plan-at-the-temple-02', 'plan-at-the-temple-03']) {
      const lesson = sceneById(id);
      const first = id.endsWith('-01');
      expect(lesson.setting?.trim()).toBeTruthy();
      expect(lesson.beats.map((beat) => beat.mode)).toEqual(first
        ? ['choice', 'sayAloud', 'chatGap']
        : ['choice', 'meaning', 'choice', 'sayAloud', 'sayAloud', 'chatGap', 'chatGap']);
      expect(lessonParts(lesson.beats).map((part) => part.part)).toEqual(['hear', 'say', 'chat']);
      for (const beat of lesson.beats) {
        expect(beat.note?.trim()).toBeTruthy();
        expect(new Set(beat.choices.map((choice) => choice.hi)).size).toBe(3);
        expect(new Set(beat.choices.map((choice) => choice.en)).size).toBe(3);
        if (beat.part === 'chat') expect(buildLessonGap(beat.choices)).not.toBeNull();
      }
      // The answer sheet shows the note written for the phrase.
      const titled = lesson.beats[0]!;
      expect(titled.choices.find((choice) => choice.correct)!.en).toBe(lesson.subtitle);
    }
    expect(sceneById('plan-food-11').beats[0]!.note).toContain('“Thoda” means a little');
  });

  it('leaves out a new plan that is too short to play, and lessons with no plan', () => {
    const plans = mergeAddedLessons([{ id: 'food', lessons: [] }], {
      plans: [{ id: 'tiny', category: 'Food', title: 'Tiny', subtitle: 's', level: 'Starter', place: 'p', words: ['क', 'ख', 'ग'] }],
      lessons: [
        { plan: 'tiny', title: 'One', cue: 'c', cueHi: 'क', hi: 'क।', latin: 'Ka.', en: 'One.', note: 'n' },
        { plan: 'nowhere', title: 'Lost', cue: 'c', cueHi: 'ख', hi: 'ख।', latin: 'Kha.', en: 'Lost.', note: 'n' },
      ],
    });
    expect(plans.map((plan) => plan.id)).toEqual(['food']);
    expect(plans[0]!.lessons).toEqual([]);
  });
});

describe('npm run lesson:check', () => {
  it('passes a well-formed file', () => {
    const result = run(['check', '--quick', '--skip-recordings', '--file', fixture]);
    expect(result.output).toContain('All good: 4 added lessons, 1 added plan.');
    expect(result.ok).toBe(true);
  });

  it('asks for Asha recordings that are missing', () => {
    const result = run(['check', '--quick', '--file', fixture]);
    expect(result.ok).toBe(false);
    expect(result.output).toContain('Asha has no recording for “थोड़ा और दीजिए।” yet. Run “npm run lesson:audio” on the Mac.');
    expect(result.output).toContain('Plan “At the temple”: Asha has no recording for “मंदिर” yet.');
  });

  it('explains mistakes in plain words', () => {
    const added = JSON.parse(readFileSync(fixture, 'utf8'));
    added.lessons[0].hi = 'मैं शाकाहारी हूँ।';
    added.lessons[1].latin = '';
    added.lessons[2].plan = 'no-such-plan';
    added.lessons[3].hi = 'Prasaad ke liye dhanyavaad.';
    added.plans[0].category = 'Temples';
    const result = run(['check', '--quick', '--skip-recordings', '--file', temporaryCopy(added)]);
    expect(result.ok).toBe(false);
    expect(result.output).toContain('Lesson “Ask for a little more”: the phrase मैं शाकाहारी हूँ। is already taught by “Say vegetarian” in Eat with ease.');
    expect(result.output).toContain('Lesson “Ask to come in”: Write how the phrase sounds in English letters.');
    expect(result.output).toContain('Lesson “Ask about your shoes”: there is no plan with the id “no-such-plan”.');
    expect(result.output).toContain('Lesson “Accept the offering”: Write the phrase in Hindi letters (Devanagari)');
    expect(result.output).toContain('Plan “At the temple”: the category must be one of Food, Travel, Everyday, Health, Social, Work.');
    expect(result.output).toContain('Plan “At the temple” has 2 lessons. A new plan needs at least 3 before it can show in the app.');
  });
});

describe('npm run lesson:add', () => {
  it('saves a lesson from the answers, asking again when one is wrong', () => {
    const file = temporaryCopy({ plans: [], lessons: [] });
    const answers = [
      '3', // Eat with ease
      'Ask for a little more',
      'A little more, please.',
      'Thoda aur dijiye.', // not Hindi letters: asked again
      'मैं शाकाहारी हूँ।', // already taught: asked again
      'थोड़ा और दीजिए।',
      'Thoda aur dijiye.',
      'The dal is so good that your bowl is already empty.',
      'दाल इतनी अच्छी है कि आपकी कटोरी पहले ही खाली हो चुकी है।',
      '“Thoda” means a little and “aur” means more.',
      'y',
      'n',
    ].join('\n');
    const result = run(['add', '--no-finish', '--file', file], `${answers}\n`);
    expect(result.output).toContain('Write the phrase in Hindi letters (Devanagari)');
    expect(result.output).toContain('The phrase मैं शाकाहारी हूँ। is already taught by “Say vegetarian” in Eat with ease');
    expect(result.output).toContain('All good: 1 added lesson, 0 added plans.');
    expect(result.ok).toBe(true);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      plans: [],
      lessons: [{
        plan: 'food',
        title: 'Ask for a little more',
        en: 'A little more, please.',
        hi: 'थोड़ा और दीजिए।',
        latin: 'Thoda aur dijiye.',
        cue: 'The dal is so good that your bowl is already empty.',
        cueHi: 'दाल इतनी अच्छी है कि आपकी कटोरी पहले ही खाली हो चुकी है।',
        note: '“Thoda” means a little and “aur” means more.',
      }],
    });
  });

  it('starts a new plan and keeps what was saved when the answers stop', () => {
    const file = temporaryCopy({ plans: [], lessons: [] });
    const answers = [
      '11', // A new plan
      'At the temple', 'Visit a temple with respect', '3', '2', 'A neighborhood temple', 'मंदिर', 'पूजा', 'प्रसाद',
      'Ask to come in', 'May I come in?', 'क्या मैं अंदर आ सकता हूँ?', 'Kya main andar aa sakta hoon?',
      'You reach the temple door.', 'आप मंदिर के दरवाज़े पर पहुँचते हैं।', 'Starting with “kya” makes a yes-or-no question.',
      'y',
      'y',
      '11', // the plan just made is now in the list
    ].join('\n');
    const result = run(['add', '--no-finish', '--file', file], `${answers}\n`);
    expect(result.output).toContain('11. At the temple (1 lessons)');
    expect(result.output).toContain('Stopped. Lessons you saved are kept.');
    expect(result.output).toContain('Plan “At the temple” has 1 lesson. A new plan needs at least 3 before it can show in the app.');
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    expect(saved.plans).toEqual([{
      id: 'at-the-temple', title: 'At the temple', subtitle: 'Visit a temple with respect', category: 'Everyday', level: 'Beginner',
      place: 'A neighborhood temple', words: ['मंदिर', 'पूजा', 'प्रसाद'],
    }]);
    expect(saved.lessons).toHaveLength(1);
  });
});

describe('pictures for added lessons', () => {
  const rules = (code: string) => String(execFileSync('node', ['--input-type=module', '-e', `
    import { readFileSync } from 'node:fs';
    import { addedLessonIds, findProblems, lessonArtModule, readBuiltInPlans } from ${JSON.stringify(resolve(process.cwd(), 'scripts/lib/added-lesson-rules.mjs'))};
    const added = JSON.parse(readFileSync(${JSON.stringify(fixture)}, 'utf8'));
    const plans = readBuiltInPlans(${JSON.stringify(process.cwd())});
    ${code}
  `], { encoding: 'utf8' }));

  it('lists each picture under the id the app gives its lesson', () => {
    const output = rules(`
      added.lessons[0].image = 'ask-for-a-little-more.webp';
      added.lessons[2].image = 'ask-about-your-shoes.jpg';
      console.log(addedLessonIds(added, plans).join(','));
      console.log(lessonArtModule(added, plans));
    `);
    expect(output).toContain('plan-food-11,plan-at-the-temple-01,plan-at-the-temple-02,plan-at-the-temple-03');
    expect(output).toContain('"plan-food-11": require("../../assets/images/lessons/added/ask-for-a-little-more.webp"),');
    expect(output).toContain('"plan-at-the-temple-02": require("../../assets/images/lessons/added/ask-about-your-shoes.jpg"),');
    expect(output).not.toContain('plan-at-the-temple-01"');
  });

  it('reports a missing or badly named picture', () => {
    const output = rules(`
      added.lessons[0].image = 'ask-for-a-little-more.webp';
      added.lessons[1].image = 'My Picture.PNG';
      console.log(findProblems(added, plans, undefined, () => false).join('\\n'));
    `);
    expect(output).toContain('Lesson “Ask for a little more”: the picture assets/images/lessons/added/ask-for-a-little-more.webp is missing.');
    expect(output).toContain('Lesson “Ask to come in”: the picture name “My Picture.PNG” must be small letters, numbers and dashes');
  });
});
