import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from 'expo-audio';
import * as Device from 'expo-device';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { isAiProcessingSuspended, onAiProcessingSuspended } from '@/lib/ai-consent-runtime';
import { isAshaSessionEndReason, type AshaSessionEndReason, type AshaSessionEvent } from '@/lib/asha-session-log';
import { canUseBrowserData, subscribeToBrowserDataDeletion } from '@/lib/browser-data-deletion';
import { countLiveEvent, liveDiagnosticsEnabled, noteLiveAudioEvent, noteLiveToolCall, recordLiveMicStats, resetLiveDiagnostics, updateLiveDiagnostics } from '@/lib/live-diagnostics';
import { createLiveToolExecutor, parseCompletedFunctionCall, type LiveToolEnvironment, type LiveToolExecutor } from '@/lib/live-tools';
import { createLiveTranscriptStore, type LiveTranscriptRow } from '@/lib/live-transcripts';
import { createRealtimePeerSession } from '@/lib/realtime-peer';
import type { RealtimePeerSession } from '@/lib/realtime-peer.types';
import { stopSpeaking } from '@/lib/speech';
import { drainAudioSessionEvents, getVoiceAudioMode, getVoiceSessionStatus, reactivateRealtimeVoiceSession, readAudioSessionState, registerRealtimeVoiceOwner, resetVoiceAudioMode, setVoiceAudioMode } from '@/lib/voice';
import { LIVE_MIC_PERMISSION_MESSAGE } from '@/lib/live-permission';
import { observe } from '@/lib/observability';
import { createLiveCall, type LiveCallContext, LIVE_TRANSLATE_MODE, type LiveCallMode } from '@/services/bolo-api';
import type { AshaResponseLanguage } from '@/state/app-state-types';


export type { LiveTranscriptRow } from '@/lib/live-transcripts';
export type RealtimeVoiceStatus = 'disconnected' | 'connecting' | 'ready' | 'recording' | 'responding';
export type RealtimeTranscriptUpdate = { speaker: 'you' | 'asha'; text: string };
export type RealtimeCommandCancelReason = 'session_ended' | 'superseded';

/** Benign rejection when a pending mic command is canceled by hangup or a newer toggle. */
export class RealtimeCommandCanceledError extends Error {
  readonly reason: RealtimeCommandCancelReason;

  constructor(reason: RealtimeCommandCancelReason) {
    super(reason === 'superseded' ? 'The microphone command was superseded.' : 'The live voice session ended.');
    this.name = 'RealtimeCommandCanceledError';
    this.reason = reason;
  }
}

export function isRealtimeCommandCanceledError(cause: unknown): cause is RealtimeCommandCanceledError {
  return cause instanceof RealtimeCommandCanceledError;
}
/** Startup-only session setup, read once when a live session connects. */
export type LiveSessionSetup = {
  mode?: LiveCallMode;
  context?: LiveCallContext;
  /** When present, the session requests Bolo tools and this client executes them. */
  toolEnvironment?: LiveToolEnvironment;
};
type Options = {
  clientId: string;
  enabled?: boolean;
  responseLanguage?: AshaResponseLanguage;
  history?: { role: 'you' | 'asha'; text: string }[];
  /** Read once per connection, after `onConnectionStart`; wins over `history` when it returns rows. */
  getHistory?: () => { role: 'you' | 'asha'; text: string }[] | undefined;
  liveSession?: (continuingChat: boolean) => LiveSessionSetup | null;
  /** Live Translate shows the reply as text only, so the session's voice is never played. */
  muteAssistantAudio?: boolean;
  /** Runs once per new connection, before any transport or transcript can arrive. */
  onConnectionStart?: (signal: AbortSignal) => void | Promise<void>;
  onError: (message: string) => void;
  /** Session lifecycle for the on-device session log: once per start, ready, and end. */
  onSessionEvent?: (event: AshaSessionEvent) => void;
  onTranscriptChange?: (update: RealtimeTranscriptUpdate) => void;
  onTranscriptSnapshot?: (rows: LiveTranscriptRow[]) => void;
};
type LiveEvent = {
  type?: string;
  event_id?: string;
  client_event_id?: string;
  delta?: string;
  start_ms?: number;
  end_ms?: number;
  error?: { message?: string; client_event_id?: string };
};
type PendingCommand = {
  id: string;
  enabled: boolean;
  resolve: () => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};
const START_TIMEOUT_MS = 15_000;
const COMMAND_TIMEOUT_MS = 10_000;
const DIAGNOSTICS_POLL_MS = 1_000;

/** Applies the realtime audio mode and, in preview builds, records whether iOS accepted it. */
async function applyRealtimeAudioMode() {
  try {
    await setVoiceAudioMode('realtime');
    if (liveDiagnosticsEnabled) updateLiveDiagnostics({ audioMode: getVoiceAudioMode(), audioModeError: '', audioSession: getVoiceSessionStatus() });
  } catch (cause) {
    if (liveDiagnosticsEnabled) updateLiveDiagnostics({ audioModeError: cause instanceof Error ? cause.message.slice(0, 80) : 'failed' });
    throw cause;
  }
}

/** Turns the call's iOS audio session back on and, in preview builds, shows what iOS reported. */
async function reactivateRealtimeAudio() {
  await reactivateRealtimeVoiceSession();
  if (liveDiagnosticsEnabled) updateLiveDiagnostics({ audioSession: getVoiceSessionStatus() });
}

export function useRealtimeConversation({ clientId, enabled = true, responseLanguage = 'en', ...options }: Options) {
  const [status, setStatus] = useState<RealtimeVoiceStatus>('disconnected');
  const [microphoneEnabled, setMicrophoneEnabled] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const callbacksRef = useRef(options);
  useEffect(() => { callbacksRef.current = options; });
  const peerRef = useRef<RealtimePeerSession | null>(null);
  const statusRef = useRef<RealtimeVoiceStatus>('disconnected');
  const microphoneRef = useRef(false);
  const playingRef = useRef(false);
  const appStateRef = useRef(AppState.currentState);
  const lifecycleRef = useRef(0);
  const commandIdRef = useRef(0);
  const connectRef = useRef<Promise<void> | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const stopWatchingPrivacyRef = useRef<(() => void) | null>(null);
  const requestedAudioModeRef = useRef(false);
  const pendingCommandRef = useRef<PendingCommand | null>(null);
  const startRef = useRef<Promise<void> | null>(null);
  const transcriptsRef = useRef(createLiveTranscriptStore('live'));
  const toolExecutorRef = useRef<LiveToolExecutor | null>(null);
  // True from a connection attempt's start until its end has been reported.
  const sessionOpenRef = useRef(false);

  const updateStatus = useCallback((next?: RealtimeVoiceStatus) => {
    const value = next ?? (microphoneRef.current ? 'recording' : playingRef.current ? 'responding' : 'ready');
    statusRef.current = value;
    setStatus(value);
  }, []);

  const disconnect = useCallback((reason?: AshaSessionEndReason) => {
    lifecycleRef.current += 1;
    stopWatchingPrivacyRef.current?.();
    stopWatchingPrivacyRef.current = null;
    const reportEnd = sessionOpenRef.current;
    sessionOpenRef.current = false;
    const peer = peerRef.current;
    peerRef.current = null;
    // Stop capture before notifying the server or calling session observers.
    try { peer?.setMicrophoneEnabled(false); } catch { /* The transport may have already closed. */ }
    const pending = pendingCommandRef.current;
    pendingCommandRef.current = null;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(new RealtimeCommandCanceledError('session_ended'));
    }
    toolExecutorRef.current?.dispose();
    toolExecutorRef.current = null;
    // Request server finalization before AbortSignal releases the transport.
    // Background/unmount still release microphone and playback immediately.
    try { peer?.send({ type: 'session.close' }); } catch { /* Already closed. */ }
    controllerRef.current?.abort();
    controllerRef.current = null;
    connectRef.current = null;
    startRef.current = null;
    // Pending tool work is abandoned with the session; closing is not a turn end.
    try { peer?.close(); } catch { /* The transport may have already closed. */ }
    microphoneRef.current = false;
    playingRef.current = false;
    setMicrophoneEnabled(false);
    setIsPlaying(false);
    updateStatus('disconnected');
    if (requestedAudioModeRef.current) {
      requestedAudioModeRef.current = false;
      void resetVoiceAudioMode().catch(() => undefined);
    }
    if (reportEnd) {
      // Callers may pass this straight to a press handler, so only accept real reasons.
      callbacksRef.current.onSessionEvent?.({ type: 'ended', reason: isAshaSessionEndReason(reason) ? reason : 'user_ended' });
    }
  }, [updateStatus]);

  const handleEvent = useCallback((raw: string) => {
    let event: LiveEvent;
    try { event = JSON.parse(raw) as LiveEvent; }
    catch { callbacksRef.current.onError('The live voice service returned an unreadable event.'); return; }
    if (!event || typeof event !== 'object') return;
    if (event.type === 'session.delegation.created') observe('live_delegation_received');
    if (event.type === 'response.event') {
      const inner = (event as { event?: { type?: unknown } }).event;
      if (inner && typeof inner === 'object' && inner.type === 'response.output_item.done') {
        observe('live_response_event_received');
      }
    }
    const executor = toolExecutorRef.current;
    const toolWork = executor?.handleEvent(event);
    if (toolWork) {
      const callName = parseCompletedFunctionCall(event)?.name ?? '?';
      observe('live_tool_call_received');
      void toolWork.then((outgoing) => {
        const output = outgoing[0]?.type === 'response.item.create' ? outgoing[0].item.output : undefined;
        if (liveDiagnosticsEnabled) noteLiveToolCall(callName, output);
        if (callName === 'show_learner_correction' && outgoing.length > 0) {
          let shown = false;
          try { shown = (JSON.parse(output ?? '') as { status?: unknown }).status === 'shown'; } catch { /* leave false */ }
          observe(shown ? 'live_correction_tool_executed' : 'live_correction_tool_rejected');
        }
        if (toolExecutorRef.current !== executor) return;
        for (const command of outgoing) peerRef.current?.send(command);
      }).catch(() => {
        if (toolExecutorRef.current === executor) callbacksRef.current.onError('Asha could not finish an app action. Start a new session to continue.');
      });
      return;
    }
    if (event.type === 'session.input_transcript.delta' || event.type === 'session.output_transcript.delta') {
      if (typeof event.delta !== 'string' || typeof event.start_ms !== 'number' || typeof event.end_ms !== 'number') return;
      const update = transcriptsRef.current.append(event.type === 'session.input_transcript.delta' ? 'you' : 'asha', {
        delta: event.delta, start_ms: event.start_ms, end_ms: event.end_ms, event_id: event.event_id,
      });
      if (!update) return;
      callbacksRef.current.onTranscriptChange?.({ speaker: update.row.speaker, text: update.row.text });
      callbacksRef.current.onTranscriptSnapshot?.(update.rows);
      return;
    }
    const pending = pendingCommandRef.current;
    if (pending && event.client_event_id === pending.id
      && event.type === (pending.enabled ? 'session.input_audio.unmuted' : 'session.input_audio.muted')) {
      clearTimeout(pending.timer);
      pendingCommandRef.current = null;
      peerRef.current?.setMicrophoneEnabled(pending.enabled);
      microphoneRef.current = pending.enabled;
      setMicrophoneEnabled(pending.enabled);
      updateStatus();
      pending.resolve();
    } else if (event.type === 'error') {
      const message = event.error?.message || 'The live voice service reported an error.';
      if (pending && (event.error?.client_event_id ?? event.client_event_id) === pending.id) {
        clearTimeout(pending.timer);
        pendingCommandRef.current = null;
        pending.reject(new Error(message));
      } else callbacksRef.current.onError(message);
    } else if (event.type === 'session.closed') {
      disconnect('connection_lost');
    }
  }, [disconnect, updateStatus]);

  const connect = useCallback((): Promise<void> => {
    if (!enabled || isAiProcessingSuspended() || !canUseBrowserData()) return Promise.reject(new RealtimeCommandCanceledError('session_ended'));
    if (connectRef.current) return connectRef.current;
    if (peerRef.current) return Promise.resolve();
    const lifecycle = lifecycleRef.current;
    const controller = new AbortController();
    controllerRef.current = controller;
    const current = () => lifecycleRef.current === lifecycle && !controller.signal.aborted;
    const stopOnWithdrawal = onAiProcessingSuspended(() => disconnect('config_changed'));
    const stopOnDeletion = subscribeToBrowserDataDeletion(() => disconnect('data_deleted'));
    const stopWatchingPrivacy = () => {
      stopOnWithdrawal();
      stopOnDeletion();
    };
    if (!current()) {
      stopWatchingPrivacy();
      return Promise.reject(new RealtimeCommandCanceledError('session_ended'));
    }
    stopWatchingPrivacyRef.current = stopWatchingPrivacy;
    let attemptPeer: RealtimePeerSession | null = null;
    let started = false;
    let startupError: Error | null = null;
    let wakeStartup: (() => void) | undefined;
    let failStartup: ((error: Error) => void) | undefined;
    const queued: string[] = [];
    let live = false;
    resetLiveDiagnostics();
    transcriptsRef.current = createLiveTranscriptStore(`live-${Date.now()}-${lifecycle}`);
    toolExecutorRef.current?.dispose();
    toolExecutorRef.current = null;
    let serverSessionId: string | undefined;
    const reportStart = (setup: LiveSessionSetup | null) => {
      sessionOpenRef.current = true;
      callbacksRef.current.onSessionEvent?.({ type: 'starting', mode: setup?.mode === LIVE_TRANSLATE_MODE ? undefined : setup?.mode, lessonId: setup?.context?.lessonId });
    };
    const promise = (async () => {
      // A simulator cannot start a call. Leave the current chat untouched.
      if (Platform.OS === 'ios' && !Device.isDevice) {
        throw new Error('Live voice requires a physical iPhone because iOS Simulator cannot safely initialize microphone audio.');
      }
      // Resolve access before archiving the open chat. Asha checks on tap,
      // but Translate may be the first place the learner uses the mic.
      // iOS can briefly go inactive for the prompt. On Android a permission
      // activity can background the app, so show Connecting after it closes.
      if (Platform.OS === 'ios') updateStatus('connecting');
      if (Platform.OS === 'android' || Platform.OS === 'ios') {
        const existing = await getRecordingPermissionsAsync();
        if (!current()) return;
        const permission = existing.granted || !existing.canAskAgain
          ? existing
          : await requestRecordingPermissionsAsync();
        if (!current()) return;
        updateLiveDiagnostics({ permission: permission.status });
        if (!permission.granted) throw new Error(LIVE_MIC_PERMISSION_MESSAGE);
        if (AppState.currentState === 'background' || (Platform.OS === 'android' && AppState.currentState !== 'active')) {
          throw new Error('Return to Bolo and tap again to start the microphone.');
        }
      }
      if (Platform.OS !== 'ios') updateStatus('connecting');
      await callbacksRef.current.onConnectionStart?.(controller.signal);
      if (!current()) return;
      // Only the completed chat reset can tell us whether this is a continuation.
      // Choose the mode, vocabulary and tools together so they agree throughout the call.
      const history = callbacksRef.current.getHistory?.() ?? callbacksRef.current.history;
      let setup: LiveSessionSetup | null = null;
      try { setup = callbacksRef.current.liveSession?.(Boolean(history?.length)) ?? null; } catch { setup = null; }
      const executor = setup?.toolEnvironment ? createLiveToolExecutor(setup.toolEnvironment) : null;
      toolExecutorRef.current = executor;
      if (executor && setup?.toolEnvironment?.showCorrection) observe('live_tools_declared');
      updateLiveDiagnostics({ toolsDeclared: !executor ? 'none' : setup?.toolEnvironment?.showCorrection ? 'tools+corrections' : 'tools only' });
      reportStart(setup);
      if (!current()) return;
      await stopSpeaking();
      if (!current()) return;
      requestedAudioModeRef.current = true;
      await applyRealtimeAudioMode();
      if (!current()) return;
      attemptPeer = await createRealtimePeerSession({
        exchangeSdp: async (offerSdp, signal) => {
          const call = await createLiveCall({
            clientId,
            offerSdp,
            responseLanguage,
            history,
            ...(setup?.mode ? { mode: setup.mode } : {}),
            ...(setup?.context ? { context: setup.context } : {}),
            ...(executor ? { clientTools: true, inlineCorrections: Boolean(setup?.toolEnvironment?.showCorrection) } : {}),
          }, signal);
          serverSessionId = call.sessionId;
          return call.answerSdp;
        },
        signal: controller.signal,
        muteRemoteAudio: callbacksRef.current.muteAssistantAudio === true,
        onMessage: (raw) => {
          if (!current()) return;
          if (liveDiagnosticsEnabled) {
            try {
              const event = JSON.parse(raw) as LiveEvent | null;
              countLiveEvent(event?.type, event?.error?.message);
            } catch { countLiveEvent('unreadable'); }
          }
          if (live) { handleEvent(raw); return; }
          try {
            const event = JSON.parse(raw) as LiveEvent;
            if (event?.type === 'session.started') { started = true; wakeStartup?.(); }
            else if (event?.type === 'error' || event?.type === 'session.closed') {
              startupError = new Error(event.error?.message || 'The live voice session closed before it was ready.');
              failStartup?.(startupError);
            } else queued.push(raw);
          } catch { queued.push(raw); }
        },
        onPlaybackChange: (playing) => {
          if (!current()) return;
          playingRef.current = playing;
          setIsPlaying(playing);
          if (live) updateStatus();
        },
        onError: (message) => {
          if (!current()) return;
          updateLiveDiagnostics({ lastError: message.slice(0, 80) });
          callbacksRef.current.onError(message);
        },
        onClose: () => {
          if (!current()) return;
          startupError = new Error('The live voice connection closed. Start a new session to continue.');
          failStartup?.(startupError);
          if (live) { disconnect('connection_lost'); callbacksRef.current.onError(startupError.message); }
        },
      });
      if (!current()) { attemptPeer.close(); return; }
      peerRef.current = attemptPeer;
      // Reapply routing after native WebRTC initializes its audio session.
      await applyRealtimeAudioMode();
      if (!current()) return;
      if (startupError) throw startupError;
      if (!started) await new Promise<void>((resolve, reject) => {
        const finish = (error?: Error) => {
          clearTimeout(timer);
          controller.signal.removeEventListener('abort', abort);
          wakeStartup = undefined;
          failStartup = undefined;
          if (error) reject(error); else resolve();
        };
        const abort = () => finish(new Error('The live voice connection was canceled.'));
        const timer = setTimeout(() => finish(new Error('The live voice session took too long to start.')), START_TIMEOUT_MS);
        wakeStartup = () => finish();
        failStartup = finish;
        controller.signal.addEventListener('abort', abort, { once: true });
        if (!current()) abort();
      });
      if (!current()) return;
      live = true;
      updateStatus();
      callbacksRef.current.onSessionEvent?.({ type: 'ready', serverSessionId });
      queued.splice(0).forEach(handleEvent);
    })();
    const tracked = promise.catch((cause: unknown) => {
      attemptPeer?.close();
      if (!current()) return;
      if (!sessionOpenRef.current) reportStart(null);
      disconnect(live ? 'connection_lost' : 'start_failed');
      throw cause;
    }).finally(() => {
      if (connectRef.current === tracked) connectRef.current = null;
    });
    connectRef.current = tracked;
    return tracked;
  }, [clientId, disconnect, enabled, handleEvent, responseLanguage, updateStatus]);

  const setInputEnabled = useCallback((enabled: boolean): Promise<void> => {
    const peer = peerRef.current;
    if (!peer) return Promise.resolve();
    const previous = pendingCommandRef.current;
    if (previous) {
      clearTimeout(previous.timer);
      pendingCommandRef.current = null;
      previous.reject(new RealtimeCommandCanceledError('superseded'));
    }
    // Disable capture immediately, including while the server confirms a mute.
    // Enable only after Live accepts the matching unmute command.
    if (!enabled) {
      peer.setMicrophoneEnabled(false);
      microphoneRef.current = false;
      setMicrophoneEnabled(false);
      updateStatus();
    }
    return new Promise<void>((resolve, reject) => {
      const id = `bolo-mic-${lifecycleRef.current}-${++commandIdRef.current}`;
      const timer = setTimeout(() => {
        if (pendingCommandRef.current?.id !== id) return;
        pendingCommandRef.current = null;
        disconnect('connection_lost');
        reject(new Error('The live voice service did not confirm the microphone change. Reconnect to continue.'));
      }, COMMAND_TIMEOUT_MS);
      pendingCommandRef.current = { id, enabled, resolve, reject, timer };
      try { peer.send({ type: enabled ? 'session.input_audio.unmute' : 'session.input_audio.mute', event_id: id }); }
      catch (error) {
        clearTimeout(timer);
        pendingCommandRef.current = null;
        disconnect('connection_lost');
        reject(error);
      }
    });
  }, [disconnect, updateStatus]);

  const startTurn = useCallback((): Promise<void> => {
    if (!enabled || isAiProcessingSuspended() || !canUseBrowserData()) return Promise.reject(new RealtimeCommandCanceledError('session_ended'));
    if (startRef.current) return startRef.current;
    if (microphoneRef.current) return Promise.resolve();
    const lifecycle = lifecycleRef.current;
    const promise = (async () => {
      await connect();
      if (lifecycleRef.current !== lifecycle || !peerRef.current) return;
      // Read the live value: this hook can mount at launch (floating Asha) before
      // the iOS scene is active, and a missed 'change' event would leave the ref stale.
      appStateRef.current = AppState.currentState;
      if (appStateRef.current !== 'active') { disconnect('backgrounded'); return; }
      // Another player's deferred deactivate may have switched the session off since the call began.
      await reactivateRealtimeAudio().catch(() => undefined);
      if (lifecycleRef.current !== lifecycle || !peerRef.current) return;
      await setInputEnabled(true);
    })();
    const tracked = promise.finally(() => { if (startRef.current === tracked) startRef.current = null; });
    startRef.current = tracked;
    return tracked;
  }, [connect, disconnect, enabled, setInputEnabled]);

  const finishTurn = useCallback(() => setInputEnabled(false), [setInputEnabled]);
  const clearTranscript = useCallback(() => {
    transcriptsRef.current.clear();
  }, []);

  // While connected, this call owns the shared audio session. Another recorder (a lesson's
  // pronunciation check while Asha is minimized) ends the call through this before recording.
  const connected = status !== 'disconnected';
  useEffect(() => (connected ? registerRealtimeVoiceOwner(() => disconnect('user_ended')) : undefined), [connected, disconnect]);

  // Preview builds only: sample the mic track and outbound audio so the Asha screen shows where audio stops.
  useEffect(() => {
    if (!liveDiagnosticsEnabled || status === 'disconnected') return undefined;
    updateLiveDiagnostics({ peerState: status });
    const timer = setInterval(() => {
      void peerRef.current?.readMicStats?.().then(recordLiveMicStats, () => undefined);
      // Sample the iOS audio session next to the mic level, and pick up any route change,
      // interruption or media reset iOS posted since the last tick.
      void readAudioSessionState().then((sessionNow) => updateLiveDiagnostics({ sessionNow }), () => undefined);
      void drainAudioSessionEvents().then((events) => events.forEach(noteLiveAudioEvent), () => undefined);
    }, DIAGNOSTICS_POLL_MS);
    return () => clearInterval(timer);
  }, [status]);

  useEffect(() => {
    // Catch up on any change that happened between render and subscribing.
    appStateRef.current = AppState.currentState;
    const subscription = AppState.addEventListener('change', (next) => {
      appStateRef.current = next;
      // A scene that became active after the call started may not have had audio allowed yet.
      if (next === 'active' && peerRef.current) void reactivateRealtimeAudio().catch(() => undefined);
      // Permission dialogs can transiently make iOS inactive during connection.
      if (next === 'active' || (next === 'inactive' && statusRef.current === 'connecting')) return;
      // An idle hook (the floating session stays mounted between calls) must not
      // reset the shared audio route while another screen is playing.
      if (statusRef.current === 'disconnected' && !peerRef.current) return;
      disconnect('backgrounded');
    });
    return () => subscription.remove();
  }, [disconnect]);
  // Startup-only language and identity fields require a fresh Live session.
  useEffect(() => () => disconnect('config_changed'), [clientId, responseLanguage, disconnect]);
  // Withdrawn consent must end a session that is still mounted.
  useEffect(() => enabled ? () => disconnect('config_changed') : undefined, [enabled, disconnect]);

  return { clearTranscript, connect, disconnect, finishTurn, startTurn, status, microphoneEnabled, isPlaying };
}
