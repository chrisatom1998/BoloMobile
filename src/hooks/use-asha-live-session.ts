import { useCallback, useEffect, useRef } from 'react';

import type { LiveSessionSetup } from '@/hooks/use-realtime-conversation';
import { showAppAlert } from '@/lib/app-alert';
import { logAshaSessionTool } from '@/lib/asha-session-log-store';
import { dueLessonTargets, introductionName } from '@/lib/lesson-review';
import { addLiveCorrection, resetLiveCorrections } from '@/lib/live-corrections';
import { startLiveLineChecks } from '@/lib/live-line-checks';
import { buildLiveSessionContext, type LiveToolEnvironment, type LiveToolSnapshot } from '@/lib/live-tools';
import { dateKey, SAVED_PHRASES_FULL_MESSAGE, SAVED_PHRASES_FULL_TITLE } from '@/lib/storage';
import { prepareSavedPhraseFromText } from '@/services/bolo-api';
import { useAppState } from '@/state/app-state';
import type { SavedPhrase } from '@/state/app-state-types';

type AppStateValue = ReturnType<typeof useAppState>;

export function liveToolSnapshot(state: AppStateValue, round: number | null = 0): LiveToolSnapshot {
  const today = state.practice.date === dateKey();
  const due = state.aiConsent && round !== null ? dueLessonTargets(state.sceneProgress, state.phraseReviews).slice(0, 3) : [];
  const review = round !== null && due.length ? due[round % due.length] : undefined;
  return {
    ...(review ? { review } : {}),
    profile: state.learnerProfile,
    phrases: state.phrases.filter(({ hi }) => {
      const name = introductionName(hi);
      return !name || (state.aiConsent && state.learnerProfile.ashaNamePlayback && name === state.learnerProfile.displayName);
    }),
    sceneProgress: state.sceneProgress,
    streak: state.streak,
    practiceSecondsToday: today ? state.practice.seconds : 0,
    liveDoneToday: today && state.practice.liveDone,
    duePhraseCount: state.duePhrases.length,
  };
}

/** Asks the learner in the app before Asha saves a phrase. Resolves false if they decline or the session ends first. */
export function confirmPhraseSave(phrase: SavedPhrase, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }
    let settled = false;
    const finish = (approved: boolean) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      resolve(approved);
    };
    const onAbort = () => finish(false);
    signal.addEventListener('abort', onAbort);
    showAppAlert(
      'Save this phrase?',
      `${phrase.hi}\n${phrase.latin}\n${phrase.en}`,
      [
        { text: 'Not now', style: 'cancel', onPress: () => finish(false) },
        { text: 'Save', onPress: () => finish(true) },
      ],
      { cancelable: true, onDismiss: () => finish(false) },
    );
  });
}

/** Builds the tool environment against the latest app state held in `stateRef`. */
export function createAshaToolEnvironment(stateRef: { readonly current: AppStateValue }, round: number | null = 0): LiveToolEnvironment {
  return {
    getSnapshot: () => liveToolSnapshot(stateRef.current, round),
    // The same preparation path the transcript Save sheet uses: canonical
    // Devanagari is kept as-is, known lesson phrases resolve locally, and
    // anything else is prepared by the Bolo service.
    preparePhrase: ({ originalText, devanagari }, signal) => prepareSavedPhraseFromText({ clientId: stateRef.current.clientId, text: devanagari ?? originalText }, signal),
    confirmSave: confirmPhraseSave,
    savePhrase: async (phrase) => {
      const result = await stateRef.current.togglePhrase(phrase);
      if (result === 'full') {
        // Nothing was saved or evicted; the learner just agreed to save, so say why it did not happen.
        showAppAlert(SAVED_PHRASES_FULL_TITLE, SAVED_PHRASES_FULL_MESSAGE);
        return false;
      }
      const saved = result === 'saved';
      // The session log remembers what Asha changed, once the change is stored.
      if (saved) logAshaSessionTool({ savedPhrase: phrase.hi });
      return saved;
    },
    recordLessonPractice: (lessonId) => {
      const current = stateRef.current;
      // Mark the lesson as practiced without moving its resume point or
      // counting a scored completion, and record today's live practice.
      current.checkpointScene(lessonId, current.sceneProgress[lessonId]?.lastBeatIndex ?? 0);
      current.markLiveTurn();
      logAshaSessionTool({ lessonId });
    },
    showCorrection: addLiveCorrection,
  };
}

/** Supplies Asha's live session mode, lesson context, and client tool environment. */
export function useAshaLiveSession() {
  const state = useAppState();
  const stateRef = useRef(state);
  const reviewRound = useRef(0);
  useEffect(() => { stateRef.current = state; });
  return useCallback((continuingChat = false): LiveSessionSetup => {
    // Each call starts with no corrections from the one before it.
    resetLiveCorrections();
    // Asha does not always report a correction she gives aloud, so each spoken turn is also checked for one.
    startLiveLineChecks({ clientId: stateRef.current.clientId });
    // The chat microphone continues the current subject. Exclude the automatic
    // review from both the initial context and later tool calls in this case.
    const round = continuingChat ? null : reviewRound.current;
    const snapshot = liveToolSnapshot(stateRef.current, round);
    if (snapshot.review) reviewRound.current += 1;
    return {
      ...buildLiveSessionContext(snapshot),
      toolEnvironment: createAshaToolEnvironment(stateRef, round),
    };
  }, []);
}
