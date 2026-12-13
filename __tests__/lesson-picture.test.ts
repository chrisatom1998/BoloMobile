// The automatic picture maker for added lessons (npm run lesson:picture). No test here calls the image service.
/* eslint-disable @typescript-eslint/no-require-imports */
const { execFileSync } = require('child_process');
const { resolve } = require('path');
/* eslint-enable @typescript-eslint/no-require-imports */

const script: string = resolve(process.cwd(), 'scripts/generate-lesson-image.mjs');
const fixture: string = resolve(process.cwd(), '__tests__/fixtures/added-lessons.json');
const emptyFile: string = resolve(process.cwd(), '__mocks__/added-lessons.json');

function run(args: string[], env: Record<string, string> = {}) {
  try {
    return { ok: true, output: String(execFileSync('node', [script, ...args], { encoding: 'utf8', env: { ...process.env, OPENAI_API_KEY: '', ...env }, stdio: ['ignore', 'pipe', 'pipe'] })) };
  } catch (error) {
    return { ok: false, output: String((error as { stdout?: string }).stdout ?? '') };
  }
}

describe('npm run lesson:picture', () => {
  it('writes a prompt from the lesson’s moment and phrase, in the house style', () => {
    const result = run(['--file', fixture, '--lesson', 'Ask for a little more', '--dry-run']);
    expect(result.ok).toBe(true);
    expect(result.output).toContain('The moment: The dal is so good that your bowl is already empty.');
    expect(result.output).toContain('The learner is about to say: “A little more, please.”');
    expect(result.output).toContain('warm, painterly digital illustration');
    expect(result.output).toContain('No text, no lettering, no logos, no borders.');
  });

  it('says so when no lesson needs a picture', () => {
    const result = run(['--file', emptyFile]);
    expect(result.ok).toBe(true);
    expect(result.output).toContain('Every added lesson already has a picture.');
  });

  it('asks for the key in plain words instead of calling the service without one', () => {
    const result = run(['--file', fixture]);
    expect(result.ok).toBe(false);
    expect(result.output).toContain('Set OPENAI_API_KEY and run this again.');
  });

  it('does not know a lesson that was never added', () => {
    const result = run(['--file', fixture, '--lesson', 'Nope']);
    expect(result.ok).toBe(false);
    expect(result.output).toContain('No added lesson is called “Nope”.');
  });
});

describe('picture names and sizes', () => {
  it('names the file after the lesson, avoids names already in use and asks for the banner shape', () => {
    const code = `
      const { LESSON_PICTURE, lessonPictureName } = await import(${JSON.stringify(resolve(process.cwd(), 'scripts/lib/lesson-picture.mjs'))});
      console.log(JSON.stringify({
        plain: lessonPictureName('Ask for the bill'),
        second: lessonPictureName('Ask for the bill', new Set(['ask-for-the-bill.webp'])),
        hindi: lessonPictureName('बिल'),
        picture: LESSON_PICTURE,
      }));`;
    const result = JSON.parse(String(execFileSync('node', ['--input-type=module', '-e', code], { encoding: 'utf8' })));
    expect(result).toMatchObject({ plain: 'ask-for-the-bill.webp', second: 'ask-for-the-bill-2.webp', hindi: 'lesson.webp' });
    const [width, height] = result.picture.requestSize.split('x').map(Number);
    expect(width % 16).toBe(0);
    expect(height % 16).toBe(0);
    expect(Math.abs(width / height - result.picture.width / result.picture.height)).toBeLessThan(0.02);
  });
});
