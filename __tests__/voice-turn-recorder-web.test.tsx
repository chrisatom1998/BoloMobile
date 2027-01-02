import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { AppState, Platform, type AppStateStatus } from 'react-native';

import { VoiceTurnButton } from '@/components/voice-turn-button';
import { deleteRecordingUri } from '@/lib/recording-file';
import { endRealtimeVoiceSession, setVoiceAudioMode } from '@/lib/voice';
import { createWebVoiceTurnRecorder } from '@/lib/voice-turn-recorder.web';

jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: { web: { mimeType: 'audio/webm', bitsPerSecond: 128_000 } } },
  requestRecordingPermissionsAsync: jest.fn(),
}));
jest.mock('expo-router', () => ({
  useFocusEffect(callback: () => () => void) {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(() => {
      let cleanup: (() => void) | undefined = callback();
      mockBlur = () => { cleanup?.(); cleanup = undefined; };
      return () => { cleanup?.(); };
    }, [callback]);
  },
}));
jest.mock('lucide-react-native', () => ({ Mic: () => null, Square: () => null }));
jest.mock('@/lib/voice-turn-recorder', () => jest.requireActual('../src/lib/voice-turn-recorder.web'));
jest.mock('@/lib/voice', () => ({
  endRealtimeVoiceSession: jest.fn(),
  resetVoiceAudioMode: jest.fn(async () => undefined),
  setVoiceAudioMode: jest.fn(async () => undefined),
}));
jest.mock('@/lib/recording-file', () => ({
  readRecordingUri: jest.fn(async () => ({ audioBase64: 'YXVkaW8=', mimeType: 'audio/webm' })),
  deleteRecordingUri: jest.fn(),
}));
jest.mock('@/lib/speech', () => ({ stopSpeaking: jest.fn(async () => undefined) }));

const instances: BrowserRecorder[] = [];
const getUserMedia = jest.fn<Promise<MediaStream>, [MediaStreamConstraints]>();
let mockBlur: (() => void) | undefined;
let changeAppState: ((status: AppStateStatus) => void) | undefined;

class BrowserRecorder extends EventTarget {
  static isTypeSupported = jest.fn(() => true);

  state = 'inactive';
  start = jest.fn(() => { this.state = 'recording'; });
  stop = jest.fn(() => {
    this.state = 'inactive';
    this.emitFinalAudio();
  });

  constructor() {
    super();
    instances.push(this);
  }

  emitFinalAudio() {
    const data = new Blob(['audio'], { type: 'audio/webm' });
    this.dispatchEvent(Object.assign(new Event('dataavailable'), { data }));
    this.dispatchEvent(new Event('stop'));
  }
}

function mediaStream() {
  const first = jest.fn();
  const second = jest.fn();
  const stream = { getTracks: () => [{ stop: first }, { stop: second }] } as unknown as MediaStream;
  return { stream, first, second };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe('browser voice turn recording', () => {
  let restoreProperties: (() => void)[];
  let browserEvents: EventTarget;

  function install(target: object, key: PropertyKey, value: unknown) {
    const original = Object.getOwnPropertyDescriptor(target, key);
    Object.defineProperty(target, key, { configurable: true, value });
    restoreProperties.push(() => {
      if (original) Object.defineProperty(target, key, original);
      else Reflect.deleteProperty(target, key);
    });
  }

  beforeEach(() => {
    restoreProperties = [];
    instances.splice(0);
    changeAppState = undefined;
    mockBlur = undefined;
    browserEvents = new EventTarget();
    getUserMedia.mockReset();
    install(Platform, 'OS', 'web');
    install(globalThis, 'navigator', { mediaDevices: { getUserMedia } });
    install(globalThis, 'MediaRecorder', BrowserRecorder);
    install(window, 'addEventListener', browserEvents.addEventListener.bind(browserEvents));
    install(window, 'removeEventListener', browserEvents.removeEventListener.bind(browserEvents));
    install(URL, 'createObjectURL', jest.fn(() => 'blob:voice-turn'));
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, handler) => {
      changeAppState = handler;
      return { remove: jest.fn() };
    });
  });

  afterEach(() => restoreProperties.reverse().forEach((restore) => restore()));

  it.each(['unmount', 'blur', 'background', 'pagehide'])('releases late microphone tracks after %s during startup', async (exit) => {
    const pending = deferred<MediaStream>();
    const media = mediaStream();
    getUserMedia.mockReturnValueOnce(pending.promise);
    const onRecordingReady = jest.fn();
    const view = await render(<VoiceTurnButton onRecordingReady={onRecordingReady} />);
    await fireEvent.press(view.getByLabelText('Speak'));
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));

    if (exit === 'unmount') await view.unmount();
    else await act(async () => {
      if (exit === 'blur') mockBlur?.();
      if (exit === 'background') changeAppState?.('background');
      if (exit === 'pagehide') browserEvents.dispatchEvent(new Event('pagehide'));
    });
    await act(async () => { pending.resolve(media.stream); });

    expect(media.first).toHaveBeenCalledTimes(1);
    expect(media.second).toHaveBeenCalledTimes(1);
    expect(instances).toHaveLength(0);
    expect(onRecordingReady).not.toHaveBeenCalled();
    expect(requestRecordingPermissionsAsync).not.toHaveBeenCalled();
  });

  it('releases a prepared microphone immediately when leaving before recording starts', async () => {
    const media = mediaStream();
    const audioMode = deferred<void>();
    getUserMedia.mockResolvedValueOnce(media.stream);
    jest.mocked(setVoiceAudioMode).mockReturnValueOnce(audioMode.promise);
    const view = await render(<VoiceTurnButton onRecordingReady={jest.fn()} />);
    await fireEvent.press(view.getByLabelText('Speak'));
    await waitFor(() => expect(setVoiceAudioMode).toHaveBeenCalledWith('recording'));

    await act(async () => { mockBlur?.(); });
    expect(media.first).toHaveBeenCalledTimes(1);
    expect(media.second).toHaveBeenCalledTimes(1);
    await act(async () => { audioMode.resolve(); });
    expect(instances[0]?.start).not.toHaveBeenCalled();
    expect(instances[0]?.stop).not.toHaveBeenCalled();
  });

  it('leaves the existing call alone when the browser denies microphone access', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('Access denied', 'NotAllowedError'));
    const onRecordingReady = jest.fn();
    const view = await render(<VoiceTurnButton onRecordingReady={onRecordingReady} />);
    await fireEvent.press(view.getByLabelText('Speak'));
    await waitFor(() => expect(view.getByText('Microphone access is required. Allow it in your browser settings and try again.')).toBeTruthy());
    expect(endRealtimeVoiceSession).not.toHaveBeenCalled();
    expect(onRecordingReady).not.toHaveBeenCalled();
  });

  it('discards an in-progress recording when the browser goes into the background', async () => {
    const media = mediaStream();
    getUserMedia.mockResolvedValueOnce(media.stream);
    const onRecordingReady = jest.fn();
    const view = await render(<VoiceTurnButton onRecordingReady={onRecordingReady} />);
    await fireEvent.press(view.getByLabelText('Speak'));
    await waitFor(() => expect(view.getByLabelText('Stop recording')).toBeTruthy());
    await act(async () => { changeAppState?.('background'); });

    expect(media.first).toHaveBeenCalledTimes(1);
    expect(media.second).toHaveBeenCalledTimes(1);
    expect(instances[0]?.stop).toHaveBeenCalledTimes(1);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(onRecordingReady).not.toHaveBeenCalled();
  });

  it('releases the microphone and supplies the recorded audio on a normal stop', async () => {
    const media = mediaStream();
    getUserMedia.mockResolvedValueOnce(media.stream);
    const onRecordingReady = jest.fn(async () => undefined);
    const view = await render(<VoiceTurnButton onRecordingReady={onRecordingReady} />);
    await fireEvent.press(view.getByLabelText('Speak'));
    await waitFor(() => expect(view.getByLabelText('Stop recording')).toBeTruthy());
    await fireEvent.press(view.getByLabelText('Stop recording'));

    expect(media.first).toHaveBeenCalledTimes(1);
    expect(media.second).toHaveBeenCalledTimes(1);
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.objectContaining({ type: 'audio/webm', size: 5 }));
    expect(onRecordingReady).toHaveBeenCalledWith({ audioBase64: 'YXVkaW8=', mimeType: 'audio/webm' });
    expect(deleteRecordingUri).toHaveBeenCalledWith('blob:voice-turn');
  });

  it('releases acquired tracks when the browser cannot construct a recorder', async () => {
    const media = mediaStream();
    getUserMedia.mockResolvedValueOnce(media.stream);
    class UnsupportedRecorder extends BrowserRecorder {
      constructor() {
        super();
        throw new Error('Could not initialize recorder');
      }
    }
    install(globalThis, 'MediaRecorder', UnsupportedRecorder);
    const recorder = createWebVoiceTurnRecorder();
    await expect(recorder.prepareToRecordAsync()).rejects.toThrow('Could not initialize recorder');
    expect(media.first).toHaveBeenCalledTimes(1);
    expect(media.second).toHaveBeenCalledTimes(1);
  });
});
