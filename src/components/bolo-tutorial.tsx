import { AudioLines, BookOpen, ChartColumn, Check, ChevronLeft, ChevronRight, House, Mic, RotateCcw, ShieldCheck, X, type LucideIcon } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Modal, Platform, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AshaPoseImage } from '@/components/asha-pose-image';
import { AshaStage } from '@/components/lesson/asha-stage';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { playOfflineSpeech } from '@/lib/offline-voice-player';
import { isRealtimeVoiceSessionActive } from '@/lib/voice';
import type { ScriptPreference } from '@/state/app-state-types';
import { createButtonStyles, hindiType, layout, lift, makeStyles, maxContentWidth, radius, spacing, type NamedStyles, type, useTheme } from '@/theme';

type Props = {
  /** Called when the learner skips, finishes or backs out. The tour changes nothing, so the caller only hides it. */
  onClose: () => void;
  scriptPreference: ScriptPreference;
};

type Line = { hi: string; latin: string; en: string };
type AudioState = 'idle' | 'playing' | 'played' | 'playedSlow' | 'unavailable';
type ReplyId = 'fine' | 'goodbye';
type TabId = 'today' | 'asha' | 'phrases' | 'progress';

const STEP_TITLES = ['Hear it first', 'Try a reply', 'Where to go next'] as const;
const LAST_STEP = STEP_TITLES.length - 1;
const SLOW_RATE = 0.75;
/** Below this window height (an iPhone SE is 667) the Asha portrait shrinks so the bubble and notes stay in view. */
const SHORT_SCREEN_HEIGHT = 700;

// Bundled lesson phrase: its clip ships inside the app, so Listen works with no network.
const THANKS: Line = { hi: 'बहुत धन्यवाद।', latin: 'Bahut dhanyavaad.', en: 'Thank you very much.' };
const QUESTION: Line = { hi: 'आप कैसे हैं?', latin: 'Aap kaise hain?', en: 'How are you?' };
// The fitting reply is second, so the right answer is not always the first button.
const REPLIES: readonly { id: ReplyId; line: Line }[] = [
  { id: 'goodbye', line: { hi: 'अलविदा।', latin: 'Alvida.', en: 'Goodbye.' } },
  { id: 'fine', line: { hi: 'मैं ठीक हूँ।', latin: 'Main theek hoon.', en: 'I am well.' } },
];

const TABS: readonly { id: TabId; label: string; Icon: LucideIcon; tip: string }[] = [
  { id: 'today', label: 'Today', Icon: House, tip: 'Start your next lesson. You’ll hear it, say it, then reply to Asha.' },
  { id: 'asha', label: 'Asha', Icon: AudioLines, tip: 'Talk or type with Asha. Try asking how to order chai in Hindi.' },
  { id: 'phrases', label: 'Phrases', Icon: BookOpen, tip: 'Find phrases you saved. A number on the tab means some are ready to review.' },
  { id: 'progress', label: 'Progress', Icon: ChartColumn, tip: 'See your week and the lessons you have finished.' },
];

function announce(message: string) {
  try {
    AccessibilityInfo.announceForAccessibility(message);
  } catch {
    // A screen reader that cannot announce still reads the screen itself.
  }
}

/**
 * A short, optional, three-step tour: hear a phrase, try a reply, see where things live.
 * Everything here is local. It plays bundled audio, saves nothing, asks for no permission and
 * touches no route, so closing it returns to the screen that opened it. Mount it only while it
 * is shown: each mount starts again at step 1, which is how a replay resets.
 */
export function BoloTutorial({ onClose, scriptPreference }: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { fontScale, height, width } = useWindowDimensions();
  const largeText = fontScale >= layout.accessibilityFontScale;
  const shortScreen = height < SHORT_SCREEN_HEIGHT;

  const [step, setStep] = useState(0);
  const [audio, setAudio] = useState<AudioState>('idle');
  const [reply, setReply] = useState<ReplyId | null>(null);
  const [tab, setTab] = useState<TabId>('today');
  const scroll = useRef<ScrollView>(null);
  const choicesPosition = useRef(0);
  const tipPosition = useRef(0);
  const audioRef = useRef<AbortController | null>(null);

  function stopAudio() {
    audioRef.current?.abort();
    audioRef.current = null;
  }

  // Obsolete audio never outlives the tour.
  useEffect(() => () => { audioRef.current?.abort(); }, []);

  // Tell screen-reader users which step they are on.
  useEffect(() => {
    announce(`Step ${step + 1} of ${STEP_TITLES.length}. ${STEP_TITLES[step]}`);
  }, [step]);

  async function play(rate: number) {
    stopAudio();
    const controller = new AbortController();
    audioRef.current = controller;
    setAudio('playing');
    try {
      // A minimized call still owns the microphone while Settings is open.
      const mode = isRealtimeVoiceSessionActive() ? 'realtimePlayback' : 'playback';
      const played = await playOfflineSpeech(THANKS.hi, controller.signal, rate, mode);
      // Aborted means the learner moved on, replayed or left; the newer state is not ours to overwrite.
      if (controller.signal.aborted) return;
      setAudio(!played ? 'unavailable' : rate === SLOW_RATE ? 'playedSlow' : 'played');
    } catch {
      if (controller.signal.aborted) return;
      setAudio('unavailable');
    } finally {
      if (audioRef.current === controller) audioRef.current = null;
    }
  }

  function goTo(next: number) {
    stopAudio();
    setAudio('idle');
    setStep(Math.min(LAST_STEP, Math.max(0, next)));
  }

  function close() {
    stopAudio();
    onClose();
  }

  function pickReply(id: ReplyId) {
    setReply(id);
    announce(id === 'fine' ? 'That’s right. It means I am well.' : 'Not quite. That one means goodbye. Try the other reply.');
  }

  const audioMessage = {
    idle: 'Translate shows or hides English.',
    playing: 'Playing…',
    played: 'Tap 0.75× to hear it more slowly.',
    playedSlow: 'Tap Listen to hear it at normal speed.',
    unavailable: 'Audio is not available right now. This means “Thank you very much.”',
  }[audio];

  const activeTab = TABS.find((entry) => entry.id === tab) ?? TABS[0]!;

  return (
    <Modal testID="tutorial-modal" animationType="fade" onRequestClose={close} statusBarTranslucent visible>
      <View
        accessibilityViewIsModal
        aria-label={Platform.OS === 'web' ? 'Bolo quick tour' : undefined}
        aria-modal={Platform.OS === 'web' ? true : undefined}
        role={Platform.OS === 'web' ? 'dialog' : undefined}
        style={[styles.root, { paddingTop: Math.max(insets.top, spacing.md), paddingLeft: insets.left, paddingRight: insets.right }]}
        testID="tutorial"
      >
        {/* Remeasure labels on Dynamic Type changes without replacing the focused buttons. */}
        <View style={styles.column}>
          <View style={styles.header}>
            <Text key={fontScale} maxFontSizeMultiplier={layout.accessibilityFontScale} style={styles.stepLabel} testID="tutorial-step-label">{`Step ${step + 1} of ${STEP_TITLES.length}`}</Text>
            <Pressable
              accessibilityHint="Closes the tour. Nothing is saved or changed."
              accessibilityLabel={step === LAST_STEP ? 'Close tour' : 'Skip tour'}
              accessibilityRole="button"
              hitSlop={spacing.xs}
              onPress={close}
              style={styles.close}
              testID="tutorial-close"
            >
              <Text key={fontScale} maxFontSizeMultiplier={layout.accessibilityFontScale} style={styles.closeText}>{step === LAST_STEP ? 'Close' : 'Skip'}</Text>
              <X color={colors.ink} size={18} strokeWidth={2.2} />
            </Pressable>
          </View>
          <View
            accessibilityLabel="Tour progress"
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 1, max: STEP_TITLES.length, now: step + 1, text: `Step ${step + 1} of ${STEP_TITLES.length}` }}
            style={styles.progress}
            testID="tutorial-progress"
          >
            {STEP_TITLES.map((title, index) => (
              <View key={title} style={[styles.segment, index <= step && styles.segmentDone]} />
            ))}
          </View>
        </View>

        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: spacing.xl }]}
          key={step}
          ref={scroll}
          style={styles.scroll}
          testID="tutorial-scroll"
        >
          <View style={[styles.column, shortScreen && styles.shortColumn]}>
            <Text key={`title-${fontScale}`} accessibilityRole="header" style={largeText ? styles.accessibleTitle : styles.title} testID="tutorial-step-title">{STEP_TITLES[step]}</Text>

            {step === 0 ? (
              <>
                <Text key={`lead-${fontScale}`} style={styles.lead}>Tap Listen. Try 0.75× to slow it down.</Text>
                <AshaStage
                  audioDisabled={false}
                  compact={shortScreen || largeText}
                  largeText={largeText}
                  latin={THANKS.latin}
                  line={THANKS.hi}
                  listenHint="Plays the phrase out loud"
                  onListen={() => void play(1)}
                  onListenSlowly={() => void play(SLOW_RATE)}
                  pose="goodbyes"
                  scriptPreference={scriptPreference}
                  translation={THANKS.en}
                />
                <Text key={`status-${fontScale}`} accessibilityLiveRegion="polite" style={[styles.status, audio === 'unavailable' && styles.statusWarn]} testID="tutorial-audio-status">{audioMessage}</Text>
              </>
            ) : null}

            {step === 1 ? (
              <>
                <Text key={`lead-${fontScale}`} style={styles.lead}>Pick a reply to Asha. You can try again.</Text>
                <View key={`question-${fontScale}`} style={styles.asker}>
                  <AshaPoseImage pose="greetings" style={styles.askerPortrait} />
                  <View style={styles.askerBubble} testID="tutorial-question">
                    <LineText line={QUESTION} scriptPreference={scriptPreference} />
                    <Text style={styles.meaning}>{QUESTION.en}</Text>
                  </View>
                </View>
                <View onLayout={(event) => { choicesPosition.current = event.nativeEvent.layout.y; }} style={styles.choices} testID="tutorial-replies">
                  {REPLIES.map(({ id, line }) => {
                    const chosen = reply === id;
                    const right = chosen && id === 'fine';
                    const wrong = chosen && id !== 'fine';
                    return (
                      <Pressable
                        accessibilityHint="Checks your reply"
                        accessibilityLabel={`Reply: ${line.latin} It means ${line.en}`}
                        accessibilityRole="button"
                        accessibilityState={{ selected: chosen, disabled: reply === 'fine' && !right }}
                        disabled={reply === 'fine' && !right}
                        key={id}
                        onPress={() => pickReply(id)}
                        style={[styles.choice, right && styles.choiceRight, wrong && styles.choiceWrong, reply === 'fine' && !right && styles.choiceDim]}
                        testID={`tutorial-reply-${id}`}
                      >
                        <View key={fontScale} style={styles.choiceCopy}>
                          <LineText line={line} scriptPreference={scriptPreference} />
                          <Text style={styles.meaning}>{line.en}</Text>
                        </View>
                        {right ? <Check color={colors.forestText} size={22} strokeWidth={2.6} /> : null}
                      </Pressable>
                    );
                  })}
                </View>
                {reply ? (
                  <View
                    key={reply}
                    onLayout={(event) => {
                      // At large text sizes the feedback can fill more than one screen.
                      // Start at its heading so the learner sees the result first.
                      scroll.current?.scrollTo({ y: event.nativeEvent.layout.y, animated: false });
                    }}
                    style={[styles.feedback, reply === 'fine' ? styles.feedbackRight : styles.feedbackWrong]}
                    testID="tutorial-reply-feedback"
                  >
                    <Text key={`result-${fontScale}`} style={[styles.feedbackTitle, reply === 'fine' && styles.feedbackTitleRight]}>{reply === 'fine' ? 'That’s right.' : 'Not quite.'}</Text>
                    <Text key={`reason-${fontScale}`} style={styles.feedbackBody}>
                      {reply === 'fine'
                        ? '“I am well” answers Asha’s question.'
                        : 'That means “Goodbye.” Try the other reply.'}
                    </Text>
                    <Pressable
                      accessibilityLabel={reply === 'fine' ? 'Practice again' : 'Clear my answer and try again'}
                      accessibilityRole="button"
                      onPress={() => {
                        setReply(null);
                        scroll.current?.scrollTo({ y: choicesPosition.current, animated: false });
                      }}
                      style={styles.retry}
                      testID="tutorial-reply-retry"
                    >
                      <RotateCcw color={colors.brandText} size={16} strokeWidth={2.2} />
                      <Text key={fontScale} style={styles.retryText}>{reply === 'fine' ? 'Practice again' : 'Try again'}</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={styles.note} testID="tutorial-speaking-guide">
                    <Mic color={colors.brandText} size={20} strokeWidth={2} />
                    <Text key={fontScale} style={styles.noteText}>In lessons, tap the mic to speak, the keyboard to type, or Skip to move on.</Text>
                  </View>
                )}
              </>
            ) : null}

            {step === 2 ? (
              <>
                <Text key={`lead-${fontScale}`} style={styles.lead}>Tap a tab to preview it.</Text>
                <View accessibilityRole="tablist" style={styles.tabBar} testID="tutorial-tabs">
                  {TABS.map(({ id, label, Icon, tip }) => {
                    const selected = tab === id;
                    return (
                      <Pressable
                        accessibilityLabel={label}
                        accessibilityRole="tab"
                        aria-selected={selected}
                        key={id}
                        onPress={() => {
                          setTab(id);
                          announce(`${label}. ${tip}`);
                          if (largeText) scroll.current?.scrollTo({ y: tipPosition.current, animated: false });
                        }}
                        style={[styles.tab, (width < 370 || fontScale > 1.1) && styles.tabLarge, largeText && styles.tabFull, selected && styles.tabSelected]}
                        testID={`tutorial-tab-${id}`}
                      >
                        <Icon color={selected ? colors.white : colors.muted} size={22} strokeWidth={2} />
                        <Text key={fontScale} style={[styles.tabText, selected && styles.tabTextSelected]}>{label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                <View key={`tip-${fontScale}`} onLayout={(event) => { tipPosition.current = event.nativeEvent.layout.y; }} style={styles.tip} testID="tutorial-tab-tip">
                  <Text adjustsFontSizeToFit minimumFontScale={0.7} numberOfLines={1} style={styles.tipTitle}>{activeTab.label}</Text>
                  <Text style={styles.tipBody}>{activeTab.tip}</Text>
                </View>
                <View style={styles.note}>
                  <ShieldCheck color={colors.forest} size={20} strokeWidth={2} />
                  <Text key={fontScale} style={styles.noteText}>Lessons work offline. Online chat and live voice start only after you say yes.</Text>
                </View>
                <View style={styles.note}>
                  <RotateCcw color={colors.brandText} size={20} strokeWidth={2} />
                  <Text key={fontScale} style={styles.noteText}>Replay this tour anytime in Settings.</Text>
                </View>
              </>
            ) : null}
          </View>
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
          <View style={[styles.column, styles.actions]}>
            {step > 0 ? (
              <Pressable accessibilityLabel="Back" accessibilityRole="button" onPress={() => goTo(step - 1)} style={[styles.secondary, largeText ? styles.iconBack : styles.back]} testID="tutorial-back">
                <ChevronLeft color={colors.ink} size={largeText ? 26 : 18} strokeWidth={2.2} />
                {!largeText ? <Text key={fontScale} style={styles.secondaryText}>Back</Text> : null}
              </Pressable>
            ) : null}
            {step < LAST_STEP ? (
              <Pressable accessibilityRole="button" onPress={() => goTo(step + 1)} style={styles.primary} testID="tutorial-next">
                <Text key={fontScale} maxFontSizeMultiplier={2} style={styles.primaryText}>Next</Text>
                <ChevronRight color={colors.white} size={18} strokeWidth={2.2} />
              </Pressable>
            ) : (
              <Pressable accessibilityRole="button" onPress={close} style={styles.primary} testID="tutorial-done">
                <Text key={fontScale} maxFontSizeMultiplier={2} style={styles.primaryText}>Done</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** A Hindi line in the learner's script choice: Devanagari, Roman letters or both. */
function LineText({ line, scriptPreference }: { line: Line; scriptPreference: ScriptPreference }) {
  const styles = useStyles();
  return (
    <View style={styles.lineText}>
      {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={[styles.hindi, hindiType(20)]}>{line.hi}</Text> : null}
      {scriptPreference !== 'devanagari' ? <Text style={scriptPreference === 'latin' ? styles.latinOnly : styles.latin}>{line.latin}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((c) => {
  const button = createButtonStyles(c);
  return {
    root: { flex: 1, backgroundColor: c.background },
    column: { width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', paddingHorizontal: spacing.gutter, gap: spacing.md },
    shortColumn: { gap: spacing.sm },
    header: { minHeight: layout.touchTarget, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
    stepLabel: { ...type.eyebrow, color: c.brandText, flexShrink: 1 },
    close: { minHeight: layout.touchTarget, minWidth: layout.touchTarget, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, borderRadius: radius.pill, backgroundColor: c.paperRaised, paddingHorizontal: spacing.md, ...lift(c) },
    closeText: { ...type.label, color: c.ink },
    // Three short bars on the track colour: thin like the progress bars elsewhere, one per step.
    progress: { width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', flexDirection: 'row', gap: spacing.sm, paddingBottom: spacing.sm },
    segment: { flex: 1, height: 6, borderRadius: radius.pill, backgroundColor: c.track },
    segmentDone: { backgroundColor: c.brand },
    scroll: { flex: 1 },
    content: { flexGrow: 1, paddingTop: spacing.md },
    title: { ...type.title, color: c.ink },
    accessibleTitle: { ...type.headline, color: c.ink },
    lead: { ...type.bodyLarge, color: c.muted },
    status: { ...type.body, color: c.muted },
    statusWarn: { color: c.ink },
    hindi: { color: c.ink },
    latin: { ...type.body, color: c.muted },
    latinOnly: { ...type.headline, color: c.ink },
    lineText: { gap: 2 },
    meaning: { ...type.caption, color: c.muted },
    asker: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.md },
    askerPortrait: { width: 64, height: 64, borderRadius: radius.pill, backgroundColor: c.brandSoft },
    askerBubble: { flex: 1, minWidth: 0, backgroundColor: c.paperRaised, ...lift(c), borderRadius: radius.xl, borderBottomLeftRadius: spacing.xs, borderCurve: 'continuous', padding: spacing.lg, gap: spacing.xs },
    choices: { gap: spacing.md },
    choice: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: c.paperRaised, borderWidth: 1, borderColor: c.lineStrong, borderRadius: radius.lg, borderCurve: 'continuous', padding: spacing.md },
    choiceCopy: { flex: 1, minWidth: 0, gap: spacing.xs },
    choiceRight: { backgroundColor: c.forestSoft, borderWidth: 2, borderColor: c.forest },
    choiceWrong: { backgroundColor: c.dangerSoft, borderColor: c.dangerLine },
    choiceDim: { opacity: 0.5 },
    feedback: { gap: spacing.sm, borderRadius: radius.lg, borderCurve: 'continuous', padding: spacing.lg },
    feedbackRight: { backgroundColor: c.forestSoft },
    feedbackWrong: { backgroundColor: c.dangerSoft },
    feedbackTitle: { ...type.headline, color: c.ink },
    feedbackTitleRight: { color: c.forestText },
    feedbackBody: { ...type.body, color: c.ink },
    retry: { ...button.quiet, alignSelf: 'flex-start', paddingHorizontal: 0 },
    retryText: button.quietText,
    tabBar: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, backgroundColor: c.paperRaised, ...lift(c), borderRadius: radius.xl, borderCurve: 'continuous', padding: spacing.sm },
    tab: { flexGrow: 1, flexBasis: 72, minHeight: 64, alignItems: 'center', justifyContent: 'center', gap: spacing.xs, borderRadius: radius.lg, borderCurve: 'continuous', paddingVertical: spacing.sm },
    tabLarge: { flexBasis: '45%' },
    tabFull: { flexBasis: '100%' },
    tabSelected: { backgroundColor: c.ink },
    tabText: { ...type.caption, color: c.muted, fontWeight: '600' },
    tabTextSelected: { color: c.white },
    tip: { backgroundColor: c.brandSoft, borderRadius: radius.lg, borderCurve: 'continuous', padding: spacing.lg, gap: spacing.xs },
    tipTitle: { ...type.headline, color: c.ink },
    tipBody: { ...type.body, color: c.ink },
    note: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    noteText: { ...type.body, flex: 1, minWidth: 0, color: c.muted },
    footer: { backgroundColor: c.background, borderTopWidth: 1, borderTopColor: c.line, paddingTop: spacing.md },
    actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    primary: { ...button.primary, flex: 2 },
    primaryText: button.primaryText,
    secondary: { ...button.secondary },
    secondaryText: button.secondaryText,
    back: { flex: 1 },
    iconBack: { minWidth: 52, paddingHorizontal: spacing.md, alignSelf: 'stretch' },
  } satisfies NamedStyles;
});
