import { useState } from 'react';
import { Text, View } from 'react-native';

import { TapPressable as Pressable } from '@/components/tap-pressable';
import { buttons, makeStyles, radius, spacing, type } from '@/theme';

const tips = [
  ['Hear the phrase', 'Tap Listen to hear Asha again. Try 0.75× to slow her down or Translate to see the meaning.'],
  ['Try it out loud', 'Say “Namaste” for hello. In a speaking exercise, tap the keyboard to type instead. Skip brings the phrase back for practice.'],
  ['Reply to Asha', 'Read the conversation and tap the missing word. For “hello”, look for नमस्ते (Namaste).'],
  ['Find your way back', 'Open Today to continue your lesson. Use Phrases to review words, Asha for conversation and Progress to see your practice.'],
];

export function PracticeTutorial() {
  const styles = useStyles();
  const [index, setIndex] = useState(-1);
  const tip = tips[index];
  const last = index === tips.length - 1;

  return (
    <View style={styles.container}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: !!tip }}
        onPress={() => setIndex(tip ? -1 : 0)} style={buttons.quiet}>
        <Text style={styles.link}>{tip ? 'Close tutorial' : 'How to practice with Asha'}</Text>
      </Pressable>
      {tip ? (
        <View style={styles.panel}>
          <View accessible accessibilityLiveRegion="polite">
            <Text style={styles.count}>Lesson tutorial · {index + 1} of {tips.length}</Text>
            <Text style={styles.title}>{tip[0]}</Text>
            <Text style={styles.body}>{tip[1]}</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => setIndex(last ? -1 : index + 1)} style={buttons.secondary}>
            <Text style={buttons.secondaryText}>{last ? 'Finish tutorial' : 'Next tip'}</Text>
          </Pressable>
          {index > 0 ? (
            <Pressable accessibilityRole="button" onPress={() => setIndex(index - 1)} style={buttons.quiet}>
              <Text style={styles.link}>Previous tip</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  container: { gap: spacing.xs },
  panel: { backgroundColor: c.brandSoft, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  count: { ...type.caption, color: c.brandText },
  title: { ...type.headline, color: c.ink, marginVertical: spacing.xs },
  body: { ...type.body, color: c.ink },
  link: { ...buttons.quietText, flexShrink: 1, textAlign: 'center' },
}));
