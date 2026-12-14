import { Check, Eye, EyeOff, Keyboard, Mic, Square, Volume2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Linking, Platform, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { AshaPoseImage } from '@/components/asha-pose-image';
import { Waveform } from '@/components/pronunciation/waveform';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { LARGE_TEXT_FONT_SCALE } from '@/hooks/use-large-text-layout';
import { usePronunciationAttempt } from '@/hooks/use-pronunciation-attempt';
import { hapticSelect } from '@/lib/haptics';
import { scoreTranscript, type Alignment } from '@/lib/pronunciation-score';
import type { ScriptPreference } from '@/state/app-state-types';
import { buttons, hindiType, layout, lift, makeStyles, radius, spacing, type, useTheme } from '@/theme';

const LESSON_PASS_SCORE = 80;

// Adding or dropping "nahin" can reverse the meaning even when the score is high.
function passesLessonPhrase(result: (Alignment & { score: number | null }) | null) {
  return result !== null && result.score !== null && result.score >= LESSON_PASS_SCORE
    && result.extras.length === 0
    && result.words.every(({ status }) => status === 'good' || status === 'close');
}

export type SayItResult = 'correct' | 'incorrect' | 'skipped';
export type SayItDetail = {
  /** How the turn was answered. */
  via: 'voice' | 'typed' | 'self' | 'skip';
  /** What the recognizer heard, or what was typed. */
  heard?: string;
};

type Props = {
  target: { hi: string; latin: string; en: string };
  scriptPreference: ScriptPreference;
  /** No voice can play for this phrase right now. */
  audioDisabled: boolean;
  /** The turn is answered or waiting on something else. */
  disabled: boolean;
  slowRate: number;
  onPlay: (playbackRate: number) => void;
  /** True while the microphone is open, so the lesson can hold other audio back. */
  onActivityChange?: (active: boolean) => void;
  onResolve: (result: SayItResult, detail: SayItDetail) => void;
};

/**
 * The speaking turn. The learner hears the phrase, taps the microphone and says it; the phone's
 * own speech recognition turns that into text and the lesson checks it against the phrase.
 *
 * Nobody is ever stuck here: Skip moves on, the keyboard lets them type it instead, and where
 * nothing can listen (no recognizer, or access refused) they confirm it themselves.
 */
export function SayItTurn({ target, scriptPreference, audioDisabled, disabled, slowRate, onPlay, onActivityChange, onResolve }: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { fontScale, height, width } = useWindowDimensions();
  const stackInput = fontScale >= LARGE_TEXT_FONT_SCALE;
  const shortScreen = height <= 720;
  const [englishHidden, setEnglishHidden] = useState(false);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');
  const resolvedRef = useRef(false);
  const { attempt, liveLevels, microphoneBlock, partial, phase, recognizerReady, reset, retryAfterPermission, start, stop } = usePronunciationAttempt(
    { id: `lesson:${target.hi}`, hi: target.hi, ro: target.latin },
    undefined,
    { saveProgress: false },
  );
  const recording = phase === 'recording';
  const working = phase === 'requesting' || phase === 'processing';
  const micActive = recording || working;
  const locked = disabled;
  // The recognizer ran and heard nothing it could use, or access was refused: offer the self-check.
  const unheard = attempt?.mode === 'self';
  const selfCheckOffered = !recognizerReady || unheard || microphoneBlock !== null;

  useEffect(() => {
    onActivityChange?.(micActive);
  }, [micActive, onActivityChange]);
  useEffect(() => () => onActivityChange?.(false), [onActivityChange]);

  function resolve(result: SayItResult, detail: SayItDetail) {
    if (resolvedRef.current) return;
    resolvedRef.current = true;
    onResolve(result, detail);
  }

  // An automatic score settles the turn. Anything else stays open for another try.
  useEffect(() => {
    if (attempt?.mode !== 'auto' || attempt.score === null || resolvedRef.current) return;
    resolvedRef.current = true;
    onResolve(passesLessonPhrase(attempt) ? 'correct' : 'incorrect', { via: 'voice', heard: attempt.transcript });
  }, [attempt, onResolve]);

  function pressMic() {
    if (locked || working) return;
    if (recording) {
      stop();
      return;
    }
    if (!recognizerReady) {
      confirmSaid();
      return;
    }
    setTyping(false);
    void start();
  }

  function confirmSaid() {
    if (locked) return;
    resolve('correct', { via: 'self' });
  }

  function skip() {
    if (locked) return;
    hapticSelect();
    reset();
    resolve('skipped', { via: 'skip' });
  }

  function submitTyped() {
    const answer = typed.trim();
    if (locked || !answer) return;
    const scored = scoreTranscript({ hi: target.hi, ro: target.latin }, answer);
    resolve(passesLessonPhrase(scored) ? 'correct' : 'incorrect', { via: 'typed', heard: answer });
  }

  const status = phase === 'requesting'
    ? 'Getting the microphone ready…'
    : recording
      ? partial ? `“${partial}”` : 'Listening… say it now.'
      : phase === 'processing'
        ? 'Checking…'
        : microphoneBlock === 'blocked'
          ? 'The microphone and speech recognition are off for Bolo. Turn them on in Settings, or tap “I said it”.'
          : microphoneBlock === 'denied'
            ? 'Bolo needs the microphone and speech recognition to listen. Tap the mic to be asked again, or tap “I said it”.'
            : unheard
              ? 'I couldn’t hear that. Tap the mic to try again, or tap “I said it”.'
              : recognizerReady
                ? retryAfterPermission ? 'Microphone allowed. Tap the mic again to start.' : 'Tap the mic and say it.'
                : 'Say it out loud, then tap the check.';
  const micLabel = recording ? 'Stop and check' : working ? 'Working' : recognizerReady ? 'Start speaking' : 'I said it';

  return (
    <View key={fontScale} style={[styles.container, shortScreen && styles.compactGap]} testID="scene-say-it">
      <View style={[styles.top, shortScreen && styles.compactGap]}>
        <View style={[styles.card, shortScreen && styles.compactCard]}>
          {shortScreen ? null : <AshaPoseImage style={styles.face} />}
          {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={styles.hindi}>{target.hi}</Text> : null}
          {scriptPreference !== 'devanagari' ? <Text style={scriptPreference === 'latin' ? styles.latinOnly : styles.latin}>{target.latin}</Text> : null}
          {englishHidden ? null : <Text style={styles.meaning} testID="scene-say-it-meaning">{target.en}</Text>}
          <View style={styles.chips}>
            <Pressable accessibilityLabel="Hear the phrase" accessibilityRole="button" accessibilityState={{ disabled: audioDisabled || micActive }} disabled={audioDisabled || micActive} hitSlop={4} onPress={() => onPlay(1)} style={[styles.chip, styles.chipBrand, (audioDisabled || micActive) && styles.disabled]} testID="scene-say-it-listen">
              <Volume2 color={colors.brandText} size={15} />
              <Text style={styles.chipBrandText}>Listen</Text>
            </Pressable>
            <Pressable accessibilityLabel="Hear the phrase slowly" accessibilityRole="button" accessibilityState={{ disabled: audioDisabled || micActive }} disabled={audioDisabled || micActive} hitSlop={4} onPress={() => onPlay(slowRate)} style={[styles.chip, styles.chipQuiet, (audioDisabled || micActive) && styles.disabled]} testID="scene-say-it-slow">
              <Text style={styles.chipQuietText}>0.75×</Text>
            </Pressable>
            <Pressable accessibilityLabel={englishHidden ? 'Show the English' : 'Hide the English'} accessibilityRole="button" hitSlop={4} onPress={() => setEnglishHidden((hidden) => !hidden)} style={[styles.chip, styles.chipQuiet]} testID="scene-say-it-english">
              {englishHidden ? <Eye color={colors.ink} size={15} /> : <EyeOff color={colors.ink} size={15} />}
              <Text style={styles.chipInkText}>{englishHidden ? 'Show English' : 'Hide English'}</Text>
            </Pressable>
          </View>
        </View>

        {typing ? (
          <View style={[styles.typeRow, stackInput && styles.typeStack]}>
            <TextInput
              accessibilityLabel="Type the phrase"
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              editable={!locked}
              onChangeText={setTyped}
              onSubmitEditing={submitTyped}
              placeholder="Type it in Hindi or English letters"
              placeholderTextColor={colors.muted}
              returnKeyType="done"
              style={[styles.input, stackInput && styles.inputStacked]}
              testID="scene-say-it-input"
              value={typed}
            />
            <Pressable accessibilityRole="button" accessibilityState={{ disabled: locked || !typed.trim() }} disabled={locked || !typed.trim()} onPress={submitTyped} style={[styles.check, (locked || !typed.trim()) && styles.disabled]} testID="scene-say-it-check">
              <Text style={styles.checkText}>Check</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.listening}>
            <View style={styles.wave}>
              <Waveform label={recording ? 'Live microphone level' : 'Microphone is off'} levels={recording ? liveLevels : []} live={recording} />
            </View>
            <Text accessibilityLiveRegion="polite" style={styles.status} testID="scene-say-it-status">{status}</Text>
            {microphoneBlock === 'blocked' && Platform.OS !== 'web' ? (
              <Pressable accessibilityLabel="Open Settings to allow microphone and speech recognition" accessibilityRole="link" onPress={() => void Linking.openSettings()} style={styles.quiet} testID="scene-say-it-settings">
                <Text style={styles.quietText}>Open Settings</Text>
              </Pressable>
            ) : null}
            {recognizerReady && selfCheckOffered && !micActive ? (
              <Pressable accessibilityHint="Confirms you said the phrase out loud. Nothing is recorded." accessibilityRole="button" accessibilityState={{ disabled: locked }} disabled={locked} onPress={confirmSaid} style={styles.quiet} testID="scene-say-it-self">
                <Check color={colors.brandText} size={16} />
                <Text style={styles.quietText}>I said it</Text>
              </Pressable>
            ) : null}
          </View>
        )}
      </View>

      <View style={[styles.bottom, shortScreen && styles.compactGap]}>
        <View style={[styles.controls, width < 360 && styles.compactGap]}>
          <Pressable accessibilityHint="Moves on without saying it. The phrase comes back in Practice again." accessibilityLabel="Skip speaking" accessibilityRole="button" accessibilityState={{ disabled: locked || micActive }} disabled={locked || micActive} onPress={skip} style={[styles.side, (locked || micActive) && styles.disabled]} testID="scene-say-it-skip">
            <Text maxFontSizeMultiplier={1.3} style={styles.sideText}>Skip</Text>
          </Pressable>
          <Pressable
            accessibilityHint={recognizerReady ? 'Your phone turns what you say into text so Bolo can check it. Bolo does not keep the audio.' : 'Confirms you said the phrase out loud. Nothing is recorded.'}
            accessibilityLabel={micLabel}
            accessibilityRole="button"
            accessibilityState={{ busy: working, disabled: locked || working }}
            disabled={locked || working}
            onPress={pressMic}
            style={[styles.micRing, shortScreen && styles.compactRing, recording && styles.micRingLive, (locked || working) && styles.disabled]}
            testID="scene-say-it-mic"
          >
            <View style={[styles.mic, shortScreen && styles.compactMic, recording && styles.micLive]}>
              {recording ? <Square color={colors.white} fill={colors.white} size={26} /> : recognizerReady ? <Mic color={colors.white} size={34} /> : <Check color={colors.white} size={34} />}
            </View>
          </Pressable>
          <Pressable accessibilityLabel={typing ? 'Close the keyboard' : 'Type it instead'} accessibilityRole="button" accessibilityState={{ disabled: locked || micActive, selected: typing }} disabled={locked || micActive} onPress={() => { hapticSelect(); setTyping((open) => !open); }} style={[styles.side, typing && styles.sideSelected, (locked || micActive) && styles.disabled]} testID="scene-say-it-type">
            <Keyboard color={typing ? colors.white : colors.muted} size={20} />
          </Pressable>
        </View>
        <Text style={styles.footnote}>
          {recognizerReady
            ? 'Your phone turns your voice into text to check it. Bolo keeps no audio.'
            : 'This device can’t listen in, so you check yourself. Nothing is recorded.'}
        </Text>
      </View>
    </View>
  );
}

// The microphone is the one big control of the turn: a 92pt orb inside a soft ring.
const MIC_SIZE = 92;
const RING_SIZE = MIC_SIZE + spacing.xl;
const SIDE_SIZE = 52;

const useStyles = makeStyles((c) => ({
  container: { flexGrow: 1, justifyContent: 'space-between', gap: spacing.xl },
  compactGap: { gap: spacing.sm },
  compactCard: { paddingVertical: spacing.md, paddingHorizontal: spacing.sm },
  compactRing: { width: MIC_SIZE, height: MIC_SIZE },
  compactMic: { width: MIC_SIZE - spacing.lg, height: MIC_SIZE - spacing.lg },
  top: { gap: spacing.lg },
  card: { alignItems: 'center', gap: spacing.xs, backgroundColor: c.paperRaised, ...lift(c), borderRadius: radius.xl, borderCurve: 'continuous', paddingHorizontal: spacing.lg, paddingVertical: spacing.xl },
  face: { width: 52, height: 52, borderRadius: radius.pill, borderWidth: 2, borderColor: c.gold, backgroundColor: c.brandSoft, marginBottom: spacing.xs },
  // The phrase to say is the hero of the card, a step above the 28pt hero size used on cards that also hold answers.
  hindi: { ...hindiType(34), color: c.ink, textAlign: 'center' },
  latin: { ...type.bodyLarge, color: c.ink, textAlign: 'center' },
  latinOnly: { ...type.title, color: c.ink, textAlign: 'center' },
  meaning: { ...type.body, color: c.muted, textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md },
  chip: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderRadius: radius.pill, paddingHorizontal: spacing.md },
  chipBrand: { backgroundColor: c.brandSoft },
  chipBrandText: { ...type.caption, color: c.brandText, fontWeight: '600' },
  chipQuiet: { backgroundColor: c.background, borderWidth: 1, borderColor: c.line },
  chipQuietText: { ...type.caption, color: c.muted, fontWeight: '600', fontVariant: ['lining-nums', 'tabular-nums'] },
  chipInkText: { ...type.caption, flexShrink: 1, textAlign: 'center', color: c.ink, fontWeight: '600' },
  listening: { alignItems: 'center', gap: spacing.sm },
  wave: { width: '60%' },
  status: { ...type.body, color: c.muted, textAlign: 'center' },
  quiet: buttons.quiet,
  quietText: buttons.quietText,
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  typeStack: { flexDirection: 'column', alignItems: 'stretch' },
  inputStacked: { flex: 0 },
  input: { ...type.bodyLarge, flex: 1, minHeight: 52, borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.paperRaised, borderWidth: 1, borderColor: c.inputBorder, paddingHorizontal: spacing.md, color: c.ink },
  check: { ...buttons.primary },
  checkText: buttons.primaryText,
  bottom: { alignItems: 'center', gap: spacing.md },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xl },
  side: { width: SIDE_SIZE, height: SIDE_SIZE, borderRadius: radius.pill, backgroundColor: c.paperRaised, ...lift(c), alignItems: 'center', justifyContent: 'center' },
  sideSelected: { backgroundColor: c.ink },
  sideText: { ...type.caption, color: c.muted, fontWeight: '700' },
  micRing: { width: RING_SIZE, height: RING_SIZE, borderRadius: radius.pill, backgroundColor: c.brandSoft, alignItems: 'center', justifyContent: 'center' },
  micRingLive: { backgroundColor: c.dangerLine },
  mic: { width: MIC_SIZE, height: MIC_SIZE, borderRadius: radius.pill, backgroundColor: c.orb, alignItems: 'center', justifyContent: 'center' },
  micLive: { backgroundColor: c.orbRecording },
  disabled: { opacity: 0.4 },
  footnote: { ...type.caption, color: c.muted, textAlign: 'center', minHeight: layout.touchTarget / 2 },
}));
