import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { PronunciationPhrase } from '@/data/pronunciation-phrases';
import { hapticStartRecording, hapticSuccess, hapticTap, hapticWarning } from '@/lib/haptics';
import type { AttemptBase } from '@/lib/pronunciation-progress';
import { recordPronunciationScore, revertPronunciationScore } from '@/lib/pronunciation-progress-store';
import { scoreFromStatuses, scoreTranscript, unmarkedWords, type ScoredWord, type WordStatus } from '@/lib/pronunciation-score';
import {
  hasSpeechRecognizerModule,
  isHardRecognitionError,
  isSpeechRecognizerAvailable,
  requestRecognitionPermission,
  startRecognition,
  type RecognitionErrorCode,
  type RecognitionSession,
} from '@/lib/speech-recognizer';
import { stopSpeaking } from '@/lib/speech';
import { endRealtimeVoiceSession, resetVoiceAudioMode, setVoiceAudioMode } from '@/lib/voice';

export type AttemptPhase = 'idle' | 'requesting' | 'recording' | 'processing' | 'result';

/** Why an attempt is being self-scored rather than scored from a transcript. */
export type SelfScoreReason =
  /** This build or device has no speech recognizer. Nothing was recorded. */
  | 'no-recognizer'
  /** Recognition kept failing this session, so it was skipped. Nothing was recorded. */
  | 'recognizer-skipped'
  /** The learner chose to self-check without recording (for example after denying access). */
  | 'chosen'
  /** The recognizer ran but returned no transcript. */
  | 'no-transcript'
  /** The learner set an automatic score aside. */
  | 'overridden';

export type PronunciationAttempt = {
  mode: 'auto' | 'self';
  words: ScoredWord[];
  extras: string[];
  /** null until every word has a status. Never estimated. */
  score: number | null;
  transcript: string;
  confidence: number | null;
  selfReason: SelfScoreReason | null;
  recognitionError: RecognitionErrorCode | null;
  /** The automatic score that was set aside, when `selfReason` is 'overridden'. */
  autoScore: number | null;
  /** Input level peaks 0..1 for the static waveform. Empty when nothing was recorded. */
  levels: number[];
  durationMs: number;
  recorded: boolean;
};

export type MicrophoneBlock = 'denied' | 'blocked' | null;

const LIVE_LEVEL_COUNT = 40;
/** After this many hard recognizer failures in a row, later attempts go straight to self-check. */
const HARD_FAILURE_LIMIT = 2;

// Session-wide, like the prototype: a recognizer that refuses to start twice is not retried
// on every phrase.
let hardFailures = 0;
let recognizerOff = false;

export function resetPronunciationRecognizerStateForTests() {
  hardFailures = 0;
  recognizerOff = false;
}

function selfAttempt(phrase: AttemptPhrase, selfReason: SelfScoreReason, extra: Partial<PronunciationAttempt> = {}): PronunciationAttempt {
  return {
    mode: 'self',
    words: unmarkedWords(phrase),
    extras: [],
    score: null,
    transcript: '',
    confidence: null,
    selfReason,
    recognitionError: null,
    autoScore: null,
    levels: [],
    durationMs: 0,
    recorded: false,
    ...extra,
  };
}

/**
 * Runs one phrase's record → recognize → score loop.
 *
 * The recognizer is the only microphone owner for an attempt. Before it starts, any speech
 * playback and any minimized live Asha call are ended through the shared audio-session helpers,
 * so two surfaces never hold the microphone at once.
 */
export type PronunciationAttemptOptions = {
  /**
   * False for a phrase that is not on the Pronunciation Scorer list (a lesson's say-it turn):
   * the attempt is scored the same way but leaves the scorer's saved bests alone.
   */
  saveProgress?: boolean;
};

/** What an attempt needs from a phrase. A lesson passes its own phrase; the scorer passes one from its list. */
export type AttemptPhrase = Pick<PronunciationPhrase, 'id' | 'hi' | 'ro'>;

export function usePronunciationAttempt(phrase: AttemptPhrase, onBeforeRecord?: () => void, { saveProgress = true }: PronunciationAttemptOptions = {}) {
  const [phase, setPhase] = useState<AttemptPhase>('idle');
  const [attempt, setAttemptState] = useState<PronunciationAttempt | null>(null);
  const [liveLevels, setLiveLevels] = useState<number[]>([]);
  const [partial, setPartial] = useState('');
  const [microphoneBlock, setMicrophoneBlock] = useState<MicrophoneBlock>(null);
  const [retryAfterPermission, setRetryAfterPermission] = useState(false);
  const [recognizerReady, setRecognizerReady] = useState(() => !recognizerOff && isSpeechRecognizerAvailable());

  const mountedRef = useRef(true);
  /** Bumps whenever in-flight work must be abandoned (new attempt, reset, unmount, background). */
  const tokenRef = useRef(0);
  const sessionRef = useRef<RecognitionSession | null>(null);
  const ownsAudioRef = useRef(false);
  /** Token of a start that has not reached the recognizer yet (permission, audio session). */
  const startingTokenRef = useRef<number | null>(null);
  const interruptedStartRef = useRef<number | null>(null);
  const baseRef = useRef<AttemptBase | null>(null);
  // Mirrors `attempt` so marking a word can save progress outside a state updater.
  const attemptRef = useRef<PronunciationAttempt | null>(null);
  const setAttempt = useCallback((next: PronunciationAttempt | null) => {
    attemptRef.current = next;
    setAttemptState(next);
  }, []);
  const phraseRef = useRef(phrase);
  const onBeforeRecordRef = useRef(onBeforeRecord);

  useEffect(() => {
    phraseRef.current = phrase;
    onBeforeRecordRef.current = onBeforeRecord;
  });

  const releaseAudio = useCallback(async () => {
    if (!ownsAudioRef.current) return;
    ownsAudioRef.current = false;
    await resetVoiceAudioMode().catch(() => undefined);
  }, []);

  const cancelInFlight = useCallback(() => {
    tokenRef.current += 1;
    const session = sessionRef.current;
    sessionRef.current = null;
    session?.abort();
    void releaseAudio();
  }, [releaseAudio]);

  const reset = useCallback(() => {
    cancelInFlight();
    setRetryAfterPermission(false);
    baseRef.current = null;
    setAttempt(null);
    setLiveLevels([]);
    setPartial('');
    setPhase('idle');
  }, [cancelInFlight, setAttempt]);

  const showSelfAttempt = useCallback((next: PronunciationAttempt) => {
    baseRef.current = null;
    setAttempt(next);
    setPhase('result');
  }, [setAttempt]);

  /** Self-check with no recording. Used when recognition is unavailable or access was refused. */
  const startSelfCheck = useCallback(() => {
    setRetryAfterPermission(false);
    cancelInFlight();
    hapticTap();
    setMicrophoneBlock(null);
    const reason: SelfScoreReason = recognizerOff ? 'recognizer-skipped' : !isSpeechRecognizerAvailable() ? 'no-recognizer' : 'chosen';
    showSelfAttempt(selfAttempt(phraseRef.current, reason));
  }, [cancelInFlight, showSelfAttempt]);

  const start = useCallback(async () => {
    if (phase === 'requesting' || phase === 'recording' || phase === 'processing') return;
    setRetryAfterPermission(false);
    const current = phraseRef.current;
    cancelInFlight();
    const token = tokenRef.current;
    const stale = () => !mountedRef.current || tokenRef.current !== token;
    baseRef.current = null;
    setAttempt(null);
    setLiveLevels([]);
    setPartial('');
    setMicrophoneBlock(null);

    if (recognizerOff || !isSpeechRecognizerAvailable()) {
      setRecognizerReady(false);
      showSelfAttempt(selfAttempt(current, recognizerOff ? 'recognizer-skipped' : 'no-recognizer'));
      return;
    }

    setPhase('requesting');
    startingTokenRef.current = token;
    try {
      onBeforeRecordRef.current?.();
      await stopSpeaking();
      if (stale()) return;
      const permission = await requestRecognitionPermission();
      if (stale()) {
        // Android can background the activity for its own permission sheet.
        // Explain how to continue without restarting a cancelled recording.
        if (mountedRef.current && interruptedStartRef.current === token && tokenRef.current === token + 1) {
          if (permission === 'granted') setRetryAfterPermission(true);
          else setMicrophoneBlock(permission);
        }
        return;
      }
      if (permission !== 'granted') {
        hapticWarning();
        setMicrophoneBlock(permission);
        setPhase('idle');
        return;
      }
      // The microphone never opens in the background, even if the background event was missed
      // while the permission sheet or audio hand-off was still pending.
      if (AppState.currentState === 'background') {
        setRetryAfterPermission(true);
        setPhase('idle');
        return;
      }
      // A minimized live call still holds the microphone. End it cleanly first.
      endRealtimeVoiceSession();
      ownsAudioRef.current = true;
      await setVoiceAudioMode('recording');
      if (stale()) {
        await releaseAudio();
        return;
      }
    } catch {
      await releaseAudio();
      if (stale()) return;
      hapticWarning();
      showSelfAttempt(selfAttempt(current, 'no-transcript', { recognitionError: 'start-failed' }));
      return;
    } finally {
      if (startingTokenRef.current === token) startingTokenRef.current = null;
    }

    const session = startRecognition({
      onStart: () => {
        if (stale()) return;
        hapticStartRecording();
        setPhase('recording');
      },
      onLevel: (level) => {
        if (stale()) return;
        setLiveLevels((levels) => [...levels.slice(-(LIVE_LEVEL_COUNT - 1)), level]);
      },
      onPartial: (text) => {
        if (!stale()) setPartial(text);
      },
    });
    sessionRef.current = session;
    const outcome = await session.done;
    if (sessionRef.current === session) sessionRef.current = null;
    await releaseAudio();
    if (stale()) return;

    const scored = outcome.transcript ? scoreTranscript(current, outcome.transcript) : null;
    if (scored) {
      hardFailures = 0;
      baseRef.current = saveProgress ? recordPronunciationScore(current.id, scored.score, 'auto', null) : null;
      // Lesson turns give their own feedback after checking the full phrase.
      if (saveProgress) hapticSuccess();
      setAttempt({
        mode: 'auto',
        words: scored.words,
        extras: scored.extras,
        score: scored.score,
        transcript: scored.transcript,
        confidence: outcome.confidence,
        selfReason: null,
        recognitionError: null,
        autoScore: null,
        levels: outcome.levels,
        durationMs: outcome.durationMs,
        recorded: true,
      });
      setPhase('result');
      return;
    }

    if (isHardRecognitionError(outcome.error)) {
      hardFailures += 1;
      if (hardFailures >= HARD_FAILURE_LIMIT) {
        recognizerOff = true;
        setRecognizerReady(false);
      }
    }
    hapticWarning();
    showSelfAttempt(selfAttempt(current, 'no-transcript', {
      recognitionError: outcome.error,
      levels: outcome.levels,
      durationMs: outcome.durationMs,
      recorded: outcome.durationMs > 0,
    }));
  }, [cancelInFlight, phase, releaseAudio, saveProgress, setAttempt, showSelfAttempt]);

  const stop = useCallback(() => {
    if (phase !== 'recording') return;
    hapticTap();
    setPhase('processing');
    sessionRef.current?.stop();
  }, [phase]);

  /** The recognizer can mishear. The learner may always set its score aside and self-check. */
  const switchToSelf = useCallback(() => {
    const current = attemptRef.current;
    if (!current || current.mode !== 'auto') return;
    // Take the set-aside automatic score back out of the saved best.
    if (baseRef.current) revertPronunciationScore(phraseRef.current.id, baseRef.current);
    setAttempt({
      ...current,
      mode: 'self',
      selfReason: 'overridden',
      autoScore: current.score,
      score: null,
      words: current.words.map((word) => ({ ...word, status: null })),
    });
  }, [setAttempt]);

  const markWord = useCallback((index: number, status: WordStatus) => {
    const current = attemptRef.current;
    if (!current || current.mode !== 'self' || !current.words[index]) return;
    const words = current.words.map((word, position) => (position === index ? { ...word, status } : word));
    if (!words.every((word) => word.status)) {
      setAttempt({ ...current, words, score: null });
      return;
    }
    const score = scoreFromStatuses(words.map((word) => word.status));
    // Re-marking passes the same base back, so one attempt is counted once.
    if (saveProgress) baseRef.current = recordPronunciationScore(phraseRef.current.id, score, 'self', baseRef.current);
    setAttempt({ ...current, words, score });
  }, [saveProgress, setAttempt]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      tokenRef.current += 1;
      sessionRef.current?.abort();
      sessionRef.current = null;
      if (ownsAudioRef.current) {
        ownsAudioRef.current = false;
        void resetVoiceAudioMode().catch(() => undefined);
      }
    };
  }, []);

  // The microphone never runs in the background: leaving the app discards an attempt in progress.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'background') return;
      // A start still waiting on permission or the audio session has no recognizer session yet.
      // It is cancelled too, so it cannot go on to open the microphone in the background.
      if (!sessionRef.current && !ownsAudioRef.current && startingTokenRef.current === null) return;
      interruptedStartRef.current = startingTokenRef.current;
      startingTokenRef.current = null;
      cancelInFlight();
      setLiveLevels([]);
      setPartial('');
      setPhase('idle');
    });
    return () => subscription.remove();
  }, [cancelInFlight]);

  return {
    attempt,
    hasRecognizerModule: hasSpeechRecognizerModule(),
    liveLevels,
    markWord,
    microphoneBlock,
    partial,
    phase,
    recognizerReady,
    retryAfterPermission,
    reset,
    start,
    startSelfCheck,
    stop,
    switchToSelf,
  };
}
