// Makes the opening picture for added lessons that do not have one yet. Run `npm run lesson:picture`.
// It asks OpenAI's image model for a wide picture in the house style, saves it as a 553x272 webp under
// assets/images/lessons/added/, writes the picture's name into src/data/added-lessons.json and refreshes
// the picture list. Needs OPENAI_API_KEY and ffmpeg. Plain-words guide: docs/adding-lessons.md.
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { IMAGE_FOLDER, lessonArtModule, readBuiltInPlans } from './lib/added-lesson-rules.mjs';
import { LESSON_PICTURE, lessonPictureName, lessonPicturePrompt } from './lib/lesson-picture.mjs';

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
};
const flag = (name) => args.includes(`--${name}`);
const say = (line = '') => console.log(line);

const lessonsFile = resolve(option('file') ?? join(root, 'src/data/added-lessons.json'));
const imageFolder = join(root, IMAGE_FOLDER);
const apiKey = (process.env.OPENAI_API_KEY || '').trim();
const model = (process.env.BOLO_IMAGE_MODEL || LESSON_PICTURE.model).trim();
const quality = (process.env.BOLO_IMAGE_QUALITY || LESSON_PICTURE.quality).trim();
const MAX_ATTEMPTS = 3;

/** Asks the image model for one picture and returns it as PNG bytes. */
async function requestPicture(prompt) {
  let lastError;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, prompt, size: LESSON_PICTURE.requestSize, quality, output_format: 'png', n: 1 }),
        signal: AbortSignal.timeout(180_000),
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok && body?.data?.[0]?.b64_json) return Buffer.from(body.data[0].b64_json, 'base64');
      lastError = new Error(body?.error?.message || `The picture service answered ${response.status}.`);
      // A refused prompt or a bad key will not get better on a second try.
      if (response.status >= 400 && response.status < 500 && response.status !== 429) break;
    } catch (error) {
      lastError = error;
    }
    if (attempt < MAX_ATTEMPTS) await new Promise((done) => setTimeout(done, attempt * 2000));
  }
  throw lastError;
}

/** Crops the picture to the lesson banner shape and saves it as a small webp. */
function saveAsBanner(png, target) {
  const work = mkdtempSync(join(tmpdir(), 'bolo-lesson-picture-'));
  try {
    const source = join(work, 'picture.png');
    writeFileSync(source, png);
    const { width, height } = LESSON_PICTURE;
    const filter = `scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${width}:${height}`;
    const result = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', source, '-vf', filter, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '82', target], { encoding: 'utf8' });
    if (result.error) throw new Error('ffmpeg is needed to save the picture. On a Mac: brew install ffmpeg.');
    if (result.status !== 0) throw new Error(`ffmpeg could not save the picture: ${result.stderr.trim()}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const added = JSON.parse(readFileSync(lessonsFile, 'utf8'));
const only = option('lesson')?.trim().toLowerCase();
const redo = flag('redo');
const chosen = added.lessons.filter((lesson) => (
  (!only || lesson.title?.trim().toLowerCase() === only) && (redo ? Boolean(only) || !lesson.image : !lesson.image)
));

if (only && !added.lessons.some((lesson) => lesson.title?.trim().toLowerCase() === only)) {
  say(`No added lesson is called “${option('lesson')}”. Run “npm run lesson:list” to see the names.`);
  process.exit(1);
}
if (!chosen.length) {
  say(only ? 'That lesson already has a picture. Add --redo to make a new one.' : 'Every added lesson already has a picture.');
  process.exit(0);
}
if (flag('dry-run')) {
  for (const lesson of chosen) say(`\n${lesson.title}\n${lessonPicturePrompt(lesson)}`);
  process.exit(0);
}
if (!apiKey) {
  say('Making pictures needs an OpenAI key. Set OPENAI_API_KEY and run this again.');
  process.exit(1);
}

mkdirSync(imageFolder, { recursive: true });
let failed = 0;
for (const lesson of chosen) {
  const taken = new Set(added.lessons.filter((other) => other !== lesson && other.image).map((other) => other.image));
  const name = lesson.image && redo ? lesson.image.replace(/\.(?:jpg|png)$/u, '.webp') : lessonPictureName(lesson.title, taken);
  try {
    say(`Making the picture for “${lesson.title}”…`);
    saveAsBanner(await requestPicture(lessonPicturePrompt(lesson)), join(imageFolder, name));
    if (lesson.image && lesson.image !== name && existsSync(join(imageFolder, lesson.image))) rmSync(join(imageFolder, lesson.image));
    lesson.image = name;
    // Save after each picture, so one failure does not lose the ones already paid for.
    writeFileSync(lessonsFile, `${JSON.stringify(added, null, 2)}\n`);
    say(`  Saved ${IMAGE_FOLDER}/${name}`);
  } catch (error) {
    failed += 1;
    say(`  Could not make it: ${error instanceof Error ? error.message : String(error)}`);
  }
}

writeFileSync(join(root, 'src/data/added-lesson-art.ts'), lessonArtModule(added, readBuiltInPlans(root)));
say(failed ? `\n${failed} picture${failed === 1 ? '' : 's'} could not be made. Those lessons show Asha until you run this again.` : '\nDone. Look at each picture before it ships; run with --lesson "Title" --redo to try one again.');
process.exit(failed ? 1 : 0);
