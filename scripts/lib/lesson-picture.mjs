// The words and sizes behind an added lesson's opening picture. Shared by scripts/generate-lesson-image.mjs
// and its tests. The lesson builder page writes the same prompt, so keep the two in step.
import { planIdFromTitle } from './added-lesson-rules.mjs';

export const LESSON_PICTURE = {
  /** The size the app's lesson pictures use. */
  width: 553,
  height: 272,
  /** Asked of the image model: the same shape, large enough to scale down cleanly. Edges must be multiples of 16. */
  requestSize: '1632x800',
  model: 'gpt-image-2.6-flare',
  quality: 'medium',
};

/** The look of the built-in lesson pictures, in words. */
export const LESSON_PICTURE_STYLE = 'Style: warm, painterly digital illustration with soft, realistic faces and gentle brush texture, lit by golden late-afternoon light. Palette of cream, amber, terracotta and leafy green. Wide banner, about twice as wide as it is tall. One friendly Indian person, seen from the chest up near the middle, looking at the viewer as if speaking to them. Softly blurred everyday Indian setting behind them, with one or two people in the background. No text, no lettering, no logos, no borders.';

/** What to ask the image model for one lesson: its moment, the phrase, then the house style. */
export function lessonPicturePrompt(lesson) {
  const moment = String(lesson.cue ?? '').trim();
  const phrase = String(lesson.en ?? '').trim().replace(/[“”"]/gu, '');
  return `Illustration for a Hindi lesson. The moment: ${moment} The learner is about to say: “${phrase}” Show the person the learner is speaking to in that moment, from the learner’s point of view.\n\n${LESSON_PICTURE_STYLE}`;
}

/** A file name from the lesson title that no other added lesson uses: "Ask for the bill" becomes "ask-for-the-bill.webp". */
export function lessonPictureName(title, taken = new Set()) {
  const base = planIdFromTitle(title) || 'lesson';
  let name = `${base}.webp`;
  for (let count = 2; taken.has(name); count += 1) name = `${base}-${count}.webp`;
  return name;
}
