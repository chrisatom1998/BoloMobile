import { Send } from 'lucide-react-native';
import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Text, TextInput, useWindowDimensions, View } from 'react-native';

import type { createLiveStyles } from '@/app/(tabs)/live';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { layout, spacing, type, useTheme } from '@/theme';

type Props = {
  disabled: boolean;
  /** True only after the learner message and Asha reply have been accepted. */
  onSend: (text: string) => Promise<boolean>;
  styles: ReturnType<typeof createLiveStyles>;
};

const webWrapping = { minWidth: 0, fieldSizing: 'content' } as const;

export type LiveComposerHandle = {
  focus: () => void;
  keepUnsent: (text: string) => void;
};

/**
 * Owns the typed message draft so a keystroke re-renders only the composer,
 * leaving the animated hero and the chat list untouched.
 */
export const LiveComposer = memo(forwardRef<LiveComposerHandle, Props>(function LiveComposer({ disabled, onSend, styles }, ref) {
  const { colors } = useTheme();
  const { fontScale, width } = useWindowDimensions();
  const inputRef = useRef<TextInput>(null);
  const composerScale = Math.min(fontScale, layout.composerFontScaleCap);
  const accessibilityComposer = fontScale >= layout.accessibilityFontScale;
  const composerPad = spacing.lg + spacing.lg + layout.composerLineSlack;
  // Match the 52pt mic and send circles at default font scale while growing smoothly
  // for larger Dynamic Type and reserving three lines at accessibility sizes.
  const singleLineMinHeight = Math.max(52, Math.ceil(type.body.lineHeight * composerScale) + spacing.md * 2 + 2);
  const composerMinHeight = accessibilityComposer
    ? type.body.lineHeight * composerScale * layout.composerLines + composerPad
    : singleLineMinHeight;
  const composerMaxHeight = Math.max(composerMinHeight, type.body.lineHeight * composerScale * layout.composerLines + composerPad);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const draftRevisionRef = useRef(0);
  const mountedRef = useRef(true);
  useImperativeHandle(ref, () => ({
    focus() {
      inputRef.current?.focus();
    },
    keepUnsent(text) {
      if (mountedRef.current) setInput((current) => current || text);
    },
  }), []);
  const locked = disabled || sending;
  const sendDisabled = locked || !input.trim();

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const changeInput = useCallback((text: string) => {
    draftRevisionRef.current += 1;
    setInput(text);
  }, []);

  const send = useCallback(async () => {
    const text = input.trim();
    if (disabled || sendingRef.current || !text) return;
    sendingRef.current = true;
    setSending(true);
    const revision = draftRevisionRef.current;
    try {
      const accepted = await onSend(text);
      // Keep the draft through failures, and never clear a newer native edit.
      if (accepted && mountedRef.current && draftRevisionRef.current === revision) setInput('');
    } catch {
      // The screen reports the request error; the original draft stays available.
    } finally {
      sendingRef.current = false;
      if (mountedRef.current) setSending(false);
    }
  }, [disabled, input, onSend]);

  const submit = useCallback(() => { void send(); }, [send]);

  const nearLimit = input.length >= 420;
  // Web field-sizing includes soft wraps. Keep rows for browsers that only size
  // textareas by explicit line breaks.
  const webRows = Math.min(
    layout.composerLines,
    Math.max(accessibilityComposer ? layout.composerLines : 1, input.split('\n').length),
  );

  return (
    <View style={styles.composerField}>
      {nearLimit ? (
        <Text accessibilityLabel={`${input.length} of 500 characters`} style={[styles.charCount, input.length >= 500 && styles.charCountLimit]}>
          {input.length}/500
        </Text>
      ) : null}
      <View style={styles.inputRow}>
        <TextInput
          ref={inputRef}
          accessibilityHint="Type in English or Hindi. Return starts a new line; use Send to send."
          accessibilityLabel="Message Asha"
          editable={!locked}
          enterKeyHint="enter"
          maxLength={500}
          multiline
          onChangeText={changeInput}
          maxFontSizeMultiplier={layout.composerFontScaleCap}
          placeholder={width < 390 || fontScale > 1.1 ? 'Ask Asha…' : 'Ask in English or Hindi…'}
          placeholderTextColor={colors.muted}
          {...(Platform.OS === 'web' ? ({ rows: webRows } as object) : {})}
          style={[
            styles.input,
            { maxHeight: composerMaxHeight, minHeight: composerMinHeight },
            Platform.OS === 'web' && webWrapping,
            locked && styles.inputDisabled,
          ]}
          submitBehavior="newline"
          testID="message-asha-input"
          value={input}
        />
        <Pressable
          accessibilityLabel="Send message"
          accessibilityRole="button"
          accessibilityState={{ disabled: sendDisabled, busy: sending }}
          disabled={sendDisabled}
          onPress={submit}
          style={[styles.sendButton, sendDisabled && !sending && styles.disabled]}
          testID="send-asha-message"
        >
          {sending ? <ActivityIndicator color={colors.white} size="small" /> : <Send color={colors.white} size={20} />}
        </Pressable>
      </View>
    </View>
  );
}));
