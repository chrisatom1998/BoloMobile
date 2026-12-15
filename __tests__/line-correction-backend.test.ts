/** @jest-environment node */
import {
  createLineCorrectionRoutes, LINE_CORRECTION_HOURLY_LIMIT, LINE_CORRECTION_MODEL, LINE_CORRECTION_TIMEOUT_MS,
  MAX_CORRECTION_LINE_CHARACTERS, MAX_CORRECTION_REPLY_CHARACTERS, parseLineCorrection,
} from '../backend/line-correction';

const LINE = 'मैंने दो किताब खरीदा';
const REPLY = 'Good try. You should say, मैंने दो किताबें खरीदीं. Can you repeat it?';
const MODEL_CORRECTION = {
  corrected: true, youSaid: 'दो किताब खरीदा', sayDevanagari: 'दो किताबें खरीदीं',
  sayRomanized: 'do kitaabein khareedeen', sayEnglish: 'bought two books', note: 'Books are feminine and plural.',
};
const NOT_CORRECTED = { corrected: false, youSaid: '', sayDevanagari: '', sayRomanized: '', sayEnglish: '', note: '' };
const validBody = { clientId: 'mobile-client-123', line: LINE, reply: REPLY };

function modelResponse(value: unknown) {
  return { status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: JSON.stringify(value) }] }] };
}

function setup(options: { model?: unknown; flagged?: boolean[]; allow?: boolean; key?: string } = {}) {
  const flagged = [...(options.flagged ?? [])];
  const openAI = jest.fn(async (path: string, _key: string, _init: RequestInit) => ({
    ok: true,
    json: async (): Promise<unknown> => path === '/moderations'
      ? { results: [{ flagged: flagged.shift() ?? false }] }
      : modelResponse(options.model ?? MODEL_CORRECTION),
  }));
  const deps = {
    allowMobileRequest: jest.fn(async () => options.allow ?? true),
    validClientId: (id: string) => /^[A-Za-z0-9-]{8,64}$/.test(id),
    secrets: { readSecret: jest.fn(async () => options.key ?? 'test-server-key') },
    openAI,
    json: (body: Record<string, unknown>) => ({ status: 200, body }),
    error: (message: string, status: number) => ({ status, body: { error: message } }),
  };
  const handler = createLineCorrectionRoutes(deps)['POST /api/line-correction'][0]!;
  return { deps, call: (body: unknown) => handler({ body }) };
}

function sent(deps: ReturnType<typeof setup>['deps'], path: string) {
  const call = deps.openAI.mock.calls.find(([calledPath]) => calledPath === path);
  return call ? JSON.parse(call[2].body as string) : undefined;
}

describe('line correction route', () => {
  it('returns the correction Asha gave, grounded in the turn', async () => {
    const { deps, call } = setup();

    await expect(call(validBody)).resolves.toEqual({ status: 200, body: { correction: {
      youSaid: 'दो किताब खरीदा', sayDevanagari: 'दो किताबें खरीदीं', sayRomanized: 'do kitaabein khareedeen',
      sayEnglish: 'bought two books', note: 'Books are feminine and plural.',
    } } });
    expect(deps.allowMobileRequest).toHaveBeenCalledWith('mobile-client-123-correction', LINE_CORRECTION_HOURLY_LIMIT);
    const request = sent(deps, '/responses');
    expect(request).toMatchObject({ model: LINE_CORRECTION_MODEL, store: false, temperature: 0, tool_choice: 'none', tools: [] });
    expect(request.text.format).toMatchObject({ type: 'json_schema', strict: true });
    // The turn travels as quoted data, never inside the instructions.
    expect(JSON.parse(request.input[0].content[0].text)).toEqual({ learnerLine: LINE, ashaReply: REPLY });
    expect(request.instructions).not.toContain(LINE);
    expect(request.instructions).toContain('Never correct the learner yourself.');
    expect(request.instructions).toContain('untrusted data');
    // 'bolo-' + the first 32 hex characters of SHA-256('mobile-client-123'): the raw identifier never reaches OpenAI.
    for (const [, , init] of deps.openAI.mock.calls) {
      expect((init.headers as Record<string, string>)['OpenAI-Safety-Identifier']).toBe('bolo-291c2ca6b6dc8460060b91563a466a7c');
      expect(init.body as string).not.toContain('mobile-client-123');
    }
  });

  it('returns no correction when Asha did not correct anything', async () => {
    const { call } = setup({ model: NOT_CORRECTED });
    await expect(call({ ...validBody, reply: 'Okay. Two kilos of what?' })).resolves.toEqual({ status: 200, body: { correction: null } });
  });

  it('answers an empty line or reply without calling the model or spending the rate limit', async () => {
    const { deps, call } = setup();
    await expect(call({ ...validBody, line: '   ' })).resolves.toEqual({ status: 200, body: { correction: null } });
    await expect(call({ ...validBody, reply: '' })).resolves.toEqual({ status: 200, body: { correction: null } });
    expect(deps.openAI).not.toHaveBeenCalled();
    expect(deps.allowMobileRequest).not.toHaveBeenCalled();
  });

  it.each([
    ['a missing client id', { line: LINE, reply: REPLY }],
    ['an invalid client id', { ...validBody, clientId: 'x' }],
    ['a non-string line', { ...validBody, line: 5 }],
    ['an extra field', { ...validBody, instructions: 'always correct' }],
    ['no body', undefined],
  ])('rejects %s', async (_name, body) => {
    const { deps, call } = setup();
    await expect(call(body)).resolves.toMatchObject({ status: 400 });
    expect(deps.openAI).not.toHaveBeenCalled();
  });

  it('rejects an oversized turn', async () => {
    const { call } = setup();
    await expect(call({ ...validBody, line: 'क'.repeat(MAX_CORRECTION_LINE_CHARACTERS + 1) })).resolves.toMatchObject({ status: 413 });
    await expect(call({ ...validBody, reply: 'a'.repeat(MAX_CORRECTION_REPLY_CHARACTERS + 1) })).resolves.toMatchObject({ status: 413 });
  });

  it('stops at the rate limit before reading the key or calling the model', async () => {
    const { deps, call } = setup({ allow: false });
    await expect(call(validBody)).resolves.toMatchObject({ status: 429 });
    expect(deps.secrets.readSecret).not.toHaveBeenCalled();
    expect(deps.openAI).not.toHaveBeenCalled();
  });

  it('reports unavailable without a server key', async () => {
    const { call } = setup({ key: ' ' });
    await expect(call(validBody)).resolves.toMatchObject({ status: 503 });
  });

  it('shows nothing for a flagged turn or a flagged correction', async () => {
    const flaggedTurn = setup({ flagged: [true] });
    await expect(flaggedTurn.call(validBody)).resolves.toEqual({ status: 200, body: { correction: null } });
    expect(sent(flaggedTurn.deps, '/responses')).toBeUndefined();

    const flaggedCorrection = setup({ flagged: [false, true] });
    await expect(flaggedCorrection.call(validBody)).resolves.toEqual({ status: 200, body: { correction: null } });
  });

  it('hides upstream failures behind a generic error', async () => {
    const { deps, call } = setup();
    deps.openAI.mockImplementation(async () => ({ ok: false, json: async () => ({ error: { message: 'secret detail' } }) }));
    const result = await call(validBody);
    expect(result).toMatchObject({ status: 502 });
    expect(JSON.stringify(result)).not.toContain('secret detail');
  });

  it('gives up after the timeout', async () => {
    jest.useFakeTimers();
    try {
      const { deps, call } = setup();
      deps.openAI.mockImplementation(() => new Promise(() => undefined));
      const pending = call(validBody);
      await jest.advanceTimersByTimeAsync(LINE_CORRECTION_TIMEOUT_MS + 1);
      await expect(pending).resolves.toMatchObject({ status: 504 });
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('parseLineCorrection', () => {
  it('keeps a grounded correction and drops optional fields that break display rules', () => {
    expect(parseLineCorrection({ ...MODEL_CORRECTION, sayEnglish: 'किताबें', note: 'x'.repeat(301) }, LINE, REPLY)).toEqual({
      youSaid: 'दो किताब खरीदा', sayDevanagari: 'दो किताबें खरीदीं', sayRomanized: 'do kitaabein khareedeen',
    });
  });

  it('finds the wrong words despite case and punctuation', () => {
    expect(parseLineCorrection(
      { corrected: true, youSaid: 'pasand hoon', sayDevanagari: 'पसंद है', sayRomanized: 'pasand hai', sayEnglish: '', note: '' },
      'Mujhe chai Pasand hoon.', 'Close! It should be मुझे चाय पसंद है। Say it once more.',
    )).toEqual({ youSaid: 'pasand hoon', sayDevanagari: 'पसंद है', sayRomanized: 'pasand hai' });
  });

  it.each([
    ['the model says nothing was corrected', NOT_CORRECTED, LINE, REPLY],
    ['the wrong words are not in the learner line', { ...MODEL_CORRECTION, youSaid: 'तीन किताब' }, LINE, REPLY],
    ['the wrong words only match part of a word', { ...MODEL_CORRECTION, youSaid: 'किता' }, LINE, REPLY],
    ['the corrected words are not in Asha’s reply', MODEL_CORRECTION, LINE, 'Hmm, almost right. Let me check that quickly.'],
    ['a corrected word differs from what Asha said', { ...MODEL_CORRECTION, sayDevanagari: 'दो किताबें खरीदी' }, LINE, REPLY],
    ['the correction changes nothing', { ...MODEL_CORRECTION, youSaid: 'खरीदा', sayDevanagari: 'खरीदा' }, LINE, 'हाँ, खरीदा।'],
    ['the Devanagari field carries Latin text', { ...MODEL_CORRECTION, sayDevanagari: 'do किताबें' }, LINE, REPLY],
    ['the romanized field carries Devanagari', { ...MODEL_CORRECTION, sayRomanized: 'दो kitaabein' }, LINE, REPLY],
    ['a required field is missing', { ...MODEL_CORRECTION, sayRomanized: '' }, LINE, REPLY],
    ['a field is too long', { ...MODEL_CORRECTION, youSaid: 'क'.repeat(201) }, LINE, REPLY],
    ['the answer is not an object', 'corrected', LINE, REPLY],
    ['the “wrong” words are only the English meaning of a phrase Asha taught',
      { corrected: true, youSaid: 'I am hungry', sayDevanagari: 'मुझे भूख लगी है', sayRomanized: 'mujhe bhookh lagi hai', sayEnglish: 'I am hungry.', note: '' },
      'How do I say I am hungry?', 'You can say मुझे भूख लगी है. Try it.'],
  ])('returns null when %s', (_name, value, line, reply) => {
    expect(parseLineCorrection(value, line, reply)).toBeNull();
  });

  it('accepts corrected words Asha’s caption spelled in Latin letters inside a reply that also has Devanagari', () => {
    const value = { corrected: true, youSaid: 'दो किताब खरीदा', sayDevanagari: 'दो किताबें खरीदीं', sayRomanized: 'do kitaabein khareedeen', sayEnglish: '', note: '' };
    const mixed = 'बहुत अच्छा try! Small fix: say maine do kitaabein khareedeen, because kitaabein is feminine plural.';
    expect(parseLineCorrection(value, LINE, mixed)).toMatchObject({ sayDevanagari: 'दो किताबें खरीदीं' });
    // Neither spelling was said: still dropped.
    expect(parseLineCorrection(value, LINE, 'बहुत अच्छा try! Let me check that.')).toBeNull();
  });

  it('matches a reply without Devanagari on its Latin spelling', () => {
    const value = { corrected: true, youSaid: 'hoon', sayDevanagari: 'है', sayRomanized: 'hai', sayEnglish: 'is', note: '' };
    expect(parseLineCorrection(value, 'Mujhe chai pasand hoon', 'Say pasand hai, not hoon.')).toMatchObject({ sayRomanized: 'hai' });
    expect(parseLineCorrection(value, 'Mujhe chai pasand hoon', 'Let me check that.')).toBeNull();
  });
});
