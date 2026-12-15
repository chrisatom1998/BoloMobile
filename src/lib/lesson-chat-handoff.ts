/**
 * Carries "Chat with Asha about it" from a lesson's finish screen to the Asha screen.
 *
 * The finish screen leaves the opening message here and the Asha screen takes it when it comes
 * into focus. It is kept in memory only, so nothing about the lesson is written to a URL or to disk.
 */

type LessonPhrase = { hi: string; latin: string; en: string };

/** The chat service accepts 500 characters; the opener stays inside that. */
const MAX_OPENER_LENGTH = 500;

let pendingOpener: string | null = null;

const trimEnd = (text: string) => text.trim().replace(/[.।!?]+$/u, '');

/** The learner's opening message: the lesson by name, then the phrases they just practiced. */
export function lessonChatOpener(title: string, phrases: readonly LessonPhrase[], review?: LessonPhrase) {
  let opener = `I just finished the lesson “${title}”. Can we practice it in a short chat?`;
  if (review) {
    const goal = /\.\.\.|…/u.test(review.en) ? 'introduce myself' : `say “${trimEnd(review.en)}”`;
    const prompt = ` Give me a new situation where I can ${goal} in Hindi. Let me try first.`;
    if (opener.length + prompt.length <= MAX_OPENER_LENGTH) opener += prompt;
  }
  let listed = 0;
  for (const phrase of phrases) {
    if (phrase.hi === review?.hi) continue;
    const item = `${phrase.hi} (${trimEnd(phrase.en)})`;
    const next = `${opener}${listed === 0 ? ' The phrases were: ' : '; '}${item}`;
    if (next.length + 1 > MAX_OPENER_LENGTH) break;
    opener = next;
    listed += 1;
  }
  return listed > 0 ? `${opener}.` : opener;
}

export function setPendingLessonChat(opener: string) {
  pendingOpener = opener.trim() || null;
}

/** Returns the waiting opener once, then forgets it. */
export function takePendingLessonChat() {
  const opener = pendingOpener;
  pendingOpener = null;
  return opener;
}
