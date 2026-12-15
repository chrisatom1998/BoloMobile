import { createAudioPlayer, type AudioPlayer, type AudioStatus } from 'expo-audio';
import { File, Paths } from 'expo-file-system';

import { normalizeAiVoiceAudioFile } from '@/lib/ai-audio-normalizer';
import { setVoiceAudioMode, type VoiceAudioMode } from '@/lib/voice';
import type { AiVoiceAudio } from '@/services/bolo-api';

const PLAYBACK_TIMEOUT_MS = 90_000;
const MAX_PLAYBACK_TIMEOUT_MS = 120_000;
const MIN_PLAYBACK_RATE = 0.1;
const PREPARED_AUDIO_CACHE_LIMIT = 4;
type PreparedAudio = {
  audio: AiVoiceAudio;
  files: File[];
  hasStarted: boolean;
  inUse: number;
  keepAudioSessionActive: boolean;
  normalizeAiVoiceAudio: boolean;
  player: AudioPlayer;
  cached: boolean;
};

const preparedAudioCache = new Map<AiVoiceAudio, PreparedAudio>();
const pendingPreparations = new Set<Promise<PreparedAudio>>();
let playbackGeneration = 0;

function normalizedPlaybackRate(playbackRate: number) {
  if (!Number.isFinite(playbackRate)) return 1;
  return Math.min(2, Math.max(MIN_PLAYBACK_RATE, playbackRate));
}

function playbackFinished(status: AudioStatus) {
  // `didJustFinish` is the preferred completion signal. Some native status
  // updates arrive just after that one-shot flag has cleared, though, while
  // still reporting the terminal position and a stopped player. Treat that as
  // the same completed playback so callers do not stay locked after audible
  // speech has ended.
  return status.didJustFinish
    || (status.duration > 0 && !status.playing && status.currentTime >= status.duration);
}

function deletePreparedFiles(files: readonly File[]) {
  for (const file of files) {
    try {
      if (file.exists) file.delete();
    } catch {
      // Cache cleanup must not replace a useful playback result or error.
    }
  }
}

function disposePreparedAudio(prepared: PreparedAudio) {
  if (preparedAudioCache.get(prepared.audio) === prepared) {
    preparedAudioCache.delete(prepared.audio);
  }
  try {
    prepared.player.pause();
  } catch {
    // The native player may already be invalid after a decoder error.
  }
  try {
    prepared.player.release();
  } catch {
    // Release is best-effort because the cache entry is already unreachable.
  }
  deletePreparedFiles(prepared.files);
}

function evictPreparedAudio() {
  while (preparedAudioCache.size > PREPARED_AUDIO_CACHE_LIMIT) {
    const candidate = [...preparedAudioCache.values()].find((prepared) => prepared.inUse === 0);
    if (!candidate) return;
    disposePreparedAudio(candidate);
  }
}

async function createPreparedAudio(
  audio: AiVoiceAudio,
  keepAudioSessionActive: boolean,
  normalizeAiVoiceAudio: boolean,
) {
  const file = new File(Paths.cache, `bolo-ai-voice-${Date.now()}-${Math.random().toString(36).slice(2)}.mp3`);
  const files = [file];
  try {
    file.write(audio.audioBase64, { encoding: 'base64' });
    let playbackFile = file;
    // Generated Asha chat replies and canonical live replies are boosted.
    // AVAudioFile processes the downloaded MP3 without touching AVAudioSession.
    if (normalizeAiVoiceAudio) {
      const normalizedUri = await normalizeAiVoiceAudioFile(file.uri);
      if (normalizedUri) {
        const normalizedFile = new File(normalizedUri);
        if (normalizedFile.exists) {
          files.push(normalizedFile);
          playbackFile = normalizedFile;
        }
      }
    }
    const player = createAudioPlayer(playbackFile.uri, {
      updateInterval: 100,
      // Only WebRTC's canonical reply needs to retain its shared iOS session.
      keepAudioSessionActive,
    });
    player.volume = 1;
    return {
      audio,
      cached: false,
      files,
      hasStarted: false,
      inUse: 0,
      keepAudioSessionActive,
      normalizeAiVoiceAudio,
      player,
    };
  } catch (error) {
    deletePreparedFiles(files);
    throw error;
  }
}

async function getPreparedAudio(
  audio: AiVoiceAudio,
  keepAudioSessionActive: boolean,
  normalizeAiVoiceAudio: boolean,
) {
  const generation = playbackGeneration;
  const cached = preparedAudioCache.get(audio);
  if (cached) {
    if (
      cached.keepAudioSessionActive === keepAudioSessionActive
      && cached.normalizeAiVoiceAudio === normalizeAiVoiceAudio
    ) {
      preparedAudioCache.delete(audio);
      preparedAudioCache.set(audio, cached);
      return cached;
    }
    // A player configured for standalone playback cannot safely be reused for
    // an active WebRTC session (or vice versa). Never release a clip that is
    // currently playing; use a one-shot player until it becomes idle.
    if (cached.inUse > 0) return createPreparedAudio(audio, keepAudioSessionActive, normalizeAiVoiceAudio);
    disposePreparedAudio(cached);
  }

  const prepared = await createPreparedAudio(audio, keepAudioSessionActive, normalizeAiVoiceAudio);
  // The normalizer can finish after deletion. Its caller disposes this one-shot
  // player without touching any replacement prepared after the clear.
  if (generation !== playbackGeneration) return prepared;
  // A superseding speech request can prepare the same cached audio while the
  // first normalization is still running. Keep one cache owner and dispose the
  // duplicate rather than leaking its native player and temporary files.
  const raced = preparedAudioCache.get(audio);
  if (raced) {
    if (
      raced.keepAudioSessionActive === keepAudioSessionActive
      && raced.normalizeAiVoiceAudio === normalizeAiVoiceAudio
    ) {
      disposePreparedAudio(prepared);
      return raced;
    }
    if (raced.inUse > 0) return prepared;
    disposePreparedAudio(raced);
  }
  prepared.cached = true;
  preparedAudioCache.set(audio, prepared);
  return prepared;
}

export async function clearAiVoicePlaybackCache() {
  playbackGeneration += 1;
  for (const prepared of [...preparedAudioCache.values()]) {
    disposePreparedAudio(prepared);
  }
  if (pendingPreparations.size) await Promise.allSettled([...pendingPreparations]);
  // The OS can kill the process without giving us a chance to release its
  // last players. Only remove files named by createPreparedAudio and the
  // native normalizer. Never recursively delete anything in the shared cache.
  const current = new Set([...preparedAudioCache.values()].flatMap(({ files }) => files.map((file) => file.uri)));
  let failed = false;
  for (const entry of Paths.cache.list()) {
    if (!(entry instanceof File) || !/^bolo-ai-voice-\d+-[a-z0-9]*\.(?:mp3|normalized\.caf)$/u.test(entry.name) || current.has(entry.uri)) continue;
    try {
      if (entry.exists) entry.delete();
    } catch {
      failed = true;
    }
  }
  if (failed) throw new Error('Bolo could not remove all cached voice audio. Try deleting your data again.');
}

export async function playAiVoiceAudio(
  audio: AiVoiceAudio,
  signal: AbortSignal,
  playbackRate = 1,
  audioMode: VoiceAudioMode = 'playback',
  normalizeGeneratedChatReply = false,
): Promise<void> {
  if (signal.aborted) return;
  const keepAudioSessionActive = audioMode === 'realtimePlayback';
  const generation = playbackGeneration;
  const preparing = getPreparedAudio(
    audio,
    keepAudioSessionActive,
    // Live replies remain normalized. Typed-chat replies opt in without
    // retaining the WebRTC session or changing the standalone audio mode.
    keepAudioSessionActive || normalizeGeneratedChatReply,
  );
  pendingPreparations.add(preparing);
  let prepared: PreparedAudio;
  try {
    prepared = await preparing;
  } finally {
    pendingPreparations.delete(preparing);
  }
  if (signal.aborted || generation !== playbackGeneration) {
    if (!prepared.cached) disposePreparedAudio(prepared);
    return;
  }
  const rate = normalizedPlaybackRate(playbackRate);
  prepared.inUse += 1;
  evictPreparedAudio();
  let disposed = false;
  try {
    await Promise.all([
      // The live WebRTC call already owns an active PlayAndRecord session.
      // Reapplying Expo's audio mode while the microphone track is stopped can
      // leave iOS's capture unit silent when the next turn enables that track.
      audioMode === 'realtimePlayback' ? Promise.resolve() : setVoiceAudioMode(audioMode),
      prepared.hasStarted ? prepared.player.seekTo(0) : Promise.resolve(),
    ]);
    if (signal.aborted || generation !== playbackGeneration) return;
    prepared.player.setPlaybackRate?.(rate);

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let subscription: { remove(): void } | null = null;
      let timeout: ReturnType<typeof setTimeout> | null = null;

      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        if (timeout) clearTimeout(timeout);
        signal.removeEventListener('abort', cancel);
        subscription?.remove();
        try {
          prepared.player.pause();
        } catch {
          // The native player may already be invalid after a decoder error;
          // the promise must still settle so playback callers never hang.
        }
        if (error) reject(error);
        else resolve();
      };
      const cancel = () => finish();
      const update = (status: AudioStatus) => {
        if (status.error) finish(new Error(`AI voice playback failed: ${status.error}`));
        else if (playbackFinished(status)) finish();
      };

      subscription = prepared.player.addListener('playbackStatusUpdate', update);
      signal.addEventListener('abort', cancel, { once: true });
      timeout = setTimeout(
        () => finish(new Error('AI voice playback timed out. Please try again.')),
        Math.min(MAX_PLAYBACK_TIMEOUT_MS, PLAYBACK_TIMEOUT_MS / rate),
      );
      if (signal.aborted) cancel();
      else {
        prepared.hasStarted = true;
        try {
          prepared.player.play();
        } catch (error) {
          finish(error instanceof Error ? error : new Error('AI voice playback failed. Please try again.'));
        }
      }
    });
  } catch (error) {
    disposePreparedAudio(prepared);
    disposed = true;
    throw error;
  } finally {
    prepared.inUse = Math.max(0, prepared.inUse - 1);
    if (!prepared.cached && !disposed) disposePreparedAudio(prepared);
    evictPreparedAudio();
  }
}
