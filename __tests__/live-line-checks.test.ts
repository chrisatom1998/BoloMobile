import {
  liveCorrectionEntries, resetLiveCorrections, subscribeLiveCorrections, withLiveCorrections,
} from '../src/lib/live-corrections';
import {
  cancelFinishedLiveLineChecks, finishLiveLineChecks, LINE_CHECK_CLOSED_SETTLE_MS, LINE_CHECK_SETTLE_MS, liveTurns, MAX_LINE_CHECKS_PER_CALL, POST_DISCONNECT_GRACE_MS, startLiveLineChecks, stopLiveLineChecks,
} from '../src/lib/live-line-checks';
import { addLiveCorrection } from '../src/lib/live-corrections';
import { learnerLineCorrections } from '../src/lib/inline-corrections';
import { learnerCorrectionFromFields } from '../src/lib/live-tools';
import { BoloApiError } from '../src/services/bolo-api';
import type { ChatMessage, StructuredCorrection } from '../src/state/app-state-types';

const mockUpdateDiagnostics = jest.fn();
const mockRecordOutcome = jest.fn();
jest.mock('@/lib/live-diagnostics', () => {
  const actual = jest.requireActual<typeof import('../src/lib/live-diagnostics')>('../src/lib/live-diagnostics');
  return {
    getLiveDiagnostics: () => ({ correctionsStored: 0, correctionsShown: 0 }),
    updateLiveDiagnostics: (patch: unknown) => mockUpdateDiagnostics(patch),
    saveLiveDiagnostics: jest.fn(),
    recordLiveLineCheckOutcome: (outcome: string) => mockRecordOutcome(outcome),
    liveLineCheckErrorOutcome: actual.liveLineCheckErrorOutcome,
  };
});

const LINE = 'मैंने दो किताब खरीदा';
const REPLY = 'Good try. You should say, मैंने दो किताबें खरीदीं.';
const FIELDS = { youSaid: 'दो किताब खरीदा', sayDevanagari: 'दो किताबें खरीदीं', sayRomanized: 'do kitaabein khareedeen', sayEnglish: 'bought two books' };
const CORRECTION: StructuredCorrection = {
  youSaid: { devanagari: 'दो किताब खरीदा' },
  say: { devanagari: 'दो किताबें खरीदीं', romanized: 'do kitaabein khareedeen', english: 'bought two books' },
};
const TOOL_CORRECTION: StructuredCorrection = { youSaid: { devanagari: 'किताब' }, say: { devanagari: 'किताबें', romanized: 'kitaabein' } };

const you = (id: string, text: string): ChatMessage => ({ id, role: 'you', text });
const asha = (id: string, text: string): ChatMessage => ({ id, role: 'asha', text, language: 'en' });
const turn = [you('y1', LINE), asha('a1', REPLY)];

type Request = NonNullable<Parameters<typeof startLiveLineChecks>[0]['request']>;

function start(answer: Awaited<ReturnType<Request>>['correction'] | Error = FIELDS) {
  const request = jest.fn<ReturnType<Request>, Parameters<Request>>(async () => {
    if (answer instanceof Error) throw answer;
    return { correction: answer };
  });
  resetLiveCorrections();
  startLiveLineChecks({ clientId: 'client-12345678', request });
  return request;
}

/** Lets a resolved request and its follow-up work finish. */
async function settle() {
  await jest.advanceTimersByTimeAsync(0);
}

describe('liveTurns', () => {
  it('pairs each learner line with everything Asha said before the next one', () => {
    expect(liveTurns([
      asha('a0', 'Namaste!'),
      you('y1', '  tum   kaise ho '),
      asha('a1', 'Let me check.'),
      asha('a2', 'Say aap.'),
      { ...you('y2', 'theek hai'), corrections: [TOOL_CORRECTION] },
    ])).toEqual([
      { id: 'y1', line: 'tum kaise ho', reply: 'Let me check. Say aap.', closed: true, corrected: false },
      { id: 'y2', line: 'theek hai', reply: '', closed: false, corrected: true },
    ]);
  });

  it('never counts what Asha said before a learner line as the reply to it', () => {
    // Captions normally arrive learner first. If a learner row ever lands after
    // Asha's reply row, that reply stays with the earlier turn; the server then
    // finds none of its wrong words in that earlier line and reports nothing.
    expect(liveTurns([you('y1', 'namaste'), asha('a1', 'Say aap.'), you('y2', 'tum kaise ho')])).toEqual([
      { id: 'y1', line: 'namaste', reply: 'Say aap.', closed: true, corrected: false },
      { id: 'y2', line: 'tum kaise ho', reply: '', closed: false, corrected: false },
    ]);
  });
});

// Answers the model gave for these turns on 2026-12-09, copied as returned.
describe('corrections the server really returns', () => {
  it.each([
    ['Mujhe chai pasand hoon', { youSaid: 'pasand hoon', sayDevanagari: 'पसंद है', sayRomanized: 'pasand hai', sayEnglish: 'like (is)', note: "Correct verb to express liking is 'hai', not 'hoon'." }],
    ['मैंने दो किताब खरीदा', { youSaid: 'दो किताब खरीदा', sayDevanagari: 'दो किताबें खरीदीं', sayRomanized: 'do kitaabein kharideen', sayEnglish: 'two books bought', note: 'Plural nouns and verbs must agree in number and gender' }],
    ['मैंने दो किताब खरीदा', { youSaid: 'दो किताब', sayDevanagari: 'दो किताबें', sayRomanized: 'do kitaben', sayEnglish: 'two books' }],
    ['मेरा बहन साथ आया', { youSaid: 'मेरा बहन', sayDevanagari: 'मेरी बहन', sayRomanized: 'meri bahan', sayEnglish: 'my sister (feminine)' }],
    ['मेरा बहन साथ आया', { youSaid: 'मेरा बहन साथ आया', sayDevanagari: 'मेरी बहन साथ आई', sayRomanized: 'meri bahan saath aai', sayEnglish: 'My sister came along' }],
  ])('become a correction the app can underline in "%s"', async (line, fields) => {
    const correction = learnerCorrectionFromFields(fields);
    expect(correction).not.toBeNull();
    expect(correction!.say.devanagari).toBe(fields.sayDevanagari);
    expect(learnerLineCorrections(line, [correction!], 'both').matched).toHaveLength(1);

    // And end to end through the checker, onto that line.
    jest.useFakeTimers();
    try {
      start(fields);
      const rows = [you('y1', line), asha('a1', `Say ${fields.sayDevanagari}.`)];
      withLiveCorrections(rows);
      await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
      await settle();
      expect(withLiveCorrections(rows)[0]!.corrections).toEqual([correction]);
    } finally {
      stopLiveLineChecks();
      resetLiveCorrections();
      jest.useRealTimers();
    }
  });
});

describe('live line checks', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockUpdateDiagnostics.mockClear();
    mockRecordOutcome.mockClear();
  });
  afterEach(() => {
    stopLiveLineChecks();
    resetLiveCorrections();
    jest.useRealTimers();
  });

  it('asks about a turn once Asha’s reply has settled and puts the correction on that line', async () => {
    const request = start();
    const redraw = jest.fn();
    const unsubscribe = subscribeLiveCorrections(redraw);
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS - 1);
    expect(request).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]![0]).toEqual({ clientId: 'client-12345678', line: LINE, reply: REPLY });
    await settle();

    expect(liveCorrectionEntries()).toEqual([{ correction: CORRECTION, anchorId: 'y1', source: 'line' }]);
    expect(redraw).toHaveBeenCalledTimes(1);
    expect(withLiveCorrections(turn)[0]!.corrections).toEqual([CORRECTION]);
    expect(mockUpdateDiagnostics).toHaveBeenCalledWith({ lineChecks: 1, lineCorrections: 1 });
    // A settled, checked turn is never asked about again.
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS * 4);
    expect(request).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('waits while the reply is still arriving', async () => {
    const request = start(null);
    withLiveCorrections([you('y1', LINE), asha('a1', 'Good try.')]);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS - 500);
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS - 500);
    expect(request).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(500);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]![0].reply).toBe(REPLY);
  });

  it('checks once more when a reply grows after a hand-off pause, and no more than that', async () => {
    const request = start(null);
    withLiveCorrections([you('y1', LINE), asha('a1', 'Let me check that.')]);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();
    expect(request).toHaveBeenCalledTimes(1);
    withLiveCorrections([you('y1', LINE), asha('a1', 'Let me check that.'), asha('a2', REPLY)]);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[1]![0].reply).toBe(`Let me check that. ${REPLY}`);
    withLiveCorrections([you('y1', LINE), asha('a1', 'Let me check that.'), asha('a2', `${REPLY} Try again.`)]);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS * 2);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('checks a turn quickly once the learner has spoken again', async () => {
    const request = start(null);
    withLiveCorrections([...turn, you('y2', 'ठीक है')]);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_CLOSED_SETTLE_MS);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]![0].line).toBe(LINE);
  });

  it('does not ask before Asha has replied', async () => {
    const request = start();
    withLiveCorrections([you('y1', LINE)]);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS * 3);
    expect(request).not.toHaveBeenCalled();
  });

  it('does not ask about a line Asha already reported a correction for', async () => {
    const request = start();
    withLiveCorrections(turn);
    addLiveCorrection(TOOL_CORRECTION);
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS * 2);
    expect(request).not.toHaveBeenCalled();
  });

  it('lets a correction Asha reports win over one the check found, whichever came first', async () => {
    let answer: (value: { correction: typeof FIELDS }) => void = () => undefined;
    const request = jest.fn<ReturnType<Request>, Parameters<Request>>(() => new Promise((resolve) => { answer = resolve; }));
    resetLiveCorrections();
    startLiveLineChecks({ clientId: 'client-12345678', request });
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    expect(request).toHaveBeenCalledTimes(1);
    // Asha's own report lands while the check is still out.
    addLiveCorrection(TOOL_CORRECTION);
    withLiveCorrections(turn);
    answer({ correction: FIELDS });
    await settle();
    expect(liveCorrectionEntries().map((entry) => entry.source)).toEqual(['tool']);

    // The other order: the check's correction is stored first, then Asha reports hers.
    start();
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();
    expect(withLiveCorrections(turn)[0]!.corrections).toEqual([CORRECTION]);
    addLiveCorrection(TOOL_CORRECTION);
    expect(withLiveCorrections(turn)[0]!.corrections).toEqual([TOOL_CORRECTION]);
  });

  it('drops an answer that arrives after the call ended', async () => {
    let answer: (value: { correction: typeof FIELDS }) => void = () => undefined;
    const request = jest.fn<ReturnType<Request>, Parameters<Request>>(() => new Promise((resolve) => { answer = resolve; }));
    resetLiveCorrections();
    startLiveLineChecks({ clientId: 'client-12345678', request });
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    expect(request.mock.calls[0]![1]!.aborted).toBe(false);
    resetLiveCorrections();
    expect(request.mock.calls[0]![1]!.aborted).toBe(true);
    // The next call reuses row ids; the late answer must not land on its first line.
    withLiveCorrections(turn);
    answer({ correction: FIELDS });
    await settle();
    expect(liveCorrectionEntries()).toEqual([]);
  });

  it('drops a correction whose words are no longer in the revised line, or that breaks display rules', async () => {
    const request = start();
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS - 1);
    // A late caption rewrites the learner line just before the answer is used.
    let answer: (value: { correction: typeof FIELDS }) => void = () => undefined;
    request.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    await jest.advanceTimersByTimeAsync(1);
    withLiveCorrections([you('y1', 'मैंने दो किलो खरीदा'), asha('a1', REPLY)]);
    answer({ correction: FIELDS });
    await settle();
    expect(liveCorrectionEntries()).toEqual([]);

    start({ ...FIELDS, sayDevanagari: 'do kitaabein' });
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();
    expect(liveCorrectionEntries()).toEqual([]);
  });

  it('keeps the call going when a check fails, and stops asking after a rate limit', async () => {
    const failing = start(new BoloApiError('offline', { kind: 'network' }));
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();
    expect(liveCorrectionEntries()).toEqual([]);
    withLiveCorrections([...turn, you('y2', 'tum kaise ho'), asha('a2', 'Say aap kaise hain.')]);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    expect(failing).toHaveBeenCalledTimes(2);

    const limited = start(new BoloApiError('paused', { kind: 'http', status: 429 }));
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();
    withLiveCorrections([...turn, you('y2', 'tum kaise ho'), asha('a2', 'Say aap kaise hain.')]);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS * 2);
    expect(limited).toHaveBeenCalledTimes(1);
    // The next call asks again.
    resetLiveCorrections();
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    expect(limited).toHaveBeenCalledTimes(2);
  });

  it('stops asking a server that has no such route, for later calls too', async () => {
    const request = start(new BoloApiError('missing', { kind: 'http', status: 404 }));
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();
    resetLiveCorrections();
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS * 2);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('stops at the per-call limit', async () => {
    const request = start(null);
    const rows: ChatMessage[] = [];
    for (let index = 0; index < MAX_LINE_CHECKS_PER_CALL + 5; index += 1) {
      rows.push(you(`y${index}`, `line ${index}`), asha(`a${index}`, `reply ${index}`));
      withLiveCorrections(rows.slice(-6));
      await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
      await settle();
    }
    expect(request).toHaveBeenCalledTimes(MAX_LINE_CHECKS_PER_CALL);
  });

  it('asks nothing once stopped', async () => {
    const request = start();
    stopLiveLineChecks();
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS * 2);
    expect(request).not.toHaveBeenCalled();
  });

  it('still checks the final closed reply after two mid-reply pauses burned open checks on partial replies', async () => {
    const turn2Line = 'Main kitaab khareedataa';
    const turn2Correction = {
      youSaid: 'khareedataa',
      sayDevanagari: 'खरीदता हूँ',
      sayRomanized: 'khareedataa hoon',
      sayEnglish: 'buy (male)',
    };
    const request = jest.fn<ReturnType<Request>, Parameters<Request>>(async ({ reply }) => ({
      correction: reply.includes('khareedataa hoon') ? turn2Correction : null,
    }));
    resetLiveCorrections();
    startLiveLineChecks({ clientId: 'client-12345678', request });

    // Turn 1 with a mid-reply pause.
    withLiveCorrections([you('y1', 'Mujhe chaay pasand hai'), asha('a1', 'Good! That means I like tea.')]);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();
    withLiveCorrections([
      you('y1', 'Mujhe chaay pasand hai'),
      asha('a1', 'Good! That means I like tea. Nice simple sentence. Do you like coffee too?'),
    ]);

    // Turn 2: two partial chunks each pause long enough to trigger an open check returning null.
    const t1 = [
      you('y1', 'Mujhe chaay pasand hai'),
      asha('a1', 'Good! That means I like tea. Nice simple sentence. Do you like coffee too?'),
    ];
    withLiveCorrections([...t1, you('y2', turn2Line), asha('a2', 'Hmm, let me see.')]);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();

    withLiveCorrections([...t1, you('y2', turn2Line), asha('a2', 'Hmm, let me see. I think you meant you buy a book.')]);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();

    // Full correction + separate "Try repeating one." row arrives, then learner speaks again (closing Turn 2).
    const fullTurn2 = [
      ...t1,
      you('y2', turn2Line),
      asha('a2', "Hmm, let me see. I think you meant you buy a book. A more natural way to say that in Hindi is, 'main kitaab khareedataa hoon' if you're male, or 'main kitaab khareedatee hoon' if you're female."),
      asha('a3', 'Try repeating one.'),
      you('y3', 'Main kitaab khareedataa hoon'),
    ];
    withLiveCorrections(fullTurn2);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_CLOSED_SETTLE_MS);
    await settle();

    expect(liveCorrectionEntries()).toHaveLength(1);
    expect(withLiveCorrections(fullTurn2)[2]!.corrections?.[0]?.say.romanized).toBe('khareedataa hoon');
  });

  it('flushes an unsettled final turn on disconnect, lands its correction, then resets state', async () => {
    let answer: (value: { correction: typeof FIELDS }) => void = () => undefined;
    const request = jest.fn<ReturnType<Request>, Parameters<Request>>(() => new Promise((resolve) => { answer = resolve; }));
    const redraw = jest.fn();
    const unsubscribe = subscribeLiveCorrections(redraw);
    try {
      resetLiveCorrections();
      startLiveLineChecks({ clientId: 'client-12345678', request });
      withLiveCorrections(turn);
      // Disconnect 1s after Asha finishes (before LINE_CHECK_SETTLE_MS).
      await jest.advanceTimersByTimeAsync(1_000);
      expect(request).not.toHaveBeenCalled();

      finishLiveLineChecks();
      expect(request).toHaveBeenCalledTimes(1);
      expect(request.mock.calls[0]![1]!.aborted).toBe(false);

      // Answer arrives 2s after disconnect, replays onto the transcript, and then clears module state.
      await jest.advanceTimersByTimeAsync(2_000);
      answer({ correction: FIELDS });
      await settle();

      expect(redraw).toHaveBeenCalledTimes(1);
      expect(mockRecordOutcome).toHaveBeenCalledWith('stored');
      expect(liveCorrectionEntries()).toEqual([]);
    } finally {
      unsubscribe();
    }
  });

  it('waits after hang-up for a slow check on a turn that newer turns have pushed out of the window', async () => {
    const answers: ((value: { correction: typeof FIELDS | null }) => void)[] = [];
    const request = jest.fn<ReturnType<Request>, Parameters<Request>>(() => new Promise((resolve) => { answers.push(resolve); }));
    resetLiveCorrections();
    startLiveLineChecks({ clientId: 'client-12345678', request });
    const rows = [...turn];
    withLiveCorrections(rows);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    expect(request).toHaveBeenCalledTimes(1);

    // The first check is still out when three more turns arrive and are answered.
    for (const n of [2, 3, 4]) {
      rows.push(you(`y${n}`, `namaste ${n}`), asha(`a${n}`, 'Bahut achchha.'));
      withLiveCorrections(rows);
      await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    }
    expect(request).toHaveBeenCalledTimes(4);
    answers.slice(1).forEach((answer) => answer({ correction: null }));
    await settle();

    finishLiveLineChecks();
    await settle();
    expect(request.mock.calls[0]![1]!.aborted).toBe(false);

    answers[0]!({ correction: FIELDS });
    await settle();
    expect(mockRecordOutcome).toHaveBeenCalledWith('stored');
    expect(liveCorrectionEntries()).toEqual([]);
  });

  it('stores a correction whose words cross from Latin into Devanagari in the caption', async () => {
    const fields = { youSaid: 'office जाता है', sayDevanagari: 'ऑफ़िस जाती है', sayRomanized: 'office jaatee hai' };
    const correction = learnerCorrectionFromFields(fields);
    expect(correction).not.toBeNull();
    const line = 'मेरी बहन office जाता है';
    // The words sit in two display runs, so there is nothing to underline.
    expect(learnerLineCorrections(line, [correction!], 'both').matched).toEqual([]);

    start(fields);
    const rows = [you('y1', line), asha('a1', 'Say ऑफ़िस जाती है.')];
    withLiveCorrections(rows);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();
    expect(mockRecordOutcome).toHaveBeenCalledWith('stored');
    expect(withLiveCorrections(rows)[0]!.corrections).toEqual([correction]);

    // Words the caption does not hold are still refused.
    mockRecordOutcome.mockClear();
    start(fields);
    withLiveCorrections([you('y1', 'मेरी बहन school जाता है'), asha('a1', 'Say ऑफ़िस जाती है.')]);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();
    expect(mockRecordOutcome).toHaveBeenCalledWith('drop:no_match');
    expect(liveCorrectionEntries()).toEqual([]);
  });

  it('aborts a stalled post-disconnect check after the grace window and records err:timeout', async () => {
    const request = jest.fn<ReturnType<Request>, Parameters<Request>>(() => new Promise(() => undefined));
    resetLiveCorrections();
    startLiveLineChecks({ clientId: 'client-12345678', request });
    withLiveCorrections(turn);
    finishLiveLineChecks();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]![1]!.aborted).toBe(false);

    await jest.advanceTimersByTimeAsync(POST_DISCONNECT_GRACE_MS);
    expect(request.mock.calls[0]![1]!.aborted).toBe(true);
    expect(mockRecordOutcome).toHaveBeenCalledWith('err:timeout');
    expect(liveCorrectionEntries()).toEqual([]);
  });

  it('keeps a call’s corrections when the saved chat changes during the call', async () => {
    start();
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();
    expect(liveCorrectionEntries()).toHaveLength(1);

    // A typed message mid-call reaches the same boundary; the call is not over.
    cancelFinishedLiveLineChecks();
    expect(liveCorrectionEntries()).toHaveLength(1);
    expect(withLiveCorrections(turn)[0]!.corrections).toEqual([CORRECTION]);
  });

  it('drops the answer still on its way when the saved chat changes after the call', async () => {
    let answer: (value: { correction: typeof FIELDS }) => void = () => undefined;
    const request = jest.fn<ReturnType<Request>, Parameters<Request>>(() => new Promise((resolve) => { answer = resolve; }));
    const redraw = jest.fn();
    const unsubscribe = subscribeLiveCorrections(redraw);
    try {
      resetLiveCorrections();
      startLiveLineChecks({ clientId: 'client-12345678', request });
      withLiveCorrections(turn);
      finishLiveLineChecks();
      expect(request).toHaveBeenCalledTimes(1);

      cancelFinishedLiveLineChecks();
      expect(request.mock.calls[0]![1]!.aborted).toBe(true);
      answer({ correction: FIELDS });
      await settle();
      expect(redraw).not.toHaveBeenCalled();
      expect(liveCorrectionEntries()).toEqual([]);
    } finally {
      unsubscribe();
    }
  });

  it('sends nothing at the end of a call once checks were stopped for withdrawn consent or deleted data', async () => {
    const request = start();
    withLiveCorrections(turn);
    stopLiveLineChecks();
    resetLiveCorrections();
    // The call is still winding down: one more caption snapshot, then the disconnect.
    withLiveCorrections(turn);
    finishLiveLineChecks();
    await jest.advanceTimersByTimeAsync(POST_DISCONNECT_GRACE_MS);
    expect(request).not.toHaveBeenCalled();
    expect(liveCorrectionEntries()).toEqual([]);
  });

  it('records content-free outcome codes across null, drop, limit, and error branches', async () => {
    // null
    start(null);
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();
    expect(mockRecordOutcome).toHaveBeenCalledWith('sent');
    expect(mockRecordOutcome).toHaveBeenCalledWith('null');

    // drop:invalid
    mockRecordOutcome.mockClear();
    start({ ...FIELDS, sayDevanagari: 'not devanagari' });
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();
    expect(mockRecordOutcome).toHaveBeenCalledWith('drop:invalid');

    // drop:has_tool when tool correction lands while check is in flight
    mockRecordOutcome.mockClear();
    let resolveInFlight: (value: { correction: typeof FIELDS }) => void = () => undefined;
    const deferred = jest.fn<ReturnType<Request>, Parameters<Request>>(() => new Promise((resolve) => { resolveInFlight = resolve; }));
    resetLiveCorrections();
    startLiveLineChecks({ clientId: 'client-12345678', request: deferred });
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    addLiveCorrection(TOOL_CORRECTION);
    withLiveCorrections(turn);
    resolveInFlight({ correction: FIELDS });
    await settle();
    expect(mockRecordOutcome).toHaveBeenCalledWith('drop:has_tool');

    // drop:row_gone when learner row disappears while check is in flight
    mockRecordOutcome.mockClear();
    const deferredGone = jest.fn<ReturnType<Request>, Parameters<Request>>(() => new Promise((resolve) => { resolveInFlight = resolve; }));
    resetLiveCorrections();
    startLiveLineChecks({ clientId: 'client-12345678', request: deferredGone });
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    withLiveCorrections([you('y2', 'दूसरी लाइन'), asha('a2', 'ठीक है')]);
    resolveInFlight({ correction: FIELDS });
    await settle();
    expect(mockRecordOutcome).toHaveBeenCalledWith('drop:row_gone');

    // drop:no_match
    mockRecordOutcome.mockClear();
    const deferredNoMatch = jest.fn<ReturnType<Request>, Parameters<Request>>(() => new Promise((resolve) => { resolveInFlight = resolve; }));
    resetLiveCorrections();
    startLiveLineChecks({ clientId: 'client-12345678', request: deferredNoMatch });
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    withLiveCorrections([you('y1', 'मैंने दो किलो खरीदा'), asha('a1', REPLY)]);
    resolveInFlight({ correction: FIELDS });
    await settle();
    expect(mockRecordOutcome).toHaveBeenCalledWith('drop:no_match');

    // drop:stale
    mockRecordOutcome.mockClear();
    const deferredStale = jest.fn<ReturnType<Request>, Parameters<Request>>(() => new Promise((resolve) => { resolveInFlight = resolve; }));
    resetLiveCorrections();
    startLiveLineChecks({ clientId: 'client-12345678', request: deferredStale });
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    resetLiveCorrections();
    resolveInFlight({ correction: FIELDS });
    await settle();
    expect(mockRecordOutcome).toHaveBeenCalledWith('drop:stale');

    // err:network & err:429
    mockRecordOutcome.mockClear();
    start(new BoloApiError('offline', { kind: 'network' }));
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();
    expect(mockRecordOutcome).toHaveBeenCalledWith('err:network');

    mockRecordOutcome.mockClear();
    start(new BoloApiError('rate limited', { kind: 'http', status: 429 }));
    withLiveCorrections(turn);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();
    expect(mockRecordOutcome).toHaveBeenCalledWith('err:429');

    // drop:limit on open-turn line cap
    mockRecordOutcome.mockClear();
    start(null);
    withLiveCorrections([you('y1', LINE), asha('a1', 'Part 1')]);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();
    withLiveCorrections([you('y1', LINE), asha('a1', 'Part 1 Part 2')]);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    await settle();
    withLiveCorrections([you('y1', LINE), asha('a1', 'Part 1 Part 2 Part 3')]);
    await jest.advanceTimersByTimeAsync(LINE_CHECK_SETTLE_MS);
    expect(mockRecordOutcome).toHaveBeenCalledWith('drop:limit');
  });
});
