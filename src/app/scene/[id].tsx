import { randomUUID } from 'expo-crypto';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Bookmark, Check, ChevronDown, ChevronRight, ChevronUp, HelpCircle, Mic, RotateCcw, Sparkles, Star, Volume1, Volume2, X } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, useWindowDimensions, View, type StyleProp, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AiConsentGate } from '@/components/ai-consent-gate';
import { LessonReminderOffer } from '@/components/lesson-reminder-offer';
import { MotionReveal } from '@/components/motion';
import { isWordOrderPracticeable } from '@/components/practice-mode';
import { RecallRevealPractice } from '@/components/recall-reveal-practice';
import { SayAloudPractice } from '@/components/say-aloud-practice';
import { SceneSpeakSheet } from '@/components/scene-speak-sheet';
import { StatusBarScrim } from '@/components/status-bar-scrim';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { WordOrderPractice } from '@/components/word-order-practice';
import { WordDefinitionSheet } from '@/components/word-definition-sheet';
import { buildAlternateFeedback } from '@/data/lesson-feedback';
import { lessonPlans } from '@/data/lesson-plans';
import { getScene, type BeatMode } from '@/data/scenes';
import { useForegroundTimer } from '@/hooks/use-foreground-timer';
import { useLargeTextLayout } from '@/hooks/use-large-text-layout';
import { useMotionPreference } from '@/hooks/use-motion-preference';
import { useSpeakText } from '@/hooks/use-speak-text';
import { lessonHindiLabel } from '@/lib/lesson-display';
import type { SceneAttempt } from '@/state/app-state-types';
import { showAppAlert } from '@/lib/app-alert';
import { observe } from '@/lib/observability';
import { cancelPracticeReminder, supportsPracticeReminders } from '@/lib/practice-reminder';
import { hapticSelect, hapticSuccess, hapticWarning } from '@/lib/haptics';
import { romanizeDevanagari } from '@/lib/devanagari-romanization';
import { hasOfflineSpeech, speakText, stopSpeaking } from '@/lib/speech';
import { shuffleChoices } from '@/lib/shuffle-choices';
import { trimTerminalPunctuation } from '@/lib/text';
import { DEFAULT_MOTION_PREFERENCE, defaultReminderSettings, SAVED_PHRASES_FULL_MESSAGE, SAVED_PHRASES_FULL_TITLE } from '@/lib/storage';
import { useAppState } from '@/state/app-state';
import { hindiType, layout, makeStyles, maxContentWidth, radius, spacing, useSharedStyles, useTheme, type, buttons } from '@/theme';

export { RouteErrorBoundary as ErrorBoundary } from '@/components/app-error-boundary';

const ashaPortrait = require('../../../assets/images/asha-portrait.png');
const BUNDLED_NAME_TEMPLATE = 'मेरा नाम ... है।';
const EXACT_NAME_CLIPS = new Set(['मेरा नाम क्रिस है।', 'मेरा नाम एक कमरा है।', BUNDLED_NAME_TEMPLATE]);

/** Maps personalized "मेरा नाम <Name> है।" phrases back to the bundled template clip for offline playback. */
function lessonAudioText(text: string) {
  const trimmed = text.trim();
  if (EXACT_NAME_CLIPS.has(trimmed)) return text;
  const match = /^मेरा नाम (.+) है[।.]?$/u.exec(trimmed);
  const slot = match?.[1]?.trim();
  if (!slot || slot === '...' || slot === '…' || slot.length > 40) return text;
  if (/(?:^|\s)(?:है|हैं|हूँ|और|लेकिन|क्योंकि|क्या)(?:\s|$)/u.test(slot)) return text;
  return BUNDLED_NAME_TEMPLATE;
}

export default function SceneRoute() {
  const { id } = useLocalSearchParams<{ id: string | string[] }>();
  return <SceneScreen key={Array.isArray(id) ? id[0] : id} />;
}

function SceneScreen() {
  const { id } = useLocalSearchParams<{ id: string | string[] }>();
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useStyles();
  const sharedStyles = useSharedStyles();
  const largeTextLayout = useLargeTextLayout();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const sceneId = Array.isArray(id) ? id[0] : id;
  const { aiConsent, checkpointScene, clientId, learnerProfile, updateLearnerProfile, markSceneComplete, motionPreference = DEFAULT_MOTION_PREFERENCE, phrases, reminder: storedReminder, sceneProgress, setReminder, togglePhrase } = useAppState();
  const reminder = storedReminder ?? defaultReminderSettings();
  const scriptPreference = learnerProfile?.scriptPreference ?? 'both';
  const [practiceName, setPracticeName] = useState(learnerProfile?.displayName ?? '');
  const sourceScene = useMemo(() => getScene(sceneId ?? ''), [sceneId]);
  const usesName = sourceScene?.beats.some((beat) => beat.choices.some((choice) => choice.correct && /मेरा नाम (?:\.\.\.|…)/u.test(choice.hi))) ?? false;
  // A turn that practices "My name is …" asks for the name on its own step first, so the lesson screen stays about Hindi.
  const [nameStepOpen, setNameStepOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState(practiceName);
  const scene = useMemo(() => {
    if (!sourceScene || !usesName || !practiceName.trim()) return sourceScene;
    // Proper names are kept exactly as entered, never guessed by transliteration.
    const personalize = (text: string) => text.replace(/\.\.\.|…/gu, practiceName.trim());
    return { ...sourceScene, beats: sourceScene.beats.map((beat) => ({ ...beat,
      prompt: personalize(beat.prompt), tip: personalize(beat.tip),
      choices: beat.choices.map((choice) => /मेरा नाम (?:\.\.\.|…)/u.test(choice.hi)
        ? { ...choice, hi: personalize(choice.hi), latin: personalize(choice.latin), en: personalize(choice.en) } : choice),
    })) };
  }, [practiceName, sourceScene, usesName]);
  const [showAiDetails, setShowAiDetails] = useState(false);
  const guidedLesson = useMemo(() => {
    if (!scene) return null;
    const plan = lessonPlans.find((candidate) => candidate.lessonIds.includes(scene.id));
    if (!plan) return null;
    const lessonIndex = plan.lessonIds.indexOf(scene.id);
    return {
      nextLessonId: plan.lessonIds[lessonIndex + 1],
      planId: plan.id,
    };
  }, [scene]);
  const { mode: motionMode, reducedMotion } = useMotionPreference(motionPreference);
  const { elapsedSeconds, reset: resetTimer, touch: touchTimer } = useForegroundTimer();
  const { audioError, clearAudioError, speak } = useSpeakText();
  const savedProgress = scene ? sceneProgress?.[scene.id] : undefined;
  const [legacyCheckpoint, setLegacyCheckpoint] = useState(() => !savedProgress?.attempt && (savedProgress?.lastBeatIndex ?? 0) > 0);
  const savedPosition = savedProgress?.lastBeatIndex ?? 0;
  const checkpointMatchesLesson = Boolean(scene && savedProgress?.attempt
    && Number.isInteger(savedPosition) && savedPosition >= 0 && savedPosition < scene.beats.length
    && Number.isInteger(savedProgress.attempt.total)
    && savedProgress.attempt.total >= savedPosition && savedProgress.attempt.total <= savedPosition + 1);
  const [incompatibleCheckpoint, setIncompatibleCheckpoint] = useState(() => Boolean(savedProgress?.attempt) && !checkpointMatchesLesson);
  const [initialAttempt] = useState(() => checkpointMatchesLesson ? savedProgress?.attempt : undefined);
  const [initialBeatIndex, setInitialBeatIndex] = useState(() => scene && initialAttempt && (savedProgress?.lastBeatIndex ?? 0) < scene.beats.length ? savedProgress?.lastBeatIndex ?? 0 : 0);
  const [beatIndex, setBeatIndex] = useState(initialBeatIndex);
  const currentUsesName = sourceScene?.beats[beatIndex]?.choices.some((choice) => choice.correct && /मेरा नाम (?:\.\.\.|…)/u.test(choice.hi)) ?? false;
  const needsName = currentUsesName && !practiceName.trim();
  const [attemptId] = useState(() => randomUUID());
  const attemptRef = useRef<SceneAttempt>(initialAttempt ?? { id: attemptId, score: 0, correct: 0, total: 0, weakPhrases: [], seconds: 0, answeredBeatIndex: null });
  const elapsedBeforeResumeRef = useRef(initialAttempt?.seconds ?? 0);
  const progressBeatRef = useRef(initialBeatIndex);
  const completedRef = useRef(false);
  const [picked, setPicked] = useState<number | null>(null);
  const [resolution, setResolution] = useState<null | 'correct' | 'incorrect'>(null);
  const [choiceNonce, setChoiceNonce] = useState(0);
  const [wordOrderRetryNonce, setWordOrderRetryNonce] = useState(0);
  const [finishedSeconds, setFinishedSeconds] = useState(0);
  const [correctCount, setCorrectCount] = useState(initialAttempt?.correct ?? 0);
  const [answerCount, setAnswerCount] = useState(initialAttempt?.total ?? 0);
  const [done, setDone] = useState(false);
  const [reminderOffer, setReminderOffer] = useState<'hidden' | 'open' | 'closed'>('hidden');
  const [showHint, setShowHint] = useState(false);
  const [alreadyResolvedIncorrect, setAlreadyResolvedIncorrect] = useState(false);
  // A first wrong pick keeps the right answer hidden so "Try again" means something.
  const [answerShown, setAnswerShown] = useState(false);
  const [pronunciationBusy, setPronunciationBusy] = useState(false);
  // Phrases missed on the first try come back once, after the last turn, before the lesson finishes.
  const [missedBeats, setMissedBeats] = useState<number[]>([]);
  const [weakPhrases, setWeakPhrases] = useState<string[]>(() => initialAttempt?.weakPhrases ?? []);
  const [review, setReview] = useState<{ queue: number[]; position: number } | null>(null);
  // The finish screen leads with missed phrases and keeps the rest folded until asked for.
  const [showAllPhrases, setShowAllPhrases] = useState(false);

  const [wordSheet, setWordSheet] = useState<{ word: string | null; phrase: string } | null>(null);
  const [wordSheetVisible, setWordSheetVisible] = useState(false);
  const wordSheetSessionRef = useRef(0);
  const closingWordSessionRef = useRef(0);
  const [speakSheetMounted, setSpeakSheetMounted] = useState(false);
  const [speakSheetVisible, setSpeakSheetVisible] = useState(false);
  const speakSheetSessionRef = useRef(0);
  const closingSpeakSessionRef = useRef(0);
  const pickedRef = useRef<number | null>(null);
  const advancedTurnRef = useRef<string | null>(null);
  const autoPlayedBeatRef = useRef<string | null>(null);
  const sceneScrollRef = useRef<ScrollView>(null);

  const sceneExists = Boolean(sourceScene);
  useEffect(() => {
    if (sceneExists) observe('scene_started');
    return () => { void stopSpeaking(); };
  }, [sceneExists]);

  useEffect(() => {
    if (!sceneId || !sourceScene) return;
    const save = () => {
      if (completedRef.current) return;
      checkpointScene?.(sceneId, progressBeatRef.current, { ...attemptRef.current, seconds: elapsedBeforeResumeRef.current + elapsedSeconds() });
    };
    const interval = setInterval(save, 5000);
    const subscription = AppState.addEventListener('change', (state) => { if (state !== 'active') save(); });
    return () => { clearInterval(interval); subscription.remove(); save(); };
  }, [checkpointScene, elapsedSeconds, sceneId, sourceScene]);

  const currentBeat = scene?.beats[beatIndex];
  const currentTarget = currentBeat?.choices.find((choice) => choice.correct);
  const npcLine = currentBeat?.npc;
  const hearFirst = currentBeat?.hearFirst === true;
  const situationPromptSpeech = currentBeat
    ? aiConsent && !hearFirst
      ? `${currentBeat.npc}\n${currentBeat.translation}`
      : currentBeat.npc
    : undefined;
  const autoPlayKey = scene && npcLine !== undefined ? `${scene.id}:${beatIndex}${review ? `:review-${review.position}` : ''}` : null;
  const effectiveMode = useMemo<BeatMode>(() => {
    const declaredMode = currentBeat?.mode ?? 'choice';
    if (declaredMode === 'wordOrder' && currentTarget && !isWordOrderPracticeable(currentTarget.hi)) {
      return 'choice';
    }
    return declaredMode;
  }, [currentBeat, currentTarget]);
  const wordOrderChoiceFallback = currentBeat?.mode === 'wordOrder' && effectiveMode === 'choice';
  const choicePresentation = useMemo(() => ({
    choices: currentBeat && effectiveMode === 'choice' ? shuffleChoices(currentBeat.choices) : [],
    key: `${scene?.id ?? 'missing-scene'}:${beatIndex}:${choiceNonce}`,
  }), [beatIndex, choiceNonce, currentBeat, effectiveMode, scene?.id]);

  // Guided Starter and Beginner lessons set the scene in long Hindi narration, well above the level they teach.
  const englishFirstSetup = Boolean(guidedLesson) && (scene?.level === 'Starter' || scene?.level === 'Beginner');

  // Auto-play is ambient audio, so failures stay silent: the learner can retry with the Hear Asha button.
  // English-first lessons skip it: their above-level Hindi narration plays only when the learner taps Listen.
  // A hear-first turn is the exception: Asha's line there is the short phrase being taught.
  useEffect(() => {
    if (englishFirstSetup && !hearFirst) return;
    if (!autoPlayKey || npcLine === undefined || situationPromptSpeech === undefined) return;
    if (resolution !== null) return;
    if (pronunciationBusy) return;
    if (autoPlayedBeatRef.current === autoPlayKey) return;
    if (!aiConsent && !hasOfflineSpeech(npcLine)) return;
    // Marked only once playback actually starts, so a beat skipped for missing
    // consent or pronunciation activity still speaks when the effect re-runs.
    autoPlayedBeatRef.current = autoPlayKey;
    void speakText(situationPromptSpeech).catch(() => {});
  }, [aiConsent, autoPlayKey, englishFirstSetup, hearFirst, npcLine, pronunciationBusy, resolution, situationPromptSpeech]);

  if (!scene || !currentBeat || !currentTarget) {
    return (
      <View style={styles.center}>
        <Text accessibilityRole="header" style={styles.finishTitle}>Lesson not found</Text>
        <Text style={styles.notFoundBody}>This lesson may have moved or been removed. Your saved progress is unchanged.</Text>
        <Pressable accessibilityRole="button" onPress={() => router.replace('/')} style={sharedStyles.primaryButton}><Text style={sharedStyles.primaryButtonText}>Back to Today</Text></Pressable>
      </View>
    );
  }

  const activeScene = scene;
  const beat = currentBeat;
  const target = currentTarget;
  const turnKey = review ? `review-${review.position}` : `run-${beatIndex}`;
  const slowRate = 0.72;
  const openWordSheet = (word: string | null = null) => {
    wordSheetSessionRef.current += 1;
    setWordSheet({ word, phrase: target.hi });
    setWordSheetVisible(true);
  };
  const closeWordSheet = () => {
    closingWordSessionRef.current = wordSheetSessionRef.current;
    setWordSheetVisible(false);
  };
  const finishWordSheet = () => {
    if (closingWordSessionRef.current !== wordSheetSessionRef.current) return;
    setWordSheet(null);
    setWordSheetVisible(false);
  };
  const openSpeakSheet = () => {
    speakSheetSessionRef.current += 1;
    setSpeakSheetMounted(true);
    setSpeakSheetVisible(true);
  };
  const closeSpeakSheet = () => {
    closingSpeakSessionRef.current = speakSheetSessionRef.current;
    setSpeakSheetVisible(false);
    setPronunciationBusy(false);
  };
  const finishSpeakSheet = () => {
    if (closingSpeakSessionRef.current !== speakSheetSessionRef.current) return;
    setSpeakSheetMounted(false);
    setSpeakSheetVisible(false);
    setPronunciationBusy(false);
  };
  const effectivePrompt = wordOrderChoiceFallback
    ? `Choose the Hindi response that means “${target.en}”`
    : beat.prompt;
  const effectiveTip = wordOrderChoiceFallback
    ? `Look for “${target.latin},” the Hindi response for “${target.en}”`
    : beat.tip;
  const saved = phrases.some((phrase) => phrase.hi === target.hi);
  const toggleSavedPhrase = () => {
    if (saved) {
      hapticSelect();
      void togglePhrase(target);
      return;
    }
    hapticSuccess();
    void togglePhrase(target).then((result) => {
      // Nothing was evicted or saved; tell the learner where to make room.
      if (result === 'full') showAppAlert(SAVED_PHRASES_FULL_TITLE, SAVED_PHRASES_FULL_MESSAGE);
    });
  };
  const correct = resolution === 'correct';
  // Asha only replies in Hindi to a right answer; a wrong one gets plain English, not a blanket "close".
  const feedbackReply = resolution === 'correct'
    ? picked !== null && picked >= 0 ? beat.choices[picked]?.reply ?? 'बहुत अच्छा।' : 'बहुत अच्छा।'
    : '';
  const pickedChoice = picked !== null && picked >= 0 ? beat.choices[picked] : undefined;
  const choiceAnswerHidden = resolution === 'incorrect' && effectiveMode === 'choice' && !answerShown;
  const answerVisible = resolution === 'correct' || (resolution === 'incorrect' && !choiceAnswerHidden);
  const englishMistakeFeedback = resolution === 'incorrect'
    ? pickedChoice
      ? choiceAnswerHidden
        ? `That line means “${trimTerminalPunctuation(pickedChoice.en)}.” Try once more, or show the answer.`
        : pickedChoice.feedback ?? ''
      : buildAlternateFeedback({ en: target.en, latin: target.latin })
    : '';

  function play(text: string, playbackRate = 1) {
    const audioText = lessonAudioText(text);
    if ((!aiConsent && !hasOfflineSpeech(audioText)) || pronunciationBusy) return;
    if (playbackRate === 1) void speak(audioText);
    else void speak(audioText, undefined, playbackRate);
  }

  /** One turn per missed phrase: the turn it was missed on, else the first turn that practices it. */
  function buildReviewQueue() {
    const queue: number[] = [];
    const queued = new Set<string>();
    const add = (index: number) => {
      const hi = activeScene.beats[index]?.choices.find((choice) => choice.correct)?.hi;
      if (!hi || queued.has(hi) || !weakPhrases.includes(hi)) return;
      queued.add(hi);
      queue.push(index);
    };
    missedBeats.forEach(add);
    activeScene.beats.forEach((_, index) => add(index));
    return queue;
  }

  function recordAnswer(isCorrect: boolean) {
    // Review turns are extra practice: they never change the first-try score, but they still count as active time.
    if (review) {
      touchTimer();
      return;
    }
    if (attemptRef.current.answeredBeatIndex === beatIndex) return;
    touchTimer();
    if (currentUsesName) updateLearnerProfile?.({ displayName: practiceName.trim() });
    const previous = attemptRef.current;
    const attempt = { ...previous, score: previous.score + (isCorrect ? 50 : 0), correct: previous.correct + Number(isCorrect), total: previous.total + 1,
      weakPhrases: isCorrect ? previous.weakPhrases : [...new Set([...previous.weakPhrases, target.hi])],
      seconds: elapsedBeforeResumeRef.current + elapsedSeconds(), answeredBeatIndex: beatIndex };
    attemptRef.current = attempt;
    setCorrectCount(attempt.correct);
    setAnswerCount(attempt.total);
    setWeakPhrases(attempt.weakPhrases);
    if (!isCorrect) setMissedBeats((previous) => [...previous, beatIndex]);
    checkpointScene?.(activeScene.id, beatIndex, attempt);
  }

  function resultTitle(isCorrect: boolean) {
    if (isCorrect) return effectiveMode === 'sayAloud' ? 'Nicely said!' : 'Natural choice!';
    if (effectiveMode === 'wordOrder') return 'Check the word order.';
    if (effectiveMode === 'recallReveal') return 'Keep practicing this phrase.';
    return answerShown ? 'Here’s the natural answer.' : 'Not that one.';
  }

  function announceResult(isCorrect: boolean, title = resultTitle(isCorrect)) {
    // Android reads the new result via focus/live updates; iOS needs an explicit announcement.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(title);
  }

  function choose(index: number) {
    if (pickedRef.current !== null || pronunciationBusy || needsName) return;
    const choice = beat.choices[index];
    if (choice === undefined) return;
    pickedRef.current = index;
    setPicked(index);
    recordAnswer(choice.correct);
    // A second miss reveals the answer, so announce the title the screen is about to show.
    announceResult(choice.correct, !choice.correct && alreadyResolvedIncorrect ? 'Here’s the natural answer.' : undefined);
    if (choice.correct) {
      hapticSuccess();
      setResolution('correct');
      play(choice.reply);
    }
    else {
      hapticWarning();
      // The second miss on a turn shows the answer instead of offering a third guess.
      if (alreadyResolvedIncorrect) setAnswerShown(true);
      setResolution('incorrect');
    }
  }

  function handleAlternateResult(result: 'correct' | 'incorrect') {
    if (pickedRef.current !== null || pronunciationBusy || needsName) return;
    pickedRef.current = result === 'correct' ? 0 : -1;
    recordAnswer(result === 'correct');
    announceResult(result === 'correct');
    if (result === 'correct') {
      setResolution('correct');
      play('बहुत अच्छा।');
      return;
    }
    setResolution('incorrect');
  }

  function tryAgain() {
    if ((effectiveMode !== 'choice' && effectiveMode !== 'wordOrder') || resolution !== 'incorrect' || answerShown || pronunciationBusy) return;
    pickedRef.current = null;
    setPicked(null);
    setResolution(null);
    setAlreadyResolvedIncorrect(true);
    setShowHint(false);
    closeWordSheet();
    closeSpeakSheet();
    if (effectiveMode === 'wordOrder') setWordOrderRetryNonce((value) => value + 1);
  }

  function next() {
    if (advancedTurnRef.current === turnKey) return;
    advancedTurnRef.current = turnKey;
    void stopSpeaking();
    clearAudioError();
    const onLastBeat = !review && beatIndex === activeScene.beats.length - 1;
    const queue = review ? review.queue : onLastBeat ? buildReviewQueue() : [];
    const reviewPosition = review ? review.position + 1 : 0;
    if (review ? reviewPosition >= queue.length : onLastBeat && queue.length === 0) {
      completedRef.current = true;
      const completions = Object.values(sceneProgress ?? {}).reduce((sum, progress) => sum + (progress.completions ?? 0), 0);
      if (completions === 0 && supportsPracticeReminders() && reminder.enabled !== true && reminder.offerAnswered !== true) {
        setReminderOffer((current) => (current === 'closed' ? current : 'open'));
      }
      markSceneComplete(activeScene.id, elapsedBeforeResumeRef.current + elapsedSeconds(), {
        attemptId: attemptRef.current.id,
        score: attemptRef.current.score,
        correct: attemptRef.current.correct,
        total: attemptRef.current.total,
        weakPhrases: attemptRef.current.weakPhrases,
      });
      observe('scene_completed');
      setFinishedSeconds(elapsedBeforeResumeRef.current + elapsedSeconds());
      setDone(true);
      return;
    }
    hapticSelect();
    if (review || onLastBeat) {
      // The saved checkpoint stays on the last turn, so leaving mid-review resumes there with the score intact.
      setReview({ queue, position: reviewPosition });
      setBeatIndex(queue[reviewPosition]!);
    } else {
      progressBeatRef.current = beatIndex + 1;
      checkpointScene?.(activeScene.id, beatIndex + 1, { ...attemptRef.current, seconds: elapsedBeforeResumeRef.current + elapsedSeconds() });
      setBeatIndex((value) => value + 1);
    }
    pickedRef.current = null;
    setPicked(null);
    setResolution(null);
    setShowHint(false);
    setAlreadyResolvedIncorrect(false);
    setAnswerShown(false);
    closeWordSheet();
    closeSpeakSheet();
    sceneScrollRef.current?.scrollTo({ animated: false, y: 0 });
    setChoiceNonce((value) => value + 1);
  }

  function replay() {
    void stopSpeaking();
    clearAudioError();
    resetTimer();
    setLegacyCheckpoint(false);
    setIncompatibleCheckpoint(false);
    autoPlayedBeatRef.current = null;
    setInitialBeatIndex(0);
    setBeatIndex(0);
    pickedRef.current = null;
    setPicked(null);
    setResolution(null);
    setShowHint(false);
    setAlreadyResolvedIncorrect(false);
    setAnswerShown(false);
    closeWordSheet();
    closeSpeakSheet();
    setCorrectCount(0);
    setAnswerCount(0);
    setMissedBeats([]);
    setWeakPhrases([]);
    setReview(null);
    setShowAllPhrases(false);
    attemptRef.current = { id: randomUUID(), score: 0, correct: 0, total: 0, weakPhrases: [], seconds: 0, answeredBeatIndex: null };
    elapsedBeforeResumeRef.current = 0;
    progressBeatRef.current = 0;
    completedRef.current = false;
    checkpointScene?.(activeScene.id, 0, attemptRef.current);
    advancedTurnRef.current = null;
    sceneScrollRef.current?.scrollTo({ animated: false, y: 0 });
    setDone(false);
    setChoiceNonce((value) => value + 1);
  }

  function leaveCompletedScene() {
    if (guidedLesson?.nextLessonId) {
      router.replace({ pathname: '/scene/[id]', params: { id: guidedLesson.nextLessonId } });
      return;
    }
    if (guidedLesson) {
      router.dismissTo({ pathname: '/lesson-plans', params: { planId: guidedLesson.planId } });
      return;
    }
    router.replace('/');
  }

  function closeLesson() {
    void stopSpeaking();
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/');
  }

  const isGuided = Boolean(guidedLesson);
  const completionAction = guidedLesson?.nextLessonId
    ? 'Next lesson'
    : guidedLesson
      ? 'View completed plan'
      : 'Back to Today';

  if (done) {
    const practicedPhrases = activeScene.beats
      .flatMap((practiced) => practiced.choices.filter((choice) => choice.correct))
      .filter((phrase, index, all) => all.findIndex((other) => other.hi === phrase.hi) === index);
    const missedPhrases = practicedPhrases.filter((phrase) => weakPhrases.includes(phrase.hi));
    const otherPhrases = practicedPhrases.filter((phrase) => !weakPhrases.includes(phrase.hi));
    const phraseRow = (phrase: (typeof practicedPhrases)[number]) => (
      <View key={phrase.hi} style={styles.learnedRow}>
        <View style={styles.learnedCopy}>
          {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={styles.learnedHindi}>{phrase.hi}</Text> : null}
          {scriptPreference !== 'devanagari' ? <Text style={scriptPreference === 'latin' ? styles.learnedLatinOnly : styles.learnedLatin}>{phrase.latin}</Text> : null}
          <Text style={styles.learnedMeaning}>{phrase.en}</Text>
        </View>
        <PhraseAudioButtons disabled={!aiConsent && !hasOfflineSpeech(lessonAudioText(phrase.hi))} label={phrase.latin} onPlay={(rate) => play(phrase.hi, rate)} slowRate={slowRate} />
      </View>
    );
    return (
      <ScrollView key="scene-completion" contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[styles.finish, Platform.OS === 'android' && { paddingBottom: spacing.xxl + insets.bottom }]} style={sharedStyles.screen} testID="scene-completion-scroll">
        <Stack.Screen options={{ headerShown: true, title: activeScene.title }} />
        <MotionReveal mode={motionMode} motionKey={`${activeScene.id}-complete`} style={styles.finishIntro} testID="scene-completion-motion">
          <View style={styles.finishBadge}><Star color={colors.white} fill={colors.white} size={34} /></View>
          <Text style={sharedStyles.eyebrow}>{isGuided ? 'Lesson complete' : 'Scene complete'}</Text>
          <View style={styles.finishHeading}>
            <Text accessibilityLanguage={scriptPreference === 'latin' ? undefined : "hi-IN"} style={[styles.finishHindi, scriptPreference !== 'latin' && styles.finishHindiScript]} testID="scene-completion-headline">{lessonHindiLabel('आपने कर दिखाया!', scriptPreference, 'Aapne kar dikhaya!')}</Text>
            <Text style={styles.finishGloss} testID="scene-completion-gloss">You did it!</Text>
          </View>
          <Text style={styles.finishTitle} testID="scene-completion-title">You finished “{activeScene.title}.”</Text>
          <Text style={sharedStyles.body}>The goal is not perfect recall—it’s a faster, calmer response every time.</Text>
        </MotionReveal>
        <View style={styles.finishStats}>
          <View style={styles.finishStat}><Text style={styles.finishValue}>{correctCount}/{answerCount}</Text><Text style={styles.finishLabel}>right first try</Text></View>
          <View style={styles.finishStat}><Text style={styles.finishValue}>{Math.max(1, Math.round(finishedSeconds / 60))} min</Text><Text style={styles.finishLabel}>practiced</Text></View>
        </View>
        {reminderOffer === 'open' ? (
          <LessonReminderOffer
            onAnswered={(next) => {
              setReminderOffer('closed');
              // If saving fails the stored reminder rolls back, so cancel the
              // notification that was just scheduled instead of orphaning it.
              // A rejected save counts as a failed one.
              void setReminder(next).catch(() => false).then(async (saved) => {
                if (!saved && next.notificationId) await cancelPracticeReminder(next);
              }).catch(() => undefined);
            }}
            reminder={reminder}
          />
        ) : null}
        <Pressable accessibilityRole="button" onPress={leaveCompletedScene} style={sharedStyles.primaryButton} testID="scene-completion-primary"><Text style={sharedStyles.primaryButtonText}>{completionAction}</Text><ChevronRight color={colors.white} size={18} /></Pressable>
        <View style={styles.learned} testID="scene-completion-phrases">
          {missedPhrases.length ? <Text accessibilityRole="header" style={sharedStyles.eyebrow}>Worth another listen</Text> : null}
          {missedPhrases.map(phraseRow)}
          {otherPhrases.length ? (
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: showAllPhrases }} onPress={() => { hapticSelect(); setShowAllPhrases((shown) => !shown); }} style={styles.learnedToggle} testID="scene-completion-phrases-toggle">
              <Text style={styles.learnedToggleText}>{missedPhrases.length
                ? `${showAllPhrases ? 'Hide' : 'Show'} the other ${otherPhrases.length === 1 ? 'phrase' : `${otherPhrases.length} phrases`}`
                : `${showAllPhrases ? 'Hide' : 'Show'} the ${otherPhrases.length === 1 ? 'phrase' : `${otherPhrases.length} phrases`} you practiced`}</Text>
              {showAllPhrases ? <ChevronUp color={colors.ink} size={18} /> : <ChevronDown color={colors.ink} size={18} />}
            </Pressable>
          ) : null}
          {showAllPhrases ? otherPhrases.map(phraseRow) : null}
        </View>
        <Pressable accessibilityRole="button" onPress={replay} style={styles.secondaryButton} testID="scene-completion-secondary"><RotateCcw color={colors.ink} size={18} /><Text style={styles.secondaryText}>Practice again</Text></Pressable>
        {guidedLesson ? (
          <Pressable accessibilityRole="button" onPress={() => router.replace('/')} style={styles.tertiaryButton} testID="scene-completion-tertiary">
            <Text style={styles.tertiaryText}>Back to Today</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    );
  }

  if (nameStepOpen || needsName) {
    const editingName = nameStepOpen && !needsName;
    const draft = nameDraft.trim();
    const saveName = () => {
      if (!draft) return;
      hapticSelect();
      const previousName = practiceName.trim();
      if (previousName && previousName !== draft && sourceScene) {
        const personalizeFor = (name: string) => (text: string) => text.replace(/\.\.\.|…/gu, name);
        const oldPersonalize = personalizeFor(previousName);
        const newPersonalize = personalizeFor(draft);
        const renamedPhrases = new Map<string, string>();
        for (const sourceBeat of sourceScene.beats) {
          for (const choice of sourceBeat.choices) {
            if (/मेरा नाम (?:\.\.\.|…)/u.test(choice.hi)) {
              renamedPhrases.set(oldPersonalize(choice.hi), newPersonalize(choice.hi));
            }
          }
        }
        if (renamedPhrases.size > 0 && attemptRef.current.weakPhrases.some((phrase) => renamedPhrases.has(phrase))) {
          const updatedWeakPhrases = [...new Set(attemptRef.current.weakPhrases.map((phrase) => renamedPhrases.get(phrase) ?? phrase))];
          attemptRef.current = { ...attemptRef.current, weakPhrases: updatedWeakPhrases };
          setWeakPhrases(updatedWeakPhrases);
          checkpointScene?.(activeScene.id, progressBeatRef.current, { ...attemptRef.current, seconds: elapsedBeforeResumeRef.current + elapsedSeconds() });
        }
      }
      setPracticeName(draft);
      updateLearnerProfile?.({ displayName: draft });
      setNameStepOpen(false);
    };
    const closeNameStep = () => {
      if (editingName) {
        setNameDraft(practiceName);
        setNameStepOpen(false);
        return;
      }
      closeLesson();
    };
    return (
      // Pad the step above the keyboard on both iOS and Android (under Android edge-to-edge,
      // softwareKeyboardLayoutMode alone does not resize the window). Continue stays in a footer,
      // not in the scrolling content, so larger text scrolls inside the step without sliding the button under the keyboard.
      <KeyboardAvoidingView
        key="scene-name-step"
        behavior={Platform.OS === 'web' ? undefined : 'padding'}
        style={sharedStyles.screen}
        testID="scene-name-step-keyboard"
      >
        <Stack.Screen options={{ headerShown: false, title: activeScene.title }} />
        <ScrollView
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={[styles.content, styles.nameStep, { paddingTop: insets.top + spacing.sm, paddingBottom: spacing.lg }]}
          keyboardShouldPersistTaps="handled"
          style={styles.nameStepScroll}
          testID="scene-name-step"
        >
          <Pressable accessibilityLabel={editingName ? 'Close name change' : 'Close lesson'} accessibilityRole="button" onPress={closeNameStep} style={styles.closeButton} testID="scene-close">
            <X color={colors.ink} size={18} strokeWidth={2.2} />
          </Pressable>
          <View style={styles.nameStepBody}>
            <Image
              {...(Platform.OS === 'web'
                ? { 'aria-hidden': true }
                : { accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no' })}
              cachePolicy="memory-disk"
              contentFit="cover"
              source={ashaPortrait}
              style={styles.nameStepAsha}
              testID="scene-name-asha-portrait"
              transition={0}
            />
            <Text accessibilityRole="header" style={styles.nameStepTitle}>What’s your name?</Text>
            <Text style={styles.nameStepBody2}>You’ll learn to say it in Hindi.</Text>
            <TextInput
              accessibilityLabel="Your name for Hindi practice"
              autoCapitalize="words"
              autoComplete="given-name"
              autoCorrect={false}
              autoFocus
              maxLength={40}
              onChangeText={setNameDraft}
              onSubmitEditing={saveName}
              placeholder="Your name"
              placeholderTextColor={colors.muted}
              returnKeyType="done"
              style={styles.nameInput}
              testID="scene-practice-name"
              textContentType="givenName"
              value={nameDraft}
            />
          </View>
        </ScrollView>
        <View style={[styles.nameStepFooter, { paddingBottom: insets.bottom + spacing.md }]}>
          <Text style={styles.nameStepNote}>Stays on this device.</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !draft }}
            disabled={!draft}
            onPress={saveName}
            style={[sharedStyles.primaryButton, !draft && styles.disabled]}
            testID="scene-name-continue"
          >
            <Text style={sharedStyles.primaryButtonText}>Continue</Text>
            <ChevronRight color={colors.white} size={18} />
          </Pressable>
        </View>
        <StatusBarScrim />
      </KeyboardAvoidingView>
    );
  }

  const ashaAudioDisabled = (!aiConsent && !hasOfflineSpeech(beat.npc)) || pronunciationBusy;
  const answerAudioDisabled = (!aiConsent && !hasOfflineSpeech(lessonAudioText(target.hi))) || pronunciationBusy;
  const ashaListenHint = !aiConsent && !hasOfflineSpeech(beat.npc)
    ? 'Agree to connected AI processing to enable this voice.'
    : pronunciationBusy
      ? 'Finish pronunciation practice before playing another voice.'
      : aiConsent
        ? hearFirst
          ? 'Plays Asha’s Hindi phrase.'
          : 'Plays the Hindi situation, then its English translation.'
        : 'Plays bundled Hindi lesson audio offline.';

  const tryAgainOffered = resolution === 'incorrect' && (effectiveMode === 'choice' || effectiveMode === 'wordOrder') && !answerShown;
  const finishLabel = (review ? review.position === review.queue.length - 1 : beatIndex === activeScene.beats.length - 1 && buildReviewQueue().length === 0) ? 'Finish' : 'Continue';

  const feedbackSheet = resolution !== null ? (
    <View
      style={[styles.feedbackSheet, { paddingBottom: Math.max(spacing.md, insets.bottom) }]}
      testID="scene-feedback-sheet"
    >
      {/* Feedback can outgrow the screen at large text sizes; scroll it so the actions stay reachable. */}
      <ScrollView
        bounces={false}
        keyboardShouldPersistTaps="handled"
        style={{ maxHeight: windowHeight * 0.5, flexGrow: 0 }}
        testID="scene-feedback-scroll"
      >
      <View testID="scene-feedback">
        <MotionReveal
          mode={motionMode}
          motionKey={`${activeScene.id}-${turnKey}-${resolution}`}
          style={[styles.feedbackHeader, largeTextLayout && styles.feedbackHeaderLarge]}
          testID="scene-result"
        >
          <View style={styles.resultCopy}>
            <Text style={[styles.resultEyebrow, resolution === 'incorrect' && styles.resultWrongText]}>{resultTitle(correct)}</Text>
            {feedbackReply ? (
              scriptPreference === 'both' ? (
                <View style={styles.resultReplyBlock}>
                  <Text accessibilityLanguage="hi-IN" style={styles.resultHindiScript}>{feedbackReply}</Text>
                  <Text style={styles.resultRomanized}>{romanizeDevanagari(feedbackReply)}</Text>
                </View>
              ) : (
                <Text accessibilityLanguage={scriptPreference === 'latin' ? undefined : 'hi-IN'} style={[styles.resultHindi, scriptPreference !== 'latin' && styles.resultHindiScript]}>
                  {lessonHindiLabel(feedbackReply, scriptPreference)}
                </Text>
              )
            ) : null}
            {englishMistakeFeedback ? (
              <Text style={[styles.resultBody, styles.resultWrongText]} testID="scene-result-feedback">{englishMistakeFeedback}</Text>
            ) : null}
            {resolution === 'incorrect' && effectiveMode === 'wordOrder' ? (
              <View style={styles.wordOrderSolution} testID="scene-word-order-solution">
                <Text style={styles.wordOrderSolutionLabel}>NATURAL ORDER</Text>
                {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={styles.wordOrderSolutionHindi}>{target.hi}</Text> : null}
                {scriptPreference !== 'devanagari' ? <Text style={styles.wordOrderSolutionLatin}>{target.latin}</Text> : null}
              </View>
            ) : null}
          </View>
          {answerVisible ? (
            <Pressable
              accessibilityLabel={saved ? 'Remove saved phrase' : 'Save phrase'}
              accessibilityRole="button"
              accessibilityState={{ selected: saved }}
              onPress={toggleSavedPhrase}
              style={[styles.saveButton, saved && styles.saveButtonActive]}
              testID="scene-save"
            >
              <Bookmark color={saved ? colors.white : colors.ink} fill={saved ? colors.white : 'transparent'} size={19} />
            </Pressable>
          ) : null}
        </MotionReveal>
      </View>

      {answerVisible ? (
        <>
          <View style={styles.toolStrip} testID="scene-tool-strip">
          <Pressable
            accessibilityLabel="Hear the answer"
            accessibilityRole="button"
            accessibilityState={{ disabled: answerAudioDisabled }}
            disabled={answerAudioDisabled}
            hitSlop={4}
            onPress={() => play(target.hi, 1)}
            style={[styles.toolPillPrimary, answerAudioDisabled && styles.disabled]}
            testID="scene-answer-listen"
          >
            <Volume2 color={colors.brandText} size={15} />
            <Text style={styles.toolPillPrimaryText}>Listen</Text>
          </Pressable>
          <Pressable
            accessibilityLabel="Hear the answer slowly"
            accessibilityRole="button"
            accessibilityState={{ disabled: answerAudioDisabled }}
            disabled={answerAudioDisabled}
            hitSlop={4}
            onPress={() => play(target.hi, slowRate)}
            style={[styles.toolPillQuiet, answerAudioDisabled && styles.disabled]}
            testID="scene-answer-slow"
          >
            <Text style={styles.toolPillQuietText}>0.75×</Text>
          </Pressable>
          <Pressable
            accessibilityHint={aiConsent ? 'Opens word-by-word meanings for this answer.' : 'Agree to connected AI processing to unpack words.'}
            accessibilityLabel="Unpack words"
            accessibilityRole="button"
            accessibilityState={{ disabled: !aiConsent }}
            disabled={!aiConsent}
            hitSlop={4}
            onPress={() => openWordSheet(null)}
            style={[styles.toolPill, !aiConsent && styles.disabled]}
            testID="scene-unpack-words"
          >
            <Sparkles color={colors.ink} size={15} />
            <Text style={styles.toolPillText}>Unpack</Text>
          </Pressable>
          {aiConsent && !needsName ? (
            <Pressable
              accessibilityHint="Opens pronunciation practice for this answer."
              accessibilityLabel="Practice speaking"
              accessibilityRole="button"
              hitSlop={4}
              onPress={openSpeakSheet}
              style={styles.toolPill}
              testID="scene-speak"
            >
              <Mic color={colors.ink} size={15} />
              <Text style={styles.toolPillText}>Speak</Text>
            </Pressable>
          ) : null}
          </View>
          {!aiConsent ? (
            <Text style={styles.offlineToolHint} testID="scene-words-hint">
              Turn on Asha coaching above or in Settings to unpack individual words.
            </Text>
          ) : null}
        </>
      ) : null}
      </ScrollView>

      <View style={styles.actionRow} testID="scene-answer-actions">
        {tryAgainOffered ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: pronunciationBusy }}
            disabled={pronunciationBusy}
            onPress={tryAgain}
            style={[styles.tryAgainButton, styles.actionBarShared, pronunciationBusy && styles.disabled]}
            testID="scene-try-again"
          >
            <RotateCcw color={colors.brand} size={19} />
            <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={styles.tryAgainText}>Try again</Text>
          </Pressable>
        ) : null}
        {choiceAnswerHidden ? (
          <Pressable accessibilityRole="button" onPress={() => { hapticSelect(); setAnswerShown(true); }} style={[styles.secondaryButton, styles.actionBarShared]} testID="scene-show-answer">
            <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={styles.secondaryText}>Show answer</Text>
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" onPress={next} style={tryAgainOffered ? [styles.nextButton, styles.actionBarShared] : styles.nextButton} testID="scene-continue">
            <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={styles.nextText}>{finishLabel}</Text>
            <ChevronRight color={colors.white} size={18} />
          </Pressable>
        )}
      </View>
    </View>
  ) : null;

  return (
    <View
      key="scene-run"
      style={sharedStyles.screen}
      testID="scene-screen"
    >
    <ScrollView
      ref={sceneScrollRef}
      contentInsetAdjustmentBehavior="never"
      contentContainerStyle={[
        styles.content,
        styles.contentGrow,
        {
          paddingTop: insets.top + spacing.sm,
          paddingBottom: resolution !== null ? spacing.lg : Math.max(spacing.xl, insets.bottom + spacing.md),
        },
      ]}
      keyboardShouldPersistTaps="handled"
      style={sharedStyles.screen}
      testID="scene-scroll"
    >
      {/* The lesson draws its own minimal progress bar instead of a navigation bar. */}
      <Stack.Screen options={{ headerShown: false, title: activeScene.title }} />
      <View style={styles.lessonHeader}>
        <View style={[styles.progressHeader, largeTextLayout && styles.progressHeaderLarge]} testID="scene-progress-header">
          <Pressable
            accessibilityHint="Leaves this lesson. Your progress is saved at the current turn."
            accessibilityLabel="Close lesson"
            accessibilityRole="button"
            onPress={closeLesson}
            style={styles.closeButton}
            testID="scene-close"
          >
            <X color={colors.ink} size={18} strokeWidth={2.2} />
          </Pressable>
          <Text accessibilityRole="header" style={[styles.lessonTitle, largeTextLayout && styles.lessonTitleLarge]}>{activeScene.title}</Text>
        </View>
        <View style={styles.progressTrack}>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.beatSegments}>
            {/* During review the dots count the review turns, so the bar shows what is left instead of looking finished. */}
            {(review ? review.queue : activeScene.beats).map((_, index) => {
              const position = review ? review.position : beatIndex;
              const filled = index < position || (index === position && (resolution !== null || alreadyResolvedIncorrect));
              return <View key={index} style={[styles.beatSegment, filled && styles.beatSegmentFilled]} testID={`scene-beat-segment-${index}`} />;
            })}
          </View>
          <Text
            accessibilityLabel={review ? `Review ${review.position + 1} of ${review.queue.length}` : `Turn ${beatIndex + 1} of ${activeScene.beats.length}`}
            style={styles.turn}
            testID="scene-turn-counter"
          >
            {review ? `Review ${review.position + 1}/${review.queue.length}` : `${beatIndex + 1}/${activeScene.beats.length}`}
          </Text>
        </View>
      </View>

      {review ? <Text style={styles.resumeNotice} testID="scene-review-note">One more time: {review.queue.length === 1 ? 'the phrase' : 'the phrases'} you missed.</Text> : null}
      {incompatibleCheckpoint ? <Text style={styles.resumeNotice}>This saved lesson no longer matches its turns. Start again at turn 1 so your results stay accurate.</Text> : null}
      {legacyCheckpoint ? <Text style={styles.resumeNotice}>This older saved lesson has no answer history. Start again at turn 1 so your lesson results are complete.</Text> : null}
      {initialBeatIndex > 0 && beatIndex === initialBeatIndex && resolution === null ? <FadingNotice style={styles.resumeNoticeQuiet}>Picking up where you left off.</FadingNotice> : null}

      {!aiConsent ? (
        <View style={styles.offlineNote}>
          {/* Lessons never needed a choice here: they always run offline. One quiet line, details on request. */}
          {/* hitSlop lifts the 18pt line to a 44pt target without changing how the note looks. */}
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: showAiDetails }} hitSlop={14} onPress={() => setShowAiDetails((shown) => !shown)} testID="scene-ai-details">
            <Text style={styles.offlineNoteText}>Works offline · <Text style={styles.offlineNoteLink}>{showAiDetails ? 'Hide Asha coaching details' : 'Add Asha coaching'}</Text></Text>
          </Pressable>
          {showAiDetails ? <AiConsentGate /> : null}
        </View>
      ) : null}
      {audioError ? <Text accessibilityRole="alert" style={styles.audioError}>{audioError}</Text> : null}

      {resolution === null ? (
        <View style={styles.ashaCard} testID="scene-asha-card">
          <View style={[styles.ashaCardHeader, largeTextLayout && styles.ashaCardHeaderLarge]} testID="scene-asha-row">
            <View style={styles.ashaIdentity}>
              <Image
                {...(Platform.OS === 'web'
                  ? { 'aria-hidden': true }
                  : { accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no' })}
                cachePolicy="memory-disk"
                contentFit="cover"
                source={ashaPortrait}
                style={styles.asha}
                testID="scene-asha-portrait"
                transition={0}
              />
              <Text style={styles.speakerName}>Asha</Text>
            </View>
            <View style={styles.speakerButtons} testID="scene-speaker-buttons">
              <Pressable
                accessibilityHint={ashaListenHint}
                accessibilityLabel="Hear Asha"
                accessibilityRole="button"
                accessibilityState={{ disabled: ashaAudioDisabled }}
                disabled={ashaAudioDisabled}
                hitSlop={4}
                onPress={() => play(situationPromptSpeech ?? beat.npc)}
                style={[styles.speaker, ashaAudioDisabled && styles.disabled]}
              >
                <Volume2 color={colors.brandText} size={15} />
                <Text style={styles.speakerText}>Listen</Text>
              </Pressable>
              <Pressable
                accessibilityLabel="Hear Asha slowly"
                accessibilityRole="button"
                accessibilityState={{ disabled: ashaAudioDisabled }}
                disabled={ashaAudioDisabled}
                hitSlop={4}
                onPress={() => play(beat.npc, slowRate)}
                style={[styles.speakerSlow, ashaAudioDisabled && styles.disabled]}
                testID="scene-listen-slow"
              >
                <Text style={styles.speakerSlowText}>0.75×</Text>
              </Pressable>
            </View>
          </View>
          {englishFirstSetup ? (
            <View style={styles.ashaCardBody}>
              {/* Starter and Beginner lessons lead with the moment in English; the Hindi stays one tap of Listen away. */}
              <Text style={styles.setupEnglish}>{beat.translation}</Text>
              {/* A listening turn keeps the line off screen until it is answered, so the ear does the work. */}
              {hearFirst && effectiveMode === 'choice' && !answerVisible ? null : (
                <Text accessibilityLanguage={scriptPreference === 'latin' ? undefined : 'hi-IN'} style={[styles.setupHindi, scriptPreference !== 'latin' && styles.setupHindiScript]}>
                  {scriptPreference === 'both'
                    ? <>{beat.npc}{'\n'}<Text style={styles.setupHindi}>{romanizeDevanagari(beat.npc)}</Text></>
                    : lessonHindiLabel(beat.npc, scriptPreference)}
                </Text>
              )}
            </View>
          ) : (
            <View style={styles.ashaCardBody}>
              <Text accessibilityLanguage={scriptPreference === 'latin' ? undefined : 'hi-IN'} style={[styles.npc, scriptPreference !== 'latin' && styles.npcHindi]}>
                {scriptPreference === 'both'
                  ? <>{beat.npc}{'\n'}<Text style={styles.npcLatin}>{romanizeDevanagari(beat.npc)}</Text></>
                  : lessonHindiLabel(beat.npc, scriptPreference)}
              </Text>
              <Text style={styles.translation}>{beat.translation}</Text>
            </View>
          )}
        </View>
      ) : (
        <View style={styles.ashaRecap} testID="scene-asha-recap">
          <Image
            {...(Platform.OS === 'web'
              ? { 'aria-hidden': true }
              : { accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no' })}
            cachePolicy="memory-disk"
            contentFit="cover"
            source={ashaPortrait}
            style={styles.ashaSmall}
            testID="scene-asha-recap-portrait"
            transition={0}
          />
          <View style={styles.ashaRecapCopy}>
            {englishFirstSetup ? (
              <>
                <Text numberOfLines={largeTextLayout ? undefined : 1} style={styles.ashaRecapPrimary}>{beat.translation}</Text>
                {hearFirst && effectiveMode === 'choice' && !answerVisible ? null : (
                  <Text accessibilityLanguage={scriptPreference === 'latin' ? undefined : 'hi-IN'} numberOfLines={largeTextLayout ? undefined : 1} style={styles.ashaRecapSecondary}>
                    {lessonHindiLabel(beat.npc, scriptPreference)}
                  </Text>
                )}
              </>
            ) : (
              <>
                <Text accessibilityLanguage={scriptPreference === 'latin' ? undefined : 'hi-IN'} numberOfLines={largeTextLayout ? undefined : 1} style={[styles.ashaRecapPrimary, scriptPreference !== 'latin' && styles.ashaRecapHindi]}>
                  {lessonHindiLabel(beat.npc, scriptPreference)}
                </Text>
                <Text numberOfLines={largeTextLayout ? undefined : 1} style={styles.ashaRecapSecondary}>{beat.translation}</Text>
              </>
            )}
          </View>
          <Pressable
            accessibilityHint={ashaListenHint}
            accessibilityLabel="Hear Asha"
            accessibilityRole="button"
            accessibilityState={{ disabled: ashaAudioDisabled }}
            disabled={ashaAudioDisabled}
            onPress={() => play(situationPromptSpeech ?? beat.npc)}
            style={[styles.recapAudioButton, ashaAudioDisabled && styles.disabled]}
          >
            <Volume2 color={colors.brandText} size={17} />
          </Pressable>
        </View>
      )}

      <View style={styles.practiceStage} testID="scene-sheet">
        {currentUsesName && resolution === null && practiceName.trim() ? (
          <View style={styles.nameRow}>
            <Text numberOfLines={1} style={styles.nameRowText}>Practicing as {practiceName.trim()}</Text>
            {/* hitSlop lifts the 13pt link to a 44pt target without changing how it looks. */}
            <Pressable accessibilityLabel="Change your practice name" accessibilityRole="button" hitSlop={14} onPress={() => { setNameDraft(practiceName); setNameStepOpen(true); }} testID="scene-change-name">
              <Text style={styles.nameRowLink}>Change</Text>
            </Pressable>
          </View>
        ) : null}

        {resolution === null ? (
          <View style={[styles.answerHeader, largeTextLayout && styles.answerHeaderLarge]}>
            <Text style={styles.answerTitle}>{effectivePrompt}</Text>
            <Pressable
              accessibilityLabel={showHint ? 'Hide Asha’s hint' : 'Show Asha’s hint'}
              accessibilityRole="button"
              accessibilityState={{ expanded: showHint }}
              onPress={() => setShowHint((visible) => !visible)}
              style={[styles.hintButton, showHint && styles.hintButtonActive]}
              testID="scene-hint-button"
            >
              <HelpCircle color={showHint ? colors.white : colors.muted} size={19} strokeWidth={2} />
            </Pressable>
          </View>
        ) : null}
        {resolution === null && showHint ? <Text style={styles.hintBody}>{effectiveTip}</Text> : null}

        {effectiveMode === 'choice' ? (
          <View key={choicePresentation.key} style={styles.choices} testID="scene-choices">
            {choicePresentation.choices.map(({ item: choice, sourceIndex }) => {
              const selected = picked === sourceIndex;
              const revealed = picked !== null && choice.correct && answerVisible;
              const answered = picked !== null && (answerVisible || selected);
              const wrong = selected && !choice.correct;
              const dimmed = picked !== null && !selected && !revealed;
              const answerStatus = revealed ? ', correct answer' : wrong ? ', your answer, incorrect' : '';
              const accessibilityLabel = answered
                ? `${lessonHindiLabel(choice.hi, scriptPreference, choice.latin)} ${choice.en}${answerStatus}`
                : lessonHindiLabel(choice.hi, scriptPreference, choice.latin);
              return (
                <Pressable
                  key={choice.hi}
                  testID={`scene-choice-${sourceIndex}`}
                  accessibilityLabel={accessibilityLabel}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: picked !== null || pronunciationBusy || needsName, selected }}
                  disabled={picked !== null || pronunciationBusy || needsName}
                  onPress={() => choose(sourceIndex)}
                  style={[
                    styles.choice,
                    largeTextLayout && styles.choiceLarge,
                    dimmed && styles.choiceDimmed,
                    wrong && styles.choiceWrong,
                    revealed && styles.choiceCorrect,
                  ]}
                >
                  <View style={[styles.choiceCopy, largeTextLayout && styles.choiceCopyLarge]} testID="scene-choice-copy">
                    {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={[styles.choiceHindi, revealed && styles.choiceHindiCorrect, wrong && styles.choiceHindiWrong]}>{choice.hi}</Text> : null}
                    {scriptPreference !== 'devanagari' ? <Text style={[styles.choiceRomanized, revealed && styles.choiceMetaCorrect, wrong && styles.choiceMetaWrong]}>{choice.latin}</Text> : null}
                    {answered ? <Text style={[styles.choiceMeaning, revealed && styles.choiceMetaCorrect, wrong && styles.choiceMetaWrong]}>{choice.en}</Text> : null}
                  </View>
                  {selected ? (choice.correct ? <Check color={colors.white} size={22} /> : <X color={colors.danger} size={22} />) : revealed ? <Check color={colors.white} size={22} /> : null}
                </Pressable>
              );
            })}
          </View>
        ) : effectiveMode === 'wordOrder' ? (
          <WordOrderPractice
            scriptPreference={scriptPreference}
            disabled={pronunciationBusy || resolution !== null || needsName}
            key={`word-order-${activeScene.id}-${turnKey}-${target.hi}-${wordOrderRetryNonce}`}
            onResolve={handleAlternateResult}
            showInstructions={false}
            targetHi={target.hi}
            targetLatin={target.latin}
          />
        ) : effectiveMode === 'sayAloud' ? (
          <SayAloudPractice
            audioDisabled={answerAudioDisabled}
            disabled={pronunciationBusy || resolution !== null || needsName}
            key={`say-aloud-${activeScene.id}-${turnKey}-${target.hi}`}
            onPlay={(rate) => play(target.hi, rate)}
            onResolve={handleAlternateResult}
            scriptPreference={scriptPreference}
            slowRate={slowRate}
            targetEn={target.en}
            targetHi={target.hi}
            targetLatin={target.latin}
          />
        ) : (
          <RecallRevealPractice
            aloud={beat.recallAloud === true}
            scriptPreference={scriptPreference}
            disabled={pronunciationBusy || resolution !== null || needsName}
            key={`recall-reveal-${activeScene.id}-${turnKey}-${target.hi}`}
            onResolve={handleAlternateResult}
            targetEn={target.en}
            targetHi={target.hi}
            targetLatin={target.latin}
          />
        )}
      </View>

      <WordDefinitionSheet
        clientId={clientId}
        initialWord={wordSheet?.word ?? null}
        onClose={closeWordSheet}
        onDismissed={finishWordSheet}
        phrase={wordSheet?.phrase ?? target.hi}
        reducedMotion={reducedMotion}
        scriptPreference={learnerProfile?.scriptPreference ?? 'both'}
        visible={wordSheetVisible && wordSheet !== null}
      />
      {aiConsent && !needsName && speakSheetMounted ? (
        <SceneSpeakSheet
          key={`${activeScene.id}-${turnKey}-${target.hi}`}
          lessonTitle={activeScene.title}
          onActivityChange={setPronunciationBusy}
          onClose={closeSpeakSheet}
          onDismissed={finishSpeakSheet}
          reducedMotion={reducedMotion}
          scriptPreference={scriptPreference}
          target={target}
          visible={speakSheetVisible}
        />
      ) : null}
    </ScrollView>
    {feedbackSheet}
    <StatusBarScrim />
    </View>
  );
}

/** Listen and Slow for one Hindi phrase, so a learner can hear it at full speed and then pick the sounds apart. */
function PhraseAudioButtons({ disabled, label, onPlay, slowRate, testID }: { disabled: boolean; label: string; onPlay: (playbackRate: number) => void; slowRate: number; testID?: string }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.phraseAudio} testID={testID}>
      <Pressable accessibilityLabel={`Hear ${label}`} accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} hitSlop={4} onPress={() => onPlay(1)} style={[styles.speaker, disabled && styles.disabled]}>
        <Volume2 color={colors.brandText} size={16} />
        <Text style={styles.speakerText}>Listen</Text>
      </Pressable>
      <Pressable accessibilityLabel={`Hear ${label} slowly`} accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} hitSlop={4} onPress={() => onPlay(slowRate)} style={[styles.speaker, styles.speakerQuiet, disabled && styles.disabled]}>
        <Volume1 color={colors.brandText} size={16} />
        <Text style={styles.speakerText}>Slow</Text>
      </Pressable>
    </View>
  );
}

/** A one-line status that is read out, then fades away after 3 s so it does not linger above the turn. */
function FadingNotice({ children, style }: { children: string; style: StyleProp<TextStyle> }) {
  const [opacity] = useState(() => new Animated.Value(1));
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const animation = Animated.timing(opacity, { toValue: 0, duration: 400, delay: 3000, useNativeDriver: true });
    animation.start(({ finished }) => { if (finished) setGone(true); });
    return () => animation.stop();
  }, [opacity]);
  if (gone) return null;
  return <Animated.Text accessibilityLiveRegion="polite" style={[style, { opacity }]}>{children}</Animated.Text>;
}

const useStyles = makeStyles((c) => ({
  content: { width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', paddingHorizontal: spacing.gutter, paddingTop: spacing.sm, paddingBottom: 0, gap: spacing.lg },
  contentGrow: { flexGrow: 1 },
  center: { flex: 1, backgroundColor: c.background, alignItems: 'center', justifyContent: 'center', gap: spacing.xl, padding: spacing.xl },
  lessonHeader: { gap: spacing.sm },
  progressHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingRight: layout.touchTarget + spacing.md },
  progressTrack: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  progressHeaderLarge: { alignItems: 'stretch', flexDirection: 'column', gap: spacing.sm, paddingRight: 0 },
  lessonTitle: { ...type.headline, color: c.ink, flex: 1, textAlign: 'center' },
  lessonTitleLarge: { flex: 0 },
  closeButton: { width: 44, height: 44, borderRadius: radius.pill, borderCurve: 'continuous', backgroundColor: c.paperRaised, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' },
  beatSegments: { minWidth: 0, flex: 1, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  beatSegment: { minWidth: 0, flex: 1, height: 6, borderRadius: radius.pill, backgroundColor: c.line },
  beatSegmentFilled: { backgroundColor: c.brand },
  turn: { ...type.caption, color: c.muted, fontVariant: ['lining-nums', 'tabular-nums'], fontWeight: '600' },
  resumeNotice: { ...type.caption, color: c.brandText, textAlign: 'left', fontWeight: '600' },
  resumeNoticeQuiet: { ...type.caption, color: c.muted, textAlign: 'left' },
  offlineNote: { gap: spacing.sm },
  offlineNoteText: { ...type.caption, color: c.muted },
  offlineNoteLink: { color: c.brandText, fontWeight: '700' },
  audioError: { ...type.caption, color: c.danger },
  // The prompt and audio controls share a single conversation card.
  ashaCard: {
    backgroundColor: c.backgroundWarm,
    borderColor: c.line,
    borderWidth: 1,
    borderRadius: radius.xl,
    borderCurve: 'continuous',
    padding: spacing.lg,
    gap: spacing.md,
  },
  ashaCardHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  ashaCardHeaderLarge: { flexDirection: 'column', alignItems: 'stretch', gap: spacing.md },
  ashaIdentity: { minWidth: 0, flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  asha: { width: 36, height: 36, borderRadius: radius.pill, borderColor: c.gold, borderWidth: 2, backgroundColor: c.brandSoft },
  speakerName: { ...type.caption, color: c.ink, fontWeight: '600', flexShrink: 1 },
  ashaCardBody: { gap: spacing.xs },
  npc: { ...type.headline, color: c.ink, fontWeight: '600' },
  npcHindi: hindiType(24),
  npcLatin: { ...type.label, fontFamily: 'System', color: c.brandText },
  translation: { ...type.body, color: c.muted },
  setupEnglish: { ...type.label, color: c.ink },
  setupHindi: { ...type.caption, color: c.muted },
  setupHindiScript: { ...hindiType(17), color: c.muted },
  speakerButtons: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs, flexShrink: 1 },
  speaker: { minHeight: layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderRadius: radius.pill, backgroundColor: c.brandSoft, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, flexShrink: 1 },
  speakerQuiet: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: c.brand },
  speakerText: { ...type.caption, color: c.brandText, fontWeight: '600', flexShrink: 1 },
  speakerSlow: { minHeight: layout.touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: c.background, borderWidth: 1, borderColor: c.line, paddingHorizontal: spacing.sm },
  speakerSlowText: { ...type.caption, color: c.muted, fontWeight: '600', fontVariant: ['lining-nums', 'tabular-nums'] },
  // Compact single-row Asha recap shown once the turn is answered so the choice and feedback sheet stay above the fold.
  ashaRecap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: c.paper,
    borderColor: c.line,
    borderWidth: 1,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    paddingLeft: spacing.md,
    paddingRight: spacing.sm,
    paddingVertical: spacing.sm,
  },
  ashaSmall: { width: 32, height: 32, borderRadius: radius.pill, borderColor: c.gold, borderWidth: 2, backgroundColor: c.brandSoft },
  ashaRecapCopy: { minWidth: 0, flex: 1, gap: 2 },
  ashaRecapPrimary: { ...type.label, color: c.ink },
  ashaRecapHindi: { ...hindiType(17), color: c.ink },
  ashaRecapSecondary: { ...type.caption, color: c.muted },
  recapAudioButton: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: c.brandSoft, alignItems: 'center', justifyContent: 'center' },
  practiceStage: { gap: spacing.md },
  answerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  answerHeaderLarge: { flexDirection: 'column', alignItems: 'stretch' },
  answerTitle: { ...type.headline, minWidth: 0, flex: 1, color: c.ink },
  hintButton: { width: 44, height: 44, borderRadius: radius.pill, borderCurve: 'continuous', backgroundColor: c.paper, borderWidth: 1, borderColor: c.lineStrong, alignItems: 'center', justifyContent: 'center' },
  hintButtonActive: { backgroundColor: c.ink, borderColor: c.ink },
  hintBody: { ...type.body, color: c.muted },
  choices: { gap: spacing.sm },
  choice: { minHeight: 64, backgroundColor: c.paperRaised, borderColor: c.lineStrong, borderWidth: 1.5, borderRadius: radius.lg, borderCurve: 'continuous', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  choiceLarge: { alignItems: 'stretch', flexDirection: 'column' },
  choiceDimmed: { opacity: 0.55 },
  choiceCorrect: { borderColor: c.forest, backgroundColor: c.forest },
  choiceWrong: { borderColor: c.danger, backgroundColor: c.dangerSoft },
  choiceCopy: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: spacing.sm, rowGap: spacing.xs },
  choiceCopyLarge: { flex: 0, width: '100%' },
  choiceHindi: { ...hindiType(20), width: '100%', color: c.ink },
  choiceHindiCorrect: { color: c.white },
  choiceHindiWrong: { color: c.danger },
  choiceRomanized: { ...type.caption, color: c.muted },
  choiceMeaning: { ...type.caption, color: c.muted },
  choiceMetaCorrect: { color: c.white, opacity: 0.85 },
  choiceMetaWrong: { color: c.danger, opacity: 0.85 },
  disabled: { opacity: 0.4 },
  // Unified pinned bottom feedback sheet replacing the 4 stacked post-answer cards.
  feedbackSheet: {
    backgroundColor: c.paperRaised,
    borderTopWidth: 1,
    borderTopColor: c.line,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    borderCurve: 'continuous',
    paddingHorizontal: spacing.gutter,
    paddingTop: spacing.lg,
    gap: spacing.md,
    boxShadow: '0 -8px 24px rgba(23, 37, 35, 0.08)',
  },
  feedbackHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  feedbackHeaderLarge: { flexDirection: 'column', alignItems: 'stretch' },
  resultCopy: { minWidth: 0, flex: 1, gap: spacing.xs },
  resultEyebrow: { ...type.eyebrow, color: c.forestText },
  resultWrongText: { color: c.danger },
  resultBody: { ...type.body, color: c.ink },
  resultReplyBlock: { gap: 2 },
  resultHindi: { ...type.headline, color: c.ink, fontWeight: '600' },
  resultHindiScript: { ...hindiType(20), color: c.ink },
  resultRomanized: { ...type.caption, color: c.muted },
  wordOrderSolution: { marginTop: spacing.xs, borderTopColor: c.dangerLine, borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.xs },
  wordOrderSolutionLabel: { ...type.eyebrow, color: c.muted },
  wordOrderSolutionHindi: { ...hindiType(20), color: c.ink },
  wordOrderSolutionLatin: { ...type.label, color: c.brandText },
  saveButton: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: c.background, borderColor: c.lineStrong, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  saveButtonActive: { backgroundColor: c.brand, borderColor: c.brand },
  toolStrip: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  offlineToolHint: { ...type.caption, color: c.muted, marginTop: spacing.xs },
  toolPillPrimary: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderRadius: radius.pill, backgroundColor: c.brandSoft, paddingHorizontal: spacing.md },
  toolPillPrimaryText: { ...type.caption, color: c.brandText, fontWeight: '600' },
  toolPillQuiet: { minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: c.background, borderWidth: 1, borderColor: c.line, paddingHorizontal: spacing.md },
  toolPillQuietText: { ...type.caption, color: c.muted, fontWeight: '600', fontVariant: ['lining-nums', 'tabular-nums'] },
  toolPill: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderRadius: radius.pill, backgroundColor: c.paper, borderWidth: 1, borderColor: c.lineStrong, paddingHorizontal: spacing.md },
  toolPillText: { ...type.caption, color: c.ink, fontWeight: '600' },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  actionBarShared: { flex: 1, width: 'auto', minWidth: 0, minHeight: 52, paddingHorizontal: spacing.md },
  tryAgainButton: { width: '100%', minHeight: 52, alignSelf: 'stretch', borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.paperRaised, borderColor: c.brand, borderWidth: 1.5, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.lg },
  tryAgainText: { ...type.label, color: c.brandText },
  nextButton: { ...buttons.primary, width: '100%', alignSelf: 'stretch' },
  nextText: buttons.primaryText,
  phraseAudio: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  learned: { gap: spacing.sm },
  learnedRow: { backgroundColor: c.paperRaised, borderRadius: radius.lg, borderCurve: 'continuous', padding: spacing.lg, gap: spacing.sm },
  learnedCopy: { gap: spacing.xs },
  learnedHindi: { ...hindiType(20), color: c.ink },
  learnedLatin: { ...type.caption, color: c.brandText },
  learnedLatinOnly: { ...type.headline, color: c.ink, fontWeight: '600' },
  learnedMeaning: { ...type.body, color: c.muted },
  learnedToggle: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, borderRadius: radius.lg, borderCurve: 'continuous', borderWidth: 1, borderColor: c.line, paddingHorizontal: spacing.lg },
  learnedToggleText: { ...type.label, color: c.ink, flexShrink: 1 },
  nameStep: { flexGrow: 1 },
  nameStepScroll: { flex: 1 },
  nameStepFooter: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  nameStepBody: { flex: 1, justifyContent: 'center', gap: spacing.md, paddingVertical: spacing.xl },
  nameStepAsha: { width: 64, height: 64, borderRadius: radius.pill, borderColor: c.gold, borderWidth: 2, backgroundColor: c.brandSoft },
  nameStepTitle: { ...type.display, color: c.ink },
  nameStepBody2: { ...type.body, color: c.muted },
  nameStepNote: { ...type.caption, color: c.muted },
  nameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  nameRowText: { ...type.caption, flexShrink: 1, color: c.muted, fontWeight: '600' },
  nameRowLink: { ...type.caption, color: c.brandText, fontWeight: '700' },
  nameInput: { ...type.headline, minHeight: 52, borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.paperRaised, borderWidth: 1, borderColor: c.inputBorder, paddingHorizontal: spacing.md, color: c.ink },
  finish: { padding: spacing.xl, paddingBottom: spacing.xxl, gap: spacing.lg, alignItems: 'stretch' },
  finishIntro: { alignItems: 'stretch', gap: spacing.lg },
  finishBadge: { width: 74, height: 74, borderRadius: radius.pill, backgroundColor: c.brand, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  finishHeading: { alignItems: 'stretch', gap: spacing.xs },
  finishHindi: { ...type.display, color: c.brandDark, textAlign: 'center' },
  finishHindiScript: hindiType(28),
  finishGloss: { ...type.body, color: c.muted, textAlign: 'center' },
  finishTitle: { ...type.title, color: c.ink, textAlign: 'center' },
  notFoundBody: { ...type.body, color: c.muted, textAlign: 'center', maxWidth: 320 },
  finishStats: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  finishStat: { minWidth: 96, flexGrow: 1, flexBasis: 96, backgroundColor: c.paperRaised, borderRadius: radius.lg, borderCurve: 'continuous', padding: spacing.md, alignItems: 'center', gap: spacing.xs },
  finishValue: { ...type.title, color: c.ink, fontVariant: ['lining-nums', 'tabular-nums'] },
  finishLabel: { ...type.caption, color: c.muted, textAlign: 'center' },
  secondaryButton: { minHeight: 52, borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.paperRaised, borderWidth: 1, borderColor: c.lineStrong, flexDirection: 'row', gap: spacing.sm, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { ...type.label, color: c.ink },
  tertiaryButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md },
  tertiaryText: { ...type.label, color: c.brandText },
}));
