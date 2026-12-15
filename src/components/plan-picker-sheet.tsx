import { Check, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Animated, Modal, Platform, Pressable as PlainPressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TapPressable as Pressable } from '@/components/tap-pressable';
import { lessonPlans, type LessonPlan } from '@/data/lesson-plans';
import type { EffectiveMotion } from '@/hooks/use-motion-preference';
import type { SceneProgress } from '@/state/app-state-types';
import { createButtonStyles, layout, lift, makeStyles, maxContentWidth, radius, spacing, type NamedStyles, type, useTheme } from '@/theme';

const badgeSize = 32;

/**
 * Today's plan switcher: a sheet that drops from under the Plans chip and lists every plan with
 * its progress. Picking one is the caller's job, so this stays a plain list.
 */
export function PlanPickerSheet({
  currentPlanId,
  motionMode = 'gentle',
  onClose,
  onPick,
  onSeeAll,
  sceneProgress,
  visible,
}: {
  currentPlanId: string;
  motionMode?: EffectiveMotion;
  onClose: () => void;
  onPick: (plan: LessonPlan) => void;
  onSeeAll: () => void;
  sceneProgress: Record<string, SceneProgress>;
  visible: boolean;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [drop] = useState(() => new Animated.Value(1));

  // The panel slides down a little as the scrim fades in. Reduced motion keeps only the fade.
  useEffect(() => {
    if (!visible || motionMode === 'reduced') {
      drop.setValue(1);
      return;
    }
    drop.setValue(0);
    const animation = Animated.timing(drop, { duration: 200, toValue: 1, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [drop, motionMode, visible]);

  return (
    <Modal animationType="fade" onRequestClose={onClose} statusBarTranslucent transparent visible={visible}>
      <View style={styles.root}>
        <PlainPressable accessibilityLabel="Close the list of plans" accessibilityRole="button" onPress={onClose} style={styles.scrim} testID="today-plan-sheet-scrim" />
        <Animated.View
          accessibilityViewIsModal
          aria-modal={Platform.OS === 'web' ? true : undefined}
          role={Platform.OS === 'web' ? 'dialog' : undefined}
          style={[styles.panel, { paddingTop: Math.max(insets.top, spacing.md) + spacing.sm, transform: [{ translateY: drop.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }) }] }]}
          testID="today-plan-sheet"
        >
          <View style={styles.inner}>
            <View style={styles.header}>
              <Text accessibilityRole="header" style={styles.title}>Lesson plans</Text>
              <Pressable accessibilityLabel="Close" accessibilityRole="button" onPress={onClose} style={styles.close} testID="today-plan-sheet-close">
                <X color={colors.ink} size={20} strokeWidth={2.2} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.rows} style={styles.scroll} testID="today-plan-sheet-list">
              {lessonPlans.map((plan) => {
                const total = plan.lessonIds.length;
                const completed = plan.lessonIds.filter((id) => (sceneProgress[id]?.completions ?? 0) > 0).length;
                const current = plan.id === currentPlanId;
                const complete = completed === total;
                const progress = complete ? 'Complete' : completed > 0 ? `${completed} of ${total} lessons` : `${total} lessons`;
                const meta = current ? `On Today · ${progress}` : progress;
                return (
                  <Pressable
                    accessibilityHint={current ? 'Closes the list' : complete ? 'Opens this plan’s lessons to review' : 'Shows this plan on Today'}
                    accessibilityLabel={`Plan ${plan.order}, ${plan.title}, ${meta.replace(' · ', ', ')}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: current }}
                    key={plan.id}
                    onPress={() => onPick(plan)}
                    style={[styles.row, current && styles.rowCurrent]}
                    testID={`today-plan-option-${plan.id}`}
                  >
                    <View style={[styles.badge, complete && styles.badgeComplete, current && !complete && styles.badgeCurrent]}>
                      {complete
                        ? <Check color={colors.ink} size={16} strokeWidth={3} />
                        : <Text maxFontSizeMultiplier={layout.headerFontScaleCap} style={[styles.badgeText, current && styles.badgeTextCurrent]}>{plan.order}</Text>}
                    </View>
                    <View style={styles.copy}>
                      <Text style={styles.rowTitle}>{plan.title}</Text>
                      <Text style={[styles.rowMeta, current && styles.rowMetaCurrent]}>{meta}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
            <Pressable accessibilityHint="Opens every plan, lesson and real-life scene" accessibilityRole="button" onPress={onSeeAll} style={styles.all} testID="today-plan-sheet-all">
              <Text style={styles.allText}>See all lessons</Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c) => {
  const button = createButtonStyles(c);
  return {
    root: { flex: 1 },
    scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: c.scrim },
    // Hangs from the top edge like a pulled-down blind: square top corners, rounded bottom ones.
    panel: { maxHeight: '86%', backgroundColor: c.background, borderBottomLeftRadius: radius.xxl, borderBottomRightRadius: radius.xxl, borderCurve: 'continuous', paddingHorizontal: spacing.gutter, paddingBottom: spacing.sm },
    inner: { width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', flexShrink: 1, gap: spacing.md },
    header: { minHeight: layout.touchTarget, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
    title: { ...type.title, flex: 1, color: c.ink },
    close: { width: layout.touchTarget, height: layout.touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: c.paperRaised, ...lift(c) },
    scroll: { flexGrow: 0, flexShrink: 1 },
    // Room for the row shadows, which the scroll view would otherwise clip.
    rows: { gap: spacing.sm, paddingHorizontal: spacing.xs, paddingVertical: spacing.xs },
    row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radius.lg, borderCurve: 'continuous', backgroundColor: c.paperRaised, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, ...lift(c) },
    rowCurrent: { backgroundColor: c.brandSoft },
    badge: { width: badgeSize, height: badgeSize, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: c.track },
    badgeComplete: { backgroundColor: c.gold },
    badgeCurrent: { backgroundColor: c.brand },
    badgeText: { ...type.caption, fontWeight: '700', color: c.ink, fontVariant: ['lining-nums', 'tabular-nums'] },
    badgeTextCurrent: { color: c.white },
    copy: { minWidth: 0, flex: 1, gap: 2 },
    rowTitle: { ...type.label, color: c.ink },
    rowMeta: { ...type.caption, color: c.muted, fontVariant: ['lining-nums', 'tabular-nums'] },
    rowMetaCurrent: { color: c.brandText },
    all: { ...button.quiet, alignSelf: 'center' },
    allText: button.quietText,
  } satisfies NamedStyles;
});
