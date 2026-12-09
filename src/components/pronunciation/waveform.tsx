import { View } from 'react-native';

import { makeStyles, radius, spacing } from '@/theme';

export const WAVEFORM_BARS = 40;
const BAR_MIN = 3;
const BAR_MAX = 56;

/** Reduces any number of level samples to a fixed number of peaks so the bars always fill the row. */
export function waveformPeaks(levels: readonly number[], bars = WAVEFORM_BARS): number[] {
  if (!levels.length) return [];
  if (levels.length <= bars) return [...levels];
  const peaks: number[] = [];
  for (let bar = 0; bar < bars; bar += 1) {
    const from = Math.floor((bar * levels.length) / bars);
    const to = Math.max(from + 1, Math.floor(((bar + 1) * levels.length) / bars));
    let peak = 0;
    for (let index = from; index < to; index += 1) peak = Math.max(peak, levels[index] ?? 0);
    peaks.push(peak);
  }
  return peaks;
}

type Props = {
  /** Input levels 0..1, oldest first. */
  levels: readonly number[];
  /** Live bars are drawn in the brand colour and hug the right edge as new levels arrive. */
  live?: boolean;
  label: string;
};

/** Microphone level bars: live while recording, then a still picture of the finished attempt. */
export function Waveform({ levels, live = false, label }: Props) {
  const styles = useStyles();
  const peaks = live ? levels.slice(-WAVEFORM_BARS) : waveformPeaks(levels);
  const padding = Math.max(0, WAVEFORM_BARS - peaks.length);
  return (
    <View accessible accessibilityLabel={label} accessibilityRole="image" style={styles.row} testID="pronunciation-waveform">
      {Array.from({ length: padding }, (_, index) => <View key={`pad-${index}`} style={[styles.bar, styles.idle]} />)}
      {peaks.map((level, index) => (
        <View
          key={index}
          style={[styles.bar, live ? styles.live : styles.still, { height: BAR_MIN + Math.min(1, Math.max(0, level)) * (BAR_MAX - BAR_MIN) }]}
        />
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  // Fixed height: the tallest bar plus breathing room, so the card does not jump as levels change.
  row: { height: BAR_MAX + spacing.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 2 },
  bar: { flex: 1, minHeight: BAR_MIN, borderRadius: radius.pill },
  idle: { height: BAR_MIN, backgroundColor: c.track },
  live: { backgroundColor: c.brand },
  still: { backgroundColor: c.lineStrong },
}));
