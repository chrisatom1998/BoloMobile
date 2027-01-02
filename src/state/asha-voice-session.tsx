import { useRouter, type Href } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentProps, type MutableRefObject, type PropsWithChildren } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { FullWindowOverlay } from 'react-native-screens';

import type { FloatingAshaBubble } from '@/components/floating-asha-bubble';
import type { RealtimeErrorDetails } from '@/components/realtime-voice-button';
import type { LiveTranscriptRow, RealtimeTranscriptUpdate, RealtimeVoiceStatus } from '@/hooks/use-realtime-conversation';
import { archiveAshaChat } from '@/lib/asha-chat-archive-store';
import type { AshaSessionEndReason, AshaSessionEvent } from '@/lib/asha-session-log';
import { ensureAshaSessionLogLoaded, logAshaSessionEvent, logAshaSessionSnapshot, registerLiveCallEnder } from '@/lib/asha-session-log-store';
import { floatingAshaEnabled } from '@/lib/floating-asha';
import { createLiveSnapshotReplay, subscribeLiveCorrections, withLiveCorrections } from '@/lib/live-corrections';
import { finishLiveLineChecks } from '@/lib/live-line-checks';
import { useAppState } from '@/state/app-state';
import type { AshaResponseLanguage, ChatMessage } from '@/state/app-state-types';

export type AshaVoiceControls = {
  disconnect: (reason?: AshaSessionEndReason) => void;
  finishTurn: () => void | Promise<void>;
  startTurn: () => Promise<void>;
  status: RealtimeVoiceStatus;
  microphoneEnabled: boolean;
  isPlaying: boolean;
};

export type AshaVoiceListeners = {
  onError?: (message: string, details?: RealtimeErrorDetails) => void;
  onConnectionStart?: (signal: AbortSignal) => void | Promise<void>;
  /** Earlier chat rows a call continuing the current chat sends as context. */
  getHistory?: () => { role: 'you' | 'asha'; text: string }[] | undefined;
  onSessionEvent?: (event: AshaSessionEvent) => void;
  onTranscriptChange?: (update: RealtimeTranscriptUpdate) => void;
  onTranscriptSnapshot?: (rows: LiveTranscriptRow[]) => void;
};

export type AshaVoiceSession = {
  /** Shared session is mounted. The Asha screen should use `voice` instead of its own. */
  available: boolean;
  minimized: boolean;
  status: RealtimeVoiceStatus;
  isPlaying: boolean;
  voice: AshaVoiceControls | null;
  /**
   * IDs of the revisable live transcript rows. Owned here so leaving Asha's
   * screen does not forget which rows a later snapshot must replace.
   */
  snapshotIds: MutableRefObject<string[]>;
  minimize: () => void;
  expand: () => void;
  endSession: () => void;
  setListeners: (listeners: AshaVoiceListeners | null) => void;
};

const inactiveSnapshotIds: MutableRefObject<string[]> = { current: [] };

const inactiveSession: AshaVoiceSession = {
  available: false,
  minimized: false,
  status: 'disconnected',
  isPlaying: false,
  voice: null,
  snapshotIds: inactiveSnapshotIds,
  minimize: () => {},
  expand: () => {},
  endSession: () => {},
  setListeners: () => {},
};

/** Synchronous minimized flag so leaving Asha cannot disconnect a session that was just minimized. */
const minimizedNow = { current: false };

export function isFloatingAshaMinimized() {
  return minimizedNow.current;
}

const AshaVoiceSessionContext = createContext<AshaVoiceSession>(inactiveSession);

export function useAshaVoiceSession() {
  return useContext(AshaVoiceSessionContext);
}

function messagesFromRows(rows: LiveTranscriptRow[], responseLanguage: AshaResponseLanguage): ChatMessage[] {
  return rows.filter((row) => row.text.trim()).map((row) => ({
    id: row.id,
    role: row.speaker,
    text: row.text,
    ...(row.speaker === 'asha' ? { language: responseLanguage } : {}),
  }));
}

function FloatingAshaBubbleSlot(props: ComponentProps<typeof FloatingAshaBubble>) {
  // Loaded only while the bubble is on screen, so root layout tests never import it.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { FloatingAshaBubble: Bubble } = require('@/components/floating-asha-bubble') as typeof import('@/components/floating-asha-bubble');
  return <Bubble {...props} />;
}

/**
 * Only the iOS overlay creates a separate window that needs its own gesture root.
 * On Android a second full-screen gesture root intercepts the native tab bar.
 * The bubble itself is absolutely positioned inside the existing app root.
 */
function FloatingAshaLayer({ children }: PropsWithChildren) {
  if (Platform.OS !== 'ios') return <>{children}</>;
  return (
    <FullWindowOverlay>
      <GestureHandlerRootView pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        {children}
      </GestureHandlerRootView>
    </FullWindowOverlay>
  );
}

function FloatingAshaRouter({ navigateRef }: { navigateRef: MutableRefObject<() => void> }) {
  const router = useRouter();
  useEffect(() => {
    navigateRef.current = () => {
      router.navigate('/live' as Href);
    };
  }, [navigateRef, router]);
  return null;
}

function AshaVoiceSessionHost({
  listenersRef,
  onVoice,
  snapshotIds,
}: {
  listenersRef: MutableRefObject<AshaVoiceListeners | null>;
  onVoice: (voice: AshaVoiceControls) => void;
  snapshotIds: MutableRefObject<string[]>;
}) {
  // Loaded inside the host so the root layout test never evaluates expo-audio.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useAshaLiveSession } = require('@/hooks/use-asha-live-session') as typeof import('@/hooks/use-asha-live-session');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useRealtimeConversation } = require('@/hooks/use-realtime-conversation') as typeof import('@/hooks/use-realtime-conversation');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { observe } = require('@/lib/observability') as typeof import('@/lib/observability');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { stopSpeaking } = require('@/lib/speech') as typeof import('@/lib/speech');
  const app = useAppState();
  const liveSession = useAshaLiveSession();
  const previousStatusRef = useRef<RealtimeVoiceStatus>('disconnected');
  // The provider owns this ref for the life of the session. Keep a local Ref so
  // transcript updates can write it without treating the prop as immutable.
  const snapshotIdsRef = useRef(snapshotIds);
  const appRef = useRef(app);
  useEffect(() => {
    appRef.current = app;
  }, [app]);

  const persistSnapshot = useCallback((rows: LiveTranscriptRow[]) => {
    const current = appRef.current;
    // Corrections Asha reported on this call are saved on the learner line they belong to.
    const messages = withLiveCorrections(messagesFromRows(rows, current.learnerProfile.responseLanguage));
    const ids = snapshotIdsRef.current;
    current.replaceLiveChatSnapshot(ids.current, messages);
    ids.current = messages.map((message) => message.id);
    if (messages.some((message) => message.role === 'you')) current.markLiveTurn();
  }, []);

  // The Asha screen draws the transcript while it is open; otherwise this host saves it.
  const routeSnapshot = useCallback((rows: LiveTranscriptRow[]) => {
    const listener = listenersRef.current?.onTranscriptSnapshot;
    if (listener) listener(rows);
    else persistSnapshot(rows);
  }, [listenersRef, persistSnapshot]);
  // A correction can arrive after the last transcript change of a call, so redraw
  // or save this call's latest rows when one does, even with the Asha screen closed.
  const [snapshotReplay] = useState(() => createLiveSnapshotReplay<LiveTranscriptRow[]>());
  useEffect(() => subscribeLiveCorrections(() => {
    const rows = snapshotReplay.current();
    if (rows) routeSnapshot(rows);
  }), [routeSnapshot, snapshotReplay]);

  const voice = useRealtimeConversation({
    clientId: app.clientId,
    enabled: app.aiConsent,
    responseLanguage: app.learnerProfile.responseLanguage,
    liveSession,
    onConnectionStart: async (signal) => {
      // A record left active by a killed app must be recovered and saved before
      // this connection can create a new active record.
      await ensureAshaSessionLogLoaded();
      if (signal.aborted) return;
      const start = listenersRef.current?.onConnectionStart;
      if (start) return start(signal);
      // A call outside the Asha tab also needs a durable copy of the open
      // chat before the first caption can replace it.
      const messages = appRef.current.chatHistory;
      const clearCurrent = () => signal.aborted
        ? Promise.resolve(false)
        : appRef.current.clearChatHistory(messages);
      const saved = await (messages.length === 0 ? clearCurrent() : archiveAshaChat(messages, clearCurrent));
      if (signal.aborted) return;
      if (!saved) {
        throw new Error('Bolo could not save your previous chat. Please try again.');
      }
      snapshotIdsRef.current.current = [];
    },
    getHistory: () => listenersRef.current?.getHistory?.(),
    onError: (message: string, details?: RealtimeErrorDetails) => listenersRef.current?.onError?.(message, details),
    // This host owns the hook, so it alone writes the session log; the screen only listens.
    onSessionEvent: (event) => {
      logAshaSessionEvent(event, appRef.current.learnerProfile.responseLanguage);
      listenersRef.current?.onSessionEvent?.(event);
    },
    onTranscriptChange: (update) => listenersRef.current?.onTranscriptChange?.(update),
    onTranscriptSnapshot: (rows) => {
      logAshaSessionSnapshot(rows);
      snapshotReplay.remember(rows);
      routeSnapshot(rows);
    },
  });

  // Delete Bolo data ends this call as `data_deleted` before it removes the log.
  useEffect(() => registerLiveCallEnder(voice.disconnect), [voice.disconnect]);

  useEffect(() => {
    onVoice({
      disconnect: voice.disconnect,
      finishTurn: voice.finishTurn,
      startTurn: voice.startTurn,
      status: voice.status,
      microphoneEnabled: voice.microphoneEnabled,
      isPlaying: voice.isPlaying,
    });
  }, [onVoice, voice.disconnect, voice.finishTurn, voice.isPlaying, voice.microphoneEnabled, voice.startTurn, voice.status]);

  useEffect(() => {
    const status = voice.status;
    const previous = previousStatusRef.current;
    previousStatusRef.current = status;
    if (status === 'disconnected' && previous !== 'disconnected') {
      finishLiveLineChecks();
    }
    if (listenersRef.current) return;
    if (previous === 'connecting' && status !== 'connecting' && status !== 'disconnected') {
      observe('voice_connection_succeeded');
      void stopSpeaking();
    }
  }, [listenersRef, observe, stopSpeaking, voice.status]);

  return null;
}

function EnabledAshaVoiceSession({ children }: PropsWithChildren) {
  const app = useAppState();
  const ready = Boolean(app.hydrated && app.clientId && app.clientId !== 'loading-client');
  const [minimized, setMinimized] = useState(false);
  const [voice, setVoice] = useState<AshaVoiceControls | null>(null);
  const snapshotIds = useRef<string[]>([]);
  const listenersRef = useRef<AshaVoiceListeners | null>(null);
  const navigateRef = useRef<() => void>(() => {});
  const voiceRef = useRef(voice);
  const aiConsentRef = useRef(app.aiConsent);
  const canMinimize = Boolean(app.aiConsent && voice && voice.status !== 'disconnected');
  if (minimized && !canMinimize) {
    setMinimized(false);
  }
  const effectiveMinimized = minimized && canMinimize;
  useEffect(() => {
    voiceRef.current = voice;
  }, [voice]);
  useEffect(() => {
    aiConsentRef.current = app.aiConsent;
  }, [app.aiConsent]);
  useEffect(() => {
    if (!canMinimize) minimizedNow.current = false;
  }, [canMinimize]);

  const setListeners = useCallback((listeners: AshaVoiceListeners | null) => {
    listenersRef.current = listeners;
  }, []);
  const minimize = useCallback(() => {
    if (!aiConsentRef.current || !voiceRef.current || voiceRef.current.status === 'disconnected') return;
    minimizedNow.current = true;
    setMinimized(true);
  }, []);
  const expand = useCallback(() => {
    minimizedNow.current = false;
    setMinimized(false);
    navigateRef.current();
  }, []);
  const endSession = useCallback(() => {
    voiceRef.current?.disconnect();
    minimizedNow.current = false;
    setMinimized(false);
  }, []);

  const value = useMemo<AshaVoiceSession>(() => {
    if (!ready) return inactiveSession;
    return {
      available: true,
      minimized: effectiveMinimized,
      status: voice?.status ?? 'disconnected',
      isPlaying: voice?.isPlaying ?? false,
      voice,
      snapshotIds,
      minimize,
      expand,
      endSession,
      setListeners,
    };
  }, [effectiveMinimized, endSession, expand, minimize, ready, setListeners, snapshotIds, voice]);

  return (
    <AshaVoiceSessionContext.Provider value={value}>
      <View style={{ flex: 1 }}>
        {children}
        {ready ? <AshaVoiceSessionHost listenersRef={listenersRef} onVoice={setVoice} snapshotIds={snapshotIds} /> : null}
        {ready ? <FloatingAshaRouter navigateRef={navigateRef} /> : null}
        {ready && effectiveMinimized ? (
          // iOS: a separate window above the native tab bar and stack, so the bubble stays on top
          // across tab switches and receives its own touches. It needs its own gesture root.
          <FloatingAshaLayer>
            <FloatingAshaBubbleSlot
              isPlaying={voice?.isPlaying ?? false}
              onEnd={endSession}
              onExpand={expand}
              status={voice?.status ?? 'disconnected'}
            />
          </FloatingAshaLayer>
        ) : null}
      </View>
    </AshaVoiceSessionContext.Provider>
  );
}

export function AshaVoiceSessionProvider({ children }: PropsWithChildren) {
  if (!floatingAshaEnabled) {
    return <AshaVoiceSessionContext.Provider value={inactiveSession}>{children}</AshaVoiceSessionContext.Provider>;
  }
  return <EnabledAshaVoiceSession>{children}</EnabledAshaVoiceSession>;
}
