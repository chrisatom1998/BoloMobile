import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { showAppAlert } from '@/lib/app-alert';
import { findAshaSessionIdForRow } from '@/lib/asha-session-log-store';
import { classifyOutboxError, outboxRetryAfterMs, syncOutbox, useSyncOutbox, type OutboxEntry } from '@/lib/sync-outbox';
import { reportGeneratedMessage, type ReportReason } from '@/services/bolo-api';
import type { ChatMessage } from '@/state/app-state-types';

type UseLiveReportingOptions = {
  chatHistory: readonly ChatMessage[];
  clientId: string;
};

/** Manages generated-reply reporting, offline outbox queuing, and retry/discard actions for LiveScreen. */
export function useLiveReporting({ chatHistory, clientId }: UseLiveReportingOptions) {
  const [reported, setReported] = useState<Set<string>>(new Set());
  const [pendingReports, setPendingReports] = useState<Set<string>>(new Set());
  const mountedRef = useRef(true);
  const reportControllersRef = useRef<Map<string, AbortController>>(new Map());
  const outboxEntries = useSyncOutbox();

  // Reports waiting in the sync outbox, by the reply they belong to.
  const queuedReports = useMemo(() => {
    const byMessage = new Map<string, OutboxEntry>();
    for (const entry of outboxEntries) {
      if (entry.kind === 'report_message' && entry.payload.messageId) byMessage.set(entry.payload.messageId, entry);
    }
    return byMessage;
  }, [outboxEntries]);

  // Queued reports whose reply is no longer on screen (cleared chat, an earlier
  // session) still need their Retry and Discard actions somewhere.
  const unassociatedReports = useMemo(
    () => outboxEntries.filter((entry) => !entry.payload.messageId || !chatHistory.some((message) => message.id === entry.payload.messageId)),
    [chatHistory, outboxEntries],
  );

  // Only the outbox's explicit delivery says a queued report was received; an entry
  // that disappears through Discard, consent withdrawal, or Delete Bolo data was not.
  // The provider announces the delivery once for the whole app; this only marks the row.
  useEffect(() => syncOutbox.subscribeDelivered((entry) => {
    const messageId = entry.payload.messageId;
    if (!messageId || !mountedRef.current) return;
    setReported((existing) => (existing.has(messageId) ? existing : new Set([...existing, messageId])));
  }), []);

  useEffect(() => {
    mountedRef.current = true;
    const reportControllers = reportControllersRef.current;
    return () => {
      mountedRef.current = false;
      reportControllers.forEach((controller) => controller.abort());
      reportControllers.clear();
    };
  }, []);

  const report = useCallback((message: ChatMessage) => {
    const submit = (reason: ReportReason) => void (async () => {
      // The controller map is the in-flight record, so it also guards against a
      // duplicate submission before the pending state has committed.
      if (reportControllersRef.current.has(message.id) || reported.has(message.id)) return;
      const controller = new AbortController();
      // Captured before the first attempt: if Bolo data is deleted or consent is withdrawn
      // while this request is pending, the outbox refuses to queue the report afterwards.
      const outboxGeneration = syncOutbox.generation();
      reportControllersRef.current.set(message.id, controller);
      if (mountedRef.current) setPendingReports((current) => new Set(current).add(message.id));
      try {
        await reportGeneratedMessage({ clientId, message: message.text, reason }, controller.signal);
        if (!mountedRef.current || controller.signal.aborted) return;
        setReported((current) => new Set(current).add(message.id));
        showAppAlert('Report received', 'Thank you. This reply was sent for review.');
      } catch (cause) {
        if (!mountedRef.current || controller.signal.aborted) return;
        // No connection: keep the report on the device and let the outbox send it later.
        // The session association and row id stay local; neither is ever sent.
        if (classifyOutboxError(cause) === 'transient') {
          const sessionId = findAshaSessionIdForRow(message.id);
          // A 429 Retry-After from this attempt travels with the report so the outbox waits it out.
          const retryAfterMs = outboxRetryAfterMs(cause);
          const queued = await syncOutbox.enqueue({ kind: 'report_message', ...(sessionId ? { sessionId } : {}), payload: { message: message.text, reason, messageId: message.id } }, { generation: outboxGeneration, ...(retryAfterMs ? { retryAfterMs } : {}) }).then(() => true, () => false);
          if (!mountedRef.current) return;
          if (queued) {
            showAppAlert('Report saved', 'It will be sent when you’re back online.');
            return;
          }
        }
        showAppAlert('Could not send report', cause instanceof Error ? cause.message : 'Please try again.');
      } finally {
        if (reportControllersRef.current.get(message.id) === controller) reportControllersRef.current.delete(message.id);
        if (mountedRef.current) {
          setPendingReports((current) => {
            if (!current.has(message.id)) return current;
            const next = new Set(current);
            next.delete(message.id);
            return next;
          });
        }
      }
    })();
    showAppAlert('Report Asha’s reply', 'Choose the main problem.', [
      { text: 'Unsafe or inappropriate', onPress: () => submit('unsafe_or_inappropriate') },
      { text: 'Incorrect or misleading', onPress: () => submit('incorrect_or_misleading') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [clientId, reported]);

  const retryReport = useCallback((entryId: string) => {
    void syncOutbox.retry(entryId);
  }, []);

  const discardReport = useCallback((entryId: string) => {
    void syncOutbox.discard(entryId);
  }, []);

  return {
    discardReport,
    pendingReports,
    queuedReports,
    report,
    reported,
    retryReport,
    unassociatedReports,
  };
}
