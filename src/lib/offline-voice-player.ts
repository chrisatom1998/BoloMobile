import { createAudioPlayer, type AudioStatus } from 'expo-audio';

import { offlineHindiAudio } from '@/data/offline-hindi-audio';
import { romanizeDevanagari } from '@/lib/devanagari-romanization';
import { setVoiceAudioMode, type VoiceAudioMode } from '@/lib/voice';

const PLAYBACK_TIMEOUT_MS = 60_000;
const MAX_PLAYBACK_TIMEOUT_MS = 90_000;
const MIN_PLAYBACK_RATE = 0.1;
const PERSONALIZED_NAME_KEY_DEVANAGARI = 'मेरा नाम है';
const PERSONALIZED_NAME_KEY_ROMANIZED = 'mera nam hai';
const MAX_PERSONALIZED_NAME_LENGTH = 40;
const PERSONALIZED_NAME_DEVANAGARI = /^मेरा नाम (.+) है$/u;
const PERSONALIZED_NAME_ROMANIZED = /^mera nam (.+) hai$/u;
const NON_NAME_DEVANAGARI_WORD = /(?:^| )(?:है|हैं|हूँ|और|लेकिन|क्योंकि|क्या)(?: |$)/u;
const NON_NAME_ROMANIZED_WORD = /(?:^| )(?:hai|hain|hun|aur|lekin|kyonki|kya)(?: |$)/u;

let lessonTextIndex: { devanagari: Map<string, string>; romanized: Map<string, string> } | null = null;

function normalizedPlaybackRate(playbackRate: number) {
  if (!Number.isFinite(playbackRate)) return 1;
  return Math.min(2, Math.max(MIN_PLAYBACK_RATE, playbackRate));
}

function playbackFinished(status: AudioStatus) {
  return status.didJustFinish
    || (status.duration > 0 && !status.playing && status.currentTime >= status.duration);
}

function normalizeLessonText(text: string) {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[।॥.,!?;:…'"“”‘’`()\[\]{}—–-]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function normalizeRomanizedLessonText(text: string) {
  return normalizeLessonText(text)
    .replace(/[āáàâä]/gu, 'a')
    .replace(/[īíìîï]/gu, 'i')
    .replace(/[ūúùûü]/gu, 'u')
    .replace(/aa/gu, 'a')
    .replace(/ee/gu, 'i')
    .replace(/oo/gu, 'u')
    .replace(/w/gu, 'v');
}

function getLessonTextIndex() {
  if (lessonTextIndex) return lessonTextIndex;
  const devanagari = new Map<string, string>();
  const romanized = new Map<string, string>();
  for (const lessonText of Object.keys(offlineHindiAudio)) {
    const devanagariKey = normalizeLessonText(lessonText);
    const romanizedKey = normalizeRomanizedLessonText(romanizeDevanagari(lessonText));
    if (devanagariKey && !devanagari.has(devanagariKey)) devanagari.set(devanagariKey, lessonText);
    if (romanizedKey && !romanized.has(romanizedKey)) romanized.set(romanizedKey, lessonText);
  }
  lessonTextIndex = { devanagari, romanized };
  return lessonTextIndex;
}

function matchPersonalizedNameClip(
  normalized: string,
  normalizedRomanized: string,
  index: { devanagari: Map<string, string>; romanized: Map<string, string> },
) {
  const devanagariTemplate = index.devanagari.get(PERSONALIZED_NAME_KEY_DEVANAGARI);
  if (devanagariTemplate) {
    const devanagariMatch = PERSONALIZED_NAME_DEVANAGARI.exec(normalized);
    const slot = devanagariMatch?.[1];
    if (slot && slot.length <= MAX_PERSONALIZED_NAME_LENGTH && !NON_NAME_DEVANAGARI_WORD.test(slot)) {
      return devanagariTemplate;
    }
  }
  const romanizedTemplate = index.romanized.get(PERSONALIZED_NAME_KEY_ROMANIZED);
  if (romanizedTemplate) {
    const romanizedMatch = PERSONALIZED_NAME_ROMANIZED.exec(normalizedRomanized);
    const slot = romanizedMatch?.[1];
    if (slot && slot.length <= MAX_PERSONALIZED_NAME_LENGTH && !NON_NAME_ROMANIZED_WORD.test(slot)) {
      return romanizedTemplate;
    }
  }
  return null;
}

/** Resolves a displayed Romanized or personalized lesson phrase back to its bundled Hindi clip. */
export function canonicalLessonAudioText(text: string) {
  const normalized = normalizeLessonText(text);
  if (!normalized) return null;
  const index = getLessonTextIndex();
  const normalizedRomanized = normalizeRomanizedLessonText(text);
  return index.devanagari.get(normalized)
    ?? index.romanized.get(normalizedRomanized)
    ?? matchPersonalizedNameClip(normalized, normalizedRomanized, index);
}

export function hasOfflineSpeech(text: string) {
  const lessonText = canonicalLessonAudioText(text);
  return lessonText !== null && offlineHindiAudio[lessonText] !== undefined;
}

function asPlaybackError(error: unknown) {
  return error instanceof Error ? error : new Error('Offline lesson audio could not play.');
}

function startAudioPlayback(player: ReturnType<typeof createAudioPlayer>, onError: (error: Error) => void) {
  // On Web, expo-audio's AudioPlayerWeb.play() calls this.media.play() without returning or
  // catching the HTMLAudioElement promise. Wrap media.play on this instance so browser autoplay
  // rejections settle cleanly instead of firing an unhandled promise rejection.
  const webMedia = (player as unknown as { media?: { play?: () => unknown } }).media;
  if (webMedia && typeof webMedia.play === 'function') {
    const originalMediaPlay = webMedia.play.bind(webMedia);
    webMedia.play = () => {
      try {
        const result = originalMediaPlay();
        if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
          return Promise.resolve(result).catch((error: unknown) => {
            onError(asPlaybackError(error));
          });
        }
        return result;
      } catch (error) {
        onError(asPlaybackError(error));
        return undefined;
      }
    };
  }
  try {
    const result = player.play() as unknown;
    if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
      void Promise.resolve(result).catch((error: unknown) => {
        onError(asPlaybackError(error));
      });
    }
  } catch (error) {
    onError(asPlaybackError(error));
  }
}

export async function playOfflineSpeech(text: string, signal: AbortSignal, playbackRate = 1, audioMode: VoiceAudioMode = 'playback') {
  const lessonText = canonicalLessonAudioText(text);
  const source = lessonText ? offlineHindiAudio[lessonText] : undefined;
  if (source === undefined) return false;
  return playBundledAudio(source, signal, playbackRate, audioMode);
}

/** Plays one bundled audio asset to completion. Resolves early, without an error, on abort. */
export async function playBundledAudio(source: number, signal: AbortSignal, playbackRate = 1, audioMode: VoiceAudioMode = 'playback') {
  if (signal.aborted) return true;
  const player = createAudioPlayer(source, {
    updateInterval: 100,
    // Only canonical playback inside a live WebRTC turn retains the shared
    // iOS PlayAndRecord session. Ordinary Phrase and Review playback needs a
    // fresh standalone playback session.
    keepAudioSessionActive: audioMode === 'realtimePlayback',
  });
  const rate = normalizedPlaybackRate(playbackRate);
  try {
    // Canonical playback inside a live WebRTC call must preserve the call's
    // existing PlayAndRecord session so the next microphone turn can restart.
    if (audioMode !== 'realtimePlayback') await setVoiceAudioMode(audioMode);
    player.setPlaybackRate?.(rate);
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let timeout: ReturnType<typeof setTimeout> | null = null;
      let subscription: { remove(): void } | null = null;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        if (timeout) clearTimeout(timeout);
        signal.removeEventListener('abort', cancel);
        subscription?.remove();
        if (error) reject(error);
        else resolve();
      };
      const cancel = () => finish();
      const update = (status: AudioStatus) => {
        if (status.error) finish(new Error(`Offline lesson audio failed: ${status.error}`));
        else if (playbackFinished(status)) finish();
      };
      subscription = player.addListener('playbackStatusUpdate', update);
      signal.addEventListener('abort', cancel, { once: true });
      timeout = setTimeout(
        () => finish(new Error('Offline lesson audio timed out. Please try again.')),
        Math.min(MAX_PLAYBACK_TIMEOUT_MS, PLAYBACK_TIMEOUT_MS / rate),
      );
      if (signal.aborted) cancel();
      else startAudioPlayback(player, (error) => finish(error));
    });
    return true;
  } finally {
    try { player.pause(); } catch { /* The player may already be invalid. */ }
    try { player.release(); } catch { /* Release is best-effort. */ }
  }
}
