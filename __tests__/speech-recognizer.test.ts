type Listener = (payload: unknown) => void;

const mockListeners = new Map<string, Set<Listener>>();
const mockNative = {
  abort: jest.fn(),
  addListener: jest.fn((event: string, listener: Listener) => {
    const set = mockListeners.get(event) ?? new Set<Listener>();
    set.add(listener);
    mockListeners.set(event, set);
    return { remove: () => set.delete(listener) };
  }),
  isRecognitionAvailable: jest.fn(() => true),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  getPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  start: jest.fn(),
  stop: jest.fn(),
};
let mockModule: typeof mockNative | null = mockNative;

jest.mock('expo', () => ({
  requireOptionalNativeModule: jest.fn(() => mockModule),
}));

import { Platform } from 'react-native';

import {
  MAX_RECOGNITION_MS,
  RECOGNITION_ERROR_COPY,
  hasSpeechRecognizerModule,
  isHardRecognitionError,
  isSpeechRecognizerAvailable,
  normalizeRecognizerLevel,
  requestRecognitionPermission,
  resetSpeechRecognizerForTests,
  startRecognition,
} from '@/lib/speech-recognizer';

function emit(event: string, payload: unknown = null) {
  [...(mockListeners.get(event) ?? [])].forEach((listener) => listener(payload));
}

function listenerCount() {
  return [...mockListeners.values()].reduce((total, set) => total + set.size, 0);
}

describe('speech recognizer wrapper', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockListeners.clear();
    mockModule = mockNative;
    mockNative.isRecognitionAvailable.mockReturnValue(true);
    mockNative.start.mockImplementation(() => undefined);
    mockNative.stop.mockImplementation(() => undefined);
    resetSpeechRecognizerForTests();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('reports availability from the native module', () => {
    expect(hasSpeechRecognizerModule()).toBe(true);
    expect(isSpeechRecognizerAvailable()).toBe(true);
    mockNative.isRecognitionAvailable.mockReturnValue(false);
    expect(isSpeechRecognizerAvailable()).toBe(false);
    mockNative.isRecognitionAvailable.mockImplementation(() => { throw new Error('gone'); });
    expect(isSpeechRecognizerAvailable()).toBe(false);
  });

  it('degrades to unavailable when the build has no recognizer module', async () => {
    mockModule = null;
    resetSpeechRecognizerForTests();
    expect(hasSpeechRecognizerModule()).toBe(false);
    expect(isSpeechRecognizerAvailable()).toBe(false);
    await expect(requestRecognitionPermission()).resolves.toBe('blocked');
    const session = startRecognition();
    session.stop();
    session.abort();
    await expect(session.done).resolves.toEqual({ transcript: '', confidence: null, error: 'start-failed', levels: [], durationMs: 0 });
  });

  it('classifies permission answers', async () => {
    await expect(requestRecognitionPermission()).resolves.toBe('granted');
    mockNative.requestPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: true });
    await expect(requestRecognitionPermission()).resolves.toBe('denied');
    mockNative.requestPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: false });
    await expect(requestRecognitionPermission()).resolves.toBe('blocked');
    mockNative.requestPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: true, restricted: true } as never);
    await expect(requestRecognitionPermission()).resolves.toBe('blocked');
  });

  it('only opens the Android permission activity if a prompt is necessary', async () => {
    const original = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    try {
      await expect(requestRecognitionPermission()).resolves.toBe('granted');
      mockNative.getPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: false });
      await expect(requestRecognitionPermission()).resolves.toBe('blocked');
      expect(mockNative.requestPermissionsAsync).not.toHaveBeenCalled();
      mockNative.getPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: true });
      await expect(requestRecognitionPermission()).resolves.toBe('granted');
      expect(mockNative.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: original });
    }
  });

  it('maps recognizer volume to 0..1', () => {
    expect(normalizeRecognizerLevel(-2)).toBe(0);
    expect(normalizeRecognizerLevel(10)).toBe(1);
    expect(normalizeRecognizerLevel(4)).toBeCloseTo(0.5);
    expect(normalizeRecognizerLevel(-9)).toBe(0);
    expect(normalizeRecognizerLevel(99)).toBe(1);
    expect(normalizeRecognizerLevel(Number.NaN)).toBe(0);
  });

  it('asks for Hindi, prefers on-device recognition and does not bias toward the target', () => {
    startRecognition();
    const options = mockNative.start.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(options).toMatchObject({ lang: 'hi-IN', continuous: false, interimResults: true, requiresOnDeviceRecognition: true });
    expect(options.volumeChangeEventOptions).toMatchObject({ enabled: true });
    expect(options).not.toHaveProperty('contextualStrings');
    expect(options).not.toHaveProperty('recordingOptions');
  });

  it('returns the final transcript, confidence and levels, then removes its listeners', async () => {
    const onLevel = jest.fn();
    const onPartial = jest.fn();
    const onStart = jest.fn();
    const session = startRecognition({ onLevel, onPartial, onStart });
    emit('start');
    expect(onStart).toHaveBeenCalledTimes(1);
    emit('volumechange', { value: 4 });
    emit('result', { isFinal: false, results: [{ transcript: 'पानी', confidence: 0, segments: [] }] });
    emit('result', { isFinal: false, results: [] });
    jest.advanceTimersByTime(1_200);
    session.stop();
    session.stop();
    expect(mockNative.stop).toHaveBeenCalledTimes(1);
    emit('result', { isFinal: true, results: [{ transcript: ' पानी मिलेगा ', confidence: 0.93, segments: [] }] });
    emit('end');
    const outcome = await session.done;
    expect(outcome).toMatchObject({ transcript: 'पानी मिलेगा', confidence: 0.93, error: null, levels: [0.5] });
    expect(outcome.durationMs).toBeGreaterThanOrEqual(1_200);
    expect(onLevel).toHaveBeenCalledWith(0.5);
    expect(onPartial).toHaveBeenLastCalledWith('पानी मिलेगा');
    expect(listenerCount()).toBe(0);
  });

  it('keeps an interim transcript when the recognizer ends without a final result', async () => {
    const session = startRecognition();
    emit('start');
    emit('result', { isFinal: false, results: [{ transcript: 'नमस्ते', confidence: 0, segments: [] }] });
    emit('error', { error: 'interrupted', message: 'call' });
    emit('end');
    await expect(session.done).resolves.toMatchObject({ transcript: 'नमस्ते', confidence: null, error: null });
  });

  it('reports an error with an empty transcript and never invents one', async () => {
    const session = startRecognition();
    emit('start');
    emit('error', { error: 'no-speech', message: 'silence' });
    emit('end');
    await expect(session.done).resolves.toMatchObject({ transcript: '', confidence: null, error: 'no-speech' });
  });

  it('settles after an error even if the recognizer never sends end', async () => {
    const session = startRecognition();
    emit('error', { error: 'language-not-supported', message: 'hi-IN' });
    jest.advanceTimersByTime(1_500);
    await expect(session.done).resolves.toMatchObject({ transcript: '', error: 'language-not-supported' });
    expect(mockNative.abort).toHaveBeenCalled();
  });

  it('fails the attempt when start throws or never begins', async () => {
    mockNative.start.mockImplementationOnce(() => { throw new Error('busy'); });
    await expect(startRecognition().done).resolves.toMatchObject({ transcript: '', error: 'start-failed' });

    const silent = startRecognition();
    jest.advanceTimersByTime(8_000);
    await expect(silent.done).resolves.toMatchObject({ transcript: '', error: 'start-failed' });
  });

  it('stops by itself at the maximum length and times out a recognizer that never finishes', async () => {
    const session = startRecognition();
    emit('start');
    jest.advanceTimersByTime(MAX_RECOGNITION_MS);
    expect(mockNative.stop).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(6_000);
    await expect(session.done).resolves.toMatchObject({ transcript: '', error: 'timeout' });
  });

  it('settles straight away when stop throws', async () => {
    const session = startRecognition();
    emit('start');
    mockNative.stop.mockImplementationOnce(() => { throw new Error('gone'); });
    session.stop();
    await expect(session.done).resolves.toMatchObject({ transcript: '', error: null });
  });

  it('aborts without a transcript', async () => {
    const session = startRecognition();
    emit('start');
    emit('result', { isFinal: false, results: [{ transcript: 'नम', confidence: 0, segments: [] }] });
    session.abort();
    session.abort();
    await expect(session.done).resolves.toMatchObject({ transcript: '', error: 'aborted' });
    expect(mockNative.abort).toHaveBeenCalledTimes(1);
  });

  it('names the errors that will keep failing and has copy for every code', () => {
    expect(isHardRecognitionError('not-allowed')).toBe(true);
    expect(isHardRecognitionError('service-not-allowed')).toBe(true);
    expect(isHardRecognitionError('language-not-supported')).toBe(true);
    expect(isHardRecognitionError('start-failed')).toBe(true);
    expect(isHardRecognitionError('no-speech')).toBe(false);
    expect(isHardRecognitionError(null)).toBe(false);
    for (const copy of Object.values(RECOGNITION_ERROR_COPY)) expect(copy.length).toBeGreaterThan(10);
  });
});
