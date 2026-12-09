import { useCallback, useEffect, useRef, useState } from 'react';

import { pronunciationAudio } from '@/data/pronunciation-audio';
import { playBundledAudio } from '@/lib/offline-voice-player';
import { stopSpeaking } from '@/lib/speech';
import { isRealtimeVoiceSessionActive } from '@/lib/voice';

export const CLIP_RATES = { normal: 1, slow: 0.75 } as const;
export type ClipSpeed = keyof typeof CLIP_RATES;

/**
 * Plays a phrase's bundled native recording. The clips ship with the app, so Listen works
 * offline and needs neither AI consent nor a network request.
 */
export function usePronunciationClip(phraseId: string) {
  const [playing, setPlaying] = useState<ClipSpeed | null>(null);
  const [error, setError] = useState('');
  const controllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  const stop = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    if (mountedRef.current) setPlaying(null);
  }, []);

  const play = useCallback(async (speed: ClipSpeed = 'normal') => {
    const source = pronunciationAudio[phraseId];
    controllerRef.current?.abort();
    if (source === undefined) {
      setError('This phrase has no recording.');
      return false;
    }
    const controller = new AbortController();
    controllerRef.current = controller;
    setError('');
    setPlaying(speed);
    try {
      // Another screen's Listen may still be speaking; hand the audio session over cleanly.
      await stopSpeaking();
      if (controller.signal.aborted) return false;
      // A minimized Asha live call owns the shared audio session. Play inside it, as the app's
      // other Listen buttons do, so the call keeps its microphone.
      const audioMode = isRealtimeVoiceSessionActive() ? 'realtimePlayback' : 'playback';
      await playBundledAudio(source, controller.signal, CLIP_RATES[speed], audioMode);
      return !controller.signal.aborted;
    } catch (cause) {
      if (mountedRef.current && !controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : 'Bolo could not play the recording.');
      }
      return false;
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        if (mountedRef.current) setPlaying(null);
      }
    }
  }, [phraseId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, []);

  return { error, play, playing, stop };
}
