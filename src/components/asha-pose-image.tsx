import { Image, type ImageStyle } from 'expo-image';
import { Platform, type StyleProp } from 'react-native';

import type { AshaPose } from '@/lib/lesson-pose';

/** Topic-matched illustrations supplied by Chris. */
export const ashaPoseSources: Record<AshaPose, number> = {
  greetings: require('../../assets/images/asha-pose-01-greetings.jpg'),
  introductions: require('../../assets/images/asha-pose-02-introductions.jpg'),
  food: require('../../assets/images/asha-pose-03-food-and-drink.jpg'),
  market: require('../../assets/images/asha-pose-04-market-bargaining.jpg'),
  directions: require('../../assets/images/asha-pose-05-directions.jpg'),
  travel: require('../../assets/images/asha-pose-06-travel.jpg'),
  family: require('../../assets/images/asha-pose-07-family.jpg'),
  everyday: require('../../assets/images/asha-pose-08-everyday-conversation.jpg'),
  celebrations: require('../../assets/images/asha-pose-09-celebrations.jpg'),
  goodbyes: require('../../assets/images/asha-pose-10-goodbyes-and-thanks.jpg'),
};

/** The face from the portrait on the Asha screen, for small round avatars. */
export const ashaFaceSource: number = require('../../assets/images/asha-face.jpg');

type Props = {
  /** Omit for the small face avatar. */
  pose?: AshaPose;
  style: StyleProp<ImageStyle>;
  testID?: string;
};

/** A decorative picture of Asha. Screen readers skip it: the text beside it says who is speaking. */
export function AshaPoseImage({ pose, style, testID }: Props) {
  return (
    <Image
      {...(Platform.OS === 'web'
        ? { 'aria-hidden': true }
        : { accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no' as const })}
      cachePolicy="memory-disk"
      contentFit="cover"
      source={pose ? ashaPoseSources[pose] : ashaFaceSource}
      style={style}
      testID={testID}
      transition={0}
    />
  );
}
