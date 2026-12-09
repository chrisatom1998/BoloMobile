import { ChevronRight } from 'lucide-react-native';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { TapPressable as Pressable } from '@/components/tap-pressable';
import {
  pronunciationCategories,
  pronunciationPhrases,
  type PronunciationCategoryId,
  type PronunciationPhrase,
} from '@/data/pronunciation-phrases';
import { hapticSelect } from '@/lib/haptics';
import { MASTERY_THRESHOLDS, masteryLevel, pronunciationStats, type PhraseProgress, type PronunciationProgress } from '@/lib/pronunciation-progress';
import { hindiType, layout, makeStyles, maxContentWidth, radius, spacing, type, useTheme } from '@/theme';

type Filter = 'all' | PronunciationCategoryId;

const filters: { id: Filter; name: string }[] = [{ id: 'all', name: 'All' }, ...pronunciationCategories];
const phraseIds = pronunciationPhrases.map((phrase) => phrase.id);

function masteryLabel(record: PhraseProgress | undefined) {
  if (!record || record.attempts === 0 || record.best === null) return 'Not practiced yet';
  return `Best ${record.kind === 'self' ? 'self-score' : 'score'} ${record.best} percent`;
}

function Mastery({ record }: { record: PhraseProgress | undefined }) {
  const styles = useStyles();
  const level = masteryLevel(record);
  const practiced = Boolean(record && record.attempts > 0 && record.best !== null);
  return (
    <View accessible accessibilityLabel={masteryLabel(record)} style={styles.mastery}>
      <View style={styles.dots}>
        {MASTERY_THRESHOLDS.map((threshold, index) => <View key={threshold} style={[styles.dot, index < level && styles.dotOn]} />)}
      </View>
      <Text style={practiced ? styles.masteryScore : styles.masteryNew}>{practiced ? `${record?.best}%` : 'New'}</Text>
      {practiced && record?.kind === 'self' ? <Text style={styles.masteryKind}>self</Text> : null}
    </View>
  );
}

type Props = {
  progress: PronunciationProgress;
  saveFailed?: boolean;
  onSelect: (phrase: PronunciationPhrase) => void;
};

/** The 30 phrases grouped by category, each with its best score and mastery dots. */
export function PronunciationList({ progress, saveFailed = false, onSelect }: Props) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [filter, setFilter] = useState<Filter>('all');
  const stats = pronunciationStats(progress, phraseIds);
  const visibleCategories = pronunciationCategories.filter((category) => filter === 'all' || filter === category.id);

  return (
    <ScrollView contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic" testID="pronunciation-list">
      <View style={styles.inner}>
        <Text style={styles.intro}>Pick a phrase, hear it, say it, and see how each word landed.</Text>
        <View accessible accessibilityLabel={`${stats.practiced} of ${stats.total} phrases practiced. Average best ${stats.averageBest === null ? 'not available yet' : `${stats.averageBest} percent`}.`} style={styles.stats} testID="pronunciation-stats">
          <View style={styles.stat}>
            <Text style={styles.statValue}>{stats.practiced}/{stats.total}</Text>
            <Text style={styles.statLabel}>practiced</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.stat}>
            <Text style={styles.statValue}>{stats.averageBest === null ? '–' : `${stats.averageBest}%`}</Text>
            <Text style={styles.statLabel}>average best</Text>
          </View>
        </View>
        {saveFailed ? <Text accessibilityRole="alert" style={styles.saveWarning}>Bolo could not save your latest score on this device. Check available storage.</Text> : null}

        <ScrollView accessibilityLabel="Phrase category" contentContainerStyle={styles.chips} horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
          {filters.map((option) => {
            const selected = option.id === filter;
            return (
              <Pressable
                accessibilityLabel={`Category: ${option.name}`}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                key={option.id}
                onPress={() => {
                  hapticSelect();
                  setFilter(option.id);
                }}
                style={[styles.chip, selected && styles.chipSelected]}
              >
                <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{option.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {visibleCategories.map((category) => (
          <View key={category.id} style={styles.section}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>{category.name}</Text>
            <View style={styles.card}>
              {pronunciationPhrases.filter((phrase) => phrase.cat === category.id).map((phrase, index) => (
                <Pressable
                  accessibilityHint="Opens pronunciation practice"
                  accessibilityRole="button"
                  key={phrase.id}
                  onPress={() => onSelect(phrase)}
                  style={[styles.row, index > 0 && styles.rowDivider]}
                  testID={`pronunciation-row-${phrase.id}`}
                >
                  <View style={styles.rowText}>
                    <Text accessibilityLanguage="hi-IN" style={styles.hindi}>{phrase.hi}</Text>
                    <Text style={styles.romanized}>{phrase.ro}</Text>
                    <Text style={styles.english}>{phrase.en}</Text>
                  </View>
                  <Mastery record={progress[phrase.id]} />
                  <ChevronRight color={colors.mutedSoft} size={layout.chevronIconSize} />
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  content: { paddingHorizontal: spacing.gutter, paddingTop: spacing.md, paddingBottom: spacing.xxl },
  inner: { width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', gap: spacing.lg },
  intro: { ...type.body, color: c.muted },
  stats: { flexDirection: 'row', alignItems: 'center', backgroundColor: c.brandSoft, borderRadius: radius.lg, borderCurve: 'continuous', paddingVertical: spacing.md, paddingHorizontal: spacing.lg },
  stat: { flex: 1, gap: spacing.xs },
  statDivider: { width: 1, alignSelf: 'stretch', backgroundColor: c.line, marginHorizontal: spacing.lg },
  statValue: { ...type.headline, color: c.ink, fontVariant: ['lining-nums', 'tabular-nums'] },
  statLabel: { ...type.caption, color: c.muted },
  saveWarning: { ...type.caption, color: c.danger },
  chipRow: { flexGrow: 0 },
  chips: { gap: spacing.sm, paddingRight: spacing.lg },
  chip: { minHeight: layout.touchTarget, justifyContent: 'center', borderRadius: radius.pill, borderCurve: 'continuous', borderWidth: 1, borderColor: c.lineStrong, backgroundColor: c.paper, paddingHorizontal: spacing.md },
  chipSelected: { backgroundColor: c.ink, borderColor: c.ink },
  chipText: { ...type.label, color: c.ink },
  chipTextSelected: { color: c.white },
  section: { gap: spacing.sm },
  sectionTitle: { ...type.headline, color: c.ink },
  card: { backgroundColor: c.paper, borderColor: c.line, borderWidth: 1, borderRadius: radius.lg, borderCurve: 'continuous', overflow: 'hidden' },
  row: { minHeight: layout.nextRowMinHeight, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, paddingHorizontal: spacing.lg },
  rowDivider: { borderTopWidth: 1, borderTopColor: c.line },
  rowText: { flex: 1, gap: spacing.xs },
  hindi: { ...hindiType(20), color: c.ink },
  romanized: { ...type.caption, color: c.muted },
  english: { ...type.caption, color: c.mutedSoft },
  mastery: { alignItems: 'flex-end', gap: spacing.xs, minWidth: spacing.xxl + spacing.lg },
  dots: { flexDirection: 'row', gap: spacing.xs },
  dot: { width: spacing.sm, height: spacing.sm, borderRadius: radius.pill, backgroundColor: c.track },
  dotOn: { backgroundColor: c.forest },
  masteryScore: { ...type.caption, color: c.ink, fontWeight: '700', fontVariant: ['lining-nums', 'tabular-nums'] },
  masteryNew: { ...type.caption, color: c.mutedSoft },
  masteryKind: { ...type.caption, color: c.mutedSoft },
}));
