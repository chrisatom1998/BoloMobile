import { Tabs } from 'heroui-native/tabs';
import { Pressable, Text, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';

import { useLargeTextLayout } from '@/hooks/use-large-text-layout';
import { hapticSelect } from '@/lib/haptics';
import { makeStyles, spacing, type, radius } from '@/theme';

export type SegmentOption<T extends string> = {
  accessibilityLabel?: string;
  label: string;
  value: T;
};

type SegmentedControlProps<T extends string> = {
  accessibilityLabel: string;
  /** Reflows dense choices into one or two balanced columns instead of one cramped row. */
  columnCount?: 1 | 2;
  compact?: boolean;
  disabled?: boolean;
  disabledHint?: string;
  onValueChange: (value: T) => void;
  options: readonly SegmentOption<T>[];
  /** Forces a full-width vertical list for dense choices on narrow screens. */
  stacked?: boolean;
  /** Reflows options into full-width rows when a compact segmented row cannot safely fit Dynamic Type. */
  stackedAtLargeText?: boolean;
  /** Caps Dynamic Type on the option labels. */
  maxFontSizeMultiplier?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** `dark` restyles the control for night-coloured screens such as Asha. */
  tone?: 'light' | 'dark';
  value: T;
};

/**
 * A single, accessible HeroUI Native segmented control used for small, mutually
 * exclusive choices throughout Bolo. The control deliberately keeps its values
 * external so learner settings and realtime state remain the source of truth.
 */
export function SegmentedControl<T extends string>({
  accessibilityLabel,
  columnCount,
  compact = false,
  disabled = false,
  disabledHint,
  onValueChange,
  options,
  stacked = false,
  stackedAtLargeText = false,
  maxFontSizeMultiplier,
  style,
  testID,
  tone = 'light',
  value,
}: SegmentedControlProps<T>) {
  const styles = useStyles();
  const dark = tone === 'dark';
  // Keep each trigger mounted when Dynamic Type changes, but measure its label again.
  const { fontScale } = useWindowDimensions();
  const largeTextLayout = useLargeTextLayout();
  const usesStackedLayout = stacked || columnCount === 1 || (stackedAtLargeText && largeTextLayout);
  const usesTwoColumnLayout = columnCount === 2 && !usesStackedLayout;

  function select(nextValue: T) {
    // A selection tick on change matches UISegmentedControl; re-tapping the current segment stays silent.
    if (nextValue !== value) hapticSelect();
    onValueChange(nextValue);
  }

  if (usesStackedLayout) {
    return (
      <View accessibilityLabel={accessibilityLabel} accessibilityRole="tablist" style={[styles.stackedList, style]} testID={testID}>
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <Pressable
              accessibilityHint={disabled ? disabledHint : undefined}
              accessibilityLabel={`${accessibilityLabel}: ${option.accessibilityLabel ?? option.label}`}
              accessibilityRole="tab"
              accessibilityState={{ disabled, selected }}
              disabled={disabled}
              key={option.value}
              onPress={() => select(option.value)}
              style={({ pressed }) => [styles.stackedTrigger, dark && styles.stackedTriggerDark, selected && (dark ? styles.stackedTriggerSelectedDark : styles.stackedTriggerSelected), disabled && styles.stackedTriggerDisabled, pressed && !disabled && styles.stackedTriggerPressed]}
            >
              <Text key={fontScale} maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.stackedLabel, dark && styles.labelDark, selected && (dark ? styles.labelSelectedDark : styles.stackedLabelSelected), disabled && !selected && (dark ? styles.labelDisabledDark : styles.labelDisabled)]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    );
  }

  if (usesTwoColumnLayout) {
    const optionRows = Array.from(
      { length: Math.ceil(options.length / 2) },
      (_, rowIndex) => options.slice(rowIndex * 2, rowIndex * 2 + 2),
    );

    return (
      <View accessibilityLabel={accessibilityLabel} accessibilityRole="tablist" style={[styles.stackedList, style]} testID={testID}>
        {optionRows.map((row, rowIndex) => (
          <View
            key={row.map((option) => option.value).join('-')}
            style={styles.optionRow}
            testID={testID ? `${testID}-row-${rowIndex + 1}` : undefined}
          >
            {row.map((option) => {
              const selected = value === option.value;
              return (
                <Pressable
                  accessibilityHint={disabled ? disabledHint : undefined}
                  accessibilityLabel={`${accessibilityLabel}: ${option.accessibilityLabel ?? option.label}`}
                  accessibilityRole="tab"
                  accessibilityState={{ disabled, selected }}
                  disabled={disabled}
                  key={option.value}
                  onPress={() => select(option.value)}
                  style={({ pressed }) => [
                    styles.stackedTrigger,
                    styles.twoColumnTrigger,
                    dark && styles.stackedTriggerDark,
                    selected && (dark ? styles.stackedTriggerSelectedDark : styles.stackedTriggerSelected),
                    disabled && styles.stackedTriggerDisabled,
                    pressed && !disabled && styles.stackedTriggerPressed,
                  ]}
                >
                  <Text key={fontScale} maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.stackedLabel, dark && styles.labelDark, selected && (dark ? styles.labelSelectedDark : styles.stackedLabelSelected), disabled && !selected && (dark ? styles.labelDisabledDark : styles.labelDisabled)]}>{option.label}</Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    );
  }

  return (
    <Tabs
      onValueChange={(nextValue) => select(nextValue as T)}
      style={style}
      testID={testID}
      value={value}
      variant="primary"
    >
      <Tabs.List accessibilityLabel={accessibilityLabel} style={[styles.list, compact && styles.listCompact, dark && styles.listDark, disabled && styles.listDisabled]}>
        <Tabs.Indicator pointerEvents="none" style={[styles.indicator, compact && styles.indicatorCompact, dark && styles.indicatorDark]} />
        {options.map((option) => (
          <Tabs.Trigger
            accessibilityHint={disabled ? disabledHint : undefined}
            accessibilityLabel={`${accessibilityLabel}: ${option.accessibilityLabel ?? option.label}`}
            accessibilityRole="tab"
            isDisabled={disabled}
            key={option.value}
            style={[styles.trigger, compact && styles.triggerCompact]}
            value={option.value}
          >
            {({ isSelected }) => (
              <Tabs.Label key={fontScale} maxFontSizeMultiplier={maxFontSizeMultiplier} numberOfLines={maxFontSizeMultiplier ? 1 : 2} style={[styles.label, dark && styles.labelDark, isSelected && (dark ? styles.labelSelectedDark : styles.labelSelected), disabled && !isSelected && (dark ? styles.labelDisabledDark : styles.labelDisabled)]}>
                {option.label}
              </Tabs.Label>
            )}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
    </Tabs>
  );
}

const useStyles = makeStyles((c) => ({
  list: {
    alignSelf: 'stretch',
    minHeight: 52,
    overflow: 'hidden',
    borderRadius: radius.md,
    borderCurve: 'continuous',
    borderColor: c.line,
    borderWidth: 1,
    backgroundColor: c.paper,
    padding: spacing.xs,
    boxShadow: '0 3px 10px rgba(0, 0, 0, 0.04)',
  },
  listCompact: {
    minHeight: 50,
    borderRadius: radius.md,
    padding: spacing.xs,
  },
  listDisabled: {
    opacity: 0.55,
  },
  trigger: {
    zIndex: 1,
    minWidth: 0,
    minHeight: 44,
    flex: 1,
    borderRadius: radius.sm,
    borderCurve: 'continuous',
    paddingHorizontal: spacing.sm,
  },
  triggerCompact: {
    minHeight: 44,
    borderRadius: radius.sm,
  },
  indicator: {
    borderRadius: radius.sm,
    borderCurve: 'continuous',
    backgroundColor: c.neutralSurface,
    boxShadow: '0 2px 5px rgba(0, 0, 0, 0.15)',
  },
  indicatorCompact: {
    borderRadius: radius.sm,
  },
  label: { ...type.label, color: c.muted, textAlign: 'center' },
  labelSelected: {
    color: c.neutralSurfaceText,
  },
  labelDisabled: {
    color: c.mutedSoft,
  },
  stackedList: {
    alignSelf: 'stretch',
    gap: spacing.sm,
  },
  optionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  stackedTrigger: {
    minHeight: 48,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    borderColor: c.line,
    borderWidth: 1,
    backgroundColor: c.paper,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  twoColumnTrigger: {
    flex: 1,
  },
  stackedTriggerSelected: {
    borderColor: c.neutralSurface,
    backgroundColor: c.neutralSurface,
  },
  stackedTriggerDisabled: {
    opacity: 0.45,
  },
  stackedTriggerPressed: {
    opacity: 0.82,
  },
  stackedLabel: { ...type.caption, color: c.muted, textAlign: 'center', fontWeight: '700' },
  stackedLabelSelected: {
    color: c.neutralSurfaceText,
  },
  listDark: {
    borderColor: c.nightLine,
    backgroundColor: c.nightSurface,
    boxShadow: 'none',
  },
  indicatorDark: {
    backgroundColor: c.gold,
    boxShadow: 'none',
  },
  labelDark: {
    color: c.heroSubtle,
  },
  labelSelectedDark: {
    color: c.ink,
  },
  labelDisabledDark: {
    color: c.heroSubtle,
  },
  stackedTriggerDark: {
    borderColor: c.nightLine,
    backgroundColor: c.nightSurface,
  },
  stackedTriggerSelectedDark: {
    borderColor: c.gold,
    backgroundColor: c.gold,
  },
}));
