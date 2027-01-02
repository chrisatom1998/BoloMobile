import { RecordingPresets } from 'expo-audio';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import type { VoiceTurnRecorder } from './voice-turn-recorder';

function stopTracks(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop());
}

function createRecordingSession(stream: MediaStream, recorder: MediaRecorder) {
  let resolve!: (blob: Blob | null) => void;
  const completed = new Promise<Blob | null>((done) => { resolve = done; });
  let blob: Blob | null = null;
  let released = false;

  function releaseStream() {
    if (released) return;
    released = true;
    stopTracks(stream);
  }

  function settle(result: Blob | null) {
    recorder.removeEventListener('dataavailable', capture);
    recorder.removeEventListener('stop', finish);
    recorder.removeEventListener('error', fail);
    releaseStream();
    resolve(result);
  }

  function capture(event: BlobEvent) {
    blob = event.data;
  }

  function finish() {
    settle(blob);
  }

  function fail() {
    settle(null);
  }

  // Listen before starting so a browser-initiated stop also captures the final blob.
  recorder.addEventListener('dataavailable', capture);
  recorder.addEventListener('stop', finish);
  recorder.addEventListener('error', fail);

  function stop() {
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } finally {
      releaseStream();
    }
  }

  return { recorder, completed, discard: () => { fail(); stop(); }, stop };
}

// Own the browser stream directly. Expo Audio's web recorder releases its
// stream on MediaRecorder's stop event, which a never-started recorder cannot emit.
export function createWebVoiceTurnRecorder(): VoiceTurnRecorder & { discard: () => void } {
  let generation = 0;
  let session: ReturnType<typeof createRecordingSession> | null = null;

  return {
    uri: null,
    async prepareToRecordAsync() {
      const current = generation;
      const devices = globalThis.navigator?.mediaDevices;
      if (!devices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Microphone recording is unavailable in this browser.');
      }
      const stream = await devices.getUserMedia({ audio: true });
      if (current !== generation) {
        stopTracks(stream);
        return;
      }
      try {
        const { mimeType, bitsPerSecond } = RecordingPresets.HIGH_QUALITY.web;
        const preferredMimeType = mimeType && MediaRecorder.isTypeSupported(mimeType) ? mimeType : undefined;
        session = createRecordingSession(stream, new MediaRecorder(stream, { mimeType: preferredMimeType, bitsPerSecond }));
        this.uri = null;
      } catch (error) {
        stopTracks(stream);
        throw error;
      }
    },
    record() {
      if (!session) throw new Error('Microphone recording is unavailable.');
      session.recorder.start();
    },
    async stop() {
      const current = session;
      if (!current) throw new Error('The recording is no longer available.');
      try {
        current.stop();
        const blob = await current.completed;
        if (!blob?.size || current !== session) throw new Error('The recording did not produce an audio file.');
        this.uri = URL.createObjectURL(blob);
      } finally {
        if (current === session) {
          current.discard();
          session = null;
        }
      }
    },
    discard() {
      generation += 1;
      const current = session;
      session = null;
      try {
        current?.discard();
      } catch {
        // Tracks have already been released even if MediaRecorder cannot stop.
      }
    },
  };
}

export function useVoiceTurnRecorder(recordingStartedAt: number | null) {
  const [recorder] = useState(createWebVoiceTurnRecorder);
  const [clock, setClock] = useState(0);

  useEffect(() => {
    if (recordingStartedAt === null) return;
    const timer = setInterval(() => setClock(Date.now()), 500);
    return () => clearInterval(timer);
  }, [recordingStartedAt]);

  const isRecording = recordingStartedAt !== null;
  const durationMillis = recordingStartedAt === null ? 0 : Math.max(0, clock - recordingStartedAt);
  return { recorder, recorderState: { durationMillis, isRecording } };
}

export function useVoiceTurnFocusCleanup(discard: () => void) {
  useFocusEffect(useCallback(() => {
    globalThis.window?.addEventListener?.('pagehide', discard);
    return () => {
      globalThis.window?.removeEventListener?.('pagehide', discard);
      discard();
    };
  }, [discard]));
}
