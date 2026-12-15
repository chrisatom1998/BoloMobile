/**
 * Thin wrapper around expo-speech-recognition for one short Hindi utterance.
 *
 * The recognizer owns the microphone for the whole attempt: it captures audio, reports input
 * levels for the waveform, and returns a transcript. Nothing is written to a file.
 *
 * The native module is looked up optionally, so a build that does not contain it (Expo Go, an
 * older development build, web, tests) reports "unavailable" and the screen offers the
 * self-score flow instead of crashing at import.
 */
import { requireOptionalNativeModule } from 'expo';
import type {
  ExpoSpeechRecognitionErrorCode,
  ExpoSpeechRecognitionNativeEventMap,
  ExpoSpeechRecognitionOptions,
} from 'expo-speech-recognition';
import { Platform } from 'react-native';

import { HINDI_SPEECH_LOCALE } from '@/lib/hindi-pronunciation';

type Subscription = { remove(): void };

type PermissionResult = { granted: boolean; canAskAgain: boolean; restricted?: boolean };

type NativeRecognizer = {
  start(options: ExpoSpeechRecognitionOptions): void;
  stop(): void;
  abort(): void;
  requestPermissionsAsync(): Promise<PermissionResult>;
  getPermissionsAsync(): Promise<PermissionResult>;
  isRecognitionAvailable(): boolean;
  addListener<K extends keyof ExpoSpeechRecognitionNativeEventMap>(
    event: K,
    listener: (payload: ExpoSpeechRecognitionNativeEventMap[K]) => void,
  ): Subscription;
};

export type RecognitionErrorCode = ExpoSpeechRecognitionErrorCode | 'start-failed' | 'timeout';

export type RecognitionPermission = 'granted' | 'denied' | 'blocked';

export type RecognitionOutcome = {
  /** Empty when nothing was recognized. The caller must not score an empty transcript. */
  transcript: string;
  /** Recognizer confidence 0..1 for the final result, when the service reported one. */
  confidence: number | null;
  error: RecognitionErrorCode | null;
  /** Input level peaks (0..1) sampled through the attempt, for the static waveform. */
  levels: number[];
  durationMs: number;
};

export type RecognitionSession = {
  /** Stops listening and lets the recognizer finish the transcript. */
  stop(): void;
  /** Cancels without a result. */
  abort(): void;
  done: Promise<RecognitionOutcome>;
};

export type RecognitionCallbacks = {
  onLevel?: (level: number) => void;
  onPartial?: (transcript: string) => void;
  onStart?: () => void;
};

/** Longest single attempt; the phrases are a few seconds long. */
export const MAX_RECOGNITION_MS = 15_000;
/** After Stop, how long to wait for the recognizer's final result before giving up. */
const FINALIZE_TIMEOUT_MS = 6_000;
/** If the recognizer never reports that it started. */
const START_TIMEOUT_MS = 8_000;
/** After an error event, how long to wait for the recognizer's own `end`. */
const ERROR_SETTLE_MS = 1_500;
const LEVEL_INTERVAL_MS = 80;

let cachedModule: NativeRecognizer | null | undefined;

function nativeRecognizer(): NativeRecognizer | null {
  if (cachedModule === undefined) {
    try {
      cachedModule = requireOptionalNativeModule<NativeRecognizer>('ExpoSpeechRecognition');
    } catch {
      cachedModule = null;
    }
  }
  return cachedModule;
}

/** True when this build contains the recognizer and the device reports a usable service. */
export function isSpeechRecognizerAvailable(): boolean {
  const recognizer = nativeRecognizer();
  if (!recognizer) return false;
  try {
    return recognizer.isRecognitionAvailable();
  } catch {
    return false;
  }
}

/** True when the native module is in this build at all (false in Expo Go and on web). */
export function hasSpeechRecognizerModule(): boolean {
  return nativeRecognizer() !== null;
}

function classifyPermission(result: PermissionResult): RecognitionPermission {
  if (result.granted) return 'granted';
  return result.canAskAgain && !result.restricted ? 'denied' : 'blocked';
}

/** Asks for microphone and speech recognition access together. */
export async function requestRecognitionPermission(): Promise<RecognitionPermission> {
  const recognizer = nativeRecognizer();
  if (!recognizer) return 'blocked';
  if (Platform.OS === 'android') {
    // A redundant Android permission activity backgrounds Bolo and cancels the attempt.
    const existing = classifyPermission(await recognizer.getPermissionsAsync());
    if (existing !== 'denied') return existing;
  }
  return classifyPermission(await recognizer.requestPermissionsAsync());
}

/** The recognizer reports roughly -2 (silence) to 10 (loud). Map that to 0..1. */
export function normalizeRecognizerLevel(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, (value + 2) / 12));
}

/**
 * Starts listening for one Hindi phrase. Always resolves: a failure is reported through
 * `error` with an empty transcript, never as a rejection or a made-up result.
 */
export function startRecognition(callbacks: RecognitionCallbacks = {}): RecognitionSession {
  const recognizer = nativeRecognizer();
  if (!recognizer) {
    const outcome: RecognitionOutcome = { transcript: '', confidence: null, error: 'start-failed', levels: [], durationMs: 0 };
    return { stop() {}, abort() {}, done: Promise.resolve(outcome) };
  }

  const subscriptions: Subscription[] = [];
  const levels: number[] = [];
  let finalText = '';
  let interimText = '';
  let confidence: number | null = null;
  let error: RecognitionErrorCode | null = null;
  let startedAt = 0;
  let settled = false;
  let stopRequested = false;
  let maxTimer: ReturnType<typeof setTimeout> | null = null;
  let guardTimer: ReturnType<typeof setTimeout> | null = null;
  let resolveDone: (outcome: RecognitionOutcome) => void = () => {};
  const done = new Promise<RecognitionOutcome>((resolve) => { resolveDone = resolve; });

  const settle = () => {
    if (settled) return;
    settled = true;
    if (maxTimer) clearTimeout(maxTimer);
    if (guardTimer) clearTimeout(guardTimer);
    subscriptions.forEach((subscription) => subscription.remove());
    const transcript = (finalText || interimText).trim();
    resolveDone({
      transcript,
      confidence: transcript ? confidence : null,
      // An interruption after words were heard still has a usable transcript.
      error: transcript ? null : error,
      levels,
      durationMs: startedAt ? Date.now() - startedAt : 0,
    });
  };

  const armGuard = (ms: number, code: RecognitionErrorCode) => {
    if (guardTimer) clearTimeout(guardTimer);
    guardTimer = setTimeout(() => {
      error ??= code;
      try { recognizer.abort(); } catch { /* The recognizer may already be gone. */ }
      settle();
    }, ms);
  };

  const stop = () => {
    if (settled || stopRequested) return;
    stopRequested = true;
    if (maxTimer) clearTimeout(maxTimer);
    armGuard(FINALIZE_TIMEOUT_MS, 'timeout');
    try { recognizer.stop(); } catch { settle(); }
  };

  const abort = () => {
    if (settled) return;
    error ??= 'aborted';
    finalText = '';
    interimText = '';
    try { recognizer.abort(); } catch { /* The recognizer may already be gone. */ }
    settle();
  };

  subscriptions.push(
    recognizer.addListener('start', () => {
      startedAt = Date.now();
      if (guardTimer) clearTimeout(guardTimer);
      guardTimer = null;
      maxTimer = setTimeout(stop, MAX_RECOGNITION_MS);
      callbacks.onStart?.();
    }),
    recognizer.addListener('result', (event) => {
      const best = event.results[0];
      if (!best) return;
      if (event.isFinal) {
        finalText = best.transcript;
        interimText = '';
        confidence = best.confidence > 0 ? Math.min(1, best.confidence) : null;
      } else {
        interimText = best.transcript;
      }
      callbacks.onPartial?.((finalText || interimText).trim());
    }),
    recognizer.addListener('volumechange', (event) => {
      const level = normalizeRecognizerLevel(event.value);
      levels.push(level);
      callbacks.onLevel?.(level);
    }),
    recognizer.addListener('error', (event) => {
      error = event.error;
      // `end` normally follows an error. If it does not, do not leave the attempt hanging.
      armGuard(ERROR_SETTLE_MS, event.error);
    }),
    recognizer.addListener('end', settle),
  );

  armGuard(START_TIMEOUT_MS, 'start-failed');
  try {
    recognizer.start({
      lang: HINDI_SPEECH_LOCALE,
      interimResults: true,
      continuous: false,
      maxAlternatives: 1,
      addsPunctuation: false,
      // Keeps audio on the phone when iOS has an on-device Hindi model. When it does not, iOS
      // falls back to Apple's speech service; the screen and permission copy say so.
      requiresOnDeviceRecognition: true,
      // No contextualStrings on purpose: biasing the recognizer toward the target phrase would
      // make it "hear" words the learner did not say and inflate the score.
      iosTaskHint: 'dictation',
      iosCategory: {
        category: 'playAndRecord',
        categoryOptions: ['defaultToSpeaker', 'allowBluetooth'],
        mode: 'measurement',
      },
      volumeChangeEventOptions: { enabled: true, intervalMillis: LEVEL_INTERVAL_MS },
    });
  } catch {
    error = 'start-failed';
    settle();
  }

  return { stop, abort, done };
}

export const RECOGNITION_ERROR_COPY: Record<RecognitionErrorCode, string> = {
  aborted: 'Recognition was interrupted.',
  'audio-capture': 'The recognizer could not get audio from the microphone.',
  interrupted: 'Another app or a call took over the microphone.',
  'bad-grammar': 'The recognizer could not be set up for this phrase.',
  'language-not-supported': 'Speech recognition on this device does not support Hindi (hi-IN).',
  network: 'The speech recognition service could not be reached. It may need an internet connection for Hindi.',
  'no-speech': 'The recognizer did not detect any speech.',
  'not-allowed': 'Speech recognition or microphone access is not allowed.',
  'service-not-allowed': 'Speech recognition is turned off on this device.',
  busy: 'The recognizer was busy. Try again in a moment.',
  client: 'The recognizer stopped unexpectedly.',
  'speech-timeout': 'The recognizer did not detect any speech.',
  unknown: 'The recognizer returned nothing for this attempt.',
  'start-failed': 'Speech recognition could not be started.',
  timeout: 'The recognizer took too long to return a result.',
};

/** Errors that mean recognition will keep failing until something on the device changes. */
export function isHardRecognitionError(code: RecognitionErrorCode | null): boolean {
  return code === 'not-allowed' || code === 'service-not-allowed' || code === 'language-not-supported' || code === 'start-failed';
}

/** Test seam: forget the cached native module lookup. */
export function resetSpeechRecognizerForTests() {
  cachedModule = undefined;
}
