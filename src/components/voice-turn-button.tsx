import {
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
} from 'expo-audio';
import { Mic, Square } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, Text, View } from 'react-native';

import { hapticStartRecording, hapticTap, hapticWarning } from '@/lib/haptics';
import { stopSpeaking } from '@/lib/speech';
import { endRealtimeVoiceSession, resetVoiceAudioMode, setVoiceAudioMode } from '@/lib/voice';
import { deleteRecordingUri, readRecordingUri } from '@/lib/recording-file';
import { useVoiceTurnFocusCleanup, useVoiceTurnRecorder } from '@/lib/voice-turn-recorder';
import { makeStyles, radius, spacing, useTheme, type, buttons } from '@/theme';

const MAX_RECORDING_MS = 15_000;
const MAX_BASE64_CHARACTERS = 6_000_000;
const FOREGROUND_EXIT_MESSAGE = 'Pronunciation recording stopped when Bolo left the foreground. Record again when you return.';
const WEB_PERMISSION_MESSAGE = 'Microphone access is required. Allow it in your browser settings and try again.';

type Props = {
  disabled?: boolean;
  idleLabel?: string;
  onActivityChange?: (active: boolean) => void;
  onRecordingReady: (recording: { audioBase64: string; mimeType: string }) => Promise<void>;
  /** `secondary` is the outlined idle look for optional recording (the review sheet). Recording states stay filled. */
  variant?: 'primary' | 'secondary';
};

export function VoiceTurnButton({ disabled = false, idleLabel = 'Speak', onActivityChange, onRecordingReady, variant = 'primary' }: Props) {
  const mountedRef = useRef(true);
  const onActivityChangeRef = useRef(onActivityChange);
  const appStateRef = useRef(AppState.currentState);
  const lifecycleRef = useRef(0);
  const foregroundWaiterRef = useRef<((active: boolean) => void) | null>(null);
  const recordingRef = useRef(false);
  // True only while this recorder has put the shared session in recording mode, so it never
  // resets a session another surface (a minimized live call) still owns.
  const ownsAudioRef = useRef(false);
  const startingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [recordingStartedAt, setRecordingStartedAt] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  const { recorder, recorderState } = useVoiceTurnRecorder(recordingStartedAt);

  const waitForForeground = useCallback((lifecycle: number) => {
    if (!mountedRef.current || lifecycleRef.current !== lifecycle || appStateRef.current === 'background') {
      return Promise.resolve(false);
    }
    if (appStateRef.current !== 'inactive') return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      foregroundWaiterRef.current = resolve;
    });
  }, []);

  const releaseAudio = useCallback(async () => {
    if (!ownsAudioRef.current) return;
    ownsAudioRef.current = false;
    await resetVoiceAudioMode().catch(() => undefined);
  }, []);

  const discardBrowserRecording = useCallback(() => {
    if (!recorder.discard) return;
    lifecycleRef.current += 1;
    foregroundWaiterRef.current?.(false);
    foregroundWaiterRef.current = null;
    recorder.discard();
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    recordingRef.current = false;
    if (mountedRef.current) setRecordingStartedAt(null);
    void releaseAudio();
  }, [recorder, releaseAudio]);
  useVoiceTurnFocusCleanup(discardBrowserRecording);

  const discardActiveRecording = useCallback(async () => {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    try {
      await recorder.stop();
    } catch {
      // The native recorder may already have stopped as the app left the foreground.
    } finally {
      try {
        const uri = recorder.uri;
        if (uri) deleteRecordingUri(uri);
      } catch {
        // Cache cleanup is best-effort while the app is transitioning state.
      } finally {
        await releaseAudio();
        if (mountedRef.current) {
          setRecordingStartedAt(null);
          setError(FOREGROUND_EXIT_MESSAGE);
        }
      }
    }
  }, [recorder, releaseAudio]);

  const finish = useCallback(async () => {
    if (!recordingRef.current) return;
    hapticTap();
    recordingRef.current = false;
    setRecordingStartedAt(null);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    setBusy(true);
    setError('');
    const lifecycle = lifecycleRef.current;
    const isCurrentAttempt = () => mountedRef.current && (!recorder.discard || lifecycleRef.current === lifecycle);
    let recordingUri: string | null = null;
    try {
      try {
        await recorder.stop();
      } finally {
        await releaseAudio();
      }
      const uri = recorder.uri;
      if (!uri) throw new Error('The recording did not produce an audio file.');
      recordingUri = uri;
      const { audioBase64, mimeType } = await readRecordingUri(uri, 'audio/mp4');
      if (audioBase64.length > MAX_BASE64_CHARACTERS) throw new Error('That recording is too long. Try a shorter turn.');
      if (!isCurrentAttempt()) return;
      await onRecordingReady({ audioBase64, mimeType });
    } catch (cause) {
      if (isCurrentAttempt()) setError(cause instanceof Error ? cause.message : 'Bolo could not process that recording.');
    } finally {
      try {
        const uri = recordingUri ?? recorder.uri;
        if (uri) deleteRecordingUri(uri);
      } catch {
        // A failed cache deletion must not leave the recording control busy.
      } finally {
        if (mountedRef.current) setBusy(false);
      }
    }
  }, [onRecordingReady, recorder, releaseAudio]);

  const start = useCallback(async () => {
    if (disabled || busy || recordingRef.current || startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    setError('');
    const lifecycle = lifecycleRef.current;
    let recordingStarted = false;
    const isCurrentAttempt = () => mountedRef.current && lifecycleRef.current === lifecycle;
    try {
      // Notify before cancelling playback. Review retires the hint run from this
      // callback, and the abort resolves the clip as not played immediately after.
      onActivityChangeRef.current?.(true);
      await stopSpeaking();
      if (!isCurrentAttempt()) return;
      // The browser asks for access when it opens the recording stream.
      if (Platform.OS !== 'web') {
        // Asking again on Android opens a permission activity even if access was already granted.
        const existing = Platform.OS === 'android' ? await getRecordingPermissionsAsync() : null;
        if (!isCurrentAttempt()) return;
        const permission = existing && (existing.granted || !existing.canAskAgain)
          ? existing
          : await requestRecordingPermissionsAsync();
        if (!mountedRef.current) return;
        if (!permission.granted) {
          setPermissionDenied(true);
          throw new Error('Microphone access is required. Enable it in your device settings and try again.');
        }
        setPermissionDenied(false);
        if (!isCurrentAttempt() && Platform.OS === 'android' && existing && !existing.granted) {
          setError('Microphone allowed. Tap Record again to start.');
          return;
        }
      }
      if (!await waitForForeground(lifecycle) || !isCurrentAttempt()) return;
      if (recorder.discard) {
        // Request browser permission before ending a minimized call. If access
        // is denied, that call is still usable.
        await recorder.prepareToRecordAsync();
        if (!await waitForForeground(lifecycle) || !isCurrentAttempt()) return;
      }
      // A minimized live call still holds the microphone. End it cleanly first, rather than
      // switching the shared session under a call whose UI would still look connected.
      endRealtimeVoiceSession();
      ownsAudioRef.current = true;
      await setVoiceAudioMode('recording');
      if (!await waitForForeground(lifecycle) || !isCurrentAttempt()) return;
      if (!recorder.discard) {
        await recorder.prepareToRecordAsync();
        if (!await waitForForeground(lifecycle) || !isCurrentAttempt()) return;
      }
      recorder.record();
      recordingStarted = true;
      recordingRef.current = true;
      hapticStartRecording();
      setRecordingStartedAt(Date.now());
      timerRef.current = setTimeout(() => void finish(), MAX_RECORDING_MS);
    } catch (cause) {
      recordingRef.current = false;
      if (mountedRef.current) setRecordingStartedAt(null);
      if (mountedRef.current && (!recorder.discard || isCurrentAttempt())) {
        hapticWarning();
        const webPermissionDenied = Platform.OS === 'web' && cause instanceof Error
          && ['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(cause.name);
        setError(webPermissionDenied ? WEB_PERMISSION_MESSAGE : cause instanceof Error ? cause.message : 'Recording could not start.');
      }
    } finally {
      if (!recordingStarted) {
        recorder.discard?.();
        await releaseAudio();
      }
      startingRef.current = false;
      if (mountedRef.current) setStarting(false);
    }
  }, [busy, disabled, finish, recorder, releaseAudio, waitForForeground]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      lifecycleRef.current += 1;
      foregroundWaiterRef.current?.(false);
      foregroundWaiterRef.current = null;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
      startingRef.current = false;
      const shouldStop = recordingRef.current;
      recordingRef.current = false;
      recorder.discard?.();
      void (async () => {
        try {
          if (shouldStop && !recorder.discard) await recorder.stop();
          const uri = recorder.uri;
          if (uri) deleteRecordingUri(uri);
        } catch {
          // Native cleanup is best-effort during unmount.
        } finally {
          await releaseAudio();
        }
      })();
    };
  }, [recorder, releaseAudio]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      appStateRef.current = nextState;
      if (nextState === 'active') {
        foregroundWaiterRef.current?.(true);
        foregroundWaiterRef.current = null;
        return;
      }
      if (nextState !== 'background') return;
      if (recorder.discard) {
        if ((startingRef.current || recordingRef.current) && mountedRef.current) setError(FOREGROUND_EXIT_MESSAGE);
        discardBrowserRecording();
        return;
      }
      lifecycleRef.current += 1;
      foregroundWaiterRef.current?.(false);
      foregroundWaiterRef.current = null;
      if (startingRef.current && mountedRef.current) setError(FOREGROUND_EXIT_MESSAGE);
      // iOS briefly reports `inactive` for notification banners and Control
      // Center. Preserve the recording through that transient state; only a
      // real background transition discards local microphone data.
      if (recordingRef.current) void discardActiveRecording();
    });
    return () => subscription.remove();
  }, [discardActiveRecording, discardBrowserRecording, recorder]);

  const isRecording = recordingStartedAt !== null || recorderState.isRecording;
  const active = starting || busy || isRecording;

  useEffect(() => {
    onActivityChangeRef.current = onActivityChange;
  }, [onActivityChange]);

  useEffect(() => {
    onActivityChangeRef.current?.(active);
  }, [active]);

  useEffect(() => () => onActivityChangeRef.current?.(false), []);

  const label = starting ? 'Starting…' : busy ? 'Asha is thinking…' : isRecording ? `Stop · ${Math.max(1, Math.ceil(recorderState.durationMillis / 1000))}s` : idleLabel;
  // TalkBack can retain a removed accessibilityValue after the request ends.
  const androidProgress = Platform.OS === 'android' && (starting || busy);
  const unavailable = disabled || busy || starting;
  const styles = useStyles();
  const { colors } = useTheme();
  const quietIdle = variant === 'secondary' && !isRecording && !(busy || starting);

  return (
    <View style={styles.wrapper}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={androidProgress ? label : isRecording ? 'Stop recording' : idleLabel}
        accessibilityState={{ disabled: unavailable, busy: busy || starting }}
        accessibilityValue={!androidProgress && (busy || starting) ? { text: label } : undefined}
        disabled={unavailable}
        onPress={isRecording ? () => void finish() : () => void start()}
        style={[styles.button, quietIdle && styles.secondary, isRecording && styles.recording, (busy || starting) && styles.working, disabled && styles.disabled]}
      >
        {isRecording ? <Square color={colors.white} fill={colors.white} size={17} /> : <Mic color={quietIdle ? colors.ink : colors.white} size={19} />}
        <Text style={[styles.label, quietIdle && styles.labelSecondary]}>{label}</Text>
      </Pressable>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {error && permissionDenied && Platform.OS !== 'web' ? (
        <Pressable accessibilityRole="link" accessibilityLabel="Open Settings to allow microphone access" hitSlop={8} onPress={() => void Linking.openSettings()} style={styles.settingsLink}>
          <Text style={styles.settingsLinkText}>Open Settings</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  wrapper: { gap: spacing.sm },
  button: {
    minHeight: 50,
    borderRadius: radius.pill,
    borderCurve: 'continuous',
    backgroundColor: c.brand,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  // Ink, not red: a red recording state would be hard to tell from the brand-coloured idle button.
  recording: { backgroundColor: c.neutralSurface },
  secondary: { ...buttons.secondary, borderRadius: radius.md },
  labelSecondary: buttons.secondaryText,
  working: { backgroundColor: c.forestDark },
  disabled: { opacity: 0.5 },
  label: { ...type.label, color: c.white, fontWeight: '700' },
  error: { ...type.caption, color: c.danger },
  settingsLink: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
  settingsLinkText: { ...type.label, color: c.brandText, textDecorationLine: 'underline', fontWeight: '700' },
}));
