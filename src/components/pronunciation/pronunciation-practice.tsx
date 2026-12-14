import { Mic, Square, Volume1, Volume2 } from 'lucide-react-native';
import { useEffect } from 'react';
import { AccessibilityInfo, Linking, Platform, ScrollView, Text, View } from 'react-native';

import { Waveform } from '@/components/pronunciation/waveform';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { pronunciationCategoryName, type PronunciationPhrase } from '@/data/pronunciation-phrases';
import { usePronunciationAttempt, type PronunciationAttempt } from '@/hooks/use-pronunciation-attempt';
import { usePronunciationClip } from '@/hooks/use-pronunciation-clip';
import { relativeDay, type PhraseProgress } from '@/lib/pronunciation-progress';
import { attemptTips, countStatuses, phraseWords, statusForSimilarity, type WordStatus } from '@/lib/pronunciation-score';
import { RECOGNITION_ERROR_COPY } from '@/lib/speech-recognizer';
import { buttons, hindiType, layout, makeStyles, maxContentWidth, radius, spacing, type, useTheme, lift } from '@/theme';

const STATUS_MARK: Record<WordStatus, string> = { good: '✓', close: '~', missed: '✗' };
const STATUS_WORD: Record<WordStatus, string> = { good: 'good', close: 'close', missed: 'missed' };
const SELF_OPTIONS: { status: WordStatus; label: string }[] = [
  { status: 'good', label: 'Nailed it' },
  { status: 'close', label: 'Close' },
  { status: 'missed', label: 'Missed' },
];

export const RECOGNIZER_PRIVACY_NOTE = Platform.OS === 'android'
  ? 'Bolo asks Android to recognize Hindi on your device. If it’s unavailable, you can score yourself. Bolo does not keep the audio.'
  : 'Your speech is turned into text by iOS speech recognition, on your iPhone when Hindi is available there, otherwise by Apple’s speech service. Bolo does not keep the audio.';

function seconds(ms: number) {
  return `${(Math.round(ms / 100) / 10).toFixed(1)} s`;
}

function selfNotice(attempt: PronunciationAttempt): { title: string; body: string } {
  switch (attempt.selfReason) {
    case 'overridden':
      return {
        title: 'You chose to self-score this attempt',
        body: `The recognizer heard “${attempt.transcript}” (auto-score ${attempt.autoScore ?? 0}). That result has been set aside: mark each word honestly below.`,
      };
    case 'recognizer-skipped':
      return {
        title: 'No automatic score for this attempt',
        body: 'Speech recognition is not working on this device right now, so it was skipped. No score has been made up: use the self-check below instead.',
      };
    case 'no-recognizer':
      return {
        title: 'No automatic score on this device',
        body: 'This build of Bolo has no Hindi speech recognition available. No score has been made up: listen to the native audio, say the phrase aloud, then mark each word honestly below.',
      };
    case 'chosen':
      return {
        title: 'Self-check without a recording',
        body: 'Nothing was recorded and no score has been made up. Listen to the native audio, say the phrase aloud, then mark each word honestly below.',
      };
    default:
      return {
        title: 'No transcript, so no automatic score',
        body: `${attempt.recognitionError ? RECOGNITION_ERROR_COPY[attempt.recognitionError] : 'The recognizer returned nothing for this attempt.'} Nothing was scored. You can try again, or self-check this attempt below.`,
      };
  }
}

function formula(attempt: PronunciationAttempt) {
  const counts = countStatuses(attempt.words.map((word) => word.status));
  const marked = counts.good + counts.close + counts.missed;
  if (attempt.score === null) return `${marked} of ${counts.total} words marked. Mark every word to get your self-score.`;
  const points = counts.good + counts.close * 0.5;
  return `${counts.good} good × 1 + ${counts.close} close × ½ + ${counts.missed} missed × 0 = ${points} of ${counts.total} words → ${attempt.score} / 100${attempt.mode === 'self' ? ', from your own marks.' : '.'}`;
}

type Props = {
  phrase: PronunciationPhrase;
  progress: PhraseProgress | undefined;
  onNext: () => void;
};

/** One phrase: listen to the native clip, record, then see the transcript and a word-by-word score. */
export function PronunciationPractice({ phrase, progress, onNext }: Props) {
  const styles = useStyles();
  const { colors } = useTheme();
  const clip = usePronunciationClip(phrase.id);
  const { attempt, liveLevels, markWord, microphoneBlock, partial, phase, recognizerReady, retryAfterPermission, start, startSelfCheck, stop, switchToSelf } = usePronunciationAttempt(phrase, clip.stop);
  const words = phraseWords(phrase);
  const recording = phase === 'recording';
  const working = phase === 'requesting' || phase === 'processing';
  const complete = Boolean(attempt && attempt.score !== null);
  const tips = attempt && complete ? attemptTips(phrase, attempt.words) : null;
  const practiced = Boolean(progress && progress.attempts > 0);

  // Announce a finished score once. The transcript and per-word rows are on screen with it.
  const announcedScore = complete ? attempt?.score : null;
  const announcedMode = attempt?.mode;
  useEffect(() => {
    if (announcedScore === null || announcedScore === undefined) return;
    AccessibilityInfo.announceForAccessibility(`${announcedMode === 'self' ? 'Self-score' : 'Auto-score'} ${announcedScore} out of 100.`);
  }, [announcedMode, announcedScore]);

  const recordLabel = phase === 'requesting' ? 'Starting…' : recording ? 'Stop' : phase === 'processing' ? 'Scoring…' : attempt ? 'Try again' : recognizerReady ? 'Record' : 'Self-check';

  return (
    <ScrollView contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" testID="pronunciation-practice">
      <View style={styles.inner}>
        <View style={styles.phraseCard}>
          <Text style={styles.eyebrow}>{pronunciationCategoryName(phrase.cat)}</Text>
          <View accessible accessibilityLabel={phrase.hi} accessibilityLanguage="hi-IN" style={styles.wordRow}>
            {words.map((word, index) => {
              const status = attempt?.words[index]?.status ?? null;
              return (
                <View key={`${word.hi}-${index}`} style={styles.wordCell}>
                  <Text style={[styles.hindi, status && styles[`${status}Text`]]}>{word.hi}</Text>
                  <Text style={styles.romanizedWord}>{word.ro}</Text>
                </View>
              );
            })}
          </View>
          <Text style={styles.english}>{phrase.en}</Text>
          <Text style={styles.progressLine} testID="pronunciation-progress-line">
            {practiced && progress
              ? `Best ${progress.best === null ? '–' : `${progress.best}%`}${progress.kind === 'self' ? ' (self-score)' : ''} · ${progress.attempts} attempt${progress.attempts === 1 ? '' : 's'} · last practiced ${relativeDay(progress.last)}`
              : 'Not practiced yet'}
          </Text>
          <View style={styles.listenRow}>
            <Pressable accessibilityLabel="Listen to the native recording" accessibilityRole="button" accessibilityState={{ busy: clip.playing === 'normal', disabled: recording || working }} disabled={recording || working} onPress={() => void clip.play('normal')} style={[styles.listenButton, (recording || working) && styles.disabled]} testID="pronunciation-listen">
              <Volume2 color={colors.ink} size={18} />
              <Text style={styles.listenText}>{clip.playing === 'normal' ? 'Playing…' : 'Listen'}</Text>
            </Pressable>
            <Pressable accessibilityLabel="Listen slowly" accessibilityRole="button" accessibilityState={{ busy: clip.playing === 'slow', disabled: recording || working }} disabled={recording || working} onPress={() => void clip.play('slow')} style={[styles.listenButton, (recording || working) && styles.disabled]} testID="pronunciation-listen-slow">
              <Volume1 color={colors.ink} size={18} />
              <Text style={styles.listenText}>{clip.playing === 'slow' ? 'Playing…' : 'Slow'}</Text>
            </Pressable>
          </View>
          {clip.error ? <Text accessibilityRole="alert" style={styles.error}>{clip.error}</Text> : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>{recording ? 'Listening…' : attempt?.recorded ? 'Your attempt' : 'Your turn'}</Text>
          <Waveform
            label={recording ? 'Live microphone level' : attempt?.recorded ? `Microphone levels from your attempt, ${seconds(attempt.durationMs)}` : 'No recording yet'}
            levels={recording ? liveLevels : attempt?.levels ?? []}
            live={recording}
          />
          {recording || phase === 'processing' ? (
            <Text accessibilityLiveRegion="polite" style={styles.partial} testID="pronunciation-partial">{partial ? `“${partial}”` : 'Say the phrase now.'}</Text>
          ) : attempt?.recorded ? (
            <Text style={styles.caption}>{seconds(attempt.durationMs)} · drawn from live microphone levels</Text>
          ) : null}
          <Pressable
            accessibilityLabel={recording ? 'Stop recording' : recordLabel}
            accessibilityRole="button"
            accessibilityState={{ busy: working, disabled: working }}
            disabled={working}
            onPress={recording ? stop : recognizerReady ? () => void start() : startSelfCheck}
            style={[styles.recordButton, recording && styles.recordButtonActive, working && styles.recordButtonWorking]}
            testID="pronunciation-record"
          >
            {recording ? <Square color={colors.white} fill={colors.white} size={17} /> : <Mic color={colors.white} size={19} />}
            <Text style={styles.recordText}>{recordLabel}</Text>
          </Pressable>
          {retryAfterPermission ? (
            <Text accessibilityLiveRegion="polite" style={styles.caption}>Microphone allowed. Tap Record again to start.</Text>
          ) : null}
          {microphoneBlock ? (
            <View style={styles.notice} testID="pronunciation-permission-notice">
              <Text accessibilityRole="alert" style={styles.noticeTitle}>Microphone and speech recognition are off</Text>
              <Text style={styles.noticeBody}>
                {microphoneBlock === 'blocked'
                  ? 'Bolo needs both to score your pronunciation. Turn them on in Settings, or self-check without recording.'
                  : 'Bolo needs both to score your pronunciation. Tap Record to be asked again, or self-check without recording.'}
              </Text>
              <View style={styles.noticeActions}>
                {microphoneBlock === 'blocked' && Platform.OS !== 'web' ? (
                  <Pressable accessibilityLabel="Open Settings to allow microphone and speech recognition" accessibilityRole="link" onPress={() => void Linking.openSettings()} style={styles.quietButton}>
                    <Text style={styles.quietText}>Open Settings</Text>
                  </Pressable>
                ) : null}
                <Pressable accessibilityRole="button" onPress={startSelfCheck} style={styles.quietButton} testID="pronunciation-self-check">
                  <Text style={styles.quietText}>Self-check instead</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
          <Text style={styles.caption}>
            {recognizerReady ? RECOGNIZER_PRIVACY_NOTE : 'Hindi speech recognition is not available on this device, so Bolo offers a self-check instead of an automatic score.'}
          </Text>
        </View>

        {attempt ? (
          <View style={styles.card} testID="pronunciation-feedback">
            <Text style={styles.eyebrow}>{attempt.mode === 'self' ? 'Self-score' : 'Auto-score'}</Text>
            <View style={styles.scoreRow}>
              <Text accessibilityLabel={complete ? `${attempt.score} out of 100` : 'No score yet'} style={[styles.scoreNumber, complete && styles[`${statusForSimilarity((attempt.score ?? 0) / 100)}Text`]]} testID="pronunciation-score">
                {complete ? String(attempt.score) : '–'}
              </Text>
              <Text style={styles.formula}>{formula(attempt)}</Text>
            </View>

            {attempt.mode === 'self' ? (
              <View style={styles.notice} testID="pronunciation-self-notice">
                <Text style={styles.noticeTitle}>{selfNotice(attempt).title}</Text>
                <Text style={styles.noticeBody}>{selfNotice(attempt).body}</Text>
              </View>
            ) : (
              <View style={styles.heardBlock}>
                <Text style={styles.cardLabel}>What the recognizer heard</Text>
                <Text accessibilityLanguage="hi-IN" style={styles.heard} testID="pronunciation-transcript">“{attempt.transcript}”</Text>
                <Text style={styles.caption}>
                  Transcribed by {Platform.OS === 'android' ? 'Android' : 'iOS'} speech recognition (hi-IN).
                  {attempt.confidence !== null ? ` Recognizer confidence: ${Math.round(attempt.confidence * 100)}%.` : ''}
                  {attempt.extras.length ? ` Extra words not in the phrase (not penalized): ${attempt.extras.join(' ')}.` : ''}
                </Text>
              </View>
            )}

            <View style={styles.words}>
              {attempt.words.map((word, index) => (
                <View key={`${word.hi}-${index}`} style={[styles.wordResult, index > 0 && styles.wordResultDivider]} testID={`pronunciation-word-${index}`}>
                  <View style={styles.wordTarget}>
                    <Text accessibilityLanguage="hi-IN" style={styles.wordHindi}>{word.hi}</Text>
                    <Text style={styles.caption}>{word.ro}</Text>
                  </View>
                  {attempt.mode === 'auto' ? (
                    <>
                      <View style={styles.wordHeard}>
                        <Text style={styles.cardLabel}>Heard</Text>
                        {word.heard ? <Text accessibilityLanguage="hi-IN" style={styles.wordHindi}>{word.heard}</Text> : <Text style={styles.caption}>nothing</Text>}
                      </View>
                      {word.status ? (
                        <View style={[styles.badge, styles[`${word.status}Badge`]]}>
                          <Text style={[styles.badgeText, styles[`${word.status}Text`]]}>
                            {STATUS_MARK[word.status]} {Math.round(word.sim * 100)}% {STATUS_WORD[word.status]}
                          </Text>
                        </View>
                      ) : null}
                    </>
                  ) : (
                    <View accessibilityLabel={`Mark ${word.ro}`} accessibilityRole="radiogroup" style={styles.selfOptions}>
                      {SELF_OPTIONS.map((option) => {
                        const selected = word.status === option.status;
                        return (
                          <Pressable
                            accessibilityLabel={`${option.label}: ${word.ro}`}
                            accessibilityRole="radio"
                            accessibilityState={{ selected }}
                            key={option.status}
                            onPress={() => markWord(index, option.status)}
                            style={[styles.selfOption, selected && styles[`${option.status}Badge`], selected && styles.selfOptionSelected]}
                            testID={`pronunciation-mark-${index}-${option.status}`}
                          >
                            <Text style={[styles.selfOptionText, selected && styles[`${option.status}Text`]]}>{option.label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}
                </View>
              ))}
            </View>

            {tips ? (
              <View style={styles.tips} testID="pronunciation-tips">
                <Text style={styles.cardTitle}>{tips.kind === 'polish' ? 'Keep polishing' : `Work on ${tips.words.length === 1 ? 'this word' : 'these words'}`}</Text>
                {tips.kind === 'polish' ? (
                  <Text style={styles.tipBody}>
                    Every word {attempt.mode === 'self' ? 'marked as nailed' : 'was recognized'}. The hardest sound in this phrase is still worth a careful listen: {tips.phraseTip}
                  </Text>
                ) : null}
                {tips.words.map((tip) => (
                  <View key={tip.index} style={styles.tip}>
                    <Text style={styles.tipWord}>
                      <Text accessibilityLanguage="hi-IN" style={styles.tipHindi}>{tip.word.hi}</Text>
                      {'  '}{tip.word.ro}{tip.word.status ? ` (${STATUS_WORD[tip.word.status]})` : ''}
                    </Text>
                    {tip.lines.map((line) => <Text key={line} style={styles.tipBody}>{line}</Text>)}
                  </View>
                ))}
                {tips.kind === 'work' && tips.phraseTip ? (
                  <Text style={styles.tipBody}><Text style={styles.tipLead}>Phrase tip · </Text>{tips.phraseTip}</Text>
                ) : null}
              </View>
            ) : null}

            <View style={styles.resultActions}>
              {attempt.mode === 'auto' ? (
                <Pressable accessibilityHint="Sets the automatic score aside so you can mark each word yourself" accessibilityRole="button" onPress={switchToSelf} style={styles.quietButton} testID="pronunciation-switch-self">
                  <Text style={styles.quietText}>Score it myself</Text>
                </Pressable>
              ) : null}
              <Pressable accessibilityRole="button" onPress={onNext} style={styles.nextButton} testID="pronunciation-next">
                <Text style={styles.nextText}>Next phrase</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => {
  const button = buttons;
  return {
    content: { paddingHorizontal: spacing.gutter, paddingTop: spacing.md, paddingBottom: spacing.xxl },
    inner: { width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', gap: spacing.lg },
    phraseCard: { backgroundColor: c.paperRaised, ...lift(c), borderRadius: radius.lg, borderCurve: 'continuous', padding: spacing.lg, gap: spacing.md },
    card: { backgroundColor: c.paperRaised, ...lift(c), borderRadius: radius.lg, borderCurve: 'continuous', padding: spacing.lg, gap: spacing.md },
    eyebrow: { ...type.eyebrow, color: c.brandText },
    wordRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md, rowGap: spacing.sm },
    wordCell: { alignItems: 'flex-start', gap: spacing.xs },
    hindi: { ...hindiType(28), color: c.ink },
    romanizedWord: { ...type.caption, color: c.muted },
    english: { ...type.body, color: c.muted },
    progressLine: { ...type.caption, color: c.mutedSoft, fontVariant: ['lining-nums', 'tabular-nums'] },
    listenRow: { flexDirection: 'row', gap: spacing.sm },
    listenButton: { ...button.secondary, flex: 1 },
    listenText: button.secondaryText,
    disabled: { opacity: layout.voiceUnavailableOpacity },
    error: { ...type.caption, color: c.danger },
    cardTitle: { ...type.headline, color: c.ink },
    cardLabel: { ...type.eyebrow, color: c.mutedSoft },
    caption: { ...type.caption, color: c.muted },
    partial: { ...hindiType(17), color: c.ink },
    recordButton: button.primary,
    // Ink, not red, while recording: the same rule as the app's other record control.
    recordButtonActive: { backgroundColor: c.neutralSurface },
    recordButtonWorking: { backgroundColor: c.forestDark },
    recordText: button.primaryText,
    notice: { backgroundColor: c.goldSoft, borderRadius: radius.md, borderCurve: 'continuous', padding: spacing.md, gap: spacing.xs },
    noticeTitle: { ...type.label, color: c.goldText },
    noticeBody: { ...type.caption, color: c.goldText },
    noticeActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    quietButton: button.quiet,
    quietText: button.quietText,
    scoreRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
    // Decorative numeral above the type scale (design system exception for 40 pt and up).
    scoreNumber: { fontFamily: type.display.fontFamily, fontSize: 56, lineHeight: 62, fontWeight: '700', color: c.ink, fontVariant: ['lining-nums', 'tabular-nums'] },
    formula: { ...type.caption, color: c.muted, flex: 1 },
    heardBlock: { gap: spacing.xs },
    heard: { ...hindiType(20), color: c.ink },
    words: { borderTopWidth: 1, borderTopColor: c.line },
    wordResult: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
    wordResultDivider: { borderTopWidth: 1, borderTopColor: c.line },
    wordTarget: { flexGrow: 1, flexBasis: '30%', gap: spacing.xs },
    wordHeard: { flexGrow: 1, flexBasis: '25%', gap: spacing.xs },
    wordHindi: { ...hindiType(20), color: c.ink },
    badge: { borderRadius: radius.pill, borderCurve: 'continuous', paddingVertical: spacing.xs, paddingHorizontal: spacing.md },
    badgeText: { ...type.caption, fontWeight: '700', fontVariant: ['lining-nums', 'tabular-nums'] },
    goodBadge: { backgroundColor: c.forestSoft },
    closeBadge: { backgroundColor: c.goldSoft },
    missedBadge: { backgroundColor: c.dangerSoft },
    goodText: { color: c.forestText },
    closeText: { color: c.goldText },
    missedText: { color: c.danger },
    selfOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    selfOption: { minHeight: layout.touchTarget, justifyContent: 'center', borderRadius: radius.pill, borderCurve: 'continuous', borderWidth: 1, borderColor: c.lineStrong, backgroundColor: c.paper, paddingHorizontal: spacing.md },
    // Selected means ink: a 2 pt ink border around the status tint.
    selfOptionSelected: { borderWidth: 2, borderColor: c.ink },
    selfOptionText: { ...type.label, color: c.ink },
    tips: { gap: spacing.sm, borderTopWidth: 1, borderTopColor: c.line, paddingTop: spacing.md },
    tip: { gap: spacing.xs },
    tipWord: { ...type.label, color: c.ink },
    tipHindi: { ...hindiType(17), color: c.ink },
    tipBody: { ...type.body, color: c.muted },
    tipLead: { fontWeight: '700', color: c.ink },
    resultActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    nextButton: { ...button.secondary, flexGrow: 1 },
    nextText: button.secondaryText,
  };
});
