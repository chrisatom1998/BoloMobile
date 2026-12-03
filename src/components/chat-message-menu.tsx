import { useCallback, useEffect, useRef } from 'react';
import { Modal, Platform, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSheetDismiss } from '@/components/sheet-exit';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { makeStyles, radius, spacing, type } from '@/theme';

export type ChatMessageMenuItem = {
  key: string;
  label: string;
  /** Screen-reader name when the visible label is not unique across the thread. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  detail?: string;
  detailLanguage?: string;
  disabled?: boolean;
  destructive?: boolean;
  onPress: () => void;
};

/**
 * Small accessible action sheet for a chat bubble's secondary actions. A real
 * in-app Modal rather than `showAppAlert`, which on web chains window.confirm
 * dialogs. Every item is a 48pt button; the backdrop and Cancel both close it.
 *
 * Selected actions run only after the Modal finishes dismissing so iOS UIKit
 * never drops a follow-up Modal (`WordDefinitionSheet`, `TranscriptPhrasePicker`)
 * or `Alert` presented while this sheet is still closing.
 */
export function ChatMessageMenu({
  items,
  onClose,
  onDismissed,
  reducedMotion,
  testID = 'chat-message-menu',
  title,
  visible,
}: {
  items: ChatMessageMenuItem[];
  onClose: () => void;
  /** Fires once the close animation has finished and the sheet can unmount. */
  onDismissed?: () => void;
  reducedMotion: boolean;
  testID?: string;
  title: string;
  visible: boolean;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const pendingActionRef = useRef<(() => void) | null>(null);
  // Keep at least 15% of the viewport (and the top safe area) visible above the
  // sheet so long candidate lists or large accessibility text scroll instead of clipping.
  const sheetMaxHeight = windowHeight > 0
    ? Math.min(Math.round(windowHeight * 0.85), Math.max(0, windowHeight - insets.top - spacing.lg))
    : undefined;

  useEffect(() => {
    if (visible) pendingActionRef.current = null;
  }, [visible]);

  const handleDismissed = useCallback(() => {
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    onDismissed?.();
    action?.();
  }, [onDismissed]);

  const finishDismiss = useSheetDismiss(visible, handleDismissed);

  const dismissWithoutAction = useCallback(() => {
    if (!visible) return;
    pendingActionRef.current = null;
    onClose();
  }, [onClose, visible]);

  return (
    <Modal
      animationType={reducedMotion ? 'none' : 'fade'}
      onDismiss={finishDismiss}
      onRequestClose={dismissWithoutAction}
      supportedOrientations={['portrait', 'landscape']}
      testID={`${testID}-modal`}
      transparent
      visible={visible}
    >
      <View accessibilityViewIsModal style={styles.backdrop} testID={testID}>
        <Pressable accessibilityLabel="Close menu" accessibilityRole="button" onPress={dismissWithoutAction} style={styles.scrim} />
        <View
          style={[
            styles.sheet,
            sheetMaxHeight !== undefined && { maxHeight: sheetMaxHeight },
            { paddingBottom: Math.max(spacing.md, insets.bottom + spacing.sm) },
            Platform.OS === 'web' && styles.sheetWeb,
          ]}
          testID={`${testID}-sheet`}
        >
          <Text accessibilityRole="header" numberOfLines={2} style={styles.title}>{title}</Text>
          <ScrollView
            alwaysBounceVertical={false}
            bounces={false}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
            style={styles.list}
            testID={`${testID}-scroll`}
          >
            {items.map((item) => (
              <Pressable
                accessibilityHint={item.accessibilityHint}
                accessibilityLabel={item.accessibilityLabel ?? item.label}
                accessibilityRole="button"
                accessibilityState={{ disabled: Boolean(item.disabled) }}
                disabled={item.disabled}
                key={item.key}
                onPress={() => {
                  if (item.disabled || !visible || pendingActionRef.current) return;
                  pendingActionRef.current = item.onPress;
                  onClose();
                }}
                style={[styles.item, item.disabled && styles.itemDisabled]}
                testID={`${testID}-${item.key}`}
              >
                <Text style={[styles.itemLabel, item.destructive && styles.itemDestructive]}>{item.label}</Text>
                {item.detail ? (
                  <Text accessibilityLanguage={item.detailLanguage} numberOfLines={2} style={styles.itemDetail}>{item.detail}</Text>
                ) : null}
              </Pressable>
            ))}
          </ScrollView>
          <Pressable accessibilityRole="button" onPress={dismissWithoutAction} style={[styles.item, styles.cancel]} testID={`${testID}-cancel`}>
            <Text style={styles.cancelLabel}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(16, 32, 30, 0.55)' },
  sheet: {
    backgroundColor: c.paperRaised,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderCurve: 'continuous',
    /** Cap the sheet at 85% height as a fallback before window dimensions apply so tall lists scroll. */
    maxHeight: '85%',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    gap: spacing.xs,
  },
  sheetWeb: { alignSelf: 'center', width: '100%', maxWidth: 480 },
  title: { ...type.caption, color: c.muted, marginBottom: spacing.sm, fontWeight: '700', flexShrink: 0 },
  list: { flexGrow: 0, flexShrink: 1 },
  listContent: { gap: spacing.xs },
  item: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.background, gap: 2 },
  itemDisabled: { opacity: 0.45 },
  itemLabel: { ...type.label, color: c.ink },
  itemDestructive: { color: c.danger },
  itemDetail: { ...type.caption, color: c.muted },
  cancel: { marginTop: spacing.sm, backgroundColor: 'transparent', alignItems: 'center' },
  cancelLabel: { ...type.label, color: c.brandText, fontWeight: '700' },
}));
