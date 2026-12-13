import { situationLessonId } from '@/data/lesson-plans';
import type { Beat, Scene } from '@/data/scenes';

// Metro needs literal asset paths so illustrations are available without a network connection.
const illustrations: Readonly<Record<string, number>> = {
  'plan-essentials-01': require('../../assets/images/lessons/plan-essentials-01.webp'),
  'plan-essentials-02': require('../../assets/images/lessons/plan-essentials-02.webp'),
  'plan-essentials-03': require('../../assets/images/lessons/plan-essentials-03.webp'),
  'plan-essentials-04': require('../../assets/images/lessons/plan-essentials-04.webp'),
  'plan-essentials-05': require('../../assets/images/lessons/plan-essentials-05.webp'),
  'plan-essentials-06': require('../../assets/images/lessons/plan-essentials-06.webp'),
  'plan-essentials-07': require('../../assets/images/lessons/plan-essentials-07.webp'),
  'plan-essentials-08': require('../../assets/images/lessons/plan-essentials-08.webp'),
  'plan-essentials-09': require('../../assets/images/lessons/plan-essentials-09.webp'),
  'plan-essentials-10': require('../../assets/images/lessons/plan-essentials-10.webp'),

  'plan-connection-01': require('../../assets/images/lessons/plan-connection-01.webp'),
  'plan-connection-02': require('../../assets/images/lessons/plan-connection-02.webp'),
  'plan-connection-03': require('../../assets/images/lessons/plan-connection-03.webp'),
  'plan-connection-04': require('../../assets/images/lessons/plan-connection-04.webp'),
  'plan-connection-05': require('../../assets/images/lessons/plan-connection-05.webp'),
  'plan-connection-06': require('../../assets/images/lessons/plan-connection-06.webp'),
  'plan-connection-07': require('../../assets/images/lessons/plan-connection-07.webp'),
  'plan-connection-08': require('../../assets/images/lessons/plan-connection-08.webp'),
  'plan-connection-09': require('../../assets/images/lessons/plan-connection-09.webp'),
  'plan-connection-10': require('../../assets/images/lessons/plan-connection-10.webp'),

  'plan-food-01': require('../../assets/images/lessons/plan-food-01.webp'),
  'plan-food-02': require('../../assets/images/lessons/plan-food-02.webp'),
  'plan-food-03': require('../../assets/images/lessons/plan-food-03.webp'),
  'plan-food-04': require('../../assets/images/lessons/plan-food-04.webp'),
  'plan-food-05': require('../../assets/images/lessons/plan-food-05.webp'),
  'plan-food-06': require('../../assets/images/lessons/plan-food-06.webp'),
  'plan-food-07': require('../../assets/images/lessons/plan-food-07.webp'),
  'plan-food-08': require('../../assets/images/lessons/plan-food-08.webp'),
  'plan-food-09': require('../../assets/images/lessons/plan-food-09.webp'),
  'plan-food-10': require('../../assets/images/lessons/plan-food-10.webp'),

  'plan-getting-around-01': require('../../assets/images/lessons/plan-getting-around-01.webp'),
  'plan-getting-around-02': require('../../assets/images/lessons/plan-getting-around-02.webp'),
  'plan-getting-around-03': require('../../assets/images/lessons/plan-getting-around-03.webp'),
  'plan-getting-around-04': require('../../assets/images/lessons/plan-getting-around-04.webp'),
  'plan-getting-around-05': require('../../assets/images/lessons/plan-getting-around-05.webp'),
  'plan-getting-around-06': require('../../assets/images/lessons/plan-getting-around-06.webp'),
  'plan-getting-around-07': require('../../assets/images/lessons/plan-getting-around-07.webp'),
  'plan-getting-around-08': require('../../assets/images/lessons/plan-getting-around-08.webp'),
  'plan-getting-around-09': require('../../assets/images/lessons/plan-getting-around-09.webp'),
  'plan-getting-around-10': require('../../assets/images/lessons/plan-getting-around-10.webp'),

  'plan-directions-01': require('../../assets/images/lessons/plan-directions-01.webp'),
  'plan-directions-02': require('../../assets/images/lessons/plan-directions-02.webp'),
  'plan-directions-03': require('../../assets/images/lessons/plan-directions-03.webp'),
  'plan-directions-04': require('../../assets/images/lessons/plan-directions-04.webp'),
  'plan-directions-05': require('../../assets/images/lessons/plan-directions-05.webp'),
  'plan-directions-06': require('../../assets/images/lessons/plan-directions-06.webp'),
  'plan-directions-07': require('../../assets/images/lessons/plan-directions-07.webp'),
  'plan-directions-08': require('../../assets/images/lessons/plan-directions-08.webp'),
  'plan-directions-09': require('../../assets/images/lessons/plan-directions-09.webp'),
  'plan-directions-10': require('../../assets/images/lessons/plan-directions-10.webp'),

  'plan-shopping-01': require('../../assets/images/lessons/plan-shopping-01.webp'),
  'plan-shopping-02': require('../../assets/images/lessons/plan-shopping-02.webp'),
  'plan-shopping-03': require('../../assets/images/lessons/plan-shopping-03.webp'),
  'plan-shopping-04': require('../../assets/images/lessons/plan-shopping-04.webp'),
  'plan-shopping-05': require('../../assets/images/lessons/plan-shopping-05.webp'),
  'plan-shopping-06': require('../../assets/images/lessons/plan-shopping-06.webp'),
  'plan-shopping-07': require('../../assets/images/lessons/plan-shopping-07.webp'),
  'plan-shopping-08': require('../../assets/images/lessons/plan-shopping-08.webp'),
  'plan-shopping-09': require('../../assets/images/lessons/plan-shopping-09.webp'),
  'plan-shopping-10': require('../../assets/images/lessons/plan-shopping-10.webp'),

  'plan-daily-life-01': require('../../assets/images/lessons/plan-daily-life-01.webp'),
  'plan-daily-life-02': require('../../assets/images/lessons/plan-daily-life-02.webp'),
  'plan-daily-life-03': require('../../assets/images/lessons/plan-daily-life-03.webp'),
  'plan-daily-life-04': require('../../assets/images/lessons/plan-daily-life-04.webp'),
  'plan-daily-life-05': require('../../assets/images/lessons/plan-daily-life-05.webp'),
  'plan-daily-life-06': require('../../assets/images/lessons/plan-daily-life-06.webp'),
  'plan-daily-life-07': require('../../assets/images/lessons/plan-daily-life-07.webp'),
  'plan-daily-life-08': require('../../assets/images/lessons/plan-daily-life-08.webp'),
  'plan-daily-life-09': require('../../assets/images/lessons/plan-daily-life-09.webp'),
  'plan-daily-life-10': require('../../assets/images/lessons/plan-daily-life-10.webp'),

  'plan-health-01': require('../../assets/images/lessons/plan-health-01.webp'),
  'plan-health-02': require('../../assets/images/lessons/plan-health-02.webp'),
  'plan-health-03': require('../../assets/images/lessons/plan-health-03.webp'),
  'plan-health-04': require('../../assets/images/lessons/plan-health-04.webp'),
  'plan-health-05': require('../../assets/images/lessons/plan-health-05.webp'),
  'plan-health-06': require('../../assets/images/lessons/plan-health-06.webp'),
  'plan-health-07': require('../../assets/images/lessons/plan-health-07.webp'),
  'plan-health-08': require('../../assets/images/lessons/plan-health-08.webp'),
  'plan-health-09': require('../../assets/images/lessons/plan-health-09.webp'),
  'plan-health-10': require('../../assets/images/lessons/plan-health-10.webp'),

  'plan-social-life-01': require('../../assets/images/lessons/plan-social-life-01.webp'),
  'plan-social-life-02': require('../../assets/images/lessons/plan-social-life-02.webp'),
  'plan-social-life-03': require('../../assets/images/lessons/plan-social-life-03.webp'),
  'plan-social-life-04': require('../../assets/images/lessons/plan-social-life-04.webp'),
  'plan-social-life-05': require('../../assets/images/lessons/plan-social-life-05.webp'),
  'plan-social-life-06': require('../../assets/images/lessons/plan-social-life-06.webp'),
  'plan-social-life-07': require('../../assets/images/lessons/plan-social-life-07.webp'),
  'plan-social-life-08': require('../../assets/images/lessons/plan-social-life-08.webp'),
  'plan-social-life-09': require('../../assets/images/lessons/plan-social-life-09.webp'),
  'plan-social-life-10': require('../../assets/images/lessons/plan-social-life-10.webp'),

  'plan-work-01': require('../../assets/images/lessons/plan-work-01.webp'),
  'plan-work-02': require('../../assets/images/lessons/plan-work-02.webp'),
  'plan-work-03': require('../../assets/images/lessons/plan-work-03.webp'),
  'plan-work-04': require('../../assets/images/lessons/plan-work-04.webp'),
  'plan-work-05': require('../../assets/images/lessons/plan-work-05.webp'),
  'plan-work-06': require('../../assets/images/lessons/plan-work-06.webp'),
  'plan-work-07': require('../../assets/images/lessons/plan-work-07.webp'),
  'plan-work-08': require('../../assets/images/lessons/plan-work-08.webp'),
  'plan-work-09': require('../../assets/images/lessons/plan-work-09.webp'),
  'plan-work-10': require('../../assets/images/lessons/plan-work-10.webp'),

  'chai': require('../../assets/images/lessons/chai.webp'),
  'rickshaw': require('../../assets/images/lessons/rickshaw.webp'),
  'friend': require('../../assets/images/lessons/friend.webp'),
  'restaurant': require('../../assets/images/lessons/restaurant.webp'),
  'market': require('../../assets/images/lessons/market.webp'),
  'hotel': require('../../assets/images/lessons/hotel.webp'),
  'train': require('../../assets/images/lessons/train.webp'),
  'airport': require('../../assets/images/lessons/airport.webp'),
  'directions': require('../../assets/images/lessons/directions.webp'),
  'metro': require('../../assets/images/lessons/metro.webp'),

  'bus': require('../../assets/images/lessons/bus.webp'),
  'pharmacy': require('../../assets/images/lessons/pharmacy.webp'),
  'doctor': require('../../assets/images/lessons/doctor.webp'),
  'grocery': require('../../assets/images/lessons/grocery.webp'),
  'clothing': require('../../assets/images/lessons/clothing.webp'),
  'phone': require('../../assets/images/lessons/phone.webp'),
  'office': require('../../assets/images/lessons/office.webp'),
  'family': require('../../assets/images/lessons/family.webp'),
  'apartment': require('../../assets/images/lessons/apartment.webp'),
  'bank': require('../../assets/images/lessons/bank.webp'),

  'lost': require('../../assets/images/lessons/lost.webp'),
  'cab-pickup': require('../../assets/images/lessons/cab-pickup.webp'),
  'street-food': require('../../assets/images/lessons/street-food.webp'),
  'breakfast': require('../../assets/images/lessons/breakfast.webp'),
  'dentist': require('../../assets/images/lessons/dentist.webp'),
  'urgent-care': require('../../assets/images/lessons/urgent-care.webp'),
  'wedding': require('../../assets/images/lessons/wedding.webp'),
  'interview': require('../../assets/images/lessons/interview.webp'),
  'deadline': require('../../assets/images/lessons/deadline.webp'),
  'laundry': require('../../assets/images/lessons/laundry.webp'),
};

const greeting = require('../../assets/images/asha-pose-01-greetings.jpg');
const fallback = require('../../assets/images/asha-pose-08-everyday-conversation.jpg');

export function lessonArt(scene: Scene, beat: Beat): { source: number; portrait: boolean } {
  // The first two turns teach Asha's greeting by ear. The third puts it in the stairwell.
  if (scene.id === 'plan-essentials-01' && beat.hearFirst) {
    return { source: greeting, portrait: true };
  }

  const id = situationLessonId(beat.npc) ?? scene.id;
  const source = illustrations[id];
  return source == null ? { source: fallback, portrait: true } : { source, portrait: false };
}
