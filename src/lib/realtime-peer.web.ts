import { waitForLiveIceGathering } from '@/lib/live-ice';
import { observeLivePlayback } from '@/lib/live-playback';
import type { RealtimePeerOptions, RealtimePeerSession } from '@/lib/realtime-peer.types';


const DISCONNECTED_WATCHDOG_MS = 10_000;
// Allow the 10s ICE gather and 30s backend request budgets, plus peer setup.
const NEGOTIATION_TIMEOUT_MS = 45_000;
export const WEB_LIVE_VOICE_UNSUPPORTED_MESSAGE = 'Live voice isn’t supported in this browser. Try a current browser over HTTPS or use the Bolo mobile app.';

function mapWebMediaError(cause: unknown): Error {
  const name = cause instanceof Error ? cause.name : '';
  const message = cause instanceof Error ? cause.message.trim() : typeof cause === 'string' ? cause.trim() : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return new Error('Microphone access is required for live voice practice.');
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return new Error('No microphone is available for live voice practice.');
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return new Error('Your microphone is busy or unavailable right now. Close other apps using it and try again.');
  }
  if (name === 'NotSupportedError' || name === 'SecurityError' || /^not supported\.?$/i.test(message) || /not supported/i.test(message)) {
    return new Error(WEB_LIVE_VOICE_UNSUPPORTED_MESSAGE);
  }
  return cause instanceof Error ? cause : new Error(message || 'Live voice could not start in this browser.');
}

export async function createRealtimePeerSession({
  exchangeSdp,
  onPlaybackChange,
  onError,
  onClose,
  onMessage,
  muteRemoteAudio = false,
  signal,
}: RealtimePeerOptions): Promise<RealtimePeerSession> {
  if (signal?.aborted) throw new Error('The live voice connection was canceled.');
  if (typeof navigator === 'undefined' || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    throw new Error(WEB_LIVE_VOICE_UNSUPPORTED_MESSAGE);
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false }).catch((cause: unknown) => {
    throw mapWebMediaError(cause);
  });
  if (signal?.aborted) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error('The live voice connection was canceled.');
  }
  const microphone = stream.getAudioTracks()[0];
  if (!microphone) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error('No microphone is available for live voice practice.');
  }
  if (typeof RTCPeerConnection !== 'function') {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error(WEB_LIVE_VOICE_UNSUPPORTED_MESSAGE);
  }

  microphone.enabled = false;
  let peer!: RTCPeerConnection;
  let dataChannel: ReturnType<RTCPeerConnection['createDataChannel']>;
  try {
    // Use the direct peer configuration from the Live WebRTC quickstart.
    peer = new RTCPeerConnection();
    peer.addTrack(microphone, stream);
    dataChannel = peer.createDataChannel('oai-events');
  } catch (cause) {
    stream.getTracks().forEach((track) => track.stop());
    // A native constructor or addTrack can fail before negotiation begins.
    peer?.close();
    throw mapWebMediaError(cause);
  }
  const audio = new Audio();
  audio.autoplay = true;
  audio.muted = muteRemoteAudio;
  peer.ontrack = (event) => {
    audio.srcObject = event.streams[0] ?? null;
    void audio.play().catch(() => {
      if (!closed) onError?.('Asha’s audio could not start playing. Reconnect and allow audio playback.');
    });
  };
  let closed = false;
  const negotiation = new AbortController();
  let stopPlayback = () => {};
  const abortSession = () => close();
  let disconnectedWatchdog: ReturnType<typeof setTimeout> | null = null;

  const close = () => {
    if (closed) return;
    closed = true;
    signal?.removeEventListener('abort', abortSession);
    negotiation.abort();
    stopPlayback();
    if (disconnectedWatchdog) clearTimeout(disconnectedWatchdog);
    disconnectedWatchdog = null;
    microphone.enabled = false;
    stream.getTracks().forEach((track) => track.stop());
    dataChannel.close();
    peer.close();
    audio.pause();
    audio.srcObject = null;
  };

  signal?.addEventListener('abort', abortSession, { once: true });

  const closeFromRemote = () => {
    if (closed) return;
    close();
    onClose();
  };
  const updateDisconnectedWatchdog = () => {
    const disconnected = peer.connectionState === 'disconnected' || peer.iceConnectionState === 'disconnected';
    const failed = peer.connectionState === 'failed'
      || peer.connectionState === 'closed'
      || peer.iceConnectionState === 'failed'
      || peer.iceConnectionState === 'closed';
    if (failed) {
      closeFromRemote();
      return;
    }
    if (!disconnected) {
      if (disconnectedWatchdog) clearTimeout(disconnectedWatchdog);
      disconnectedWatchdog = null;
      return;
    }
    if (!disconnectedWatchdog) {
      disconnectedWatchdog = setTimeout(closeFromRemote, DISCONNECTED_WATCHDOG_MS);
    }
  };

  dataChannel.onmessage = (event) => { if (!closed) onMessage(String(event.data)); };
  dataChannel.onclose = () => {
    if (!closed) {
      closeFromRemote();
    }
  };
  peer.addEventListener('connectionstatechange', updateDisconnectedWatchdog);
  peer.addEventListener('iceconnectionstatechange', updateDisconnectedWatchdog);

  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (cause?: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        signal?.removeEventListener('abort', abort);
        if (cause) { negotiation.abort(); reject(cause); }
        else resolve();
      };
      const abort = () => finish(new Error('The live voice connection was canceled.'));
      const timeout = setTimeout(
        () => finish(new Error('The live voice connection took too long to negotiate.')),
        NEGOTIATION_TIMEOUT_MS,
      );

      void (async () => {
        const offer = await peer.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: false });
        if (closed) throw new Error('The live voice connection was canceled.');
        await peer.setLocalDescription(offer);
        await waitForLiveIceGathering(() => peer.iceGatheringState, negotiation.signal);
        const offerSdp = peer.localDescription?.sdp;
        if (!offerSdp) throw new Error('The live voice offer did not contain audio session data.');
        if (closed || negotiation.signal.aborted) throw new Error('The live voice connection was canceled.');
        const answerSdp = await exchangeSdp(offerSdp, negotiation.signal);
        if (closed || negotiation.signal.aborted) throw new Error('The live voice connection was canceled.');
        await peer.setRemoteDescription({ type: 'answer', sdp: answerSdp });
      })().then(() => finish(), finish);

      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
    });

    await new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(new Error('The live voice connection was canceled.'));
      if (dataChannel.readyState === 'open') return resolve();
      let settled = false;
      const finish = (cause?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        signal?.removeEventListener('abort', abort);
        if (cause) reject(cause);
        else resolve();
      };
      const timeout = setTimeout(() => finish(new Error('The live voice data channel took too long to open.')), 15_000);
      const abort = () => finish(new Error('The live voice connection was canceled.'));
      dataChannel.addEventListener('open', () => {
        finish();
      }, { once: true });
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
    });

    if (closed || signal?.aborted) throw new Error('The live voice connection was canceled.');
    stopPlayback = observeLivePlayback(
      typeof peer.getStats === 'function' ? () => peer.getStats() : undefined,
      onPlaybackChange,
    );
    return {
      close,
      send(event) {
        if (closed || dataChannel.readyState !== 'open') throw new Error('The live voice session is not connected.');
        dataChannel.send(JSON.stringify(event));
      },
      setMicrophoneEnabled(enabled) {
        if (!closed) microphone.enabled = enabled;
      },
    };
  } catch (cause) {
    close();
    throw cause;
  }
}
