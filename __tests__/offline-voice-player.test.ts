type MockAudioStatus = {
  didJustFinish?: boolean;
  error?: string;
};

const mockPlayer: {
  addListener: jest.Mock;
  media?: { play: jest.Mock };
  pause: jest.Mock;
  play: jest.Mock;
  release: jest.Mock;
  setPlaybackRate: jest.Mock;
} = {
  addListener: jest.fn(),
  pause: jest.fn(),
  play: jest.fn(),
  release: jest.fn(),
  setPlaybackRate: jest.fn(),
};

jest.mock('expo-audio', () => ({
  createAudioPlayer: jest.fn(() => mockPlayer),
  setAudioModeAsync: jest.fn(async () => undefined),
}));

jest.mock('@/data/offline-hindi-audio', () => ({
  offlineHindiAudio: {
    'saved phrase': 42,
    'मेरा नाम ... है।': 77,
    'मेरा नाम क्रिस है।': 78,
  },
}));

import { canonicalLessonAudioText, hasOfflineSpeech, playOfflineSpeech } from '../src/lib/offline-voice-player';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';

const setAudioModeMock = setAudioModeAsync as jest.MockedFunction<typeof setAudioModeAsync>;

describe('offline voice playback speed', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    delete mockPlayer.media;
    let listener: ((status: MockAudioStatus) => void) | undefined;
    mockPlayer.addListener.mockImplementation((_event: string, update: (status: MockAudioStatus) => void) => {
      listener = update;
      return { remove: jest.fn() };
    });
    mockPlayer.play.mockImplementation(() => listener?.({ didJustFinish: true }));
  });

  it('applies one tenth playback speed to bundled phrase audio', async () => {
    await expect(playOfflineSpeech('saved phrase', new AbortController().signal, 0.1)).resolves.toBe(true);

    expect(mockPlayer.setPlaybackRate).toHaveBeenCalledWith(0.1);
    expect(jest.mocked(createAudioPlayer)).toHaveBeenCalledWith(42, {
      updateInterval: 100,
      keepAudioSessionActive: false,
    });
  });

  it('preserves the active WebRTC session for bundled phrase playback', async () => {
    await expect(playOfflineSpeech(
      'saved phrase',
      new AbortController().signal,
      1,
      'realtimePlayback',
    )).resolves.toBe(true);

    expect(setAudioModeMock).not.toHaveBeenCalled();
    expect(mockPlayer.play).toHaveBeenCalledTimes(1);
    expect(jest.mocked(createAudioPlayer)).toHaveBeenCalledWith(42, {
      updateInterval: 100,
      keepAudioSessionActive: true,
    });
  });

  it('caps the slow-playback watchdog at ninety seconds', async () => {
    mockPlayer.play.mockImplementation(() => undefined);
    const timeoutSpy = jest.spyOn(globalThis, 'setTimeout');
    const controller = new AbortController();
    const playback = playOfflineSpeech('saved phrase', controller.signal, 0.1);
    for (let index = 0; index < 8 && mockPlayer.play.mock.calls.length === 0; index += 1) await Promise.resolve();

    expect(timeoutSpy).toHaveBeenCalledWith(expect.any(Function), 90_000);
    controller.abort();
    await expect(playback).resolves.toBe(true);
    timeoutSpy.mockRestore();
  });

  it('ignores Object.prototype keys arriving as speech text', async () => {
    for (const key of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__']) {
      expect(hasOfflineSpeech(key)).toBe(false);
      expect(await playOfflineSpeech(key, new AbortController().signal)).toBe(false);
    }
  });

  it('resolves personalized name phrases to the bundled template clip while preserving exact clips', async () => {
    for (const phrase of [
      'मेरा नाम Priya है।',
      'मेरा नाम प्रिया है।',
      'मेरा नाम Priya Sharma है।',
      'Mera naam Priya hai.',
    ]) {
      expect(canonicalLessonAudioText(phrase)).toBe('मेरा नाम ... है।');
      expect(hasOfflineSpeech(phrase)).toBe(true);
    }

    await expect(playOfflineSpeech('मेरा नाम Priya है।', new AbortController().signal)).resolves.toBe(true);
    expect(jest.mocked(createAudioPlayer)).toHaveBeenLastCalledWith(77, {
      updateInterval: 100,
      keepAudioSessionActive: false,
    });

    expect(canonicalLessonAudioText('मेरा नाम क्रिस है।')).toBe('मेरा नाम क्रिस है।');
    await expect(playOfflineSpeech('मेरा नाम क्रिस है।', new AbortController().signal)).resolves.toBe(true);
    expect(jest.mocked(createAudioPlayer)).toHaveBeenLastCalledWith(78, {
      updateInterval: 100,
      keepAudioSessionActive: false,
    });

    expect(canonicalLessonAudioText('मेरा नाम प्रिया है और यह मेरा घर है।')).toBeNull();
    expect(hasOfflineSpeech('मेरा नाम प्रिया है और यह मेरा घर है।')).toBe(false);
  });

  it('catches web HTMLAudioElement autoplay rejections cleanly without unhandled rejections', async () => {
    const autoplayError = Object.assign(
      new Error("play() failed because the user didn't interact with the document first."),
      { name: 'NotAllowedError' },
    );
    const media = {
      play: jest.fn(() => Promise.reject(autoplayError)),
    };
    mockPlayer.media = media;
    // Mirror expo-audio AudioPlayerWeb.play(): invokes this.media.play() and discards the returned Promise.
    mockPlayer.play.mockImplementation(() => {
      media.play();
    });

    await expect(playOfflineSpeech('saved phrase', new AbortController().signal)).rejects.toThrow(/interact with the document first/u);
    expect(mockPlayer.release).toHaveBeenCalledTimes(1);
  });

  it('catches rejected promises returned directly from player.play()', async () => {
    mockPlayer.play.mockImplementation(() => Promise.reject(new Error('Autoplay blocked')));

    await expect(playOfflineSpeech('saved phrase', new AbortController().signal)).rejects.toThrow('Autoplay blocked');
    expect(mockPlayer.release).toHaveBeenCalledTimes(1);
  });
});
