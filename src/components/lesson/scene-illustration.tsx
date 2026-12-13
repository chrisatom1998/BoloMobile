import { Image, type ImageStyle } from 'expo-image';
import { Platform, type StyleProp } from 'react-native';

type Props = { source: number; style: StyleProp<ImageStyle>; testID: string };

/** The written setting contains all the information needed to answer. */
export function SceneIllustration({ source, style, testID }: Props) {
  return (
    <Image
      {...(Platform.OS === 'web'
        ? { 'aria-hidden': true }
        : { accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no' as const })}
      cachePolicy="memory-disk"
      contentFit="cover"
      contentPosition="top center"
      source={source}
      style={style}
      testID={testID}
      transition={0}
    />
  );
}
