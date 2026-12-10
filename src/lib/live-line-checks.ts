import { learnerLineHasCorrection } from '@/lib/inline-corrections';
import {
  addLiveCorrection,
  liveCorrectionEntries,
  liveCorrectionGeneration,
  MAX_LIVE_CORRECTIONS,
  resetLiveCorrections,
  setLiveSnapshotObserver,
} from '@/lib/live-corrections';
import {
  liveLineCheckErrorOutcome,
  recordLiveLineCheckOutcome,
  saveLiveDiagnostics,
  updateLiveDiagnostics,
} from '@/lib/live-diagnostics';
import { learnerCorrectionFromFields } from '@/lib/live-tools';
import { BoloApiError, requestLineCorrection } from '@/services/bolo-api';
import type { ChatMessage } from '@/state/app-state-types';

/**
 * Asha's voice model sometimes corrects the learner aloud without handing the
 * correction to her backend, so `show_learner_correction` never runs and the
 * line would show nothing. After each spoken turn the app asks the live server
 * whether Asha's reply corrected the learner's line, and stores what it reports
 * on that exact line. A correction Asha reported herself always wins.
 *
 * Module state, like the correction store: the call may be owned by the
 * floating Asha host or by the Asha screen.
 */

/** A turn is checked once Asha's reply to it has stopped changing for this long. */
export const LINE_CHECK_SETTLE_MS = 2_500;
/** Once the learner has spoken again the reply is over, so the wait is short. */
export const LINE_CHECK_CLOSED_SETTLE_MS = 800;
/**
 * While a turn is still open, mid-reply pauses can settle and be checked. Reserve
 * one extra check for once the turn closes or the call ends so partial replies
 * cannot starve the final complete reply.
 */
export const MAX_OPEN_LINE_CHECKS_PER_LINE = 2;
export const MAX_LINE_CHECKS_PER_LINE = 3;
export const MAX_LINE_CHECKS_PER_CALL = 120;
/** Bounded grace period after disconnect for in-flight or final-turn checks to land on saved chat. */
export const POST_DISCONNECT_GRACE_MS = 12_000;
/** Only the newest turns can still change; older ones were checked or have expired. */
const RECENT_TURNS = 3;

export type LiveTurn = {
  /** Id of the learner's transcript row. */
  id: string;
  line: string;
  /** Everything Asha said after the line and before the learner's next one. */
  reply: string;
  /** The learner has spoken again since. */
  closed: boolean;
  /** The line already carries a correction. */
  corrected: boolean;
};

/** Splits one transcript snapshot into turns: each learner line with Asha's reply to it. */
export function liveTurns(messages: readonly ChatMessage[]): LiveTurn[] {
  const turns: LiveTurn[] = [];
  for (const message of messages) {
    const text = message.text.replace(/\s+/gu, ' ').trim();
    if (message.role === 'you') {
      const previous = turns[turns.length - 1];
      if (previous) previous.closed = true;
      turns.push({ id: message.id, line: text, reply: '', closed: false, corrected: Boolean(message.corrections?.length) });
    } else {
      const turn = turns[turns.length - 1];
      if (turn && text) turn.reply = turn.reply ? `${turn.reply} ${text}` : text;
    }
  }
  return turns;
}

type TurnState = {
  key: string;
  since: number;
  checks: number;
  checkedKey: string | null;
  pending: boolean;
  limitNotedKey: string | null;
};
type LineCheckOptions = { clientId: string; request?: typeof requestLineCorrection };

let options: LineCheckOptions | null = null;
let latest: readonly ChatMessage[] = [];
let states = new Map<string, TurnState>();
let timer: ReturnType<typeof setTimeout> | undefined;
let graceTimer: ReturnType<typeof setTimeout> | undefined;
let controller = new AbortController();
let sent = 0;
let found = 0;
let ended = false;
let callLimitNoted = false;
/** The server asked this call to stop (rate limit). */
let paused = false;
/** The server has no such route; an older server never will, so stop asking until the app restarts. */
let unavailable = false;

function hasPendingChecks() {
  for (const state of states.values()) {
    if (state.pending) return true;
  }
  return false;
}

function clearCall() {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
  if (graceTimer !== undefined) clearTimeout(graceTimer);
  graceTimer = undefined;
  controller.abort();
  controller = new AbortController();
  latest = [];
  states = new Map();
  sent = 0;
  found = 0;
  ended = false;
  callLimitNoted = false;
  paused = false;
}

function noteCounts() {
  updateLiveDiagnostics({ lineChecks: sent, lineCorrections: found });
  saveLiveDiagnostics();
}

async function check(turn: LiveTurn, state: TurnState, key: string, current: LineCheckOptions) {
  const generation = liveCorrectionGeneration();
  state.pending = true;
  state.checks += 1;
  state.checkedKey = key;
  sent += 1;
  noteCounts();
  recordLiveLineCheckOutcome('sent');
  try {
    const { correction: fields } = await (current.request ?? requestLineCorrection)(
      { clientId: current.clientId, line: turn.line, reply: turn.reply }, controller.signal,
    );
    // The call this answer belongs to has been reset, or another has started.
    if (generation !== liveCorrectionGeneration()) {
      recordLiveLineCheckOutcome('drop:stale');
      return;
    }
    if (!fields) {
      recordLiveLineCheckOutcome('null');
      return;
    }
    const correction = learnerCorrectionFromFields(fields);
    if (!correction) {
      recordLiveLineCheckOutcome('drop:invalid');
      return;
    }
    // The transcript is revisable: the line must still be there, still hold the
    // corrected words, and still be without a correction Asha reported herself.
    const row = latest.find((message) => message.role === 'you' && message.id === turn.id);
    if (!row) {
      recordLiveLineCheckOutcome('drop:row_gone');
      return;
    }
    if (row.corrections?.length) {
      recordLiveLineCheckOutcome('drop:has_tool');
      return;
    }
    // Judged on the caption itself, not on what can be underlined: a phrase that
    // crosses scripts is still stored, and the line then shows the correction link.
    if (!learnerLineHasCorrection(row.text, correction)) {
      recordLiveLineCheckOutcome('drop:no_match');
      return;
    }
    if (addLiveCorrection(correction, { anchorId: turn.id })) {
      found += 1;
      noteCounts();
      recordLiveLineCheckOutcome('stored');
    } else {
      recordLiveLineCheckOutcome(liveCorrectionEntries().length >= MAX_LIVE_CORRECTIONS ? 'drop:limit' : 'drop:row_gone');
    }
  } catch (error) {
    // A failed check only means this line shows no correction; the call goes on untouched.
    if (generation === liveCorrectionGeneration()) {
      recordLiveLineCheckOutcome(liveLineCheckErrorOutcome(error));
      if (error instanceof BoloApiError && error.kind === 'http') {
        if (error.status === 404) unavailable = true;
        if (error.status === 429) paused = true;
      }
    }
  } finally {
    if (generation === liveCorrectionGeneration()) {
      state.pending = false;
      evaluate();
      if (ended && !hasPendingChecks()) resetLiveCorrections();
    }
  }
}

function evaluate() {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
  const current = options;
  if (!current || paused || unavailable) return;
  const now = Date.now();
  const turns = liveTurns(latest).slice(-RECENT_TURNS);
  const recent = new Set(turns.map((turn) => turn.id));
  // A check still in flight stays counted after its turn leaves this window, so
  // the wait after a call does not end, and abort it, before it has answered.
  for (const [id, state] of states) if (!recent.has(id) && !state.pending) states.delete(id);
  let nextDue = Number.POSITIVE_INFINITY;
  for (const turn of turns) {
    const key = `${turn.line}\n${turn.reply}`;
    let state = states.get(turn.id);
    if (!state) {
      state = { key, since: now, checks: 0, checkedKey: null, pending: false, limitNotedKey: null };
      states.set(turn.id, state);
    } else if (state.key !== key) {
      state.key = key;
      state.since = now;
    }
    if (!turn.line || !turn.reply || turn.corrected || state.pending || state.checkedKey === key) continue;
    if (sent >= MAX_LINE_CHECKS_PER_CALL) {
      if (!callLimitNoted) {
        callLimitNoted = true;
        recordLiveLineCheckOutcome('drop:limit');
      }
      continue;
    }
    const maxChecks = turn.closed || ended ? MAX_LINE_CHECKS_PER_LINE : MAX_OPEN_LINE_CHECKS_PER_LINE;
    if (state.checks >= maxChecks) {
      if (state.limitNotedKey !== key) {
        state.limitNotedKey = key;
        recordLiveLineCheckOutcome('drop:limit');
      }
      continue;
    }
    const settleMs = ended ? 0 : turn.closed ? LINE_CHECK_CLOSED_SETTLE_MS : LINE_CHECK_SETTLE_MS;
    const due = state.since + settleMs;
    if (now >= due) void check(turn, state, key, current);
    else nextDue = Math.min(nextDue, due);
  }
  if (!ended && nextDue !== Number.POSITIVE_INFINITY) timer = setTimeout(evaluate, nextDue - now);
}

/**
 * Called when the live voice call disconnects while its transcript remains on
 * screen. Flushes any unchecked final turn right away and lets in-flight checks
 * finish within a bounded grace window before resetting live correction state.
 */
export function finishLiveLineChecks() {
  if (ended) return;
  if (!options || paused || unavailable) {
    resetLiveCorrections();
    return;
  }
  ended = true;
  evaluate();
  if (!hasPendingChecks()) {
    resetLiveCorrections();
    return;
  }
  const generation = liveCorrectionGeneration();
  graceTimer = setTimeout(() => {
    graceTimer = undefined;
    if (!ended || generation !== liveCorrectionGeneration()) return;
    recordLiveLineCheckOutcome('err:timeout');
    resetLiveCorrections();
  }, POST_DISCONNECT_GRACE_MS);
}

/**
 * Ends the wait that follows a call, dropping any answer still on its way. For
 * anything that changes the saved chat after a call (a typed message, a reopened
 * chat): a late correction would redraw the call's rows after the new ones.
 * During a call it does nothing, so the call keeps the corrections it has.
 */
export function cancelFinishedLiveLineChecks() {
  if (ended) resetLiveCorrections();
}

/** Starts checking the turns of the call that is being set up. Called once per call, after its corrections are reset. */
export function startLiveLineChecks(next: LineCheckOptions) {
  clearCall();
  options = next;
  setLiveSnapshotObserver({
    onSnapshot(messages) {
      latest = messages;
      if (!ended) evaluate();
    },
    onReset: clearCall,
  });
}

/**
 * Stops checking and forgets everything, including that a server had no such route.
 * Nothing is sent again until the next call starts, not even the last check a call
 * end would make, so this is also the boundary for withdrawn consent and deleted data.
 */
export function stopLiveLineChecks() {
  clearCall();
  options = null;
  unavailable = false;
  setLiveSnapshotObserver(null);
}
