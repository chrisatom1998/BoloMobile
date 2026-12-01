import { Modal, Platform, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PronunciationRecorder } from '@/components/pronunciation-recorder';
import { useSheetDismiss } from '@/components/sheet-exit';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import type { SavedPhrase, ScriptPreference } from '@/state/app-state-types';
import { buttons, hindiType, makeStyles, radius, spacing, type } from '@/theme';

export type SceneSpeakSheetProps = {
  lessonTitle: string;
  onActivityChange?: (active: boolean) => void;
  onClose: () => void;
  /** Fires once the close animation has finished. */
  onDismissed?: () => void;
  reducedMotion?: boolean;
  scriptPreference?: ScriptPreference;
  target: SavedPhrase;
  visible: boolean;
};

/**
 * On-demand pronunciation practice sheet opened from the lesson feedback tray,
 * keeping the main lesson screen calm and free of stacked post-answer cards.
 */
export function SceneSpeakSheet({
  lessonTitle,
  onActivityChange,
  onClose,
  onDismissed,
  reducedMotion = false,
  scriptPreference = 'both',
  target,
  visible,
}: SceneSpeakSheetProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const finishDismiss = useSheetDismiss(visible, onDismissed);

  return (
    <Modal
      animationType={reducedMotion ? 'fade' : 'slide'}
      onDismiss={finishDismiss}
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible={visible}
    >
      <View style={styles.screen} testID="scene-speak-sheet">
        <View style={[styles.header, Platform.OS === 'android' && { paddingTop: insets.top + spacing.md }]}>
          <View style={styles.headerCopy}>
            <Text style={styles.eyebrow}>Pronunciation</Text>
            <Text accessibilityRole="header" style={styles.title}>Practice speaking</Text>
          </View>
          <Pressable
            accessibilityLabel="Done, close speaking practice"
            accessibilityRole="button"
            onPress={onClose}
            style={styles.closeButton}
            testID="scene-speak-close"
          >
            <Text style={styles.closeText}>Done</Text>
          </Pressable>
        </View>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={[styles.content, Platform.OS === 'android' && { paddingBottom: insets.bottom + spacing.xxl }]}
        >
          <View style={styles.targetCard}>
            <Text style={styles.targetEyebrow}>Say this answer</Text>
            {scriptPreference !== 'latin' ? (
              <Text accessibilityLanguage="hi-IN" style={styles.targetHindi}>{target.hi}</Text>
            ) : null}
            {scriptPreference !== 'devanagari' ? (
              <Text style={scriptPreference === 'latin' ? styles.targetLatinPrimary : styles.targetLatin}>{target.latin}</Text>
            ) : null}
            <Text style={styles.targetMeaning}>{target.en}</Text>
          </View>

          <View testID="scene-pronunciation">
            <PronunciationRecorder lessonTitle={lessonTitle} onActivityChange={onActivityChange} target={target} />
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1, backgroundColor: c.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderBottomColor: c.line,
    borderBottomWidth: 1,
    backgroundColor: c.paperRaised,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  headerCopy: { minWidth: 0, flex: 1, gap: spacing.xs },
  eyebrow: { ...type.eyebrow, color: c.brandText },
  title: { ...type.title, color: c.ink },
  closeButton: { ...buttons.quiet, minWidth: 52 },
  closeText: buttons.quietText,
  content: { gap: spacing.lg, padding: spacing.lg, paddingBottom: spacing.xxl },
  targetCard: {
    gap: spacing.xs,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    borderColor: c.line,
    borderWidth: 1,
    backgroundColor: c.paperRaised,
    padding: spacing.lg,
  },
  targetEyebrow: { ...type.eyebrow, color: c.brandText },
  targetHindi: { ...hindiType(24), color: c.ink },
  targetLatinPrimary: { ...type.title, color: c.ink },
  targetLatin: { ...type.label, color: c.brandText },
  targetMeaning: { ...type.body, color: c.muted },
}));
