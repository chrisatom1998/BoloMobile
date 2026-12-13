// Bolo lesson generator. Run `npm run lesson:add` and answer the questions.
// It writes one entry per lesson to src/data/added-lessons.json; the app builds the lesson's screens from it.
// Plain-words guide: docs/adding-lessons.md.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

import {
  CATEGORIES, IMAGE_FOLDER, LEVELS, MIN_LESSONS_IN_NEW_PLAN, allPlans, fieldRules, findProblems, lessonArtModule, planIdFromTitle, readBuiltInPlans,
  readRecordedLines,
} from './lib/added-lesson-rules.mjs';

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const command = args.find((arg) => !arg.startsWith('--')) ?? 'add';
const option = (name) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
};
const flag = (name) => args.includes(`--${name}`);
const lessonsFile = resolve(option('file') ?? join(root, 'src/data/added-lessons.json'));

const readAdded = () => JSON.parse(readFileSync(lessonsFile, 'utf8'));
const writeAdded = (added) => writeFileSync(lessonsFile, `${JSON.stringify(added, null, 2)}\n`);
const say = (line = '') => console.log(line);

function hasCommand(name) {
  try {
    execFileSync('which', [name], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const artModule = join(root, 'src/data/added-lesson-art.ts');
const usesRealFile = !option('file');
const pictureExists = (fileName) => existsSync(join(root, IMAGE_FOLDER, fileName));

/** Rewrites the list that tells the app which picture belongs to which added lesson. */
function writePictureList() {
  writeFileSync(artModule, lessonArtModule(readAdded(), readBuiltInPlans(root)));
}

/** Checks the file and prints what it finds. Returns true when everything is ready. */
function check({ withRecordings, withAppTest }) {
  const builtInPlans = readBuiltInPlans(root);
  const problems = findProblems(readAdded(), builtInPlans, withRecordings ? readRecordedLines(root) : undefined, usesRealFile ? pictureExists : undefined);
  if (usesRealFile && !problems.length && readFileSync(artModule, 'utf8') !== lessonArtModule(readAdded(), builtInPlans)) {
    problems.push('The picture list is out of date. Run “npm run lesson:images”.');
  }
  if (problems.length) {
    say(`\nFound ${problems.length} thing${problems.length === 1 ? '' : 's'} to fix:`);
    for (const problem of problems) say(`  • ${problem}`);
    return false;
  }
  if (withAppTest) {
    say('\nBuilding each added lesson the way the app does…');
    const jest = spawnSync('npx', ['jest', '__tests__/added-lessons.test.ts', '__tests__/added-lessons-generator.test.ts'], { cwd: root, stdio: 'inherit' });
    if (jest.status !== 0) return false;
  }
  const added = readAdded();
  say(`\nAll good: ${added.lessons.length} added lesson${added.lessons.length === 1 ? '' : 's'}, ${added.plans.length} added plan${added.plans.length === 1 ? '' : 's'}.`);
  return true;
}

function list() {
  const added = readAdded();
  for (const plan of allPlans(readBuiltInPlans(root), added)) {
    say(`${plan.title}${plan.added ? ' (added plan)' : ''}: ${plan.lessonCount} lessons`);
    for (const lesson of added.lessons.filter((candidate) => candidate.plan === plan.id)) say(`    + ${lesson.title}: ${lesson.hi} (${lesson.en})`);
  }
}

async function add() {
  const input = createInterface({ input: process.stdin });
  const lines = input[Symbol.asyncIterator]();
  /** Asks until the answer passes its rule. Ends the run quietly when there is nothing left to read. */
  async function ask(question, rule = () => '', example = '') {
    for (;;) {
      process.stdout.write(`\n${question}${example ? `\n  For example: ${example}` : ''}\n> `);
      const { value, done } = await lines.next();
      if (done) throw new Error('STOPPED');
      const answer = value.trim();
      const problem = rule(answer);
      if (!problem) return answer;
      say(`  ${problem}`);
    }
  }
  async function pick(question, choices) {
    const answer = await ask(
      `${question}\n${choices.map((choice, index) => `  ${index + 1}. ${choice}`).join('\n')}\nType a number.`,
      (value) => (/^\d+$/u.test(value) && Number(value) >= 1 && Number(value) <= choices.length ? '' : `Type a number from 1 to ${choices.length}.`),
    );
    return Number(answer) - 1;
  }
  const yes = async (question) => /^y/iu.test(await ask(`${question} (y/n)`, (value) => (/^[yn]/iu.test(value) ? '' : 'Type y for yes or n for no.')));

  const builtInPlans = readBuiltInPlans(root);
  const added = readAdded();
  let addedCount = 0;

  say('Bolo lesson generator');
  say('One lesson teaches one phrase. Answer the questions and the app builds the rest:');
  say('the “before you start” page, the hear it / say it / reply to Asha turns, the answer sheets and the finish screen.');

  try {
    for (;;) {
      const plans = allPlans(builtInPlans, added);
      const planIndex = await pick('Which plan does the lesson go in?', [...plans.map((plan) => `${plan.title} (${plan.lessonCount} lessons)`), 'A new plan']);
      let planId = plans[planIndex]?.id;
      let newPlan;
      if (!planId) {
        const title = await ask('What is the new plan called?', (value) => fieldRules.planTitle(value)
          || (!planIdFromTitle(value) ? 'Use English letters in the plan name.' : '')
          || (plans.some((plan) => plan.id === planIdFromTitle(value)) || planIdFromTitle(value) === 'creator' ? 'There is already a plan with that name.' : ''), 'At the temple');
        newPlan = {
          id: planIdFromTitle(title),
          title,
          subtitle: await ask('One line on what the plan is for.', fieldRules.subtitle, 'Visit a temple with respect'),
          category: CATEGORIES[await pick('Which kind of plan is it?', CATEGORIES)],
          level: LEVELS[await pick('How hard is it?', LEVELS)],
          place: await ask('Where are these phrases used?', fieldRules.place, 'A neighborhood temple'),
          words: [
            await ask('Three Hindi words that sum up the plan. First word:', fieldRules.word, 'मंदिर'),
            await ask('Second word:', fieldRules.word, 'पूजा'),
            await ask('Third word:', fieldRules.word, 'प्रसाद'),
          ],
        };
        planId = newPlan.id;
        say(`\nA new plan shows in the app once it has ${MIN_LESSONS_IN_NEW_PLAN} lessons, so add at least ${MIN_LESSONS_IN_NEW_PLAN} now.`);
      }

      const lesson = { plan: planId };
      const trial = (field, value) => {
        const problems = findProblems(
          { plans: [], lessons: [...added.lessons, { ...lesson, [field]: value }] },
          [...builtInPlans, ...added.plans.map((plan) => ({ id: plan.id, title: plan.title, lessons: [] })), ...(newPlan ? [{ id: newPlan.id, title: newPlan.title, lessons: [] }] : [])],
        );
        // Only what this answer caused: the phrase or meaning is already in use.
        const problem = problems.find((candidate) => /already taught|same meaning/u.test(candidate))?.replace(/^Lesson[^:]*: /u, '') ?? '';
        return problem.charAt(0).toUpperCase() + problem.slice(1);
      };
      lesson.title = await ask('Lesson title (what the learner will be able to do).', fieldRules.title, 'Ask for the bill');
      lesson.en = await ask('The phrase in English.', (value) => fieldRules.en(value) || trial('en', value), 'Please bring the bill.');
      lesson.hi = await ask('The phrase in Hindi letters.', (value) => fieldRules.hi(value) || trial('hi', value), 'बिल ले आइए।');
      lesson.latin = await ask('How the phrase sounds, in English letters.', fieldRules.latin, 'Bill le aaiye.');
      lesson.cue = await ask('The moment this phrase is for, in one English sentence.', fieldRules.cue, 'You have finished eating and the waiter walks past your table.');
      lesson.cueHi = await ask('The same moment in Hindi. Asha says this out loud.', fieldRules.cueHi, 'आपने खाना खा लिया है और वेटर आपकी मेज़ के पास से गुज़रता है।');
      lesson.note = await ask('One “Good to know” line for the answer sheet.', fieldRules.note, '“Le aaiye” is a polite way to ask someone to bring something.');

      say(`\n${lesson.title}\n  ${lesson.hi}  ·  ${lesson.latin}  ·  ${lesson.en}\n  Moment: ${lesson.cue}\n  Good to know: ${lesson.note}`);
      if (await yes('Save this lesson?')) {
        if (newPlan) added.plans.push(newPlan);
        added.lessons.push(lesson);
        writeAdded(added);
        addedCount += 1;
        say('Saved.');
      } else {
        say('Not saved.');
      }
      if (!await yes('Add another lesson?')) break;
    }
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'STOPPED') throw error;
    say('\nStopped. Lessons you saved are kept.');
  } finally {
    input.close();
  }

  if (!addedCount) return true;
  if (flag('no-finish')) return check({ withRecordings: false, withAppTest: false });

  if (hasCommand('afconvert') || hasCommand('ffmpeg')) {
    say('\nRecording Asha’s voice for the new lines…');
    if (spawnSync('node', ['scripts/generate-offline-hindi-audio.mjs'], { cwd: root, stdio: 'inherit' }).status !== 0) {
      say('The recording step did not finish. Check the internet connection, then run “npm run lesson:audio”.');
      return false;
    }
  } else {
    say('\nRecording Asha’s voice needs ffmpeg (on a Mac it works without it). Run “npm run lesson:audio” before this lesson ships.');
    return check({ withRecordings: false, withAppTest: true });
  }
  const ready = check({ withRecordings: true, withAppTest: true });
  if (ready) say('Next: ask Claude to open a pull request for the new lesson, or commit the changed files yourself.');
  return ready;
}

let ok = true;
if (command === 'add') ok = await add();
else if (command === 'check') ok = check({ withRecordings: !flag('skip-recordings'), withAppTest: !flag('quick') });
else if (command === 'list') list();
else if (command === 'images') {
  writePictureList();
  say('Updated the picture list for added lessons.');
}
else {
  say('Use: npm run lesson:add, lesson:check, lesson:list, lesson:images or lesson:audio');
  ok = false;
}
process.exit(ok ? 0 : 1);
