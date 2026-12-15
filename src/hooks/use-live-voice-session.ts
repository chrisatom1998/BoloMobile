import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

import { LIVE_OFFLINE_MESSAGE, type InterruptedReason } from '@/components/live/live-helpers';
import type { RealtimeErrorDetails } from '@/components/realtime-voice-button';
import { useAshaLiveSession } from '@/hooks/use-asha-live-session';
import type { LiveTranscriptRow, RealtimeTranscriptUpdate, RealtimeVoiceStatus } from '@/hooks/use-realtime-conversation';
import type { AshaSessionEndReason, AshaSessionEvent } from '@/lib/asha-session-log';
import { logAshaSessionEvent, logAshaSessionSnapshot, registerLiveCallEnder } from '@/lib/asha-session-log-store';
import { romanizeDevanagari } from '@/lib/devanagari-romanization';
import { createLiveSnapshotReplay, resetLiveCorrections, subscribeLiveCorrections, withLiveCorrections } from '@/lib/live-corrections';
import { finishLiveLineChecks } from '@/lib/live-line-checks';
import type { LiveMicrophonePhase } from '@/lib/live-microphone';
import { observe } from '@/lib/observability';
import { liveVoiceConfigError } from '@/services/bolo-api';
import { isFloatingAshaMinimized, useAshaVoiceSession } from '@/state/asha-voice-session';
import type { AshaResponseLanguage, ChatMessage } from '@/state/app-state-types';

type UseLiveVoiceSessionOptions = {
  compactVoiceLayout: boolean;
  onMarkPracticed: () => void;
  replaceLiveChatSnapshot: (previousIds: string[], nextMessages: ChatMessage[]) => void;
  responseLanguage: AshaResponseLanguage;
  setError: Dispatch<SetStateAction<string>>;
  setVoiceError: (message: string) => void;
};

const VOICE_HERO_TITLE: Record<RealtimeVoiceStatus, string> = {
  disconnected: 'Ready when you are',
  connecting: 'Connecting to Asha',
  ready: 'Your microphone is muted',
  recording: 'Your microphone is on',
  responding: 'Asha is speaking',
};

const VOICE_HERO_BODY: Record<RealtimeVoiceStatus, string> = {
  disconnected: 'Tap Asha to start talking with her.',
  connecting: 'Opening a private live voice session…',
  ready: 'Tap Asha to unmute and join the conversation.',
  recording: 'Speak naturally, even while Asha talks. Tap to mute.',
  responding: 'Your mic is muted. Tap Asha to speak at any time.',
};

const COMPOSER_MIC_LABEL: Record<RealtimeVoiceStatus, string> = {
  disconnected: 'Start a voice conversation',
  connecting: 'Connecting…',
  ready: 'Unmute microphone',
  recording: 'Mute microphone',
  responding: 'Unmute microphone',
};

/**
 * Coordinates the live voice session (either floating-host or screen-owned),
 * live transcript captions, microphone controls, and voice hero copy.
 */
export function useLiveVoiceSession({
  compactVoiceLayout,
  onMarkPracticed,
  replaceLiveChatSnapshot,
  responseLanguage,
  setError,
  setVoiceError,
}: UseLiveVoiceSessionOptions) {
  const floatingAsha = useAshaVoiceSession();
  const floatingAshaRef = useRef(floatingAsha);
  useEffect(() => {
    floatingAshaRef.current = floatingAsha;
  }, [floatingAsha]);

  const liveSession = useAshaLiveSession();
  const mountedRef = useRef(true);
  const floatingAvailableRef = useRef(floatingAsha.available);
  useEffect(() => {
    floatingAvailableRef.current = floatingAsha.available;
  }, [floatingAsha.available]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (!floatingAvailableRef.current) resetLiveCorrections();
    };
  }, []);

  const [microphonePhase, setMicrophonePhase] = useState<LiveMicrophonePhase>('idle');
  const [liveAshaTranscript, setLiveAshaTranscript] = useState('');
  const [liveUserTranscript, setLiveUserTranscript] = useState('');
  const [latestCaptionSpeaker, setLatestCaptionSpeaker] = useState<'you' | 'asha' | null>(null);
  const resumedStatus = floatingAsha.available ? floatingAsha.status : 'disconnected';
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeVoiceStatus>(resumedStatus);
  const realtimeStatusRef = useRef<RealtimeVoiceStatus>(resumedStatus);
  const [interruptedReason, setInterruptedReason] = useState<InterruptedReason | null>(null);

  const ownedSnapshotIds = useRef<string[]>([]);
  const snapshotIdsRef = useRef(ownedSnapshotIds);
  const sharedSnapshotIds = floatingAsha.snapshotIds;
  const floatingAvailable = floatingAsha.available;

  useEffect(() => {
    // Point at the provider's id list before listeners are registered. Assigning
    // during render trips the refs rule, and this effect runs before snapshots.
    snapshotIdsRef.current = floatingAvailable ? sharedSnapshotIds : ownedSnapshotIds;
  }, [floatingAvailable, sharedSnapshotIds]);

  const composerMicActionRef = useRef<(() => void) | null>(null);
  const [composerMicActionBound, setComposerMicActionBound] = useState(false);
  const bindComposerMicAction = useCallback((action: (() => void) | null) => {
    composerMicActionRef.current = action;
    setComposerMicActionBound((current) => (action !== null) === current ? current : action !== null);
  }, []);
  const invokeComposerMic = useCallback(() => {
    composerMicActionRef.current?.();
  }, []);

  const realtimeLocked = realtimeStatus !== 'disconnected';
  const realtimeOwnsAudio = realtimeLocked;
  // Missing live URL is a build setup problem, so voice stays off in every build. Typing still works.
  const liveConfigError = liveVoiceConfigError();
  const restingVoiceLayout = !compactVoiceLayout && realtimeStatus === 'disconnected';

  const youCaption = romanizeDevanagari(liveUserTranscript).trim();
  const ashaCaption = romanizeDevanagari(liveAshaTranscript).trim();
  const speechCaption = latestCaptionSpeaker === 'asha' && ashaCaption
    ? { speaker: 'asha' as const, text: ashaCaption }
    : latestCaptionSpeaker === 'you' && youCaption
      ? { speaker: 'you' as const, text: youCaption }
      : ashaCaption
        ? { speaker: 'asha' as const, text: ashaCaption }
        : youCaption
          ? { speaker: 'you' as const, text: youCaption }
          : null;

  const clearLiveCaptions = useCallback(() => {
    setLiveUserTranscript('');
    setLiveAshaTranscript('');
    setLatestCaptionSpeaker(null);
  }, []);

  const clearInterruptedReason = useCallback(() => {
    setInterruptedReason(null);
  }, []);

  const [snapshotReplay] = useState(() => createLiveSnapshotReplay<LiveTranscriptRow[]>());
  const clearLiveVoiceState = useCallback(() => {
    snapshotIdsRef.current.current = [];
    snapshotReplay.clear();
    resetLiveCorrections();
    setLiveUserTranscript('');
    setLiveAshaTranscript('');
    setLatestCaptionSpeaker(null);
    setInterruptedReason(null);
  }, [snapshotReplay]);

  const recordLiveSnapshot = useCallback((rows: LiveTranscriptRow[]) => {
    if (!mountedRef.current) return;
    // Corrections Asha reported on this call ride along on the learner line they belong to.
    const messages = withLiveCorrections(rows.filter((row) => row.text.trim()).map((row): ChatMessage => ({
      id: row.id,
      role: row.speaker,
      text: row.text,
      ...(row.speaker === 'asha' ? { language: responseLanguage } : {}),
    })));
    // The whole snapshot is revisable: late timestamped deltas can merge two
    // provisional rows. Remove prior snapshot IDs so no stale row survives.
    const ids = snapshotIdsRef.current;
    replaceLiveChatSnapshot(ids.current, messages);
    ids.current = messages.map((message) => message.id);
    setLiveUserTranscript([...messages].reverse().find((row) => row.role === 'you')?.text ?? '');
    setLiveAshaTranscript([...messages].reverse().find((row) => row.role === 'asha')?.text ?? '');
    // Row order stays stable while speakers overlap, so the last snapshot row
    // is not the line that just changed. The transcript event chooses the speaker.
    if (messages.some((row) => row.role === 'you')) onMarkPracticed();
  }, [onMarkPracticed, replaceLiveChatSnapshot, responseLanguage]);

  // A correction can arrive after the line it belongs to; redraw the transcript when one does.
  // The floating host does this itself when it owns the call, whether or not this screen is open.
  useEffect(() => {
    if (floatingAvailable) return undefined;
    return subscribeLiveCorrections(() => {
      const rows = snapshotReplay.current();
      if (rows) recordLiveSnapshot(rows);
    });
  }, [floatingAvailable, recordLiveSnapshot, snapshotReplay]);

  const updateRealtimeStatus = useCallback((status: RealtimeVoiceStatus) => {
    const previous = realtimeStatusRef.current;
    realtimeStatusRef.current = status;
    setRealtimeStatus(status);
    if (status === 'disconnected' && previous !== 'disconnected') {
      finishLiveLineChecks();
    }
    if (status === 'recording') setError('');
    if (status === 'connecting' && previous === 'disconnected') {
      setError('');
      snapshotIdsRef.current.current = [];
    }
    if (previous === 'connecting' && status !== 'connecting' && status !== 'disconnected') {
      observe('voice_connection_succeeded');
    }
  }, [setError]);

  const showRealtimeError = useCallback((message: string, details?: RealtimeErrorDetails) => {
    // Turn-level errors (unreadable audio, transcription) also arrive here; only
    // count failures that happen while a connection attempt is in flight.
    const connecting = realtimeStatusRef.current === 'connecting';
    if (connecting) observe('voice_connection_failed');
    // Only a transport failure or timeout before the call started proves there is no
    // connection. Configuration, rejected payloads, microphone, and peer errors keep their copy.
    const offline = connecting && (details?.kind === 'network' || details?.kind === 'timeout');
    setVoiceError(offline ? LIVE_OFFLINE_MESSAGE : message);
  }, [setVoiceError]);

  // Interrupted sessions keep their transcript on screen with a note that it is saved.
  const handleSessionEvent = useCallback((event: AshaSessionEvent) => {
    if (!mountedRef.current) return;
    if (event.type === 'starting') setInterruptedReason(null);
    if (event.type === 'ended' && (event.reason === 'connection_lost' || event.reason === 'backgrounded')) setInterruptedReason(event.reason);
  }, []);

  // When this screen owns the voice hook (no floating host), it is the one writer of the session log.
  const recordOwnedSnapshot = useCallback((rows: LiveTranscriptRow[]) => {
    logAshaSessionSnapshot(rows);
    snapshotReplay.remember(rows);
    recordLiveSnapshot(rows);
  }, [recordLiveSnapshot, snapshotReplay]);

  const recordOwnedSessionEvent = useCallback((event: AshaSessionEvent) => {
    logAshaSessionEvent(event, responseLanguage);
    handleSessionEvent(event);
  }, [handleSessionEvent, responseLanguage]);

  // Delete Bolo data ends the owned call as `data_deleted` before it removes the log.
  const ownedDisconnectRef = useRef<((reason?: AshaSessionEndReason) => void) | null>(null);
  const unregisterLiveCallEnderRef = useRef<(() => void) | null>(null);
  const bindOwnedDisconnect = useCallback((disconnect: ((reason?: AshaSessionEndReason) => void) | null) => {
    ownedDisconnectRef.current = disconnect;
    unregisterLiveCallEnderRef.current?.();
    unregisterLiveCallEnderRef.current = disconnect ? registerLiveCallEnder(disconnect) : null;
  }, []);

  const endVoiceCall = useCallback(() => {
    if (floatingAshaRef.current.available && floatingAshaRef.current.voice) {
      floatingAshaRef.current.voice.disconnect('user_ended');
      return;
    }
    ownedDisconnectRef.current?.('user_ended');
  }, []);

  const disconnectFloatingIfNotMinimized = useCallback(() => {
    const floating = floatingAshaRef.current;
    // Minimizing sets a ref before the next paint, so this still sees it.
    if (floating.available && floating.voice && !isFloatingAshaMinimized()) floating.voice.disconnect();
  }, []);

  const updateLiveTranscript = useCallback((update: RealtimeTranscriptUpdate) => {
    if (update.speaker === 'asha') setLiveAshaTranscript(update.text);
    else setLiveUserTranscript(update.text);
    if (update.text.trim()) setLatestCaptionSpeaker(update.speaker);
  }, []);

  return {
    bindComposerMicAction,
    bindOwnedDisconnect,
    clearInterruptedReason,
    clearLiveCaptions,
    clearLiveVoiceState,
    composerMicActionBound,
    composerMicLabel: COMPOSER_MIC_LABEL[realtimeStatus],
    disconnectFloatingIfNotMinimized,
    endVoiceCall,
    floatingAsha,
    handleSessionEvent,
    interruptedReason,
    invokeComposerMic,
    liveConfigError,
    liveSession,
    microphonePhase,
    realtimeLocked,
    realtimeOwnsAudio,
    realtimeStatus,
    realtimeStatusRef,
    recordLiveSnapshot,
    recordOwnedSessionEvent,
    recordOwnedSnapshot,
    restingVoiceLayout,
    setMicrophonePhase,
    showRealtimeError,
    speechCaption,
    updateLiveTranscript,
    updateRealtimeStatus,
    voiceHeroBody: VOICE_HERO_BODY[realtimeStatus],
    voiceHeroTitle: VOICE_HERO_TITLE[realtimeStatus],
  };
}
