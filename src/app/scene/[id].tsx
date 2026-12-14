import { randomUUID } from 'expo-crypto';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { Bookmark, Check, ChevronRight, Flame, HelpCircle, Mic, RotateCcw, SkipForward, Sparkles, Volume2, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, useWindowDimensions, View, type StyleProp, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AiConsentGate } from '@/components/ai-consent-gate';
import { AshaPoseImage } from '@/components/asha-pose-image';
import { AshaStage } from '@/components/lesson/asha-stage';
import { ChatThread, GapTray, type ChatExchange, type ReplyState } from '@/components/lesson/chat-reply';
import { LessonFinish } from '@/components/lesson/lesson-finish';
import { LessonIntro } from '@/components/lesson/lesson-intro';
import { SayItTurn, type SayItDetail, type SayItResult } from '@/components/lesson/say-it-turn';
import { LessonReminderOffer } from '@/components/lesson-reminder-offer';
import { MotionReveal } from '@/components/motion';
import { isWordOrderPracticeable } from '@/components/practice-mode';
import { RecallRevealPractice } from '@/components/recall-reveal-practice';
import { SceneSpeakSheet } from '@/components/scene-speak-sheet';
import { StatusBarScrim } from '@/components/status-bar-scrim';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { WordOrderPractice } from '@/components/word-order-practice';
import { WordDefinitionSheet } from '@/components/word-definition-sheet';
import { buildAlternateFeedback } from '@/data/lesson-feedback';
import { lessonPlans } from '@/data/lesson-plans';
import { getScene, type BeatMode } from '@/data/scenes';
import { lessonChatOpener, setPendingLessonChat } from '@/lib/lesson-chat-handoff';
import { dueLessonTargets, introduction, introductionName } from '@/lib/lesson-review';
import { buildLessonGap } from '@/lib/lesson-gap';
import { beatPart, lessonCheckpoint, lessonMinutes, lessonPartLabels, lessonParts } from '@/lib/lesson-parts';
import { lessonArt } from '@/lib/lesson-art';
import { lessonPose } from '@/lib/lesson-pose';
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
import { buttons, hindiType, layout, lift, makeStyles, radius, spacing, type, useSharedStyles, useTheme } from '@/theme';

export { RouteErrorBoundary as ErrorBoundary } from '@/components/app-error-boundary';

/** What Asha says back to a right answer in a guided lesson. Her audio for it is bundled. */
const ASHA_PRAISE = { hi: 'बहुत अच्छा।', latin: 'Bahut achchha.', en: 'Very good.' } as const;
/** Below this window height Asha's portrait shrinks so the answers stay in view. */
const COMPACT_STAGE_BELOW = 760;

export default function SceneRoute() {
  const { id } = useLocalSearchParams<{ id: string | string[] }>();
  return <SceneScreen key={Array.isArray(id) ? id[0] : id} />;
}

function SceneScreen() {
  const { id, entry } = useLocalSearchParams<{ id: string | string[]; entry?: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useStyles();
  const sharedStyles = useSharedStyles();
  const largeTextLayout = useLargeTextLayout();
  const insets = useSafeAreaInsets();
  const { height: windowHeight, fontScale } = useWindowDimensions();
  const sceneId = Array.isArray(id) ? id[0] : id;
  const { addPracticeSeconds, aiConsent, checkpointScene, clientId, fixLessonPhrase, learnerProfile, updateLearnerProfile, markSceneComplete, motionPreference = DEFAULT_MOTION_PREFERENCE, phraseReviews, phrases, reminder: storedReminder, sceneProgress, setReminder, togglePhrase } = useAppState();
  const reminder = storedReminder ?? defaultReminderSettings();
  const scriptPreference = learnerProfile?.scriptPreference ?? 'both';
  const [practiceName, setPracticeName] = useState(learnerProfile?.displayName ?? '');
  // Earlier versions promised that a saved name would stay on the device.
  // Show the prefilled name step once before using it for connected speech.
  const [namePlayback, setNamePlayback] = useState(learnerProfile?.ashaNamePlayback);
  const approvedName = aiConsent && namePlayback ? practiceName.trim() : null;
  const sourceScene = useMemo(() => getScene(sceneId ?? ''), [sceneId]);
  const usesName = sourceScene?.beats.some((beat) => beat.choices.some((choice) => choice.correct && /मेरा नाम (?:\.\.\.|…)/u.test(choice.hi))) ?? false;
  // A turn that practices "My name is …" asks for the name on its own step first, so the lesson screen stays about Hindi.
  const [nameStepOpen, setNameStepOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState(practiceName);
  const scene = useMemo(() => {
    if (!sourceScene || !usesName || !practiceName.trim()) return sourceScene;
    // Proper names are kept exactly as entered, never guessed by transliteration.
    const personalize = (text: string) => text.replace(/\.\.\.|…/gu, () => practiceName.trim());
    return { ...sourceScene, beats: sourceScene.beats.map((beat) => ({ ...beat,
      // In Hear and Say turns Asha models the answer. Leave the chat setup alone.
      ...(/^मेरा नाम (?:\.\.\.|…)/u.test(beat.npc)
        ? { npc: personalize(beat.npc), translation: personalize(beat.translation) } : {}),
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
    // Learners can jump ahead. Skip completed lessons and wrap to any they left behind.
    const nextLessonId = [...plan.lessonIds.slice(lessonIndex + 1), ...plan.lessonIds.slice(0, lessonIndex)]
      .find((id) => (sceneProgress?.[id]?.completions ?? 0) === 0);
    return {
      lessonCount: plan.lessonIds.length,
      lessonNumber: lessonIndex + 1,
      nextLessonId,
      nextLessonTitle: nextLessonId ? getScene(nextLessonId)?.title : undefined,
      planId: plan.id,
      planTitle: plan.title,
    };
  }, [scene, sceneProgress]);
  const { mode: motionMode, reducedMotion } = useMotionPreference(motionPreference);
  const { elapsedSeconds, reset: resetTimer, touch: touchTimer } = useForegroundTimer();
  const { audioError, clearAudioError, speak } = useSpeakText(approvedName);
  const savedProgress = scene ? sceneProgress?.[scene.id] : undefined;
  // Keep the same blank during retries and the optional fix round, even after
  // saving a completion. Only a fresh run advances to the next word.
  const [repetition, setRepetition] = useState(() => savedProgress?.completions ?? 0);
  const [legacyCheckpoint, setLegacyCheckpoint] = useState(() => !savedProgress?.attempt && (savedProgress?.lastBeatIndex ?? 0) > 0);
  const [checkpoint, setCheckpoint] = useState(() => lessonCheckpoint(scene, savedProgress));
  const [incompatibleCheckpoint, setIncompatibleCheckpoint] = useState(() => Boolean(savedProgress?.attempt) && !checkpoint);
  const initialAttempt = checkpoint?.attempt;
  const initialBeatIndex = checkpoint?.index ?? 0;
  const [beatIndex, setBeatIndex] = useState(initialBeatIndex);
  // Today offers separate Start and Preview controls. Other entrances keep the usual intro/resume choice.
  const resuming = checkpoint?.started ?? false;
  const [introOpen, setIntroOpen] = useState(() => entry === 'preview' || (entry !== 'start' && !resuming));
  const currentUsesName = sourceScene?.beats[beatIndex]?.choices.some((choice) => choice.correct && /मेरा नाम (?:\.\.\.|…)/u.test(choice.hi)) ?? false;
  const needsName = currentUsesName && (!practiceName.trim() || (aiConsent && namePlayback === undefined));
  const [attemptId] = useState(() => randomUUID());
  const attemptRef = useRef<SceneAttempt>(initialAttempt ?? { id: attemptId, score: 0, correct: 0, total: 0, weakPhrases: [], seconds: 0, answeredBeatIndex: null, turns: scene?.beats.length });
  const elapsedBeforeResumeRef = useRef(initialAttempt?.seconds ?? 0);
  const progressBeatRef = useRef(initialBeatIndex);
  const completedRef = useRef(false);
  const fixRoundStartRef = useRef(0);
  const introOpenRef = useRef(introOpen);
  const [picked, setPicked] = useState<number | null>(null);
  const [resolution, setResolution] = useState<null | 'correct' | 'incorrect'>(null);
  const [choiceNonce, setChoiceNonce] = useState(0);
  const [retryNonce, setRetryNonce] = useState(0);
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
  // Phrases missed or skipped on the first try. The finish screen offers one short round on just these.
  const [missedBeats, setMissedBeats] = useState<number[]>(() => initialAttempt?.missedBeats ?? []);
  const [skippedBeats, setSkippedBeats] = useState<number[]>(() => initialAttempt?.skippedBeats ?? []);
  const [weakPhrases, setWeakPhrases] = useState<string[]>(() => initialAttempt?.weakPhrases ?? []);
  const [review, setReview] = useState<{ queue: number[]; position: number } | null>(null);
  // Missed phrases answered right in that round move over to "Got it" on the finish screen.
  const [fixedPhrases, setFixedPhrases] = useState<string[]>([]);
  // First-try answers in a row, for the "2 in a row" line on the answer sheet.
  const [streak, setStreak] = useState(0);
  // How the speaking turn was answered, so the answer sheet can say what was heard or that it was skipped.
  const [sayDetail, setSayDetail] = useState<SayItDetail | null>(null);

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
      // Nothing is saved while the "Before you start" page is up: looking at a lesson is not starting it.
      if (completedRef.current || introOpenRef.current) return;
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
  const autoPlayKey = scene && npcLine !== undefined ? `${scene.id}:${beatIndex}:${npcLine}${review ? `:review-${review.position}` : ''}` : null;
  // The missing word of a chat reply is worked out from the lesson's own text, before a name is filled in,
  // so the word tiles stay the same whatever the learner is called.
  const sourceBeat = sourceScene?.beats[beatIndex];
  const gap = useMemo(() => (sourceBeat?.mode === 'chatGap' ? buildLessonGap(sourceBeat.choices, repetition) : null), [sourceBeat, repetition]);
  const effectiveMode = useMemo<BeatMode>(() => {
    const declaredMode = currentBeat?.mode ?? 'choice';
    if (declaredMode === 'wordOrder' && currentTarget && !isWordOrderPracticeable(currentTarget.hi)) {
      return 'choice';
    }
    // A reply that cannot give three different word tiles is answered as a whole line instead.
    if (declaredMode === 'chatGap' && !gap) return 'choice';
    return declaredMode;
  }, [currentBeat, currentTarget, gap]);
  const wordOrderChoiceFallback = currentBeat?.mode === 'wordOrder' && effectiveMode === 'choice';
  const picksFromThree = effectiveMode === 'choice' || effectiveMode === 'meaning' || effectiveMode === 'chatGap';
  const choicePresentation = useMemo(() => ({
    choices: currentBeat && picksFromThree ? shuffleChoices(currentBeat.choices) : [],
    key: `${scene?.id ?? 'missing-scene'}:${beatIndex}:${choiceNonce}`,
  }), [beatIndex, choiceNonce, currentBeat, picksFromThree, scene?.id]);

  // Guided Starter and Beginner lessons set the scene in long Hindi narration, well above the level they teach.
  const englishFirstSetup = Boolean(guidedLesson) && (scene?.level === 'Starter' || scene?.level === 'Beginner');

  // Show playback errors for the name the learner asked to hear. Other autoplay is ambient.
  // English-first lessons skip it: their above-level Hindi narration plays only when the learner taps Listen.
  // A hear-first turn is the exception: Asha's line there is the short phrase being taught.
  useEffect(() => {
    // Nothing speaks over the page before the lesson, the name step or the finish screen.
    if (introOpen || done || nameStepOpen || needsName) return;
    if (englishFirstSetup && !hearFirst) return;
    if (!autoPlayKey || npcLine === undefined || situationPromptSpeech === undefined) return;
    if (resolution !== null) return;
    if (pronunciationBusy) return;
    if (autoPlayedBeatRef.current === autoPlayKey) return;
    if (!aiConsent && !hasOfflineSpeech(npcLine)) return;
    // Marked only once playback actually starts, so a beat skipped for missing
    // consent or pronunciation activity still speaks when the effect re-runs.
    autoPlayedBeatRef.current = autoPlayKey;
    if (currentUsesName && hearFirst) void speak(situationPromptSpeech);
    else void speakText(situationPromptSpeech).catch(() => {});
  }, [aiConsent, autoPlayKey, currentUsesName, done, englishFirstSetup, hearFirst, introOpen, nameStepOpen, needsName, npcLine, pronunciationBusy, resolution, situationPromptSpeech, speak]);

  // Stable so the speaking turn's effect does not re-run on every render of the lesson.
  const reportMicrophone = useCallback((active: boolean) => setPronunciationBusy(active), []);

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
  const choiceAnswerHidden = resolution === 'incorrect' && picksFromThree && !answerShown;
  const answerVisible = resolution === 'correct' || (resolution === 'incorrect' && !choiceAnswerHidden);
  const skipped = sayDetail?.via === 'skip';
  const firstMissFeedback = (wrong: NonNullable<typeof pickedChoice>) => {
    if (effectiveMode === 'meaning') return `That one would be “${trimTerminalPunctuation(wrong.latin)}.” Try once more, or show the answer.`;
    if (effectiveMode === 'chatGap') return `That word comes from “${trimTerminalPunctuation(wrong.en)}.” Try once more, or show the answer.`;
    return `That line means “${trimTerminalPunctuation(wrong.en)}.” Try once more, or show the answer.`;
  };
  const sayFeedback = skipped
    ? 'No problem. It will wait for you under Practice again.'
    : sayDetail?.via === 'typed'
      ? `You typed “${sayDetail.heard ?? ''}”. Compare it with the phrase below.`
      : sayDetail?.heard
        ? `I heard “${sayDetail.heard}”. Listen once more, then try again.`
        : 'Listen once more, then try again.';
  const englishMistakeFeedback = resolution === 'incorrect'
    ? pickedChoice
      ? choiceAnswerHidden ? firstMissFeedback(pickedChoice) : pickedChoice.feedback ?? ''
      : effectiveMode === 'sayAloud'
        ? sayFeedback
        : buildAlternateFeedback({ en: target.en, latin: target.latin })
    : '';

  function play(text: string, playbackRate = 1) {
    if ((!aiConsent && !hasOfflineSpeech(text)) || pronunciationBusy) return;
    if (playbackRate === 1) void speak(text);
    else void speak(text, undefined, playbackRate);
  }

  // The profile name may have changed since a checkpoint. Match both versions
  // to the same curriculum phrase without storing the old name as a new miss.
  const lessonPhrase = (hi: string) => usesName && introductionName(hi) ? introduction : hi;
  const missed = new Set(weakPhrases.map(lessonPhrase));
  // A skipped speaking turn is available for optional practice, never a mistake.
  const practiceAgain = new Set(missed);
  for (const index of skippedBeats) {
    const phrase = activeScene.beats[index]?.choices.find((choice) => choice.correct);
    if (phrase) practiceAgain.add(lessonPhrase(phrase.hi));
  }
  const stillMissed = (hi: string) => practiceAgain.has(lessonPhrase(hi)) && !fixedPhrases.includes(lessonPhrase(hi));

  /** One turn per phrase still to fix: the turn it was missed on, else the first turn that practices it. */
  function buildReviewQueue() {
    const queue: number[] = [];
    const queued = new Set<string>();
    const add = (index: number) => {
      const hi = activeScene.beats[index]?.choices.find((choice) => choice.correct)?.hi;
      if (!hi || queued.has(hi) || !stillMissed(hi)) return;
      queued.add(hi);
      queue.push(index);
    };
    missedBeats.forEach(add);
    skippedBeats.forEach(add);
    activeScene.beats.forEach((_, index) => add(index));
    return queue;
  }

  function recordAnswer(isCorrect: boolean, skip = false) {
    // The mistakes round is extra practice: it never changes the first-try score, but a phrase
    // answered right on its first go there counts as fixed, and the time still counts as active.
    if (review) {
      touchTimer();
      if (isCorrect && !alreadyResolvedIncorrect) {
        const hi = lessonPhrase(target.hi);
        setFixedPhrases((fixed) => (fixed.includes(hi) ? fixed : [...fixed, hi]));
        if (missed.has(hi)) fixLessonPhrase?.(hi);
      }
      return;
    }
    if (attemptRef.current.answeredBeatIndex === beatIndex) return;
    touchTimer();
    if (!skip) setStreak((count) => (isCorrect ? count + 1 : 0));
    const previous = attemptRef.current;
    const attempt = { ...previous, score: previous.score + (isCorrect ? 50 : 0), correct: previous.correct + Number(isCorrect), total: previous.total + Number(!skip),
      ...(skip ? { skippedBeats: [...(previous.skippedBeats ?? []), beatIndex] } : {}),
      ...(!isCorrect && !skip ? { missedBeats: [...(previous.missedBeats ?? []), beatIndex] } : {}),
      weakPhrases: isCorrect || skip ? previous.weakPhrases : [...new Set([...previous.weakPhrases, target.hi])],
      seconds: elapsedBeforeResumeRef.current + elapsedSeconds(), answeredBeatIndex: beatIndex, turns: activeScene.beats.length };
    attemptRef.current = attempt;
    setCorrectCount(attempt.correct);
    setAnswerCount(attempt.total);
    setWeakPhrases(attempt.weakPhrases);
    if (skip) setSkippedBeats(attempt.skippedBeats ?? []);
    else if (!isCorrect) setMissedBeats(attempt.missedBeats ?? []);
    checkpointScene?.(activeScene.id, beatIndex, attempt);
  }

  function resultTitle(isCorrect: boolean, detail: SayItDetail | null = sayDetail) {
    if (isCorrect) return effectiveMode === 'sayAloud' ? (detail?.via === 'self' ? 'Nicely said!' : 'Sahi! Nicely said.') : 'Sahi! That’s right.';
    if (effectiveMode === 'sayAloud') return detail?.via === 'skip' ? 'Skipped for now.' : detail?.via === 'typed' ? 'Not quite.' : 'Almost.';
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

  /** The speaking turn reports a spoken, typed, self-confirmed or skipped answer. */
  function handleSayResult(result: SayItResult, detail: SayItDetail) {
    if (pickedRef.current !== null || needsName) return;
    const isCorrect = result === 'correct';
    pickedRef.current = isCorrect ? 0 : -1;
    setSayDetail(detail);
    recordAnswer(isCorrect, result === 'skipped');
    announceResult(isCorrect, resultTitle(isCorrect, detail));
    if (isCorrect) {
      hapticSuccess();
      setResolution('correct');
      play('बहुत अच्छा।');
      return;
    }
    // Skipping is a choice, not a mistake, so it gets no warning buzz.
    if (result !== 'skipped') hapticWarning();
    setResolution('incorrect');
  }

  const retryModes: readonly BeatMode[] = ['choice', 'meaning', 'chatGap', 'wordOrder', 'sayAloud'];
  function tryAgain() {
    if (!retryModes.includes(effectiveMode) || resolution !== 'incorrect' || answerShown || skipped || pronunciationBusy) return;
    pickedRef.current = null;
    setPicked(null);
    setResolution(null);
    setSayDetail(null);
    setAlreadyResolvedIncorrect(true);
    setShowHint(false);
    closeWordSheet();
    closeSpeakSheet();
    // Word-order and speaking turns keep their own state, so a retry mounts a clean one.
    setRetryNonce((value) => value + 1);
  }

  /** Clears everything that belongs to one turn, ready for the next. */
  function resetTurn() {
    pickedRef.current = null;
    setPicked(null);
    setResolution(null);
    setSayDetail(null);
    setShowHint(false);
    setAlreadyResolvedIncorrect(false);
    setAnswerShown(false);
    closeWordSheet();
    closeSpeakSheet();
    sceneScrollRef.current?.scrollTo({ animated: false, y: 0 });
    setChoiceNonce((value) => value + 1);
  }

  function startLesson() {
    hapticSelect();
    void stopSpeaking();
    clearAudioError();
    // Time on the page before the lesson is not practice time, including an earlier look that was closed again.
    resetTimer();
    // Keep any time accrued before opening Preview on an unfinished lesson.
    introOpenRef.current = false;
    setIntroOpen(false);
  }

  /** A short round on only the phrases missed or skipped, started from the finish screen. */
  function startFixRound() {
    const queue = buildReviewQueue();
    if (!queue.length) return;
    hapticSelect();
    void stopSpeaking();
    clearAudioError();
    advancedTurnRef.current = null;
    autoPlayedBeatRef.current = null;
    fixRoundStartRef.current = elapsedSeconds();
    setReview({ queue, position: 0 });
    setBeatIndex(queue[0]!);
    resetTurn();
    setDone(false);
  }

  function next() {
    if (advancedTurnRef.current === turnKey) return;
    advancedTurnRef.current = turnKey;
    void stopSpeaking();
    clearAudioError();
    if (review) {
      const reviewPosition = review.position + 1;
      // The mistakes round ends back on the finish screen. The lesson was already marked complete before it began.
      if (reviewPosition >= review.queue.length) {
        creditFixRound();
        setReview(null);
        setDone(true);
        return;
      }
      hapticSelect();
      setReview({ queue: review.queue, position: reviewPosition });
      setBeatIndex(review.queue[reviewPosition]!);
      resetTurn();
      return;
    }
    if (beatIndex === activeScene.beats.length - 1) {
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
        weakPhrases: attemptRef.current.weakPhrases.map(lessonPhrase),
      });
      observe('scene_completed');
      setFinishedSeconds(elapsedBeforeResumeRef.current + elapsedSeconds());
      setDone(true);
      return;
    }
    hapticSelect();
    progressBeatRef.current = beatIndex + 1;
    checkpointScene?.(activeScene.id, beatIndex + 1, { ...attemptRef.current, seconds: elapsedBeforeResumeRef.current + elapsedSeconds() });
    setBeatIndex((value) => value + 1);
    resetTurn();
  }

  function replay() {
    if (completedRef.current) setRepetition((count) => count + 1);
    void stopSpeaking();
    clearAudioError();
    resetTimer();
    setLegacyCheckpoint(false);
    setIncompatibleCheckpoint(false);
    autoPlayedBeatRef.current = null;
    setCheckpoint(undefined);
    setBeatIndex(0);
    setCorrectCount(0);
    setAnswerCount(0);
    setMissedBeats([]);
    setSkippedBeats([]);
    setWeakPhrases([]);
    setFixedPhrases([]);
    setStreak(0);
    setReview(null);
    attemptRef.current = { id: randomUUID(), score: 0, correct: 0, total: 0, weakPhrases: [], seconds: 0, answeredBeatIndex: null, turns: activeScene.beats.length };
    elapsedBeforeResumeRef.current = 0;
    progressBeatRef.current = 0;
    completedRef.current = false;
    checkpointScene?.(activeScene.id, 0, attemptRef.current);
    advancedTurnRef.current = null;
    resetTurn();
    setDone(false);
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

  /** The mistakes round's time still counts as practice, without counting the lesson a second time. */
  function creditFixRound() {
    const extraSeconds = Math.max(0, elapsedSeconds() - fixRoundStartRef.current);
    fixRoundStartRef.current = elapsedSeconds();
    if (extraSeconds <= 0) return;
    addPracticeSeconds?.(extraSeconds);
    setFinishedSeconds((seconds) => seconds + extraSeconds);
  }

  function closeLesson() {
    void stopSpeaking();
    // Leaving part-way through the mistakes round keeps the time already spent in it.
    if (review) creditFixRound();
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/');
  }

  const isGuided = Boolean(guidedLesson);
  const completionAction = guidedLesson?.nextLessonId
    ? guidedLesson.nextLessonTitle ? `Next: ${guidedLesson.nextLessonTitle}` : 'Next lesson'
    : guidedLesson
      ? 'View completed plan'
      : 'Back to Today';
  // Every phrase the lesson practices, the new one first, each listed once.
  const practicedPhrases = activeScene.beats
    .flatMap((practiced) => practiced.choices.filter((choice) => choice.correct))
    .filter((phrase, index, all) => all.findIndex((other) => other.hi === phrase.hi) === index);
  const canPlayPhrase = (hi: string) => (aiConsent || hasOfflineSpeech(hi)) && !pronunciationBusy;

  if (done) {
    return (
      <>
        <Stack.Screen options={{ headerShown: false, title: activeScene.title }} />
        <LessonFinish
          canPlay={canPlayPhrase}
          correct={correctCount}
          gotIt={practicedPhrases.filter((phrase) => !stillMissed(phrase.hi))}
          kicker={isGuided ? 'Lesson complete' : 'Scene complete'}
          minutes={Math.max(1, Math.round(finishedSeconds / 60))}
          motionKey={`${activeScene.id}-complete`}
          motionMode={motionMode}
          onChat={() => {
            void stopSpeaking();
            // Asha opens in chat with this lesson and its phrases as the first message.
            const reviewTarget = aiConsent ? dueLessonTargets(sceneProgress ?? {}, phraseReviews)[0] : undefined;
            const phrasesForChat = practicedPhrases.filter((phrase) => {
              const original = lessonPhrase(phrase.hi);
              return original !== reviewTarget?.phrase.hi && (approvedName || original === phrase.hi);
            });
            setPendingLessonChat(lessonChatOpener(activeScene.title, phrasesForChat, reviewTarget?.phrase));
            router.push('/live' as Href);
          }}
          onClose={closeLesson}
          onFixMistakes={startFixRound}
          onPlay={(hi) => play(hi)}
          onPrimary={leaveCompletedScene}
          onReplay={replay}
          practiceAgain={practicedPhrases.filter((phrase) => stillMissed(phrase.hi))}
          includesSkips={practicedPhrases.some(({ hi }) => stillMissed(hi) && !missed.has(lessonPhrase(hi)))}
          primaryLabel={completionAction}
          reminderOffer={reminderOffer === 'open' ? (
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
          ) : undefined}
          scriptPreference={scriptPreference}
          title={activeScene.title}
          total={answerCount}
        />
        <StatusBarScrim />
      </>
    );
  }

  if (introOpen) {
    const newPhrase = isGuided ? practicedPhrases[0]?.hi : undefined;
    return (
      <>
        <Stack.Screen options={{ headerShown: false, title: activeScene.title }} />
        <LessonIntro
          canPlay={canPlayPhrase}
          footer={!aiConsent ? (
            <View style={styles.offlineNote}>
              {/* Lessons never needed a choice here: they always run offline. One quiet line, details on request. */}
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: showAiDetails }} style={styles.inlineLink} onPress={() => setShowAiDetails((shown) => !shown)} testID="scene-ai-details">
                <Text style={styles.offlineNoteText}>Works offline · <Text style={styles.offlineNoteLink}>{showAiDetails ? 'Hide Asha coaching details' : 'Add Asha coaching'}</Text></Text>
              </Pressable>
              {showAiDetails ? <AiConsentGate /> : null}
            </View>
          ) : undefined}
          illustration={lessonArt(activeScene.id)}
          kicker={guidedLesson?.planTitle ?? activeScene.category}
          minutes={lessonMinutes(activeScene.beats)}
          onClose={closeLesson}
          onPlay={(hi) => play(hi)}
          onStart={startLesson}
          resuming={resuming}
          parts={lessonParts(activeScene.beats)}
          phrases={practicedPhrases.map((phrase) => ({ hi: phrase.hi, latin: phrase.latin, en: phrase.en, isNew: phrase.hi === newPhrase }))}
          pose={lessonPose(activeScene.id)}
          position={guidedLesson ? `Lesson ${guidedLesson.lessonNumber} of ${guidedLesson.lessonCount}` : undefined}
          scriptPreference={scriptPreference}
          setting={activeScene.setting ?? activeScene.subtitle}
          title={activeScene.title}
        />
        {audioError ? <Text accessibilityRole="alert" style={[styles.audioError, styles.introAudioError]}>{audioError}</Text> : null}
        <StatusBarScrim />
      </>
    );
  }

  if (nameStepOpen || needsName) {
    const editingName = nameStepOpen && !needsName;
    const draft = nameDraft.trim();
    const saveName = (withAsha: boolean) => {
      if (!draft) return;
      hapticSelect();
      const previousName = practiceName.trim();
      if (previousName && previousName !== draft && sourceScene) {
        const personalizeFor = (name: string) => (text: string) => text.replace(/\.\.\.|…/gu, () => name);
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
      if (namePlayback !== withAsha || previousName !== draft) autoPlayedBeatRef.current = null;
      setPracticeName(draft);
      setNamePlayback(withAsha);
      updateLearnerProfile?.({ displayName: draft, ashaNamePlayback: aiConsent ? withAsha : undefined });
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
    // Leave enough room to see the typed name above the connected playback choices.
    // If the buttons could fill the keyboard-height viewport, scroll them with their notice.
    const compactName = windowHeight < 820 || fontScale > 1.15;
    const scrollActions = windowHeight < 640 || fontScale > 1.15;
    const nameActions = (
      <View key={`actions-${fontScale}`} style={[styles.nameStepFooter, !scrollActions && styles.nameFixedFooter, { paddingBottom: insets.bottom + spacing.md }]}>
        <Text style={styles.nameStepNote}>{aiConsent
          ? 'Asha can say your name in lessons and saved phrases. Bolo sends the sentence with your name to OpenAI.'
          : 'Offline, say your name in the pause.'}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !draft }}
          disabled={!draft}
          onPress={() => saveName(aiConsent)}
          style={[sharedStyles.primaryButton, !draft && styles.disabled]}
          testID="scene-name-continue"
        >
          <Text style={[sharedStyles.primaryButtonText, styles.nameActionText]}>{aiConsent ? 'Hear my name with Asha' : 'Continue'}</Text>
          <ChevronRight color={colors.white} size={18} />
        </Pressable>
        {aiConsent ? (
          <Pressable accessibilityRole="button" disabled={!draft} onPress={() => saveName(false)} style={styles.nameOffline} testID="scene-name-offline">
            <Text style={styles.nameRowLink}>Practice with a pause instead</Text>
          </Pressable>
        ) : null}
      </View>
    );
    return (
      <KeyboardAvoidingView
        key="scene-name-step"
        behavior={Platform.OS === 'web' ? undefined : 'padding'}
        style={sharedStyles.screen}
        testID="scene-name-step-keyboard"
      >
        <Stack.Screen options={{ headerShown: false, title: activeScene.title }} />
        <View style={[styles.nameHeader, { paddingTop: insets.top + spacing.sm }]}>
          <Pressable accessibilityLabel={editingName ? 'Close name change' : 'Close lesson'} accessibilityRole="button" onPress={closeNameStep} style={styles.closeButton} testID="scene-close">
            <X color={colors.ink} size={18} strokeWidth={2.2} />
          </Pressable>
          <AshaPoseImage style={styles.nameStepAsha} testID="scene-name-asha-portrait" />
        </View>
        <ScrollView
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={[styles.content, styles.nameStep]}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          style={styles.nameStepScroll}
          testID="scene-name-step"
        >
          <View style={[styles.nameStepBody, compactName && styles.nameBodyCompact]}>
            <Text key={`title-${fontScale}`} accessibilityRole="header" style={[styles.nameStepTitle, compactName && styles.nameTitleCompact]}>What’s your name?</Text>
            <Text key={`detail-${fontScale}`} style={styles.nameStepBody2}>You’ll learn to say it in Hindi.</Text>
            <TextInput
              accessibilityLabel="Your name for Hindi practice"
              autoCapitalize="words"
              autoComplete="given-name"
              autoCorrect={false}
              autoFocus={!scrollActions}
              maxLength={40}
              onChangeText={setNameDraft}
              onSubmitEditing={aiConsent ? undefined : () => saveName(false)}
              placeholder="Your name"
              placeholderTextColor={colors.muted}
              returnKeyType="done"
              style={styles.nameInput}
              testID="scene-practice-name"
              textContentType="givenName"
              value={nameDraft}
            />
            {!aiConsent ? <AiConsentGate compact={{ body: 'To hear Asha say your name, turn on connected coaching.' }} /> : null}
          </View>
          {scrollActions ? nameActions : null}
        </ScrollView>
        {!scrollActions ? nameActions : null}
        <StatusBarScrim />
      </KeyboardAvoidingView>
    );
  }

  const ashaAudioDisabled = (!aiConsent && !hasOfflineSpeech(beat.npc)) || pronunciationBusy;
  const answerAudioDisabled = (!aiConsent && !hasOfflineSpeech(target.hi)) || pronunciationBusy;
  const ashaListenHint = !aiConsent && !hasOfflineSpeech(beat.npc)
    ? 'Agree to connected AI processing to enable this voice.'
    : pronunciationBusy
      ? 'Finish pronunciation practice before playing another voice.'
      : aiConsent
        ? hearFirst
          ? 'Plays Asha’s Hindi phrase.'
          : 'Plays the Hindi situation, then its English translation.'
        : 'Plays bundled Hindi lesson audio offline.';

  // In a hear or say turn Asha speaks the target phrase itself, so show it the way the answer shows it (with the learner's name in place).
  const ashaSaysTarget = target.hi === beat.npc;
  const ashaLine = beat.npc;
  const ashaLatin = ashaSaysTarget ? target.latin : undefined;
  const ashaTranslation = ashaSaysTarget ? target.en : beat.translation;

  const tryAgainOffered = resolution === 'incorrect' && retryModes.includes(effectiveMode) && !answerShown && !skipped;
  const finishLabel = (review ? review.position === review.queue.length - 1 : beatIndex === activeScene.beats.length - 1) ? 'Finish' : 'Continue';

  // How the turn is laid out. A pick-from-three turn puts Asha on stage, a chat turn shows the
  // conversation, and the speaking turn is its own card with the microphone.
  const stageTurn = effectiveMode === 'choice' || effectiveMode === 'meaning';
  const chatTurn = effectiveMode === 'chatGap' && gap !== null;
  const sayTurn = effectiveMode === 'sayAloud';
  // A listening turn keeps the line off screen until it is answered, so the ear does the work.
  const listenOnly = hearFirst && effectiveMode === 'choice' && !answerVisible;
  // A fixed answer tray can leave the question hidden on shorter phones.
  const dockAnswers = resolution === null && !largeTextLayout && windowHeight >= COMPACT_STAGE_BELOW && (stageTurn || chatTurn);
  // A guided turn carries its own note; a hand-written scene's tip is already a usage note.
  const goodToKnow = beat.note ?? (isGuided ? undefined : beat.tip);
  const partLabel = beat.part ? lessonPartLabels[beatPart(beat)] : null;
  const resultTone = correct ? 'correct' : skipped ? 'skipped' : 'wrong';

  const choicesBlock = stageTurn ? (
    <View key={`${choicePresentation.key}-${fontScale}`} style={styles.choices} testID="scene-choices">
      {choicePresentation.choices.map(({ item: choice, sourceIndex }) => {
        const selected = picked === sourceIndex;
        const revealed = picked !== null && choice.correct && answerVisible;
        const answered = picked !== null && (answerVisible || selected);
        const wrong = selected && !choice.correct;
        const dimmed = picked !== null && !selected && !revealed;
        const answerStatus = revealed ? ', correct answer' : wrong ? ', your answer, incorrect' : '';
        const byMeaning = effectiveMode === 'meaning';
        const hindiLabel = lessonHindiLabel(choice.hi, scriptPreference, choice.latin);
        const accessibilityLabel = byMeaning
          ? `${choice.en}${answered ? ` ${hindiLabel}` : ''}${answerStatus}`
          : answered ? `${hindiLabel} ${choice.en}${answerStatus}` : hindiLabel;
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
              {byMeaning ? (
                <>
                  <Text style={[styles.choiceEnglish, revealed && styles.choiceHindiCorrect, wrong && styles.choiceHindiWrong]}>{choice.en}</Text>
                  {answered ? <Text accessibilityLanguage={scriptPreference === 'latin' ? undefined : 'hi-IN'} style={[styles.choiceRomanized, revealed && styles.choiceMetaCorrect, wrong && styles.choiceMetaWrong]}>{hindiLabel.replace(/\n/gu, '  ·  ')}</Text> : null}
                </>
              ) : (
                <>
                  {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={[styles.choiceHindi, revealed && styles.choiceHindiCorrect, wrong && styles.choiceHindiWrong]}>{choice.hi}</Text> : null}
                  {scriptPreference !== 'devanagari' ? <Text style={[styles.choiceRomanized, revealed && styles.choiceMetaCorrect, wrong && styles.choiceMetaWrong]}>{choice.latin}</Text> : null}
                  {answered ? <Text style={[styles.choiceMeaning, revealed && styles.choiceMetaCorrect, wrong && styles.choiceMetaWrong]}>{choice.en}</Text> : null}
                </>
              )}
            </View>
            {selected ? (choice.correct ? <Check color={colors.white} size={22} /> : <X color={colors.danger} size={22} />) : revealed ? <Check color={colors.white} size={22} /> : null}
          </Pressable>
        );
      })}
    </View>
  ) : null;

  const trayBlock = chatTurn && gap ? (
    <GapTray
      disabled={picked !== null || pronunciationBusy || needsName}
      key={`${choicePresentation.key}-${fontScale}`}
      onPick={choose}
      picked={picked}
      scriptPreference={scriptPreference}
      tiles={choicePresentation.choices.map(({ item, sourceIndex }) => ({ word: gap.options[sourceIndex]!, sourceIndex, correct: item.correct }))}
    />
  ) : null;

  // Chat turns already answered in this run stay above the current one, so the chat reads as one conversation.
  const chatHistory: ChatExchange[] = chatTurn && !review
    ? activeScene.beats.slice(0, beatIndex).flatMap((earlier) => {
        const reply = earlier.mode === 'chatGap' ? earlier.choices.find((choice) => choice.correct) : undefined;
        return reply ? [{ opener: earlier.opener, reply, praise: ASHA_PRAISE }] : [];
      })
    : [];
  const replyState: ReplyState = resolution === null ? 'open' : correct ? 'correct' : answerShown ? 'revealed' : 'wrong';

  const feedbackSheet = resolution !== null ? (
    <View
      style={[styles.feedbackSheet, { paddingBottom: Math.max(spacing.md, insets.bottom) }]}
      key={`feedback-${fontScale}`}
      testID="scene-feedback-sheet"
    >
      {/* Feedback can outgrow the screen at large text sizes; scroll it so the actions stay reachable. */}
      <ScrollView
        bounces={false}
        contentContainerStyle={styles.feedbackContent}
        keyboardShouldPersistTaps="handled"
        style={{ maxHeight: windowHeight * 0.5, flexGrow: 0 }}
        testID="scene-feedback-scroll"
      >
        <View testID="scene-feedback">
          <MotionReveal
            mode={motionMode}
            motionKey={`${activeScene.id}-${turnKey}-${resolution}`}
            style={styles.feedbackHeader}
            testID="scene-result"
          >
            <View style={[styles.resultIcon, resultTone === 'correct' ? styles.resultIconCorrect : resultTone === 'skipped' ? styles.resultIconSkipped : styles.resultIconWrong]}>
              {resultTone === 'correct' ? <Check color={colors.white} size={18} strokeWidth={3} /> : resultTone === 'skipped' ? <SkipForward color={colors.muted} size={16} /> : <X color={colors.danger} size={18} strokeWidth={3} />}
            </View>
            <Text accessibilityRole="header" style={[styles.resultTitle, resultTone === 'wrong' && styles.resultWrongText, resultTone === 'skipped' && styles.resultSkippedText]} testID="scene-result-title">{resultTitle(correct)}</Text>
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

        {/* In a hand-written scene Asha answers in character, so her next line is part of the result. */}
        {feedbackReply && !isGuided ? (
          <View style={styles.resultReplyBlock} testID="scene-result-reply">
            {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={styles.resultHindiScript}>{feedbackReply}</Text> : null}
            {scriptPreference !== 'devanagari' ? <Text style={scriptPreference === 'latin' ? styles.resultHindi : styles.resultRomanized}>{romanizeDevanagari(feedbackReply)}</Text> : null}
          </View>
        ) : null}
        {englishMistakeFeedback ? (
          <Text style={[styles.resultBody, !skipped && styles.resultWrongText]} testID="scene-result-feedback">{englishMistakeFeedback}</Text>
        ) : null}
        {resolution === 'incorrect' && effectiveMode === 'wordOrder' ? (
          <View style={styles.wordOrderSolution} testID="scene-word-order-solution">
            <Text style={styles.wordOrderSolutionLabel}>NATURAL ORDER</Text>
            {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={styles.wordOrderSolutionHindi}>{target.hi}</Text> : null}
            {scriptPreference !== 'devanagari' ? <Text style={styles.wordOrderSolutionLatin}>{target.latin}</Text> : null}
          </View>
        ) : null}

        {answerVisible ? (
          <View style={styles.answerCard} testID="scene-answer-card">
            <View style={styles.answerCopy}>
              {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={styles.answerHindi}>{target.hi}</Text> : null}
              <Text style={styles.answerMeta}>
                {scriptPreference !== 'devanagari' ? <Text style={scriptPreference === 'latin' ? styles.answerLatinOnly : undefined}>{target.latin}{'  ·  '}</Text> : null}
                {target.en}
              </Text>
            </View>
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
              {/* Word-by-word meanings and the pronunciation coach are Asha coaching, so they appear once it is on. */}
              {aiConsent ? (
                <Pressable
                  accessibilityHint="Opens word-by-word meanings for this answer."
                  accessibilityLabel="Unpack words"
                  accessibilityRole="button"
                  hitSlop={4}
                  onPress={() => openWordSheet(null)}
                  style={styles.toolPill}
                  testID="scene-unpack-words"
                >
                  <Sparkles color={colors.ink} size={15} />
                  <Text style={styles.toolPillText}>Unpack</Text>
                </Pressable>
              ) : null}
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
          </View>
        ) : null}
        {answerVisible && goodToKnow ? (
          <Text style={styles.note} testID="scene-note"><Text style={styles.noteLabel}>Good to know: </Text>{goodToKnow}</Text>
        ) : null}
        {correct && !review && streak >= 2 ? (
          <View accessible accessibilityLabel={`${streak} in a row. Keep going!`} style={styles.streakRow} testID="scene-streak">
            <Flame color={colors.goldIcon} fill={colors.gold} size={16} />
            <Text style={styles.streakText}>{streak} in a row. Keep going!</Text>
          </View>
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

  /** Asha's line shrunk to one row: after a staged turn is answered, and above the older turn types. */
  const ashaRecap = (
    <View key={`recap-${fontScale}`} style={styles.ashaRecap} testID={resolution === null ? 'scene-asha-card' : 'scene-asha-recap'}>
      <AshaPoseImage style={styles.ashaSmall} testID="scene-asha-recap-portrait" />
      <View style={styles.ashaRecapCopy}>
        {listenOnly ? (
          <Text numberOfLines={largeTextLayout ? undefined : 1} style={styles.ashaRecapPrimary}>Listen closely…</Text>
        ) : (
          <>
            <Text accessibilityLanguage={scriptPreference === 'latin' ? undefined : 'hi-IN'} numberOfLines={largeTextLayout ? undefined : 1} style={[styles.ashaRecapPrimary, scriptPreference !== 'latin' && styles.ashaRecapHindi]}>
              {lessonHindiLabel(ashaLine, scriptPreference, ashaLatin).split('\n')[0]}
            </Text>
            {/* On a meaning turn the translation is the answer, so it waits until the answer is out. */}
            {effectiveMode === 'meaning' && !answerVisible ? null : <Text numberOfLines={largeTextLayout ? undefined : 1} style={styles.ashaRecapSecondary}>{ashaTranslation}</Text>}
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
        testID="scene-recap-listen"
      >
        <Volume2 color={colors.brandText} size={17} />
      </Pressable>
    </View>
  );

  return (
    <View
      key="scene-run"
      style={sharedStyles.screen}
      testID="scene-screen"
    >
    <ScrollView
      ref={sceneScrollRef}
      automaticallyAdjustKeyboardInsets
      contentInsetAdjustmentBehavior="never"
      contentContainerStyle={[
        styles.content,
        styles.contentGrow,
        {
          paddingTop: insets.top + spacing.sm,
          paddingBottom: resolution !== null || dockAnswers ? spacing.lg : Math.max(spacing.xl, insets.bottom + spacing.md),
        },
      ]}
      keyboardShouldPersistTaps="handled"
      style={sharedStyles.screen}
      testID="scene-scroll"
    >
      {/* The lesson draws its own minimal progress bar instead of a navigation bar. */}
      <Stack.Screen options={{ headerShown: false, title: activeScene.title }} />
      {/* Refresh text measurements when Dynamic Type changes. Keep the active turn
          and its draft mounted so resizing the text cannot erase an answer. */}
      <View key={`progress-${fontScale}`} style={[styles.progressHeader, largeTextLayout && styles.progressHeaderLarge]} testID="scene-progress-header">
        <Pressable
          accessibilityHint={review ? 'Leaves this round. Your lesson is already saved.' : 'Leaves this lesson. Your progress is saved at the current turn.'}
          accessibilityLabel="Close lesson"
          accessibilityRole="button"
          onPress={closeLesson}
          style={styles.closeButton}
          testID="scene-close"
        >
          <X color={colors.ink} size={18} strokeWidth={2.2} />
        </Pressable>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.beatSegments}>
          {/* In the mistakes round the bar counts that round's turns, so it shows what is left instead of looking finished. */}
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

      {review ? <Text style={styles.resumeNotice} testID="scene-review-note">{review.queue.some((turn) => skippedBeats.includes(turn))
        ? 'One more time for practice.'
        : `One more time: ${review.queue.length === 1 ? 'the phrase' : 'the phrases'} you missed.`}</Text> : null}
      {incompatibleCheckpoint ? <Text style={styles.resumeNotice}>This saved lesson no longer matches its turns. Start again at turn 1 so your results stay accurate.</Text> : null}
      {legacyCheckpoint ? <Text style={styles.resumeNotice}>This older saved lesson has no answer history. Start again at turn 1 so your lesson results are complete.</Text> : null}
      {initialBeatIndex > 0 && beatIndex === initialBeatIndex && resolution === null && !review ? <FadingNotice style={styles.resumeNoticeQuiet}>Picking up where you left off.</FadingNotice> : null}
      {audioError ? <Text accessibilityRole="alert" style={styles.audioError}>{audioError}</Text> : null}

      {partLabel ? <Text key={`part-${fontScale}`} style={styles.partLabel} testID="scene-part">{partLabel}</Text> : null}

      {stageTurn ? (
        resolution === null ? (
          <AshaStage
            audioDisabled={ashaAudioDisabled}
            compact={windowHeight < COMPACT_STAGE_BELOW}
            largeText={largeTextLayout}
            latin={ashaLatin}
            line={ashaLine}
            listenHint={ashaListenHint}
            listenOnly={listenOnly}
            onListen={() => play(situationPromptSpeech ?? beat.npc)}
            onListenSlowly={() => play(beat.npc, slowRate)}
            pose={lessonPose(activeScene.id)}
            scriptPreference={scriptPreference}
            // On a meaning turn the translation is the answer, so there is nothing to translate yet.
            translation={effectiveMode === 'meaning' ? undefined : ashaTranslation}
          />
        ) : ashaRecap
      ) : chatTurn && gap ? (
        <ChatThread
          key={`chat-${fontScale}`}
          gap={gap}
          history={chatHistory}
          illustration={lessonArt(activeScene.id, beat)}
          onListenOpener={() => { if (beat.opener) play(beat.opener.hi); }}
          onListenScene={() => play(situationPromptSpeech ?? beat.npc)}
          opener={beat.opener}
          openerAudioDisabled={!beat.opener || !canPlayPhrase(beat.opener.hi)}
          placed={picked !== null && picked >= 0 ? gap.options[picked] : undefined}
          praise={ASHA_PRAISE}
          reply={target}
          scene={beat.translation}
          sceneAudioDisabled={ashaAudioDisabled}
          sceneAudioHint={ashaListenHint}
          scriptPreference={scriptPreference}
          state={replyState}
        />
      ) : sayTurn ? null : ashaRecap}

      <View style={[styles.practiceStage, sayTurn && styles.practiceStageFill]} testID="scene-sheet">
        {currentUsesName && resolution === null && practiceName.trim() ? (
          <View key={`name-${fontScale}`} style={[styles.nameRow, largeTextLayout && styles.nameRowLarge]}>
            <Text numberOfLines={largeTextLayout ? undefined : 1} style={styles.nameRowText}>Practicing as {practiceName.trim()}</Text>
            <Pressable accessibilityLabel="Change your practice name" accessibilityRole="button" style={styles.inlineLink} onPress={() => { void stopSpeaking(); setNameDraft(practiceName); setNameStepOpen(true); }} testID="scene-change-name">
              <Text style={styles.nameRowLink}>Change</Text>
            </Pressable>
          </View>
        ) : null}

        {resolution === null ? (
          <View key={`prompt-${fontScale}`} style={[styles.answerHeader, largeTextLayout && styles.answerHeaderLarge]}>
            <View style={styles.answerHeaderCopy}>
              <Text accessibilityRole="header" style={styles.answerTitle}>{effectivePrompt}</Text>
              {beat.setting ? <Text style={styles.setting} testID="scene-setting">{beat.setting}</Text> : null}
            </View>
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
        {resolution === null && showHint ? <Text key={`hint-${fontScale}`} style={styles.hintBody}>{effectiveTip}</Text> : null}

        {stageTurn ? (dockAnswers ? null : choicesBlock) : chatTurn ? (dockAnswers || resolution !== null ? null : trayBlock) : effectiveMode === 'wordOrder' ? (
          <WordOrderPractice
            scriptPreference={scriptPreference}
            disabled={pronunciationBusy || resolution !== null || needsName}
            key={`word-order-${activeScene.id}-${turnKey}-${target.hi}-${retryNonce}`}
            onResolve={handleAlternateResult}
            showInstructions={false}
            targetHi={target.hi}
            targetLatin={target.latin}
          />
        ) : sayTurn ? (
          <SayItTurn
            audioDisabled={!aiConsent && !hasOfflineSpeech(target.hi)}
            disabled={resolution !== null || needsName}
            key={`say-it-${activeScene.id}-${turnKey}-${target.hi}-${retryNonce}`}
            onActivityChange={reportMicrophone}
            onPlay={(rate) => play(target.hi, rate)}
            onResolve={handleSayResult}
            scriptPreference={scriptPreference}
            slowRate={slowRate}
            target={target}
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
    {resolution !== null ? feedbackSheet : dockAnswers ? (
      <View style={[styles.answerDock, { paddingBottom: Math.max(spacing.md, insets.bottom) }]} testID="scene-answer-dock">
        {stageTurn ? choicesBlock : trayBlock}
      </View>
    ) : null}
    <StatusBarScrim />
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
  content: { paddingHorizontal: spacing.gutter, paddingTop: spacing.sm, paddingBottom: 0, gap: spacing.lg },
  contentGrow: { flexGrow: 1 },
  center: { flex: 1, backgroundColor: c.background, alignItems: 'center', justifyContent: 'center', gap: spacing.xl, padding: spacing.xl },
  progressHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  progressHeaderLarge: { alignItems: 'flex-start', flexDirection: 'column', gap: spacing.sm },
  closeButton: { width: 44, height: 44, borderRadius: radius.pill, borderCurve: 'continuous', backgroundColor: c.paperRaised, ...lift(c), alignItems: 'center', justifyContent: 'center' },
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
  // Asha's line in one row, shown once a turn is answered so the choices and the answer sheet stay in view.
  ashaRecap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: c.paperRaised,
    ...lift(c),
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
  introAudioError: { ...type.caption, color: c.danger, textAlign: 'center' },
  partLabel: { ...type.eyebrow, color: c.brandText },
  practiceStageFill: { flexGrow: 1 },
  answerHeaderCopy: { minWidth: 0, flex: 1, gap: spacing.xs },
  setting: { ...type.caption, color: c.muted },
  choiceEnglish: { ...type.label, width: '100%', color: c.ink },
  // Unanswered choices and word tiles sit in a dock at the bottom edge, within reach of the thumb.
  answerDock: { backgroundColor: c.background, borderTopWidth: 1, borderTopColor: c.line, paddingHorizontal: spacing.gutter, paddingTop: spacing.md },
  feedbackContent: { gap: spacing.md },
  resultIcon: { width: 32, height: 32, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  resultIconCorrect: { backgroundColor: c.forest },
  resultIconWrong: { backgroundColor: c.dangerSoft, borderWidth: 1, borderColor: c.dangerLine },
  resultIconSkipped: { backgroundColor: c.background, borderWidth: 1, borderColor: c.line },
  resultTitle: { ...type.headline, minWidth: 0, flex: 1, color: c.forestText },
  resultSkippedText: { color: c.muted },
  answerCard: { backgroundColor: c.background, borderRadius: radius.lg, borderCurve: 'continuous', padding: spacing.md, gap: spacing.sm },
  answerCopy: { gap: 2 },
  answerHindi: { ...hindiType(20), color: c.ink },
  answerMeta: { ...type.caption, color: c.muted },
  answerLatinOnly: { color: c.ink, fontWeight: '600' },
  note: { ...type.caption, color: c.muted },
  noteLabel: { color: c.ink, fontWeight: '700' },
  streakRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start', borderRadius: radius.pill, backgroundColor: c.goldSoft, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  streakText: { ...type.caption, color: c.goldText, fontWeight: '700' },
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
  // The answer sheet: result, the phrase to replay, a note, then the actions.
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
  feedbackHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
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
  nameHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing.gutter, paddingBottom: spacing.sm },
  nameStep: { flexGrow: 1, paddingTop: 0, paddingBottom: spacing.sm },
  nameStepScroll: { flex: 1 },
  nameStepFooter: { gap: spacing.sm, paddingTop: spacing.md },
  nameFixedFooter: { paddingHorizontal: spacing.lg },
  nameActionText: { flexShrink: 1 },
  nameStepBody: { flexGrow: 1, justifyContent: 'center', gap: spacing.md, paddingVertical: spacing.xl },
  nameBodyCompact: { gap: spacing.sm, paddingVertical: spacing.xs },
  nameTitleCompact: { ...type.title },
  nameStepAsha: { width: layout.touchTarget, height: layout.touchTarget, borderRadius: radius.pill, borderColor: c.gold, borderWidth: 2, backgroundColor: c.brandSoft },
  nameStepTitle: { ...type.display, color: c.ink },
  nameStepBody2: { ...type.body, color: c.muted },
  nameOffline: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  nameStepNote: { ...type.caption, color: c.muted },
  inlineLink: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  nameRowLarge: { flexDirection: 'column', alignItems: 'flex-start', gap: spacing.xs },
  nameRowText: { ...type.caption, flexShrink: 1, color: c.muted, fontWeight: '600' },
  nameRowLink: { ...type.caption, color: c.brandText, fontWeight: '700' },
  nameInput: { ...type.headline, minHeight: 52, borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.paperRaised, borderWidth: 1, borderColor: c.inputBorder, paddingHorizontal: spacing.md, color: c.ink },
  finishTitle: { ...type.title, color: c.ink, textAlign: 'center' },
  notFoundBody: { ...type.body, color: c.muted, textAlign: 'center', maxWidth: 320 },
  secondaryButton: { minHeight: 52, borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.paperRaised, borderWidth: 1, borderColor: c.lineStrong, flexDirection: 'row', gap: spacing.sm, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { ...type.label, color: c.ink },
}));
