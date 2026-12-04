type MockAudioStatus = {
  didJustFinish?: boolean;
  error?: string;
};

jest.mock('expo-audio', () => ({
  createAudioPlayer: jest.fn(),
  setAudioModeAsync: jest.fn(async () => undefined),
}));

jest.mock('@/lib/ai-audio-normalizer', () => ({
  normalizeAiVoiceAudioFile: jest.fn(async () => null),
}));

jest.mock('expo-file-system', () => ({
  File: jest.fn(),
  Paths: { cache: 'file:///cache/' },
}));

import { offlineHindiAudio } from '../src/data/offline-hindi-audio';
import { hasOfflineSpeech } from '../src/lib/offline-voice-player';
import { preloadSpeech, speakText, splitSpeechByLanguage, stopSpeaking } from '../src/lib/speech';
import { resetVoiceAudioMode } from '../src/lib/voice';
import * as boloApi from '../src/services/bolo-api';

const expoAudio = jest.requireMock('expo-audio') as {
  createAudioPlayer: jest.Mock;
  setAudioModeAsync: jest.Mock;
};

function installOfflinePlayer() {
  let listener: ((status: MockAudioStatus) => void) | undefined;
  const player = {
    addListener: jest.fn((_event: string, update: (status: MockAudioStatus) => void) => {
      listener = update;
      return { remove: jest.fn() };
    }),
    pause: jest.fn(),
    play: jest.fn(() => listener?.({ didJustFinish: true })),
    release: jest.fn(),
    setPlaybackRate: jest.fn(),
  };
  expoAudio.createAudioPlayer.mockReturnValue(player);
  return player;
}

describe('speech offline personalized multi-word Latin name routing', () => {
  beforeEach(async () => {
    await stopSpeaking();
    await resetVoiceAudioMode();
    jest.clearAllMocks();
    jest.restoreAllMocks();
    expoAudio.setAudioModeAsync.mockResolvedValue(undefined);
  });

  afterEach(async () => {
    await stopSpeaking();
    await resetVoiceAudioMode();
    jest.restoreAllMocks();
  });

  it('plays the bundled offline clip for a saved Devanagari phrase with a multi-word Latin name without calling online TTS', async () => {
    const player = installOfflinePlayer();
    const requestSpy = jest.spyOn(boloApi, 'requestAiVoiceAudio');
    const phrase = 'मेरा नाम Alex Smith है।';

    expect(hasOfflineSpeech(phrase)).toBe(true);
    expect(splitSpeechByLanguage(phrase)).toEqual([{ text: 'मेरा नाम ... है।', language: 'hi' }]);

    await expect(preloadSpeech(phrase)).resolves.toBeUndefined();
    await expect(speakText(phrase)).resolves.toBe(true);

    expect(requestSpy).not.toHaveBeenCalled();
    expect(expoAudio.createAudioPlayer).toHaveBeenCalledWith(offlineHindiAudio['मेरा नाम ... है।'], {
      updateInterval: 100,
      keepAudioSessionActive: false,
    });
    expect(player.play).toHaveBeenCalledTimes(1);
  });

  it('plays the bundled offline clip for a Romanized personalized phrase with a multi-word Latin name', async () => {
    const player = installOfflinePlayer();
    const requestSpy = jest.spyOn(boloApi, 'requestAiVoiceAudio');
    const phrase = 'Mera naam Alex Smith hai.';

    expect(hasOfflineSpeech(phrase)).toBe(true);
    expect(splitSpeechByLanguage(phrase)).toEqual([{ text: 'मेरा नाम ... है।', language: 'hi' }]);

    await expect(speakText(phrase)).resolves.toBe(true);

    expect(requestSpy).not.toHaveBeenCalled();
    expect(expoAudio.createAudioPlayer).toHaveBeenCalledWith(offlineHindiAudio['मेरा नाम ... है।'], {
      updateInterval: 100,
      keepAudioSessionActive: false,
    });
    expect(player.play).toHaveBeenCalledTimes(1);
  });

  it('still splits mixed English/Hindi coaching sentences that are not a bundled lesson clip', () => {
    expect(splitSpeechByLanguage('Say मेरा नाम Alex Smith है। when introducing yourself.')).toEqual([
      { text: 'Say', language: undefined },
      { text: 'मेरा नाम', language: 'hi' },
      { text: 'Alex Smith', language: undefined },
      { text: 'है।', language: 'hi' },
      { text: 'when introducing yourself.', language: undefined },
    ]);
  });
});
