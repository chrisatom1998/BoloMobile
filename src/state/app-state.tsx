import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { suspendAiProcessing } from '@/lib/ai-consent-runtime';
import { showAppAlert } from '@/lib/app-alert';
import { canClearBrowserData, canUseBrowserData, runWithBrowserData, subscribeToBrowserDataDeletion } from '@/lib/browser-data-deletion';
import { cancelPendingChatRequests } from '@/lib/chat-requests';
import { clearSpeechCache } from '@/lib/speech';
import { deleteAllAshaChats } from '@/lib/asha-chat-archive-store';
import { deleteAllAshaSessions, endLiveCallForDataDeletion, startAshaSessionRetention } from '@/lib/asha-session-log-store';
import { resetLiveCorrections } from '@/lib/live-corrections';
import { cancelFinishedLiveLineChecks, stopLiveLineChecks } from '@/lib/live-line-checks';
import { deletePronunciationProgress, restorePronunciationProgress } from '@/lib/pronunciation-progress-store';
import { isSensitiveEnvelope, revealSensitiveValue, sealSensitiveValue } from '@/lib/sensitive-storage';
import { dueReviewPhrases } from '@/lib/learning';
import { lessonReviewKey, lessonTargets, practiceLessonTarget, readLessonReviews, retireLessonTarget, reviewSchedule, updateLessonTargets } from '@/lib/lesson-review';
import { clearSavedLiveDiagnostics } from '@/lib/live-diagnostics';
import { clearObservability, observe } from '@/lib/observability';
import { cancelPracticeReminder } from '@/lib/practice-reminder';
import { restorableProgressKeys, type RestorableProgress } from '@/lib/progress-backup';
import { updatePracticeWidget } from '@/lib/practice-widget';
import { syncOutbox } from '@/lib/sync-outbox';
import {
  appendChatHistory,
  replaceChatHistorySnapshot,
  calculateStreak,
  createAiConsentRecord,
  dateKey,
  defaultLearnerProfile,
  defaultPhraseReview,
  nextDate,
  defaultReminderSettings,
  defaultSceneProgress,
  emptyPractice,
  MAX_DAILY_PRACTICE_SECONDS,
  MAX_SAVED_PHRASES,
  sanitizeClientId,
  sanitizeAiConsent,
  sanitizeChatHistory,
  sanitizeGoal,
  sanitizeLearnerProfile,
  sanitizeMotionPreference,
  sanitizePhrases,
  sanitizePractice,
  sanitizePracticeHistory,
  sanitizeReminder,
  sanitizeSceneProgress,
  sanitizeStreakDays,
  storageEntries,
  storageKeys,
  type PersistedState,
} from '@/lib/storage';
import type { ChatMessage, LearnerProfile, MotionPreference, ReminderSettings, SavedPhrase, SceneAttempt } from '@/state/app-state-types';

type PersistedKey = keyof typeof storageKeys;
const learningKeys = new Set<PersistedKey>(restorableProgressKeys);

type SceneCompletion = {
  attemptId?: string;
  score: number;
  correct: number;
  total: number;
  weakPhrases: string[];
};

type AppStateSlices = Omit<PersistedState, 'aiConsent'> & {
  aiConsent: boolean;
  aiConsentWithdrawal: 'saving' | 'failed' | null;
  hydrated: boolean;
  loadFailure: 'progress' | 'chat' | null;
  streak: number;
  duePhrases: SavedPhrase[];
  reviewStreak: number;
};

type AppActions = {
  retryLoad: () => void;
  removeUnreadableChat: () => Promise<void>;
  setGoal: (goal: 5 | 10 | 15) => void;
  /** Resolves true once the completed profile is stored, false if the write failed and was rolled back. */
  completeOnboarding: (profile: Omit<LearnerProfile, 'completed'>, goal: 5 | 10 | 15) => Promise<boolean>;
  updateLearnerProfile: (profile: Partial<Omit<LearnerProfile, 'completed'>>) => void;
  /**
   * Resolves 'saved' or 'removed' once the change is stored, 'full' when a new
   * phrase was refused because MAX_SAVED_PHRASES are already saved (nothing
   * changes), or 'failed' if the write failed and was rolled back.
   */
  togglePhrase: (phrase: SavedPhrase) => Promise<TogglePhraseResult>;
  removePhrase: (hi: string) => void;
  checkpointScene: (sceneId: string, nextBeatIndex: number, attempt?: SceneAttempt) => void;
  markSceneComplete: (sceneId: string, seconds: number, result?: SceneCompletion) => void;
  reviewPhrase: (hi: string, remembered: boolean) => void;
  fixLessonPhrase: (hi: string) => void;
  markLiveTurn: (seconds?: number) => void;
  addPracticeSeconds: (seconds: number) => void;
  /** Resolves true only once the added messages are stored on this device. */
  appendChatMessages: (messages: ChatMessage[]) => Promise<boolean>;
  /** Switches to a saved chat only if the open chat still matches the archived snapshot. */
  reopenChat: (expected: ChatMessage[], messages: ChatMessage[]) => Promise<boolean>;
  replaceLiveChatSnapshot: (previousIds: string[], messages: ChatMessage[]) => void;
  /** Resolves true only once the cleared history is stored on this device. */
  clearChatHistory: (expected?: ChatMessage[]) => Promise<boolean>;
  setAiConsent: (consent: boolean) => Promise<boolean>;
  setReminder: (reminder: ReminderSettings) => Promise<boolean>;
  setMotionPreference: (preference: MotionPreference) => void;
  restoreProgress: (progress: RestorableProgress) => Promise<boolean>;
  clearAllData: () => Promise<void>;
};

export type TogglePhraseResult = 'saved' | 'removed' | 'full' | 'failed';

export const REVIEW_PRACTICE_SECONDS = 15;

type AppStateValue = AppStateSlices & AppActions;

const initialState: PersistedState = {
  phrases: [],
  goal: 10,
  practice: emptyPractice(),
  streakDays: [],
  clientId: 'loading-client',
  aiConsent: null,
  chatHistory: [],
  learnerProfile: defaultLearnerProfile(),
  sceneProgress: {},
  phraseReviews: {},
  practiceHistory: [],
  reviewStreakDays: [],
  reminder: defaultReminderSettings(),
  motionPreference: 'gentle',
};

const AppStateContext = createContext<AppStateSlices | null>(null);
const AppActionsContext = createContext<AppActions | null>(null);

function currentPractice(state: PersistedState) {
  return state.practice.date === dateKey() ? state.practice : emptyPractice();
}

function completedToday(practice: PersistedState['practice']) {
  return practice.chaiDone || practice.liveDone || practice.seconds > 0;
}

function withRecordedDay(days: string[], practice: PersistedState['practice']) {
  if (!completedToday(practice)) return days;
  return [...new Set([...days, practice.date])].sort().slice(-400);
}

function cappedPracticeSeconds(currentSeconds: number, requestedSeconds: number) {
  const current = Math.min(MAX_DAILY_PRACTICE_SECONDS, Math.max(0, Math.round(currentSeconds)));
  const increment = Number.isFinite(requestedSeconds) ? Math.max(0, Math.round(requestedSeconds)) : 0;
  const next = Math.min(MAX_DAILY_PRACTICE_SECONDS, current + increment);
  return { added: next - current, total: next };
}

function updatePracticeHistory(
  history: PersistedState['practiceHistory'],
  updates: Partial<Omit<PersistedState['practiceHistory'][number], 'date'>>,
) {
  const today = dateKey();
  const existing = history.find((day) => day.date === today) ?? { date: today, seconds: 0, correct: 0, answers: 0, reviews: 0 };
  const next = {
    ...existing,
    seconds: Math.min(24 * 60 * 60, existing.seconds + Math.max(0, Math.round(updates.seconds ?? 0))),
    correct: existing.correct + Math.max(0, Math.round(updates.correct ?? 0)),
    answers: existing.answers + Math.max(0, Math.round(updates.answers ?? 0)),
    reviews: existing.reviews + Math.max(0, Math.round(updates.reviews ?? 0)),
  };
  return [...history.filter((day) => day.date !== today), next].sort((a, b) => a.date.localeCompare(b.date)).slice(-90);
}

async function secureStoredEntries(entries: [string, string][]): Promise<[string, string][]> {
  return Promise.all(entries.map(async ([key, value]) => (
    // An empty browser chat contains no sensitive data and needs no encryption
    // key. Clearing it must work even in a browser with no key or Web Locks.
    key === storageKeys.chatHistory && !(Platform.OS === 'web' && value === '[]')
      ? [key, await sealSensitiveValue(AsyncStorage, value)]
      : [key, value]
  )));
}

async function persistState(state: PersistedState, keys: PersistedKey[]) {
  const entries = await secureStoredEntries(storageEntries(state, keys));
  await runWithBrowserData(() => AsyncStorage.multiSet(entries));
}

class RestoreRollbackError extends Error {}

// Native multiSet can fail after writing some keys. Take the snapshot while
// both write queues are held, including which keys did not previously exist.
async function writeRestoredEntries(entries: [string, string][]) {
  const before = await AsyncStorage.multiGet(entries.map(([key]) => key));
  try {
    await runWithBrowserData(() => AsyncStorage.multiSet(entries));
  } catch (failure) {
    if (!canUseBrowserData()) throw failure;
    const previous: [string, string][] = [];
    const absent: string[] = [];
    for (const [key, value] of before) {
      if (value === null) absent.push(key);
      else previous.push([key, value]);
    }
    const removed = await Promise.allSettled(absent.map((key) => runWithBrowserData(() => AsyncStorage.removeItem(key))));
    const written = await Promise.allSettled(previous.map(([key, value]) => runWithBrowserData(() => AsyncStorage.setItem(key, value))));
    if ([...removed, ...written].some((result) => result.status === 'rejected')) throw new RestoreRollbackError();
    throw failure;
  }
}

async function readStoredChat(raw: string | null): Promise<string | null> {
  if (raw == null) return null;
  if (Platform.OS === 'web' && raw === '[]') return raw;
  if (!isSensitiveEnvelope(raw)) {
    try {
      const sealed = await sealSensitiveValue(AsyncStorage, raw);
      await runWithBrowserData(() => AsyncStorage.setItem(storageKeys.chatHistory, sealed));
    } catch (error) {
      if (canUseBrowserData()) console.warn('Bolo could not encrypt saved chat.', error);
    }
    return raw;
  }
  // A locked keychain does not mean the learner has no messages. Let the
  // startup screen offer another read before any new chat can overwrite them.
  return revealSensitiveValue(raw, AsyncStorage);
}

function reportPersistenceFailure(error: unknown, message = 'Your last change was not saved and has been restored. Check available storage and try again.') {
  console.warn('Bolo could not save local progress.', error);
  observe('runtime_error');
  showAppAlert('Could not save on this device', message);
}

export function restoreFailedPersistedState(
  latest: PersistedState,
  previous: PersistedState,
  failed: PersistedState,
  keys: PersistedKey[],
) {
  const stillShowsFailedWrite = keys.every((key) => JSON.stringify(latest[key]) === JSON.stringify(failed[key]));
  if (!stillShowsFailedWrite) return latest;
  return {
    ...latest,
    ...Object.fromEntries(keys.map((key) => [key, previous[key]])),
  } as PersistedState;
}

export async function persistAiConsentChoice(aiConsent: boolean) {
  const nextConsent = aiConsent ? createAiConsentRecord() : null;
  await runWithBrowserData(() => AsyncStorage.setItem(storageKeys.aiConsent, JSON.stringify(nextConsent)));
  return nextConsent;
}

export function AppStateProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<PersistedState>(initialState);
  const [consentWithdrawal, setConsentWithdrawal] = useState<AppStateSlices['aiConsentWithdrawal']>(null);
  const consentChoicePendingRef = useRef(false);
  const releaseAiProcessingRef = useRef<(() => void) | null>(null);
  useEffect(() => () => releaseAiProcessingRef.current?.(), []);
  const [hydrated, setHydrated] = useState(false);
  const [loadFailure, setLoadFailure] = useState<AppStateSlices['loadFailure']>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const unreadableChat = useRef<string | null>(null);
  const retryLoad = useCallback(() => {
    if (!loadFailure) return;
    setLoadFailure(null);
    setLoadAttempt((attempt) => attempt + 1);
  }, [loadFailure]);
  const removeUnreadableChat = useCallback(async () => {
    const failedValue = unreadableChat.current;
    if (!failedValue || loadFailure !== 'chat' || !canUseBrowserData()) return;
    try {
      // Only discard the specific copy the learner confirmed, never a replacement.
      if (await AsyncStorage.getItem(storageKeys.chatHistory) === failedValue) {
        await runWithBrowserData(() => AsyncStorage.removeItem(storageKeys.chatHistory));
      }
      retryLoad();
    } catch {
      if (canUseBrowserData()) showAppAlert('Could not remove this chat', 'Check available storage and try again.');
    }
  }, [loadFailure, retryLoad]);
  // State updaters may run more than once in development. Keep persistence
  // outside React's state setter so a render retry cannot write twice.
  const stateRef = useRef<PersistedState>(initialState);
  const persistenceTailRef = useRef<Promise<void>>(Promise.resolve());
  const lessonMigrationPendingRef = useRef(false);
  const clearingAllDataRef = useRef(false);
  const restoreInFlightRef = useRef<Promise<boolean> | null>(null);
  const liveSnapshotWriteQueuedRef = useRef(false);
  const chatClearRef = useRef<Promise<boolean> | null>(null);

  const replaceState = useCallback((next: PersistedState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const enqueuePersistence = useCallback(<T,>(operation: () => Promise<T>) => {
    const result = persistenceTailRef.current.then(operation);
    persistenceTailRef.current = result.then(() => undefined, () => undefined);
    return result;
  }, []);

  // A checkpoint normally writes only the lesson. Until migration succeeds,
  // save both halves together, using the latest edit if the first write failed.
  const persistEdit = useCallback(async (next: PersistedState, keys: PersistedKey[]) => {
    const updatesLesson = keys.includes('sceneProgress') || keys.includes('phraseReviews');
    if (!lessonMigrationPendingRef.current || !updatesLesson) return persistState(next, keys);
    const paired = new Set<PersistedKey>([...keys, 'phraseReviews', 'sceneProgress']);
    await writeRestoredEntries(await secureStoredEntries(storageEntries(next, [...paired])));
    lessonMigrationPendingRef.current = false;
  }, []);

  useEffect(() => subscribeToBrowserDataDeletion(() => {
    cancelPendingChatRequests();
    void clearSpeechCache().catch(() => undefined);
    stopLiveLineChecks();
    endLiveCallForDataDeletion();
    resetLiveCorrections();
    // The initiating document remains hydrated and replaces its state when
    // its own wipe succeeds. Every other document hides its stale snapshot.
    if (canClearBrowserData()) return;
    syncOutbox.setContext({ clientId: '', enabled: false });
    unreadableChat.current = null;
    setHydrated(false);
    setLoadFailure(null);
    replaceState(initialState);
  }), [replaceState]);

  useEffect(() => {
    let active = true;
    void (async () => {
      unreadableChat.current = null;
      try {
        if (!canUseBrowserData()) return;
        const pairs = await AsyncStorage.multiGet(Object.values(storageKeys));
        if (!active || !canUseBrowserData()) return;
        const stored = Object.fromEntries(pairs);
        const readStored = (key: string) => stored[key] ?? null;
        const clientId = sanitizeClientId(readStored(storageKeys.clientId));
        const phrases = sanitizePhrases(readStored(storageKeys.phrases));
        const { sceneProgress, phraseReviews, migrated } = readLessonReviews(
          phrases, sanitizeSceneProgress(readStored(storageKeys.sceneProgress)), readStored(storageKeys.phraseReviews),
        );
        const storedChat = readStored(storageKeys.chatHistory);
        const chatHistory = await readStoredChat(storedChat).catch((error: unknown) => {
          if (active && canUseBrowserData()) unreadableChat.current = storedChat;
          throw error;
        });
        const next: PersistedState = {
          phrases,
          goal: sanitizeGoal(readStored(storageKeys.goal)),
          practice: sanitizePractice(readStored(storageKeys.practice)),
          streakDays: sanitizeStreakDays(readStored(storageKeys.streakDays)),
          clientId,
          aiConsent: sanitizeAiConsent(readStored(storageKeys.aiConsent)),
          chatHistory: sanitizeChatHistory(chatHistory),
          learnerProfile: sanitizeLearnerProfile(readStored(storageKeys.learnerProfile)),
          sceneProgress,
          phraseReviews,
          practiceHistory: sanitizePracticeHistory(readStored(storageKeys.practiceHistory)),
          reviewStreakDays: sanitizeStreakDays(readStored(storageKeys.reviewStreakDays)),
          reminder: sanitizeReminder(readStored(storageKeys.reminder)),
          motionPreference: sanitizeMotionPreference(readStored(storageKeys.motionPreference)),
        };
        if (active && canUseBrowserData()) {
          if (migrated) {
            lessonMigrationPendingRef.current = true;
            void enqueuePersistence(() => persistEdit(next, ['phraseReviews', 'sceneProgress'])).catch((error: unknown) => {
              if (canUseBrowserData()) {
                console.warn('Bolo could not save the updated lesson review schedule.', error);
                observe('runtime_error');
              }
            });
          }
          replaceState(next);
          setHydrated(true);
          if (clientId !== readStored(storageKeys.clientId)) {
            void enqueuePersistence(() => runWithBrowserData(() => AsyncStorage.setItem(storageKeys.clientId, clientId)))
              .catch((error: unknown) => { if (canUseBrowserData()) reportPersistenceFailure(error); });
          }
          if (readStored(storageKeys.aiConsent) && !next.aiConsent) {
            void enqueuePersistence(() => runWithBrowserData(() => AsyncStorage.removeItem(storageKeys.aiConsent)))
              .catch((error: unknown) => { if (canUseBrowserData()) reportPersistenceFailure(error); });
          }
        }
      } catch (error) {
        if (!canUseBrowserData()) return;
        console.warn('Bolo could not load local progress.', error);
        observe('runtime_error');
        // Keep the navigator and consent-dependent cleanup gated. Defaults
        // would turn a temporary read failure into a destructive first run.
        if (active) setLoadFailure(unreadableChat.current ? 'chat' : 'progress');
      }
    })();
    return () => {
      active = false;
    };
  }, [enqueuePersistence, loadAttempt, persistEdit, replaceState]);

  useEffect(() => {
    if (!hydrated) return;
    let midnightTimer: ReturnType<typeof setTimeout> | null = null;
    const refreshDay = () => {
      if (clearingAllDataRef.current || !canUseBrowserData()) return;
      if (restoreInFlightRef.current) {
        void restoreInFlightRef.current.then(refreshDay);
        return;
      }
      const current = stateRef.current;
      const practice = currentPractice(current);
      if (practice.date === current.practice.date) return;
      // Copy `practiceHistory` alongside the reset practice day so day-window selectors
      // (such as Progress's 7-day chart) see a fresh reference across midnight rollover.
      const next = { ...current, practice, practiceHistory: [...current.practiceHistory] };
      replaceState(next);
      void enqueuePersistence(() => persistState(next, ['practice'])).catch((error: unknown) => {
        if (canUseBrowserData()) {
          reportPersistenceFailure(error, 'Bolo could not save today\'s practice reset. Check available storage and reopen the app.');
        }
      });
    };
    const scheduleMidnightRefresh = () => {
      const tomorrow = new Date();
      tomorrow.setHours(24, 0, 1, 0);
      midnightTimer = setTimeout(() => {
        refreshDay();
        scheduleMidnightRefresh();
      }, Math.max(1_000, tomorrow.getTime() - Date.now()));
    };
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') refreshDay();
    });
    scheduleMidnightRefresh();
    return () => {
      if (midnightTimer) clearTimeout(midnightTimer);
      subscription.remove();
    };
  }, [enqueuePersistence, hydrated, replaceState]);

  // Queued network work (report retries) runs only with consent and the current client id,
  // and flushes on foreground, on any successful Bolo request, and on its own backoff timer.
  useEffect(() => syncOutbox.start(), []);
  // One announcement per delivered report for the whole app; screens only update their rows.
  useEffect(() => syncOutbox.subscribeDelivered(() => {
    showAppAlert('Report received', 'Thank you. This reply was sent for review.');
  }), []);
  // Saved Asha sessions expire on foreground too, not only at hydration.
  useEffect(() => startAshaSessionRetention(), []);
  useEffect(() => {
    if (!hydrated) return;
    // Without consent nothing may be queued. A queue that survived a withdrawal whose
    // cleanup failed is removed now, before consent can be granted again; sending stays
    // blocked until that removal succeeds.
    if (stateRef.current.aiConsent === null) {
      void syncOutbox.clear().catch((error: unknown) => {
        console.warn('Bolo could not remove queued reports left from a consent withdrawal.', error);
      });
    }
  }, [hydrated]);
  useEffect(() => {
    if (!hydrated) return;
    syncOutbox.setContext({ clientId: state.clientId, enabled: state.aiConsent !== null && consentWithdrawal === null, consentSince: state.aiConsent?.acceptedAt });
  }, [consentWithdrawal, hydrated, state.aiConsent, state.clientId]);

  const duePhrases = useMemo(
    () => dueReviewPhrases(state.phrases, state.phraseReviews, state.sceneProgress, state.practice.date),
    // The local practice date rolls over at midnight and on foreground.
    [state.phrases, state.phraseReviews, state.sceneProgress, state.practice.date],
  );

  useEffect(() => {
    if (!hydrated) return;
    updatePracticeWidget({
      streak: calculateStreak(state.streakDays, completedToday(state.practice)),
      dueReviews: duePhrases.length,
      minutesToday: Math.floor(state.practice.seconds / 60),
    });
  }, [hydrated, duePhrases.length, state.practice, state.streakDays]);

  // Resolves true once the change is saved, or false after a failed write was
  // reported and rolled back. Most callers fire and forget.
  const commit = useCallback(async (updater: (current: PersistedState) => PersistedState, keys: PersistedKey[], failureMessage?: string) => {
    // Compute edits on the restored state (or the original state on failure).
    // Queueing only the write would persist a snapshot made before the restore.
    if (keys.some((key) => learningKeys.has(key))) {
      while (restoreInFlightRef.current) await restoreInFlightRef.current;
    }
    if (clearingAllDataRef.current || !canUseBrowserData()) return false;
    const current = stateRef.current;
    const previous = { ...current, practice: currentPractice(current) };
    const next = updater(previous);
    replaceState(next);
    return enqueuePersistence(() => persistEdit(next, keys)).then(canUseBrowserData, (error: unknown) => {
      if (!canUseBrowserData()) return false;
      reportPersistenceFailure(error, failureMessage);
      replaceState(restoreFailedPersistedState(stateRef.current, previous, next, keys));
      return false;
    });
  }, [enqueuePersistence, persistEdit, replaceState]);

  const setGoal = useCallback((goal: 5 | 10 | 15) => {
    commit((current) => ({ ...current, goal }), ['goal']);
  }, [commit]);

  const completeOnboarding = useCallback((profile: Omit<LearnerProfile, 'completed'>, goal: 5 | 10 | 15) => {
    return commit((current) => ({ ...current, goal, learnerProfile: { ...profile, completed: true } }), ['goal', 'learnerProfile']);
  }, [commit]);

  const updateLearnerProfile = useCallback((profile: Partial<Omit<LearnerProfile, 'completed'>>) => {
    commit((current) => ({ ...current, learnerProfile: { ...current.learnerProfile, ...profile } }), ['learnerProfile']);
  }, [commit]);

  const togglePhrase = useCallback(async (phrase: SavedPhrase): Promise<TogglePhraseResult> => {
    while (restoreInFlightRef.current) await restoreInFlightRef.current;
    const exists = stateRef.current.phrases.some((saved) => saved.hi === phrase.hi);
    // At the cap a new phrase is refused outright. Evicting the oldest phrase
    // would silently delete it along with its review history.
    if (!exists && stateRef.current.phrases.length >= MAX_SAVED_PHRASES) return 'full';
    const stored = await commit((current) => {
      const phrases = exists
        ? current.phrases.filter((saved) => saved.hi !== phrase.hi)
        : [...current.phrases, phrase];
      const phraseReviews = { ...current.phraseReviews };
      if (exists && !lessonTargets(current.sceneProgress).has(phrase.hi)) delete phraseReviews[phrase.hi];
      // A phrase saved during a lesson was just practiced, so its first recall is tomorrow, not "Due now".
      else if (!exists) phraseReviews[phrase.hi] = phraseReviews[phrase.hi] ?? defaultPhraseReview(nextDate(dateKey()));
      return { ...current, phrases, phraseReviews };
    }, ['phrases', 'phraseReviews']);
    if (!stored) return 'failed';
    return exists ? 'removed' : 'saved';
  }, [commit]);

  const removePhrase = useCallback((hi: string) => {
    commit((current) => {
      const phraseReviews = { ...current.phraseReviews };
      if (!lessonTargets(current.sceneProgress).has(hi)) delete phraseReviews[hi];
      return { ...current, phrases: current.phrases.filter((phrase) => phrase.hi !== hi), phraseReviews };
    }, ['phrases', 'phraseReviews']);
  }, [commit]);

  const checkpointScene = useCallback((sceneId: string, nextBeatIndex: number, attempt?: SceneAttempt) => {
    commit((current) => {
      const previous = current.sceneProgress[sceneId] ?? defaultSceneProgress();
      if (attempt && previous.lastCompletedAttemptId === attempt.id) return current;
      return {
        ...current,
        sceneProgress: {
          ...current.sceneProgress,
          [sceneId]: { ...previous, ...(attempt ? { attempt } : {}), lastBeatIndex: Math.max(0, Math.round(nextBeatIndex)), lastPracticedAt: new Date().toISOString() },
        },
      };
    }, ['sceneProgress']);
  }, [commit]);

  const markSceneComplete = useCallback((sceneId: string, seconds: number, result?: SceneCompletion) => {
    commit((current) => {
      const previous = current.sceneProgress[sceneId] ?? defaultSceneProgress();
      if (result?.attemptId && previous.lastCompletedAttemptId === result.attemptId) return current;
      const requestedSeconds = Number.isFinite(seconds) ? Math.max(1, Math.round(seconds)) : 1;
      const elapsed = cappedPracticeSeconds(current.practice.seconds, requestedSeconds);
      const practice = {
        ...current.practice,
        chaiDone: current.practice.chaiDone || sceneId === 'chai',
        seconds: elapsed.total,
      };
      const correct = Math.max(0, Math.round(result?.correct ?? 0));
      const total = Math.max(correct, Math.round(result?.total ?? 0));
      const accuracy = total > 0 ? Math.round(correct / total * 100) : 0;
      const sceneProgress = {
        ...current.sceneProgress,
        [sceneId]: {
          ...(result?.attemptId ? { lastCompletedAttemptId: result.attemptId } : {}),
          completions: previous.completions + 1,
          bestScore: Math.max(previous.bestScore, Math.max(0, Math.round(result?.score ?? 0))),
          bestAccuracy: Math.max(previous.bestAccuracy, accuracy),
          totalCorrect: previous.totalCorrect + correct,
          totalAnswers: previous.totalAnswers + total,
          lastPracticedAt: new Date().toISOString(),
          lastBeatIndex: 0,
          weakPhrases: [...new Set([...(result?.weakPhrases ?? []), ...previous.weakPhrases])].slice(0, 50),
        },
      };
      const practiceHistory = updatePracticeHistory(current.practiceHistory, { seconds: elapsed.added, correct, answers: total });
      const targets = updateLessonTargets({ ...current, sceneProgress }, sceneId, result?.weakPhrases ?? [], total);
      return { ...current, ...targets, practice, practiceHistory, streakDays: withRecordedDay(current.streakDays, practice) };
    }, ['practice', 'practiceHistory', 'sceneProgress', 'phraseReviews', 'streakDays']);
  }, [commit]);

  const fixLessonPhrase = useCallback((hi: string) => {
    void commit((current) => ({ ...current, ...practiceLessonTarget(current, hi) }), ['sceneProgress', 'phraseReviews']);
  }, [commit]);

  const reviewPhrase = useCallback((text: string, remembered: boolean) => {
    commit((current) => {
      const targets = lessonTargets(current.sceneProgress);
      if (!targets.has(text) && !current.phrases.some((phrase) => phrase.hi === text)) return current;
      const hi = lessonReviewKey(text, targets);
      const lessonTarget = targets.has(hi);
      const previous = current.phraseReviews[hi] ?? defaultPhraseReview();
      const today = dateKey();
      // A voluntary repeat this afternoon cannot replace tomorrow's recall.
      const early = lessonTarget && remembered && previous.dueAt > today;
      const schedule = early ? previous : reviewSchedule(previous, remembered, today);
      const elapsed = cappedPracticeSeconds(current.practice.seconds, REVIEW_PRACTICE_SECONDS);
      const practice = { ...current.practice, seconds: elapsed.total };
      const reviewStreakDays = [...new Set([...current.reviewStreakDays, today])].sort().slice(-400);
      const next = {
        ...current,
        phraseReviews: {
          ...current.phraseReviews,
          [hi]: {
            ...schedule,
            lastReviewedAt: new Date().toISOString(),
            correctReviews: previous.correctReviews + Number(remembered),
            totalReviews: previous.totalReviews + 1,
          },
        },
        practice,
        practiceHistory: updatePracticeHistory(current.practiceHistory, { seconds: elapsed.added, correct: Number(remembered), answers: 1, reviews: 1 }),
        streakDays: withRecordedDay(current.streakDays, practice),
        reviewStreakDays,
      };
      return lessonTarget && !early && remembered && schedule.mastery >= 2 ? { ...next, ...retireLessonTarget(next, hi) } : next;
    }, ['phraseReviews', 'sceneProgress', 'practice', 'practiceHistory', 'streakDays', 'reviewStreakDays']);
  }, [commit]);

  const markLiveTurn = useCallback((seconds = 0) => {
    commit((current) => {
      const elapsed = cappedPracticeSeconds(current.practice.seconds, seconds);
      const practice = {
        ...current.practice,
        liveDone: true,
        seconds: elapsed.total,
      };
      return { ...current, practice, practiceHistory: updatePracticeHistory(current.practiceHistory, { seconds: elapsed.added }), streakDays: withRecordedDay(current.streakDays, practice) };
    }, ['practice', 'practiceHistory', 'streakDays']);
  }, [commit]);

  const addPracticeSeconds = useCallback((seconds: number) => {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    commit((current) => {
      const elapsed = cappedPracticeSeconds(current.practice.seconds, seconds);
      const practice = { ...current.practice, seconds: elapsed.total };
      return { ...current, practice, practiceHistory: updatePracticeHistory(current.practiceHistory, { seconds: elapsed.added }), streakDays: withRecordedDay(current.streakDays, practice) };
    }, ['practice', 'practiceHistory', 'streakDays']);
  }, [commit]);

  const appendChatMessages = useCallback((messages: ChatMessage[]) => {
    if (messages.length === 0) return Promise.resolve(false);
    // Typing or reopening messages after a voice call ends any pending post-disconnect
    // correction replay so replacing prior voice rows cannot reorder them past new chat.
    // During a call this does nothing: the call keeps the corrections it already has.
    cancelFinishedLiveLineChecks();
    let added = false;
    return commit((current) => {
      const chatHistory = appendChatHistory(current.chatHistory, messages);
      added = chatHistory !== current.chatHistory;
      return added ? { ...current, chatHistory } : current;
    }, ['chatHistory']).then((stored) => stored && added);
  }, [commit]);

  const reopenChat = useCallback((expected: ChatMessage[], messages: ChatMessage[]) => {
    // A queued message can update stateRef before React renders it. Compare at
    // the point of replacement, and never clear and append in separate writes.
    if (stateRef.current.chatHistory !== expected || !stateRef.current.aiConsent
      || clearingAllDataRef.current || chatClearRef.current) return Promise.resolve(false);
    const chatHistory = appendChatHistory([], messages);
    if (!chatHistory.length) return Promise.resolve(false);
    cancelPendingChatRequests();
    resetLiveCorrections();
    return commit((current) => ({ ...current, chatHistory }), ['chatHistory'],
      'Bolo could not open the saved chat. Check available storage and try again.');
  }, [commit]);

  const replaceLiveChatSnapshot = useCallback((previousIds: string[], messages: ChatMessage[]) => {
    if (clearingAllDataRef.current || !canUseBrowserData()) return;
    const current = stateRef.current;
    const chatHistory = replaceChatHistorySnapshot(current.chatHistory, previousIds, messages);
    if (chatHistory === current.chatHistory) return;
    const countVoiceCorrections = (list: ChatMessage[]) => list.reduce(
      (total, message) => total + (message.role === 'you' ? (message.corrections?.length ?? 0) : 0),
      0,
    );
    if (countVoiceCorrections(chatHistory) > countVoiceCorrections(current.chatHistory)) {
      observe('live_snapshot_with_corrections');
    }
    replaceState({ ...current, chatHistory });
    // A slow device can receive many deltas during one storage write. Queue at
    // most one follow-up snapshot, reading the newest state when it begins.
    if (liveSnapshotWriteQueuedRef.current) return;
    liveSnapshotWriteQueuedRef.current = true;
    void enqueuePersistence(async () => {
      liveSnapshotWriteQueuedRef.current = false;
      if (clearingAllDataRef.current || !canUseBrowserData()) return;
      await persistState(stateRef.current, ['chatHistory']);
    }).catch((error: unknown) => {
      if (canUseBrowserData()) reportPersistenceFailure(error, 'Bolo could not save the latest live captions. They remain visible until you leave the app. Check available storage.');
    });
  }, [enqueuePersistence, replaceState]);

  const clearChatHistory = useCallback(function clearHistory(expected?: ChatMessage[]): Promise<boolean> {
    if (expected && stateRef.current.chatHistory !== expected) return Promise.resolve(false);
    cancelPendingChatRequests();
    resetLiveCorrections();
    // Screens can remount while a clear is persisting. Share its result so a
    // second optimistic empty snapshot cannot race the first clear's rollback.
    // If a newer turn arrived meanwhile, clear it in a separate transaction
    // after this one settles rather than reporting an older clear as success.
    if (chatClearRef.current) {
      return stateRef.current.chatHistory.length === 0
        ? chatClearRef.current
        : chatClearRef.current.then(() => clearHistory(expected));
    }
    const pending = commit(
      (current) => current.chatHistory.length === 0 ? current : { ...current, chatHistory: [] },
      ['chatHistory'],
      'Bolo could not clear the saved chat. Check available storage and try again.',
    ).finally(() => {
      if (chatClearRef.current === pending) chatClearRef.current = null;
    });
    chatClearRef.current = pending;
    return pending;
  }, [commit]);

  const setAiConsent = useCallback(async (aiConsent: boolean) => {
    if (clearingAllDataRef.current || consentChoicePendingRef.current || !canUseBrowserData()) return false;
    // If a withdrawal could not be persisted, finish it before allowing a new grant.
    if (aiConsent && releaseAiProcessingRef.current && stateRef.current.aiConsent !== null) return false;
    consentChoicePendingRef.current = true;
    try {
      if (!aiConsent) {
        setConsentWithdrawal('saving');
        // End line checks before the call ends so its last turn cannot trigger another check.
        stopLiveLineChecks();
        resetLiveCorrections();
        releaseAiProcessingRef.current ??= suspendAiProcessing();
        cancelPendingChatRequests();
        void clearSpeechCache().catch(() => observe('runtime_error'));
        syncOutbox.setContext({ clientId: stateRef.current.clientId, enabled: false });
      }
      const outboxCleared = aiConsent ? null : syncOutbox.clear().then(() => true, () => false);
      let nextConsent: PersistedState['aiConsent'];
      try {
        nextConsent = await enqueuePersistence(() => persistAiConsentChoice(aiConsent));
      } catch (error) {
        if (clearingAllDataRef.current || !canUseBrowserData()) return false;
        if (!aiConsent) setConsentWithdrawal('failed');
        reportPersistenceFailure(error, aiConsent
          ? 'Bolo could not enable AI consent because the privacy choice could not be saved.'
          : 'Connected AI is off for this session. Bolo could not save the withdrawal on this device. Try again in Settings before closing Bolo.');
        return false;
      }
      if (clearingAllDataRef.current || !canUseBrowserData()) return false;
      if (aiConsent) {
        releaseAiProcessingRef.current?.();
        releaseAiProcessingRef.current = null;
      }
      replaceState({ ...stateRef.current, aiConsent: nextConsent });
      setConsentWithdrawal(null);
      if (outboxCleared && !(await outboxCleared) && canUseBrowserData()) {
        reportPersistenceFailure(new Error('queued reports were not removed'), 'AI consent is withdrawn, but Bolo could not remove the reports waiting to be sent. They will not be sent; open Settings again to retry removing them.');
      }
      return true;
    } finally {
      consentChoicePendingRef.current = false;
    }
  }, [enqueuePersistence, replaceState]);

  const setReminder = useCallback((reminder: ReminderSettings) => commit((current) => ({ ...current, reminder }), ['reminder']), [commit]);

  const setMotionPreference = useCallback((motionPreference: MotionPreference) => {
    commit((current) => ({ ...current, motionPreference }), ['motionPreference']);
  }, [commit]);

  // Replaces learning progress from a validated backup. The random client id,
  // AI consent, chat history, and reminder (which needs OS scheduling) are left
  // untouched; callers restore the reminder separately through setReminder.
  const restoreProgress = useCallback((progress: RestorableProgress) => {
    if (clearingAllDataRef.current || restoreInFlightRef.current || !canUseBrowserData()) return Promise.resolve(false);
    const restore = enqueuePersistence(async () => {
      if (clearingAllDataRef.current || !canUseBrowserData()) return false;
      const practice = progress.practice.date === dateKey() ? progress.practice : emptyPractice();
      const restored = { ...Object.fromEntries(restorableProgressKeys.map((key) => [key, progress[key]])), practice };
      const entries = storageEntries({ ...stateRef.current, ...restored }, [...restorableProgressKeys]);
      if (progress.pronunciationProgress === undefined) await writeRestoredEntries(entries);
      else await restorePronunciationProgress(progress.pronunciationProgress, (scores) => writeRestoredEntries([...entries, scores]));
      if (clearingAllDataRef.current || !canUseBrowserData()) return false;
      // Only learning fields are replaced. Keep independent changes to consent,
      // chat or reminder settings that arrived during the write.
      lessonMigrationPendingRef.current = false;
      replaceState({ ...stateRef.current, ...restored });
      return true;
    }).catch((error: unknown) => {
      if (!clearingAllDataRef.current && canUseBrowserData()) reportPersistenceFailure(error, error instanceof RestoreRollbackError
        ? 'Bolo could not finish restoring your progress or undo every change. Check available storage and restore the backup again.'
        : 'Bolo could not save the restored progress, so your previous progress was kept. Check available storage and try again.');
      return false;
    }).finally(() => { restoreInFlightRef.current = null; });
    restoreInFlightRef.current = restore;
    return restore;
  }, [enqueuePersistence, replaceState]);

  const clearAllData = useCallback(async () => {
    if (clearingAllDataRef.current) return;
    if (!canClearBrowserData()) throw new Error('Bolo data is already being deleted in another tab.');
    clearingAllDataRef.current = true;
    cancelPendingChatRequests();
    const audioDeletion = clearSpeechCache().then(() => true, () => false);
    // End any live call first so its finalization runs as `data_deleted` and is
    // never stored, then invalidate the session log and outbox generations before
    // any await or identifier rotation. Late rows, tool callbacks, and queued
    // writes from before this point are discarded; stale flush loops stop.
    // Stop the per-line correction checks first, so the call ending below cannot
    // send its last turn to the server with the identifier that is being deleted.
    stopLiveLineChecks();
    endLiveCallForDataDeletion();
    resetLiveCorrections();
    // Chat history holds the same conversations, so it goes with the session log.
    const sessionDeletion = Promise.all([deleteAllAshaSessions(), deleteAllAshaChats()]).then(() => true, (error: unknown) => {
      console.warn('Bolo could not clear the Asha session log.', error);
      return false;
    });
    // Pronunciation Scorer progress lives in its own key, so it is removed here too.
    const pronunciationDeletion = deletePronunciationProgress().then(() => true, (error: unknown) => {
      console.warn('Bolo could not clear pronunciation progress.', error);
      return false;
    });
    const outboxDeletion = syncOutbox.clear().then(() => true, (error: unknown) => {
      console.warn('Bolo could not clear queued reports.', error);
      return false;
    });
    const next: PersistedState = {
      ...initialState,
      practice: emptyPractice(),
      clientId: sanitizeClientId(null),
    };
    const entries = storageEntries(next, Object.keys(storageKeys) as PersistedKey[]);
    try {
      // Cancel the scheduled daily reminder before wiping its notificationId,
      // but keep the local wipe independent from native notification failures.
      // Chat history is sealed the same way as a normal save.
      if (state.reminder.notificationId) {
        try {
          await cancelPracticeReminder(state.reminder);
        } catch (error) {
          console.warn('Bolo could not cancel the practice reminder during data deletion.', error);
        }
      }
      await enqueuePersistence(async () => {
        const secured = await secureStoredEntries(entries);
        await runWithBrowserData(() => AsyncStorage.multiSet(secured), true);
      });
      // Storage now holds the defaults; update in-memory state before anything
      // else can fail so the two never diverge.
      lessonMigrationPendingRef.current = false;
      replaceState(next);
      releaseAiProcessingRef.current?.();
      releaseAiProcessingRef.current = null;
      setConsentWithdrawal(null);
    } catch (error) {
      console.warn('Bolo could not clear local data.', error);
      observe('runtime_error');
      const [sessionsCleared, outboxCleared] = await Promise.all([sessionDeletion, outboxDeletion]);
      throw new Error(sessionsCleared && outboxCleared
        ? 'Bolo could not clear local data. Saved Asha sessions and queued reports were removed, but your other existing local data was left in place.'
        : 'Bolo could not clear local data. Your existing local data was left in place.');
    } finally {
      clearingAllDataRef.current = false;
    }
    // The Asha session log and queued reports live outside PersistedState but hold
    // the same conversations, so Delete Bolo data must remove them as well.
    const [sessionsCleared, outboxCleared, audioCleared] = await Promise.all([sessionDeletion, outboxDeletion, audioDeletion]);
    if (!audioCleared) {
      observe('runtime_error');
      throw new Error('Bolo cleared your progress but could not remove all saved speech audio. Try Delete Bolo data again.');
    }
    if (!sessionsCleared || !outboxCleared) {
      observe('runtime_error');
      throw new Error('Bolo cleared your progress but could not clear saved Asha sessions or queued reports. Try Delete Bolo data again.');
    }
    if (!await pronunciationDeletion) {
      observe('runtime_error');
      throw new Error('Bolo cleared your progress but could not clear pronunciation practice scores. Try Delete Bolo data again.');
    }
    try {
      await clearObservability();
      await clearSavedLiveDiagnostics();
    } catch (error) {
      console.warn('Bolo could not clear stored diagnostics.', error);
    }
  }, [enqueuePersistence, replaceState, state.reminder]);

  const actions = useMemo<AppActions>(() => ({
    retryLoad,
    removeUnreadableChat,
    setGoal,
    completeOnboarding,
    updateLearnerProfile,
    togglePhrase,
    removePhrase,
    checkpointScene,
    markSceneComplete,
    reviewPhrase,
    fixLessonPhrase,
    markLiveTurn,
    addPracticeSeconds,
    appendChatMessages,
    reopenChat,
    replaceLiveChatSnapshot,
    clearChatHistory,
    setAiConsent,
    setReminder,
    setMotionPreference,
    restoreProgress,
    clearAllData,
  }), [retryLoad, removeUnreadableChat, setGoal, completeOnboarding, updateLearnerProfile, togglePhrase, removePhrase, checkpointScene, markSceneComplete, reviewPhrase, fixLessonPhrase, markLiveTurn, addPracticeSeconds, appendChatMessages, reopenChat, replaceLiveChatSnapshot, clearChatHistory, setAiConsent, setReminder, setMotionPreference, restoreProgress, clearAllData]);

  const value = useMemo<AppStateSlices>(() => ({
    ...state,
    aiConsent: state.aiConsent !== null && consentWithdrawal === null,
    aiConsentWithdrawal: state.aiConsent === null ? null : consentWithdrawal,
    hydrated,
    loadFailure,
    streak: calculateStreak(state.streakDays, completedToday(state.practice)),
    duePhrases,
    reviewStreak: calculateStreak(state.reviewStreakDays, state.reviewStreakDays.includes(dateKey())),
  }), [state, consentWithdrawal, hydrated, loadFailure, duePhrases]);

  return (
    <AppActionsContext.Provider value={actions}>
      <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>
    </AppActionsContext.Provider>
  );
}

export function useAppStateValue() {
  const value = useContext(AppStateContext);
  if (!value) throw new Error('useAppStateValue must be used within AppStateProvider.');
  return value;
}

export function useAppActions() {
  const actions = useContext(AppActionsContext);
  if (!actions) throw new Error('useAppActions must be used within AppStateProvider.');
  return actions;
}

export function useAppState(): AppStateValue {
  const value = useAppStateValue();
  const actions = useAppActions();
  return useMemo(() => ({ ...value, ...actions }), [value, actions]);
}
