import { ChevronDown } from 'lucide-react-native';
import { useMemo, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { TapPressable } from '@/components/tap-pressable';
import { layout, makeStyles, radius, spacing, useTheme, type } from '@/theme';

type MinimizeProps = {
  onPress: () => void;
};

/** Header control that shrinks the live conversation into the floating bubble. */
export function AshaMinimizeButton({ onPress }: MinimizeProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <TapPressable
      accessibilityHint="Keeps your conversation with Asha on screen while you browse."
      accessibilityLabel="Minimize Asha"
      accessibilityRole="button"
      hitSlop={8}
      onPress={onPress}
      style={styles.minimizeButton}
      testID="asha-minimize"
    >
      <ChevronDown accessibilityLabel="Minimize Asha" accessible={false} color={colors.ink} size={18} strokeWidth={2.4} />
    </TapPressable>
  );
}

type SwipeProps = {
  children: ReactNode;
  onMinimize: () => void;
};

/** Swipe down on Asha's header to minimize. Small moves still scroll the conversation. */
export function AshaSwipeToMinimize({ children, onMinimize }: SwipeProps) {
  const pan = useMemo(() => Gesture.Pan()
    .runOnJS(true)
    .activeOffsetY(24)
    .failOffsetX([-40, 40])
    .onEnd((event) => {
      if (event.translationY > 80) onMinimize();
    }), [onMinimize]);
  return <GestureDetector gesture={pan}>{children}</GestureDetector>;
}

type CoverProps = {
  onExpand: () => void;
  statusLabel: string;
};

/** Resting state on Asha's screen while she is floating over the rest of the app. */
export function AshaMinimizedCover({ onExpand, statusLabel }: CoverProps) {
  const styles = useStyles();
  return (
    <View style={styles.cover} testID="asha-minimized-cover">
      <Text style={styles.kicker}>{statusLabel}</Text>
      <Text accessibilityRole="header" style={styles.title}>Asha is still with you</Text>
      <Text style={styles.body}>She stays in the bubble while you look around. Tap it to come back to this conversation.</Text>
      <TapPressable accessibilityLabel="Bring Asha back" accessibilityRole="button" onPress={onExpand} style={styles.returnButton}>
        <Text style={styles.returnText}>Bring Asha back</Text>
      </TapPressable>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  minimizeButton: {
    width: layout.touchTarget,
    height: layout.touchTarget,
    minWidth: layout.touchTarget,
    minHeight: layout.touchTarget,
    borderRadius: radius.pill,
    borderCurve: 'continuous',
    borderColor: c.line,
    borderWidth: 1,
    backgroundColor: c.paperRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cover: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 4,
    backgroundColor: c.background,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
  },
  kicker: { ...type.eyebrow, color: c.brandText },
  title: { ...type.display, color: c.ink, textAlign: 'center' },
  body: { ...type.body, maxWidth: 300, color: c.muted, textAlign: 'center' },
  returnButton: {
    minHeight: 48,
    marginTop: spacing.sm,
    borderRadius: radius.pill,
    borderCurve: 'continuous',
    backgroundColor: c.brand,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  returnText: { ...type.label, color: c.white },
}));
