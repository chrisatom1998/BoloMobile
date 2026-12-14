import { scenes } from '../src/data/scenes';
import { dueReviewPhrases, dueSavedPhrases, learningAccuracy, milestoneProgress, recommendedScenes, reviewCardMode, weeklyPractice } from '../src/lib/learning';
import { defaultLearnerProfile, defaultPhraseReview } from '../src/lib/storage';
import type { PhraseReview, SavedPhrase, SceneProgress } from '../src/state/app-state-types';

function expectDefined<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Expected the value to be defined.');
  return value;
}

const progress = (overrides: Partial<SceneProgress> = {}): SceneProgress => ({
  completions: 0,
  bestScore: 0,
  bestAccuracy: 0,
  totalCorrect: 0,
  totalAnswers: 0,
  lastPracticedAt: null,
  lastBeatIndex: 0,
  weakPhrases: [],
  ...overrides,
});

describe('lesson review queue', () => {
  it('limits unscheduled older misses and puts scheduled work first', () => {
    const older: Record<string, SceneProgress> = {};
    for (const scene of scenes.slice(0, 8)) {
      const weakPhrases = scene.beats.flatMap((beat) => beat.choices.filter((choice) => choice.correct).map((choice) => choice.hi));
      older[scene.id] = progress({ completions: 1, weakPhrases });
    }
    const today = '2026-12-13';
    expect(dueReviewPhrases([], {}, older, today)).toHaveLength(3);
    const hi = older[scenes[7]!.id]!.weakPhrases[0]!;
    const due = dueReviewPhrases([], { [hi]: defaultPhraseReview(today) }, older, today);
    expect(due).toHaveLength(4);
    expect(due[0]?.hi).toBe(hi);
    const saved = { hi, latin: 'Saved', en: 'Saved' };
    const unscheduled = dueReviewPhrases([saved], {}, older, today);
    expect(unscheduled).toHaveLength(4);
    expect(unscheduled.filter((item) => item.hi === hi)).toHaveLength(1);
  });

  it('uses one neutral introduction for a personalized bookmark and a lesson miss', () => {
    const hi = 'मेरा नाम ... है।';
    const entry = progress({ completions: 1, weakPhrases: [hi] });
    const bookmark = { hi: 'मेरा नाम Priya है।', en: 'My name is Priya.', latin: 'Mera naam Priya hai.' };
    const due = dueReviewPhrases([bookmark], {}, { 'plan-essentials-02': entry });
    expect(due.map((phrase) => phrase.hi)).toEqual([hi]);
  });
});

describe('review card mode', () => {
  it.each([0, 1, 2])('always uses speak-first below mastery 3 (mastery %i)', (mastery) => {
    for (const index of [0, 1, 2, 3, 4, 5]) {
      for (const canListen of [false, true]) {
        expect(reviewCardMode(mastery, index, canListen)).toBe('speak-first');
      }
    }
  });

  it.each([3, 4, 5])('alternates capable cards by zero-based session index (mastery %i)', (mastery) => {
    expect([0, 1, 2, 3, 4, 5].map((index) => reviewCardMode(mastery, index, true)))
      .toEqual(['speak-first', 'listen-first', 'speak-first', 'listen-first', 'speak-first', 'listen-first']);
  });

  it.each([3, 4, 5])('always uses speak-first without audio (mastery %i)', (mastery) => {
    for (const index of [0, 1, 2, 3, 4, 5]) {
      expect(reviewCardMode(mastery, index, false)).toBe('speak-first');
    }
  });
});

describe('adaptive learning', () => {
  it('prioritizes a resumable scene before unstarted goal-aligned scenes', () => {
    const profile = { ...defaultLearnerProfile(), completed: true, primaryGoal: 'travel' as const };
    const result = recommendedScenes(profile, { restaurant: progress({ lastBeatIndex: 1 }) });
    expect(expectDefined(result[0]).id).toBe('restaurant');
    expect(result.slice(1).every((scene) => scene.category === 'Travel')).toBe(true);
  });

  it('selects at most five due phrases with weaker mastery first', () => {
    const phrases: SavedPhrase[] = Array.from({ length: 7 }, (_, index) => ({ hi: `हिन्दी ${index}`, latin: `hindi ${index}`, en: `Phrase ${index}` }));
    const reviews = Object.fromEntries(phrases.map((phrase, index): [string, PhraseReview] => [phrase.hi, {
      mastery: 6 - index,
      intervalDays: 1,
      dueAt: index === 0 ? '2999-01-01' : '2000-01-01',
      lastReviewedAt: null,
      correctReviews: 0,
      totalReviews: 0,
    }]));
    const result = dueSavedPhrases(phrases, reviews);
    expect(result).toHaveLength(5);
    expect(result.map((phrase) => phrase.hi)).toEqual(['हिन्दी 6', 'हिन्दी 5', 'हिन्दी 4', 'हिन्दी 3', 'हिन्दी 2']);
  });

  it('builds a seven-day practice series with zero-filled gaps', () => {
    const result = weeklyPractice([{ date: '2026-07-18', seconds: 300, correct: 2, answers: 3, reviews: 1 }], '2026-07-19');
    expect(result).toHaveLength(7);
    expect(result.at(-2)?.seconds).toBe(300);
    expect(result.at(-1)?.seconds).toBe(0);
  });

  it('derives cumulative accuracy and can-do milestones', () => {
    const sceneProgress = {
      chai: progress({ completions: 1, totalCorrect: 2, totalAnswers: 2 }),
      restaurant: progress({ completions: 1, totalCorrect: 1, totalAnswers: 2 }),
    };
    expect(learningAccuracy(sceneProgress)).toBe(75);
    expect(milestoneProgress(sceneProgress).find((item) => item.id === 'order-food')?.achieved).toBe(true);
  });
});
