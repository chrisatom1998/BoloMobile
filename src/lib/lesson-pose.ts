export type AshaPose = 'greetings' | 'introductions' | 'food' | 'market' | 'directions' | 'travel' | 'family' | 'everyday' | 'celebrations' | 'goodbyes';

/** Indexed by stable guided lesson IDs, not the order displayed on Today.
 * The neutral conversation pose is intentional for topics without matching artwork.
 */
const poses: Record<string, readonly AshaPose[]> = {
  essentials: ['greetings', 'introductions', 'greetings', 'everyday', 'everyday', 'everyday', 'introductions', 'everyday', 'goodbyes', 'goodbyes'],
  connection: ['family', 'introductions', 'everyday', 'everyday', 'introductions', 'everyday', 'everyday', 'everyday', 'greetings', 'everyday'],
  food: ['food', 'food', 'food', 'food', 'food', 'food', 'food', 'food', 'market', 'market'],
  'getting-around': ['travel', 'travel', 'directions', 'directions', 'travel', 'travel', 'travel', 'travel', 'travel', 'directions'],
  directions: ['directions', 'directions', 'directions', 'directions', 'directions', 'directions', 'directions', 'directions', 'directions', 'travel'],
  shopping: ['market', 'market', 'market', 'market', 'market', 'market', 'market', 'market', 'market', 'market'],
  'daily-life': ['greetings', 'food', 'everyday', 'everyday', 'everyday', 'family', 'family', 'everyday', 'everyday', 'everyday'],
  health: ['everyday', 'everyday', 'everyday', 'everyday', 'food', 'everyday', 'everyday', 'directions', 'everyday', 'everyday'],
  'social-life': ['greetings', 'everyday', 'family', 'family', 'everyday', 'introductions', 'everyday', 'family', 'everyday', 'goodbyes'],
  work: ['everyday', 'greetings', 'everyday', 'everyday', 'everyday', 'everyday', 'everyday', 'everyday', 'everyday', 'celebrations'],
};

export function lessonPose(lessonId: string): AshaPose {
  const match = /^plan-(.+)-(\d{2})$/.exec(lessonId);
  if (!match) return 'everyday';
  return poses[match[1]!]?.[Number(match[2]) - 1] ?? 'everyday';
}
