import { Stack, useRouter } from 'expo-router';
import { Check, RotateCcw, Volume2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PronunciationRecorder } from '@/components/pronunciation-recorder';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { useSpeakText } from '@/hooks/use-speak-text';
import { learnerPhraseLatin } from '@/lib/learner-phrase-display';
import { reviewCardMode } from '@/lib/learning';
import { observe } from '@/lib/observability';
import { hapticSuccess, hapticWarning } from '@/lib/haptics';
import { hasOfflineSpeech, stopSpeaking } from '@/lib/speech';
import { useAppState } from '@/state/app-state';
import { hindiType, makeStyles, maxContentWidth, radius, spacing, useSharedStyles, useTheme, type, buttons } from '@/theme';

const BUNDLED_NAME_TEMPLATE = 'मेरा नाम ... है।';
const EXACT_NAME_CLIPS = new Set(['मेरा नाम क्रिस है।', 'मेरा नाम एक कमरा है।', BUNDLED_NAME_TEMPLATE]);

/** Maps personalized "मेरा नाम <Name> है।" phrases to the bundled template clip so multi-word Latin names stay offline. */
function reviewAudioText(text: string) {
  const trimmed = text.trim();
  if (EXACT_NAME_CLIPS.has(trimmed)) return text;
  const match = /^मेरा नाम (.+) है[।.]?$/u.exec(trimmed);
  const slot = match?.[1]?.trim();
  if (!slot || slot === '...' || slot === '…' || slot.length > 40) return text;
  if (/(?:^|\s)(?:है|हैं|हूँ|और|लेकिन|क्योंकि|क्या)(?:\s|$)/u.test(slot)) return text;
  return BUNDLED_NAME_TEMPLATE;
}

export default function ReviewScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useStyles();
  const sharedStyles = useSharedStyles();
  const insets = useSafeAreaInsets();
  const { aiConsent, duePhrases, learnerProfile, phraseReviews, phrases, reviewPhrase } = useAppState();
  const { audioError, clearAudioError, speak } = useSpeakText();
  const gradedPhraseRef = useRef<string | null>(null);
  const supportedRecallRef = useRef(false);
  // Monotonic so a finished card's late result cannot match the next card's run.
  const hintRunRef = useRef(0);
  // A hint clip that actually finished on this card. A later failure must not
  // erase that. grade() clears it before the next card is shown.
  const hintHeardRef = useRef(false);
  // Grading a phrase re-derives duePhrases, and a live list would shift under the
  // advancing index. Lock the displayed session at the first grade instead of at
  // mount so a screen rendered before hydration still picks up the due list.
  const [lockedSession, setLockedSession] = useState<typeof duePhrases | null>(null);
  const session = lockedSession ?? (duePhrases.length ? duePhrases : [...phrases].sort((a, b) => (phraseReviews[a.hi]?.mastery ?? 0) - (phraseReviews[b.hi]?.mastery ?? 0)).slice(0, 5));
  const [index, setIndex] = useState(0);
  // Mirrors supportedRecallRef for the screen, so sighted learners see why Got it counts as Again.
  const [hintUsed, setHintUsed] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [correct, setCorrect] = useState(0);
  const [recorderBusy, setRecorderBusy] = useState(false);
  const phrase = session[index];
  const phraseHi = phrase?.hi;
  const phraseAudioText = phraseHi ? reviewAudioText(phraseHi) : undefined;
  const mastery = phraseHi ? (phraseReviews[phraseHi]?.mastery ?? 0) : 0;
  const canListen = !!phraseAudioText && (aiConsent || hasOfflineSpeech(phraseAudioText));
  // Choose the mix once per presented card. Granting consent can enable audio,
  // but must not change an English prompt into listen-first mid-card.
  const [presentedCard, setPresentedCard] = useState(() => ({
    index, phraseHi, mode: reviewCardMode(mastery, index, canListen),
  }));
  if (index !== presentedCard.index || phraseHi !== presentedCard.phraseHi) {
    setPresentedCard({ index, phraseHi, mode: reviewCardMode(mastery, index, canListen) });
  }
  const listenFirst = presentedCard.mode === 'listen-first';

  useEffect(() => () => { void stopSpeaking(); }, []);
  useEffect(() => {
    // Depend on the phrase text, not the re-derived session array, so revealing
    // the answer or checking pronunciation never restarts the reference audio.
    if (listenFirst && phraseAudioText) void speak(phraseAudioText, undefined, 1);
  }, [listenFirst, phraseAudioText, speak]);
  useEffect(() => {
    if (session.length > 0 && index >= session.length) observe('review_completed');
  }, [index, session.length]);

  function grade(remembered: boolean) {
    if (!phrase || gradedPhraseRef.current === phrase.hi) return;
    gradedPhraseRef.current = phrase.hi;
    // The recorder clears its abort handle once feedback playback starts, so
    // unmounting it does not stop coaching that is already speaking.
    void stopSpeaking();
    if (!lockedSession) setLockedSession(session);
    clearAudioError();
    // Hearing the answer before a speak-first reveal is supported recall.
    // Reuse Again's scheduling so it cannot raise mastery or the recall score.
    const recalled = remembered && (listenFirst || !supportedRecallRef.current);
    reviewPhrase(phrase.hi, recalled);
    if (recalled) hapticSuccess();
    else hapticWarning();
    if (recalled) setCorrect((value) => value + 1);
    supportedRecallRef.current = false;
    hintHeardRef.current = false;
    setHintUsed(false);
    setRevealed(false);
    setIndex((value) => value + 1);
  }

  /** Review opens as a sheet, so finishing dismisses it back to wherever it was opened from. */
  function finishReview() {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  function onRecorderActivity(active: boolean) {
    // Starting a recording stops the hint clip. Retire that run first, the same
    // way Listen and Slow do, so the cancel cannot clear a hint already taken.
    if (active) hintRunRef.current += 1;
    setRecorderBusy(active);
  }

  function playPhrase(playbackRate = 1) {
    if (!phrase || !canListen || recorderBusy) return;
    // Listen, Slow, a second hint tap, and starting a recording all stop the
    // clip that is already playing. Bump the run first so that cancel cannot
    // clear a hint the learner already started. Only the latest hint run may
    // clear, and only when it fails and no earlier hint on this card finished.
    const run = ++hintRunRef.current;
    const spokenText = reviewAudioText(phrase.hi);
    if (listenFirst || revealed) {
      void speak(spokenText, undefined, playbackRate);
      return;
    }
    const hintedPhrase = phrase.hi;
    supportedRecallRef.current = true;
    setHintUsed(true);
    void speak(spokenText, undefined, playbackRate).then((played) => {
      if (gradedPhraseRef.current === hintedPhrase || run !== hintRunRef.current) return;
      if (played) {
        hintHeardRef.current = true;
        return;
      }
      if (hintHeardRef.current) return;
      supportedRecallRef.current = false;
      setHintUsed(false);
    });
  }

  if (session.length === 0) {
    return (
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[styles.center, Platform.OS === 'android' && { paddingBottom: spacing.xl + insets.bottom }]}
        testID="review-empty-scroll"
      >
        <Text accessibilityRole="header" style={styles.title}>Save a phrase to start reviewing</Text>
        <Text style={styles.body}>Tap the bookmark on an answer during a lesson, and it becomes a quick recall card here.</Text>
        <Pressable accessibilityRole="button" onPress={() => router.replace('/')} style={sharedStyles.primaryButton}><Text style={sharedStyles.primaryButtonText}>Back to Today</Text></Pressable>
      </ScrollView>
    );
  }

  if (!phrase) {
    return (
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[styles.center, Platform.OS === 'android' && { paddingBottom: spacing.xl + insets.bottom }]}
        testID="review-complete-scroll"
      >
        {/* The body button is the way out here; a second "Done" in the header only doubled it. */}
        <Stack.Screen options={{ headerRight: () => null }} />
        <View style={styles.doneMark}><Check color={colors.white} size={34} /></View>
        <Text style={sharedStyles.eyebrow}>Review complete</Text>
        <Text accessibilityRole="header" style={styles.title}>{correct} of {session.length} remembered</Text>
        <Text style={styles.body}>Bolo scheduled each phrase based on how it felt today.</Text>
        <Pressable accessibilityRole="button" onPress={finishReview} style={sharedStyles.primaryButton}><Text style={sharedStyles.primaryButtonText}>Done</Text></Pressable>
      </ScrollView>
    );
  }

  const showHindi = learnerProfile.scriptPreference !== 'latin';
  const showLatin = learnerProfile.scriptPreference !== 'devanagari';
  // Keep reference audio out of the microphone while a practice clip is recording or being checked.
  const listenEnabled = canListen && !recorderBusy;

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[styles.screen, Platform.OS === 'android' && { paddingBottom: spacing.xxl + insets.bottom }]}
      testID="review-scroll"
    >
      <View style={styles.reviewProgress}>
        <View style={styles.header}><Text style={styles.progress}>Phrase {index + 1} of {session.length}</Text><Text style={styles.mastery}>Mastery {mastery}/5</Text></View>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.track}><View style={[styles.trackFill, { width: `${(index + 1) / session.length * 100}%` }]} /></View>
      </View>
      <View style={styles.card}>
        <Text style={styles.instruction}>{listenFirst ? 'Listen, then say what it means' : 'Say it in Hindi'}</Text>
        {!listenFirst || revealed ? <Text style={styles.prompt}>{phrase.en}</Text> : null}
        {!revealed ? (
          <View style={styles.audioRow}>
            <Pressable accessibilityHint={listenFirst ? undefined : 'Hearing a hint counts as Again for scheduling, even if you tap Got it.'} accessibilityLabel={listenFirst ? 'Replay phrase' : 'Hear a hint'} accessibilityRole="button" accessibilityState={{ disabled: !listenEnabled }} disabled={!listenEnabled} onPress={() => playPhrase()} style={[styles.audioButton, !listenEnabled && styles.disabled]}><Volume2 color={colors.brandText} size={18} /><Text style={styles.audioText}>{listenFirst ? 'Replay' : 'Hear a hint'}</Text></Pressable>
          </View>
        ) : null}
        {revealed ? (
          <View style={styles.answer}>
            {showHindi ? <Text accessibilityLanguage="hi-IN" style={styles.hindi}>{phrase.hi}</Text> : null}
            {showLatin ? <Text style={styles.latin}>{learnerPhraseLatin(phrase.hi, phrase.latin)}</Text> : null}
            <View style={styles.audioRow}>
              <Pressable accessibilityHint={canListen ? undefined : 'Agree to connected AI processing to enable Listen.'} accessibilityLabel={`Hear ${phrase.hi}`} accessibilityRole="button" accessibilityState={{ disabled: !listenEnabled }} disabled={!listenEnabled} onPress={() => playPhrase()} style={[styles.audioButton, !listenEnabled && styles.disabled]}><Volume2 color={colors.brandText} size={18} /><Text style={styles.audioText}>Listen</Text></Pressable>
              <Pressable accessibilityHint={canListen ? undefined : 'Agree to connected AI processing to enable Listen.'} accessibilityLabel={`Hear ${phrase.hi} slowly`} accessibilityRole="button" accessibilityState={{ disabled: !listenEnabled }} disabled={!listenEnabled} onPress={() => playPhrase(0.72)} style={[styles.audioButton, !listenEnabled && styles.disabled]}><Volume2 color={colors.brandText} size={18} /><Text style={styles.audioText}>Slow</Text></Pressable>
            </View>
          </View>
        ) : null}
        {!canListen && !aiConsent ? (
          <Text style={styles.offlineNote} testID="review-offline-audio-note">
            Turn on Asha coaching in Settings to hear phrases without offline audio.
          </Text>
        ) : null}
        {hintUsed && !listenFirst ? <Text style={styles.hintNote} testID="review-hint-note">Hint used, so this card counts as Again.</Text> : null}
        {audioError ? <Text accessibilityRole="alert" style={styles.error}>{audioError}</Text> : null}
      </View>
      {!revealed ? (
        <Pressable accessibilityRole="button" onPress={() => setRevealed(true)} style={styles.revealButton}><Text style={styles.revealText}>Reveal answer</Text></Pressable>
      ) : null}
      {/* Grading sits right under the answer so it is never pushed below optional pronunciation practice. */}
      {revealed ? (
        <View style={styles.grades}>
          <Pressable accessibilityRole="button" onPress={() => grade(false)} style={[styles.gradeButton, styles.againButton]}><RotateCcw color={colors.danger} size={19} /><Text style={styles.againText}>Again</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={() => grade(true)} style={[styles.gradeButton, styles.gotItButton]}><Check color={colors.white} size={19} /><Text style={styles.gotItText}>Got it</Text></Pressable>
        </View>
      ) : null}
      {revealed ? (
        // Optional practice: grading never waits on a recording. Keying by card
        // remounts the recorder so feedback never carries over to the next phrase.
        <PronunciationRecorder compact key={`${index}-${phrase.hi}`} lessonTitle="Review" onActivityChange={onRecorderActivity} target={phrase} />
      ) : null}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  screen: { width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', flexGrow: 1, backgroundColor: c.background, padding: spacing.gutter, paddingBottom: spacing.xxl, gap: spacing.lg },
  center: { flexGrow: 1, backgroundColor: c.background, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, padding: spacing.xl },
  reviewProgress: { gap: spacing.sm },
  header: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.sm },
  progress: { ...type.label, color: c.ink, fontWeight: '700' },
  mastery: { ...type.label, color: c.muted, fontWeight: '700' },
  track: { height: 8, borderRadius: radius.pill, overflow: 'hidden', backgroundColor: c.line },
  trackFill: { height: '100%', borderRadius: radius.pill, backgroundColor: c.brand },
  card: { backgroundColor: c.paperRaised, borderColor: c.line, borderWidth: 1, borderRadius: radius.xl, borderCurve: 'continuous', minHeight: 240, justifyContent: 'center', gap: spacing.lg, padding: spacing.xl },
  instruction: { ...type.eyebrow, color: c.brandText, textAlign: 'center' },
  prompt: { ...type.display, color: c.ink, textAlign: 'center' },
  answer: { alignItems: 'center', gap: spacing.sm },
  hindi: { ...hindiType(28), color: c.ink, textAlign: 'center' },
  latin: { ...type.bodyLarge, color: c.brandText, textAlign: 'center', fontWeight: '600' },
  audioRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm, marginTop: spacing.sm },
  audioButton: { minHeight: 46, borderRadius: radius.pill, backgroundColor: c.backgroundWarm, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md },
  audioText: { ...type.label, color: c.brandText },
  hintNote: { ...type.caption, color: c.muted, textAlign: 'center' },
  offlineNote: { ...type.caption, color: c.muted, textAlign: 'center' },
  error: { ...type.caption, color: c.danger, textAlign: 'center' },
  disabled: { opacity: 0.4 },
  revealButton: buttons.primary,
  revealText: buttons.primaryText,
  grades: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  gradeButton: { minWidth: 140, flexGrow: 1, minHeight: 54, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg },
  againButton: { backgroundColor: c.paper, borderWidth: 1, borderColor: c.lineStrong },
  gotItButton: { backgroundColor: c.forest },
  againText: buttons.secondaryText,
  gotItText: { ...type.label, color: c.white, fontWeight: '700' },
  doneMark: { width: 72, height: 72, borderRadius: radius.xl, backgroundColor: c.forest, alignItems: 'center', justifyContent: 'center' },
  title: { ...type.title, color: c.ink, textAlign: 'center' },
  body: { ...type.body, color: c.muted, textAlign: 'center' },
}));
