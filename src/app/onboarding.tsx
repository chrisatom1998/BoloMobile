import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BoloTutorial } from '@/components/bolo-tutorial';
import { StatusBarScrim } from '@/components/status-bar-scrim';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { playOfflineSpeech } from '@/lib/offline-voice-player';
import { selectNextLesson } from '@/lib/lesson-path';
import { observe } from '@/lib/observability';
import { useAppState } from '@/state/app-state';
import type { LearnerLevel, LearnerProfile, LearningGoal, ScriptPreference } from '@/state/app-state-types';
import { hindiType, layout, makeStyles, maxContentWidth, radius, spacing, useSharedStyles, type, buttons } from '@/theme';

const ashaPortrait = require('../../assets/images/asha-portrait.png');
const NAMASTE_CLIP = 'नमस्ते।';

type OnboardingStep = 'listen' | 'level' | 'goal';
type ReplyId = 'namaste' | 'thanks' | 'bye';

const replies: { id: ReplyId; hi: string; latin: string; en: string; correct: boolean }[] = [
  { id: 'namaste', hi: 'नमस्ते', latin: 'Namaste', en: 'Hello', correct: true },
  { id: 'thanks', hi: 'धन्यवाद', latin: 'Dhanyavaad', en: 'Thank you', correct: false },
  { id: 'bye', hi: 'अलविदा', latin: 'Alvida', en: 'Goodbye', correct: false },
];

const levels: { value: LearnerLevel; label: string; detail: string }[] = [
  { value: 'new', label: 'New to Hindi', detail: 'Start with essential patterns.' },
  { value: 'beginner', label: 'Beginner', detail: 'I know greetings and a few phrases.' },
  { value: 'intermediate', label: 'Intermediate', detail: 'Give me richer real-life situations.' },
];

const scripts: { value: ScriptPreference; label: string }[] = [
  { value: 'both', label: 'Hindi + transliteration' },
  { value: 'devanagari', label: 'Hindi script only' },
  { value: 'latin', label: 'Transliteration first' },
];

const goals: { value: LearningGoal; label: string }[] = [
  { value: 'conversation', label: 'Everyday conversation' },
  { value: 'travel', label: 'Travel' },
  { value: 'family', label: 'Family and friends' },
  { value: 'work', label: 'Work' },
];

type Choice<T extends string> = { correct?: boolean; detail?: string; hindi?: boolean; label: string; value: T };

function ChoiceRow<T extends string>({ choices, label, onChange, testIDFor, value }: {
  choices: Choice<T>[];
  label: string;
  onChange: (value: T) => void;
  testIDFor?: (choice: Choice<T>) => string | undefined;
  value: T | null;
}) {
  const styles = useStyles();
  return (
    <View accessibilityLabel={label} accessibilityRole="radiogroup" style={styles.choices}>
      {choices.map((choice) => {
        const selected = choice.value === value;
        const incorrect = selected && choice.correct === false;
        return (
          <Pressable
            key={choice.value}
            accessibilityLabel={choice.detail ? `${choice.label}, ${choice.detail}` : choice.label}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            onPress={() => onChange(choice.value)}
            style={[styles.choice, selected && styles.choiceSelected, incorrect && styles.choiceIncorrect]}
            testID={testIDFor?.(choice)}
          >
            <View style={[styles.mark, selected && styles.markSelected, incorrect && styles.markIncorrect]}>
              {selected ? <Text maxFontSizeMultiplier={1.2} style={styles.markCheck}>{incorrect ? '×' : '✓'}</Text> : null}
            </View>
            <View style={styles.choiceCopy}>
              <Text style={[styles.choiceLabel, choice.hindi && styles.choiceHindi]}>{choice.label}</Text>
              {choice.detail ? <Text style={styles.choiceDetail}>{choice.detail}</Text> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function OnboardingScreen() {
  const router = useRouter();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const { completeOnboarding, goal: savedGoal, learnerProfile, sceneProgress } = useAppState();
  const insets = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const usableHeight = height - insets.top - insets.bottom;
  const compact = usableHeight < 720;
  const inlineGreeting = usableHeight < 620 && fontScale <= 1.1;
  const largeText = fontScale >= layout.accessibilityFontScale;
  const styles = useStyles();
  const sharedStyles = useSharedStyles();
  const recalibrating = mode === 'recalibrate' && learnerProfile.completed;
  const steps: OnboardingStep[] = recalibrating ? ['level', 'goal'] : ['listen', 'level', 'goal'];
  const [stepIndex, setStepIndex] = useState(0);
  const [tourOpen, setTourOpen] = useState(false);
  const autoplayGreeting = useRef(Platform.OS !== 'web');
  const step = steps[stepIndex] ?? 'goal';
  const [replayToken, setReplayToken] = useState(0);
  const [greetingAudio, setGreetingAudio] = useState<'idle' | 'played' | 'unavailable'>('idle');
  const [reply, setReply] = useState<ReplyId | null>(null);
  const [level, setLevel] = useState<LearnerLevel>(recalibrating ? learnerProfile.level : 'new');
  const [scriptPreference, setScriptPreference] = useState<ScriptPreference>(recalibrating ? learnerProfile.scriptPreference : 'both');
  const [primaryGoal, setPrimaryGoal] = useState<LearningGoal>(recalibrating ? learnerProfile.primaryGoal : 'conversation');
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const mountedRef = useRef(true);
  const heardNamaste = reply === 'namaste';

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (step !== 'listen' || tourOpen || !autoplayGreeting.current) return undefined;
    const controller = new AbortController();
    void (async () => {
      try {
        const played = await playOfflineSpeech(NAMASTE_CLIP, controller.signal);
        if (!controller.signal.aborted) setGreetingAudio(played ? 'played' : 'unavailable');
      } catch {
        if (!controller.signal.aborted) setGreetingAudio('unavailable');
      }
    })();
    return () => controller.abort();
  }, [replayToken, step, tourOpen]);

  async function finish() {
    if (saving) return;
    setSaving(true);
    setSaveFailed(false);
    const profile: Omit<LearnerProfile, 'completed'> = {
      ...(learnerProfile.displayName?.trim() ? { displayName: learnerProfile.displayName.trim() } : {}),
      ...(recalibrating && learnerProfile.displayName?.trim() && learnerProfile.ashaNamePlayback !== undefined
        ? { ashaNamePlayback: learnerProfile.ashaNamePlayback } : {}),
      ...(learnerProfile.phrasePlaybackRate !== undefined ? { phrasePlaybackRate: learnerProfile.phrasePlaybackRate } : {}),
      level,
      scriptPreference,
      primaryGoal,
      responseLanguage: recalibrating ? learnerProfile.responseLanguage : 'en',
      microphoneTested: recalibrating ? learnerProfile.microphoneTested : false,
    };
    const dailyMinutes = recalibrating && (savedGoal === 5 || savedGoal === 10 || savedGoal === 15) ? savedGoal : 10;
    // Leave only once the completed profile is stored. A failed write rolls the
    // state back, and navigating first would bounce the learner back into setup.
    const saved = await completeOnboarding(profile, dailyMinutes).catch(() => false);
    // The screen may have been left meanwhile; nothing navigates or updates after that.
    if (!mountedRef.current) return;
    if (!saved) {
      setSaving(false);
      setSaveFailed(true);
      return;
    }
    observe('onboarding_completed');
    if (recalibrating) {
      router.replace('/');
      return;
    }
    // A new learner goes straight into their first lesson. Closing it lands on Today, because
    // replacing setup leaves nothing underneath to go back to.
    const first = selectNextLesson(sceneProgress ?? {}, { level, primaryGoal });
    router.replace({ pathname: '/scene/[id]', params: { id: first.lessonId } });
  }

  function continueForward() {
    if (step === 'listen' && !heardNamaste) return;
    if (stepIndex >= steps.length - 1) {
      void finish();
      return;
    }
    setStepIndex((current) => current + 1);
  }

  function goBackStep() {
    if (saving || stepIndex <= 0) return;
    setSaveFailed(false);
    setStepIndex((current) => Math.max(0, current - 1));
  }

  function cancelRecalibration() {
    if (saving) return;
    if (typeof router.canGoBack === 'function' && !router.canGoBack()) {
      router.replace('/');
      return;
    }
    router.back();
  }

  const stepNumber = stepIndex + 1;
  const onLastStep = stepIndex >= steps.length - 1;
  const continueDisabled = (step === 'listen' && !heardNamaste) || saving;
  const continueLabel = onLastStep ? (recalibrating ? 'Save my practice plan' : 'Start practicing') : 'Continue';

  return (
    <View style={sharedStyles.screen}>
      <ScrollView
        key={`${step}-${fontScale}`}
        contentContainerStyle={[styles.screen, { paddingTop: insets.top + (compact ? spacing.xs : spacing.lg), paddingBottom: spacing.md }]}
        style={sharedStyles.screen}
        testID="onboarding-scroll"
      >
        <View style={[styles.column, compact && styles.compactColumn]}>
          <View style={styles.header}>
            <Text accessibilityElementsHidden importantForAccessibility="no-hide-descendants" maxFontSizeMultiplier={layout.headerFontScaleCap} style={styles.brandMark}>ब</Text>
            {recalibrating ? <Text maxFontSizeMultiplier={layout.accessibilityFontScale} style={styles.stepLabel}>Tune your plan</Text> : (
              // A thin bar in place of a "Step 1 of 3" line; screen readers still hear the step.
              <View
                accessible
                accessibilityLabel={`Step ${stepNumber} of ${steps.length}`}
                accessibilityRole="progressbar"
                accessibilityValue={{ min: 0, max: steps.length, now: stepNumber }}
                style={styles.stepTrack}
                testID="onboarding-progress"
              >
                <View style={[styles.stepFill, { width: `${Math.round(stepNumber / steps.length * 100)}%` }]} />
              </View>
            )}
            {recalibrating ? (
              <Pressable accessibilityLabel="Cancel recalibration" accessibilityRole="button" accessibilityState={{ disabled: saving }} disabled={saving} onPress={cancelRecalibration} style={styles.cancelButton}>
                <Text maxFontSizeMultiplier={layout.accessibilityFontScale} style={styles.cancelText}>Cancel</Text>
              </Pressable>
            ) : (
              <Pressable
                accessibilityHint="Try a phrase and explore the four tabs without changing your progress"
                accessibilityRole="button"
                disabled={saving}
                onPress={() => { autoplayGreeting.current = false; setTourOpen(true); }}
                style={styles.tourButton}
                testID="onboarding-tour"
              >
                <Text maxFontSizeMultiplier={layout.accessibilityFontScale} style={styles.backText}>Quick tour</Text>
              </Pressable>
            )}
          </View>

          <View style={styles.body}>
            {step === 'listen' ? (
              <View style={[styles.stack, compact && styles.compactStack]}>
                <Text accessibilityRole="header" style={largeText ? styles.subheading : styles.heading}>Hear this</Text>
                <View style={[styles.stack, compact && styles.compactStack, inlineGreeting && styles.inlineGreeting]}>
                  <Text accessibilityLanguage="hi-IN" style={[styles.hindi, compact && styles.compactHindi, inlineGreeting && styles.inlineHindi, largeText && styles.largeTextHindi]}>नमस्ते</Text>
                  <Text style={styles.latin}>Namaste</Text>
                </View>
                <Text accessibilityLiveRegion="polite" style={sharedStyles.body}>
                  {greetingAudio === 'unavailable'
                    ? 'Audio unavailable. Namaste means hello. You can still choose a reply.'
                    : inlineGreeting ? 'No internet or mic needed.' : 'Try a Hindi greeting. No internet or microphone needed.'}
                </Text>
                <Pressable accessibilityLabel="Hear नमस्ते" accessibilityRole="button" onPress={() => { autoplayGreeting.current = true; setReplayToken((current) => current + 1); }} style={styles.hearButton} testID="onboarding-hear-again">
                  <Text style={styles.hearText}>{greetingAudio === 'played' ? 'Hear it again' : 'Listen'}</Text>
                </Pressable>
                <Text accessibilityLiveRegion="polite" style={[styles.prompt, reply && !heardNamaste && styles.miss]}>
                  {reply && !heardNamaste ? 'Try “Namaste” to say hello.' : 'Which reply fits?'}
                </Text>
                <ChoiceRow
                  choices={replies.map((item) => ({ correct: item.correct, detail: `${item.latin}, ${item.en}`, hindi: true, label: item.hi, value: item.id }))}
                  label="Reply to नमस्ते"
                  onChange={setReply}
                  testIDFor={(choice) => `onboarding-reply-${choice.value}`}
                  value={reply}
                />
              </View>
            ) : null}

            {step === 'level' ? (
              <View style={styles.stack}>
                <Text accessibilityRole="header" style={largeText ? styles.subheading : styles.heading}>Where are you starting?</Text>
                <Text style={sharedStyles.body}>This tunes the first lessons. You can change it later.</Text>
                <ChoiceRow choices={levels} label="Hindi level" onChange={setLevel} value={level} />
                <Text accessibilityRole="header" style={styles.subheading}>How should Hindi appear?</Text>
                <ChoiceRow choices={scripts} label="Hindi script preference" onChange={setScriptPreference} value={scriptPreference} />
              </View>
            ) : null}

            {step === 'goal' ? (
              <View style={styles.stack}>
                <View style={styles.ashaRow}>
                  <Image
                    {...(Platform.OS === 'web'
                      ? { 'aria-hidden': true }
                      : { accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no' })}
                    cachePolicy="memory-disk"
                    contentFit="cover"
                    source={ashaPortrait}
                    style={styles.asha}
                    testID="onboarding-asha-portrait"
                    transition={0}
                  />
                  <View style={styles.ashaCopy}>
                    <Text accessibilityRole="header" style={largeText ? styles.subheading : styles.heading}>Meet Asha</Text>
                    <Text style={sharedStyles.body}>Asha is your voice tutor. When you are ready, she practices these lines out loud with you.</Text>
                  </View>
                </View>
                <Text accessibilityRole="header" style={styles.subheading}>What matters most?</Text>
                <ChoiceRow choices={goals} label="Learning goal" onChange={setPrimaryGoal} value={primaryGoal} />
              </View>
            ) : null}
          </View>
        </View>
      </ScrollView>
      <View key={fontScale} style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
        {saveFailed ? <Text accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.saveError} testID="onboarding-save-error">{"Couldn't save your setup. Try again."}</Text> : null}
        <View style={[styles.actions, largeText && styles.actionsStacked]}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: continueDisabled }}
            disabled={continueDisabled}
            onPress={continueForward}
            style={[styles.continueButton, !largeText && styles.primaryAction, continueDisabled && styles.continueDisabled]}
            testID={onLastStep ? 'onboarding-start' : 'onboarding-continue'}
          >
            <Text maxFontSizeMultiplier={2} style={styles.continueText}>{continueLabel}</Text>
          </Pressable>
          {stepIndex > 0 ? (
            <Pressable
              accessibilityLabel="Back to previous step"
              accessibilityRole="button"
              accessibilityState={{ disabled: saving }}
              disabled={saving}
              onPress={goBackStep}
              style={styles.backButton}
              testID="onboarding-back"
            >
              <Text maxFontSizeMultiplier={layout.accessibilityFontScale} style={styles.backText}>Back</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      <StatusBarScrim />
      {tourOpen ? <BoloTutorial onClose={() => setTourOpen(false)} scriptPreference={scriptPreference} /> : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  screen: { flexGrow: 1 },
  column: {
    alignSelf: 'center',
    flexGrow: 1,
    gap: spacing.lg,
    maxWidth: maxContentWidth,
    paddingHorizontal: spacing.xl,
    width: '100%',
  },
  compactColumn: { gap: spacing.sm },
  compactStack: { gap: spacing.xs },
  inlineGreeting: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md },
  inlineHindi: hindiType(32),
  compactHindi: hindiType(44),
  largeTextHindi: hindiType(24),
  footer: { width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', paddingHorizontal: spacing.xl, paddingTop: spacing.sm, gap: spacing.xs },
  actions: { flexDirection: 'row-reverse', alignItems: 'center', gap: spacing.md },
  actionsStacked: { flexDirection: 'column', alignItems: 'stretch' },
  primaryAction: { flex: 1 },
  header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', gap: spacing.lg, minHeight: 44 },
  brandMark: { ...hindiType(28), color: c.brand },
  stepLabel: { ...type.eyebrow, color: c.brandText, flexShrink: 1 },
  stepTrack: { flex: 1, height: 6, overflow: 'hidden', borderRadius: radius.pill, backgroundColor: c.track },
  stepFill: { height: '100%', borderRadius: radius.pill, backgroundColor: c.brand },
  cancelButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
  cancelText: { ...type.label, color: c.ink },
  tourButton: { minHeight: 44, justifyContent: 'center', flexShrink: 1, paddingHorizontal: spacing.xs },
  body: { flex: 1, justifyContent: 'center' },
  stack: { gap: spacing.md },
  heading: { ...type.display, color: c.ink },
  subheading: { ...type.title, color: c.ink, marginTop: spacing.sm },
  hindi: { ...hindiType(56), color: c.ink },
  latin: { ...type.bodyLarge, color: c.brandText },
  prompt: { ...type.label, color: c.ink, marginTop: spacing.sm, fontWeight: '700' },
  hearButton: { ...buttons.secondary, alignSelf: 'flex-start', minHeight: 44 },
  hearText: buttons.secondaryText,
  miss: { color: c.danger },
  saveError: { ...type.caption, color: c.danger, textAlign: 'center' },
  choices: { gap: spacing.sm },
  choice: {
    alignItems: 'center',
    backgroundColor: c.paperRaised,
    borderColor: c.line,
    borderCurve: 'continuous',
    borderRadius: radius.lg,
    borderWidth: 1.5,
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  choiceSelected: { borderColor: c.ink, borderWidth: 2 },
  choiceIncorrect: { backgroundColor: c.dangerSoft, borderColor: c.dangerLine },
  mark: { alignItems: 'center', justifyContent: 'center', borderColor: c.lineStrong, borderRadius: radius.pill, borderWidth: 1.5, height: 22, width: 22 },
  markSelected: { backgroundColor: c.ink, borderColor: c.ink },
  markIncorrect: { backgroundColor: c.danger, borderColor: c.danger },
  markCheck: { ...type.caption, color: c.white, fontWeight: '700' },
  choiceCopy: { flex: 1, gap: spacing.xs, minWidth: 0 },
  choiceLabel: { ...type.label, color: c.ink, fontWeight: '700' },
  choiceHindi: { ...hindiType(20) },
  choiceDetail: { ...type.caption, color: c.muted },
  ashaRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  asha: { backgroundColor: c.brandSoft, borderColor: c.gold, borderRadius: radius.pill, borderWidth: 2, height: 72, width: 72 },
  ashaCopy: { flex: 1, gap: spacing.sm, minWidth: 0 },
  continueButton: buttons.primary,
  continueDisabled: { opacity: 0.45 },
  continueText: buttons.primaryText,
  backButton: buttons.quiet,
  backText: buttons.quietText,
}));
