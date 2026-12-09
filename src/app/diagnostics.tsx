import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getObservabilitySnapshot, type ObservabilityEvent, type ObservabilitySnapshot } from '@/lib/observability';
import { makeStyles, radius, spacing, useSharedStyles, type } from '@/theme';

/** Plain names for the counters, so support screenshots read as sentences rather than event ids. */
const eventLabels: Record<ObservabilityEvent, string> = {
  app_opened: 'Times Bolo opened',
  onboarding_completed: 'Setup finished',
  scene_started: 'Lessons started',
  scene_completed: 'Lessons finished',
  consent_viewed: 'Privacy notice shown',
  consent_accepted: 'Asha coaching turned on',
  consent_declined: 'Asha coaching declined',
  voice_connection_succeeded: 'Live voice connected',
  voice_connection_failed: 'Live voice failed to connect',
  ai_request_succeeded: 'Asha replies received',
  ai_request_failed: 'Asha replies that failed',
  review_completed: 'Reviews finished',
  retention_day_1: 'Came back the next day',
  retention_day_7: 'Came back a week later',
  runtime_error: 'App errors caught',
  live_tools_declared: 'Live voice calls with correction tool enabled',
  live_delegation_received: 'Live voice handoffs received',
  live_response_event_received: 'Live voice delegated items received',
  live_tool_call_received: 'Live voice tool calls received',
  live_correction_tool_executed: 'Live voice corrections shown by tool',
  live_correction_tool_rejected: 'Live voice corrections rejected by tool',
  live_correction_stored: 'Live voice corrections stored',
  live_snapshot_with_corrections: 'Live voice snapshots saved with corrections',
};

export default function DiagnosticsScreen() {
  const styles = useStyles();
  const sharedStyles = useSharedStyles();
  const insets = useSafeAreaInsets();
  const [snapshot, setSnapshot] = useState<ObservabilitySnapshot>({ days: {} });
  const [loading, setLoading] = useState(true);
  useFocusEffect(useCallback(() => {
    let active = true;
    setLoading(true);
    void getObservabilitySnapshot().then((value) => {
      if (active) {
        setSnapshot(value);
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, []));
  const rows = Object.entries(snapshot.days).sort(([a], [b]) => b.localeCompare(a));

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[styles.content, Platform.OS === 'android' && { paddingBottom: spacing.xxl + insets.bottom }]}
      style={sharedStyles.screen}
      testID="diagnostics-scroll"
    >
      <View style={styles.notice}>
        <Text style={styles.title}>Content-free, local diagnostics</Text>
        <Text style={styles.body}>Bolo stores only daily event counts and total request duration for up to 30 days. It never puts messages, transcripts, audio, phrases, identifiers, or error text in these counters. Nothing here is uploaded.</Text>
      </View>
      {loading ? <Text accessibilityLiveRegion="polite" style={styles.empty}>Loading private diagnostics…</Text> : rows.length ? rows.map(([day, events]) => (
        <View key={day} style={styles.card}>
          <Text style={styles.day}>{new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</Text>
          {Object.entries(events).map(([event, counter]) => (
            <View key={event} style={styles.row}><Text style={styles.event}>{eventLabels[event as ObservabilityEvent] ?? event.replaceAll('_', ' ')}</Text><Text style={styles.count}>{counter?.count ?? 0}{counter?.totalDurationMs && counter.count > 0 ? ` · ${Math.round(counter.totalDurationMs / counter.count)} ms avg` : ''}</Text></View>
          ))}
        </View>
      )) : <Text style={styles.empty}>No diagnostics recorded yet.</Text>}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.lg },
  notice: { backgroundColor: c.paper, borderColor: c.line, borderWidth: 1, borderRadius: radius.lg, borderCurve: 'continuous', padding: spacing.lg, gap: spacing.sm },
  title: { ...type.headline, color: c.ink },
  body: { ...type.caption, color: c.muted },
  card: { backgroundColor: c.paper, borderColor: c.line, borderWidth: 1, borderRadius: radius.lg, borderCurve: 'continuous', padding: spacing.lg, gap: spacing.sm },
  day: { ...type.caption, color: c.brandDark, fontWeight: '700' },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.sm },
  event: { ...type.caption, color: c.ink, fontWeight: '700' },
  count: { ...type.caption, color: c.muted },
  empty: { ...type.body, color: c.muted, textAlign: 'center', padding: spacing.xl },
}));
