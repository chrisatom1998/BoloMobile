// Plain-words checks for lessons added with `npm run lesson:add` (src/data/added-lessons.json).
// Used by scripts/add-lesson.mjs while it asks its questions and again by `npm run lesson:check`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

export const CATEGORIES = ['Food', 'Travel', 'Everyday', 'Health', 'Social', 'Work'];
export const LEVELS = ['Starter', 'Beginner', 'Intermediate'];
export const MIN_LESSONS_IN_NEW_PLAN = 3;

const DEVANAGARI = /[ऀ-ॿ]/u;
const LESSON_FIELDS = ['plan', 'title', 'en', 'hi', 'latin', 'cue', 'cueHi', 'note'];
const PLAN_FIELDS = ['id', 'title', 'subtitle', 'category', 'level', 'place'];

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const wordCount = (value) => text(value).split(/\s+/u).filter(Boolean).length;

/** One answer at a time, so the generator can ask again straight away. Returns '' when the answer is fine. */
export const fieldRules = {
  title: (value) => (!text(value) ? 'A lesson needs a title.'
    : text(value).length > 32 ? 'Keep the title to 32 letters or fewer so it fits on the lesson path.'
    : DEVANAGARI.test(value) ? 'Write the title in English.' : ''),
  en: (value) => (!text(value) ? 'Write what the phrase means in English.'
    : DEVANAGARI.test(value) ? 'This is the English meaning, so it should not have Hindi letters.' : ''),
  hi: (value) => (!text(value) ? 'Write the phrase in Hindi.'
    : !DEVANAGARI.test(value) ? 'Write the phrase in Hindi letters (Devanagari), for example नमस्ते।'
    : /[A-Za-z]/u.test(value) ? 'The Hindi phrase should use only Hindi letters.'
    : wordCount(value) > 8 ? 'Keep the phrase to 8 words or fewer. Short phrases are easier to say out loud.' : ''),
  latin: (value) => (!text(value) ? 'Write how the phrase sounds in English letters.'
    : DEVANAGARI.test(value) ? 'Use English letters here, for example Namaste.' : ''),
  cue: (value) => (!text(value) ? 'Describe the moment in one English sentence.'
    : DEVANAGARI.test(value) ? 'Write the moment in English here.'
    : text(value).length > 140 ? 'Keep the moment to one short sentence (140 letters or fewer).' : ''),
  cueHi: (value) => (!text(value) ? 'Write the same moment in Hindi. Asha says it out loud.'
    : !DEVANAGARI.test(value) ? 'Write the moment in Hindi letters (Devanagari).' : ''),
  note: (value) => (!text(value) ? 'Add one "Good to know" line: a word, a pattern or a custom worth knowing.'
    : text(value).length > 180 ? 'Keep the note to 180 letters or fewer so it fits on the answer sheet.' : ''),
  planTitle: (value) => (!text(value) ? 'The plan needs a name.' : text(value).length > 28 ? 'Keep the plan name to 28 letters or fewer.' : ''),
  subtitle: (value) => (!text(value) ? 'Add one line that says what the plan is for.' : ''),
  place: (value) => (!text(value) ? 'Say where these phrases are used, for example "A family dinner".' : ''),
  word: (value) => (!text(value) || !DEVANAGARI.test(value) || wordCount(value) !== 1 ? 'Write one Hindi word in Hindi letters.' : ''),
};

/** A plan id made from its name: "At the temple" becomes "at-the-temple". */
export function planIdFromTitle(title) {
  return text(title).toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 40);
}

/** The built-in plans and the Hindi phrases they already teach, read from src/data/lesson-plans.ts. */
export function readBuiltInPlans(root) {
  const source = readFileSync(join(root, 'src/data/lesson-plans.ts'), 'utf8');
  const file = ts.createSourceFile('lesson-plans.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const plans = [];
  const stringProperty = (object, name) => {
    const property = object.properties.find((candidate) => ts.isPropertyAssignment(candidate) && candidate.name.getText(file) === name);
    return property && ts.isStringLiteralLike(property.initializer) ? property.initializer.text : '';
  };
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === 'planSeeds' && node.initializer && ts.isArrayLiteralExpression(node.initializer)) {
      for (const plan of node.initializer.elements.filter(ts.isObjectLiteralExpression)) {
        const lessons = plan.properties.find((candidate) => ts.isPropertyAssignment(candidate) && candidate.name.getText(file) === 'lessons');
        const entries = lessons && ts.isArrayLiteralExpression(lessons.initializer) ? lessons.initializer.elements.filter(ts.isObjectLiteralExpression) : [];
        plans.push({
          id: stringProperty(plan, 'id'),
          title: stringProperty(plan, 'title'),
          lessons: entries.map((entry) => ({ title: stringProperty(entry, 'title'), hi: stringProperty(entry, 'hi'), en: stringProperty(entry, 'en') })),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (!plans.length) throw new Error('Could not read the built-in plans from src/data/lesson-plans.ts.');
  return plans;
}

/** Hindi lines that already have a bundled Asha recording. */
export function readRecordedLines(root) {
  const source = readFileSync(join(root, 'src/data/offline-hindi-audio.ts'), 'utf8');
  return new Set([...source.matchAll(/^\s*("(?:[^"\\]|\\.)*"): require\(/gmu)].map((match) => JSON.parse(match[1])));
}

/** The id the app gives each added lesson: it joins the end of its plan, in file order. */
export function addedLessonIds(added, builtInPlans) {
  const next = new Map(builtInPlans.map((plan) => [plan.id, plan.lessons.length]));
  return added.lessons.map((lesson) => {
    const index = next.get(lesson.plan) ?? 0;
    next.set(lesson.plan, index + 1);
    return `plan-${lesson.plan}-${String(index + 1).padStart(2, '0')}`;
  });
}

export const IMAGE_FOLDER = 'assets/images/lessons/added';

/** The generated file that tells the app which picture belongs to which added lesson. */
export function lessonArtModule(added, builtInPlans) {
  const ids = addedLessonIds(added, builtInPlans);
  const rows = added.lessons
    .map((lesson, index) => (lesson.image ? `  ${JSON.stringify(ids[index])}: require(${JSON.stringify(`../../${IMAGE_FOLDER}/${lesson.image}`)}),\n` : ''))
    .join('');
  return `// Generated by scripts/add-lesson.mjs (npm run lesson:images). Do not edit by hand.\n// Pictures for lessons added with the lesson builder, keyed by lesson id.\nexport const addedLessonArt: Readonly<Record<string, number>> = {\n${rows}};\n`;
}

/** Every plan a lesson can join: built-in ones, then the ones added in the file. */
export function allPlans(builtInPlans, added) {
  const count = (id) => (added.lessons ?? []).filter((lesson) => lesson.plan === id).length;
  return [
    ...builtInPlans.map((plan) => ({ id: plan.id, title: plan.title, lessonCount: plan.lessons.length + count(plan.id), added: false })),
    ...(added.plans ?? []).map((plan) => ({ id: plan.id, title: plan.title, lessonCount: count(plan.id), added: true })),
  ];
}

/**
 * Everything wrong with the added lessons file, in plain words. An empty list means it is ready.
 * `recordedLines` is optional: leave it out to skip the "Asha has a recording" check.
 * `pictureExists(fileName)` is optional too: leave it out to skip the "picture file is there" check.
 */
export function findProblems(added, builtInPlans, recordedLines, pictureExists) {
  const problems = [];
  if (!added || !Array.isArray(added.plans) || !Array.isArray(added.lessons)) {
    return ['The file must have a "plans" list and a "lessons" list.'];
  }
  const builtInIds = new Set(builtInPlans.map((plan) => plan.id));
  const planIds = new Set(builtInIds);

  for (const [index, plan] of added.plans.entries()) {
    const name = text(plan?.title) ? `Plan “${text(plan.title)}”` : `Plan ${index + 1}`;
    for (const field of PLAN_FIELDS) if (!text(plan?.[field])) problems.push(`${name}: “${field}” is missing.`);
    if (text(plan?.id) && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(plan.id)) problems.push(`${name}: the id “${plan.id}” may only use small letters, numbers and dashes.`);
    if (planIds.has(plan?.id)) problems.push(`${name}: another plan already uses the id “${plan.id}”.`);
    if (text(plan?.id) === 'creator') problems.push(`${name}: the id “creator” is taken by the app.`);
    if (text(plan?.category) && !CATEGORIES.includes(plan.category)) problems.push(`${name}: the category must be one of ${CATEGORIES.join(', ')}.`);
    const titleProblem = text(plan?.title) ? fieldRules.planTitle(plan.title) : '';
    if (titleProblem) problems.push(`${name}: ${titleProblem}`);
    if (!Array.isArray(plan?.words) || plan.words.length !== 3 || plan.words.some((word) => fieldRules.word(word))) {
      problems.push(`${name}: “words” must be exactly three single Hindi words.`);
    }
    const lessonCount = added.lessons.filter((lesson) => lesson?.plan === plan?.id).length;
    if (lessonCount < MIN_LESSONS_IN_NEW_PLAN) {
      problems.push(`${name} has ${lessonCount} lesson${lessonCount === 1 ? '' : 's'}. A new plan needs at least ${MIN_LESSONS_IN_NEW_PLAN} before it can show in the app.`);
    }
    if (text(plan?.id)) planIds.add(plan.id);
  }

  const taughtBy = new Map();
  for (const plan of builtInPlans) for (const lesson of plan.lessons) taughtBy.set(lesson.hi, `“${lesson.title}” in ${plan.title}`);
  const meaningsByPlan = new Map(builtInPlans.map((plan) => [plan.id, new Map(plan.lessons.map((lesson) => [lesson.en.toLowerCase(), lesson.title]))]));

  for (const [index, lesson] of added.lessons.entries()) {
    const name = text(lesson?.title) ? `Lesson “${text(lesson.title)}”` : `Lesson ${index + 1}`;
    for (const field of LESSON_FIELDS) {
      if (field === 'plan') continue;
      const problem = fieldRules[field](lesson?.[field]);
      if (problem) problems.push(`${name}: ${problem}`);
    }
    if (!text(lesson?.plan)) problems.push(`${name}: it does not say which plan it belongs to.`);
    else if (!planIds.has(lesson.plan)) problems.push(`${name}: there is no plan with the id “${lesson.plan}”.`);

    const hi = text(lesson?.hi);
    if (hi) {
      if (taughtBy.has(hi)) problems.push(`${name}: the phrase ${hi} is already taught by ${taughtBy.get(hi)}. Each lesson needs its own phrase.`);
      else taughtBy.set(hi, `“${text(lesson.title) || `lesson ${index + 1}`}”`);
    }
    const en = text(lesson?.en).toLowerCase();
    if (en && text(lesson?.plan)) {
      const meanings = meaningsByPlan.get(lesson.plan) ?? new Map();
      if (meanings.has(en)) problems.push(`${name}: “${text(lesson.en)}” has the same meaning as “${meanings.get(en)}” in the same plan, so the answers would look alike.`);
      meanings.set(en, text(lesson.title));
      meaningsByPlan.set(lesson.plan, meanings);
    }
    if (lesson?.image !== undefined) {
      if (typeof lesson.image !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*\.(?:webp|jpg|png)$/u.test(lesson.image)) {
        problems.push(`${name}: the picture name “${lesson.image}” must be small letters, numbers and dashes, ending in .webp, .jpg or .png.`);
      } else if (pictureExists && !pictureExists(lesson.image)) {
        problems.push(`${name}: the picture ${IMAGE_FOLDER}/${lesson.image} is missing.`);
      }
    }
    if (recordedLines) {
      for (const line of [hi, text(lesson?.cueHi)]) {
        if (line && DEVANAGARI.test(line) && !recordedLines.has(line)) problems.push(`${name}: Asha has no recording for “${line}” yet. Run “npm run lesson:audio” on the Mac.`);
      }
    }
  }
  if (recordedLines) {
    for (const plan of added.plans) {
      for (const word of Array.isArray(plan?.words) ? plan.words : []) {
        if (text(word) && !recordedLines.has(text(word))) problems.push(`Plan “${text(plan.title)}”: Asha has no recording for “${text(word)}” yet. Run “npm run lesson:audio” on the Mac.`);
      }
    }
  }
  return problems;
}
