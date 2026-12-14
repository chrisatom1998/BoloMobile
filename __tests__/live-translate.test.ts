import { buildReplyContext, formatListeningTime, pairTranslationLines, REPLY_HELP_QUESTION, splitTranslationNote } from '@/lib/live-translate';
import { createLiveTranscriptStore, type LiveTranscriptRow } from '@/lib/live-transcripts';
import { buildMobileChatPayload, createLiveCall } from '@/services/bolo-api';

function row(id: string, speaker: 'you' | 'asha', text: string): LiveTranscriptRow {
  return { id, speaker, text, startMs: 0, endMs: 0, fragments: [] };
}

describe('Live Translate pairing', () => {
  it('does not attach the tail of a cleared translation to the next sentence', () => {
    const store = createLiveTranscriptStore('t');
    store.append('you', { delta: 'चाय चाहिए', start_ms: 0, end_ms: 500 });
    store.append('asha', { delta: 'I would like ', start_ms: 700, end_ms: 1000 });
    store.clear();
    const next = store.append('you', { delta: 'पानी चाहिए', start_ms: 1100, end_ms: 1600 })!;

    // The previous translation keeps streaming even after the next input arrives.
    expect(store.append('asha', { delta: 'some ', start_ms: 1000, end_ms: 1190 })).toBeNull();
    expect(store.append('asha', { delta: 'tea.', start_ms: 1200, end_ms: 1380 })).toBeNull();
    expect(pairTranslationLines(next.rows)[0]).toMatchObject({ english: '', pending: true });

    const first = store.append('asha', { delta: 'Water', start_ms: 1700, end_ms: 1800 })!;
    // An even later fragment cannot reopen the old row or extend the filter into the new one.
    expect(store.append('asha', { delta: ' please.', start_ms: 1390, end_ms: 1690 })).toBeNull();
    const last = store.append('asha', { delta: ', please.', start_ms: 1800, end_ms: 1950 })!;
    expect(last.row.id).toBe(first.row.id);
    expect(pairTranslationLines(last.rows)).toEqual([
      { id: next.row.id, hindi: 'पानी चाहिए', english: 'Water, please.', note: '', pending: false },
    ]);
  });

  it('rejects delayed captions across repeated clears, including gaps before the next input', () => {
    const store = createLiveTranscriptStore('t');
    store.append('you', { delta: 'पहला', start_ms: 0, end_ms: 600 });
    store.append('asha', { delta: 'One', start_ms: 800, end_ms: 1100 });
    store.clear();
    store.clear();
    expect(store.append('you', { delta: 'late input', start_ms: 100, end_ms: 450 })).toBeNull();
    expect(store.append('asha', { delta: 'old', start_ms: 1200, end_ms: 1500 })).toBeNull();
    store.append('you', { delta: 'दूसरा', start_ms: 3800, end_ms: 4200 });
    expect(store.append('asha', { delta: 'also old', start_ms: 2000, end_ms: 2300 })).toBeNull();
    const update = store.append('asha', { delta: 'Two', start_ms: 4400, end_ms: 4600 })!;
    expect(pairTranslationLines(update.rows)).toMatchObject([{ hindi: 'दूसरा', english: 'Two' }]);
  });

  it.each([500, 599, 600])('keeps a fast new reply at %i ms without swallowing the next fragments', (startMs) => {
    const store = createLiveTranscriptStore('t');
    store.append('you', { delta: 'चाय', start_ms: 100, end_ms: 300 });
    store.clear();
    expect(store.append('asha', { delta: 'Tea', start_ms: 300, end_ms: 350 })).toBeNull();
    store.append('you', { delta: 'पानी', start_ms: 350, end_ms: 500 });
    expect(store.append('asha', { delta: 'Water', start_ms: startMs, end_ms: 750 })).not.toBeNull();
    const update = store.append('asha', { delta: '.', start_ms: 750, end_ms: 850 })!;
    expect(pairTranslationLines(update.rows)).toMatchObject([{ hindi: 'पानी', english: 'Water.' }]);
  });

  it('keeps a quick translation overlapping the end of a fresh word without suppressing its whole stream', () => {
    const store = createLiveTranscriptStore('t');
    store.append('you', { delta: 'चाय', start_ms: 100, end_ms: 300 });
    store.clear();
    store.append('you', { delta: 'पानी', start_ms: 800, end_ms: 1200 });
    store.append('asha', { delta: 'Wa', start_ms: 1170, end_ms: 1240 });
    const result = store.append('asha', { delta: 'ter', start_ms: 1240, end_ms: 1390 })!;
    expect(pairTranslationLines(result.rows)).toMatchObject([{ hindi: 'पानी', english: 'Water' }]);
  });

  it('waits for delayed input captions before showing a translated reply that arrived first', () => {
    const store = createLiveTranscriptStore('t');
    store.append('you', { delta: 'चाय', start_ms: 100, end_ms: 300 });
    store.clear();
    expect(store.append('asha', { delta: 'Tea', start_ms: 400, end_ms: 600 })).toBeNull();
    expect(store.append('asha', { delta: 'Wa', start_ms: 1400, end_ms: 1550 })).toBeNull();
    const result = store.append('you', { delta: 'पानी', start_ms: 850, end_ms: 1300 })!;
    expect(pairTranslationLines(result.rows)).toMatchObject([{ hindi: 'पानी', english: 'Wa' }]);
    const last = store.append('asha', { delta: 'ter', start_ms: 1550, end_ms: 1690 })!;
    expect(pairTranslationLines(last.rows)).toMatchObject([{ hindi: 'पानी', english: 'Water' }]);
  });

  it('discards any translations waiting for input on a second Clear', () => {
    const store = createLiveTranscriptStore('t');
    store.append('you', { delta: 'चाय', start_ms: 0, end_ms: 200 });
    store.clear();
    store.append('asha', { delta: 'Tea', start_ms: 800, end_ms: 1000 });
    store.clear();
    const next = store.append('you', { delta: 'पानी', start_ms: 500, end_ms: 750 })!;
    expect(pairTranslationLines(next.rows)).toMatchObject([{ hindi: 'पानी', english: '', pending: true }]);
    expect(store.append('asha', { delta: '!', start_ms: 1000, end_ms: 1050 })).toBeNull();
    const last = store.append('asha', { delta: 'Water', start_ms: 1250, end_ms: 1350 })!;
    expect(pairTranslationLines(last.rows)).toMatchObject([{ hindi: 'पानी', english: 'Water' }]);
  });

  it('ignores an old input overlapping Clear and a translation which ends during the new input', () => {
    const store = createLiveTranscriptStore('t');
    store.append('you', { delta: 'पहला', start_ms: 100, end_ms: 500 });
    store.clear();
    expect(store.append('you', { delta: 'tail', start_ms: 450, end_ms: 510 })).toBeNull();
    store.append('you', { delta: 'दूसरा', start_ms: 640, end_ms: 1080 });
    expect(store.append('asha', { delta: 'First', start_ms: 700, end_ms: 950 })).toBeNull();
    const update = store.append('asha', { delta: 'Second', start_ms: 1100, end_ms: 1500 })!;
    expect(pairTranslationLines(update.rows)).toMatchObject([{ hindi: 'दूसरा', english: 'Second' }]);
  });

  it('keeps suppressing a cleared output group that spans a short new input', () => {
    const store = createLiveTranscriptStore('t');
    store.append('you', { delta: 'नमस्ते', start_ms: 0, end_ms: 400 });
    store.append('asha', { delta: 'Hel', start_ms: 500, end_ms: 900 });
    store.clear();
    store.append('you', { delta: 'ठीक', start_ms: 650, end_ms: 825 });
    expect(store.append('asha', { delta: 'lo', start_ms: 900, end_ms: 1050 })).toBeNull();
    expect(store.append('asha', { delta: '!', start_ms: 1050, end_ms: 1200 })).toBeNull();
    const fresh = store.append('asha', { delta: 'Okay.', start_ms: 1350, end_ms: 1600 })!;
    expect(pairTranslationLines(fresh.rows)).toMatchObject([{ hindi: 'ठीक', english: 'Okay.' }]);
  });

  it('gives each line its own translation when the store merges two close English replies', () => {
    const store = createLiveTranscriptStore('t');
    store.append('you', { delta: 'खाना तैयार है।', start_ms: 0, end_ms: 500 });
    store.append('asha', { delta: 'Food is ', start_ms: 1000, end_ms: 1500 });
    store.append('asha', { delta: 'ready.', start_ms: 1500, end_ms: 2000 });
    store.append('you', { delta: 'चाय बना दो ना', start_ms: 2500, end_ms: 2900 });
    const rows = store.append('asha', { delta: 'Please make tea.', start_ms: 3000, end_ms: 3500 })!.rows;
    expect(rows.filter((entry) => entry.speaker === 'asha')).toHaveLength(1);
    expect(pairTranslationLines(rows).map(({ hindi, english, pending }) => ({ hindi, english, pending }))).toEqual([
      { hindi: 'खाना तैयार है।', english: 'Food is ready.', pending: false },
      { hindi: 'चाय बना दो ना', english: 'Please make tea.', pending: false },
    ]);
  });

  it('pairs each heard line with the translation that follows it', () => {
    expect(pairTranslationLines([
      row('a', 'you', 'खाना तैयार है।'),
      row('b', 'asha', 'Food is ready.'),
      row('c', 'you', 'चाय बना दो ना'),
    ])).toEqual([
      { id: 'a', hindi: 'खाना तैयार है।', english: 'Food is ready.', note: '', pending: false },
      { id: 'c', hindi: 'चाय बना दो ना', english: '', note: '', pending: true },
    ]);
  });

  it('gives a late translation to the oldest line still waiting', () => {
    const lines = pairTranslationLines([
      row('a', 'you', 'पहला'),
      row('b', 'you', 'दूसरा'),
      row('c', 'asha', 'First'),
      row('d', 'asha', 'Second'),
    ]);
    expect(lines.map((line) => line.english)).toEqual(['First', 'Second']);
  });

  it('adds follow-on translation text to the newest line and keeps a translation with nothing heard', () => {
    expect(pairTranslationLines([row('x', 'asha', 'Hello.')])).toEqual([{ id: 'x', hindi: '', english: 'Hello.', note: '', pending: false }]);
    const lines = pairTranslationLines([row('a', 'you', 'नमस्ते'), row('b', 'asha', 'Hello.'), row('c', 'asha', 'How are you?')]);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.english).toBe('Hello. How are you?');
  });

  it('skips lines that were never translated once newer ones arrive', () => {
    const lines = pairTranslationLines([
      row('a', 'you', 'एक'), row('b', 'you', 'दो'), row('c', 'you', 'तीन'), row('d', 'you', 'चार'),
      row('e', 'asha', 'Two'),
    ]);
    expect(lines.map((line) => line.english)).toEqual(['', 'Two', '', '']);
  });

  it('splits a trailing word note and hides one that is still streaming', () => {
    expect(splitTranslationNote('Tomorrow we will go to Mausi’s house. [Mausi: your mother’s sister]'))
      .toEqual({ english: 'Tomorrow we will go to Mausi’s house.', note: 'Mausi: your mother’s sister' });
    expect(splitTranslationNote('We will go to Mausi’s house. [Mausi: your mo')).toEqual({ english: 'We will go to Mausi’s house.', note: '' });
    expect(splitTranslationNote('He said [unclear]')).toEqual({ english: 'He said [unclear]', note: '' });
  });

  it('formats listening time and builds the reply question from the line', () => {
    expect(formatListeningTime(0)).toBe('0:00');
    expect(formatListeningTime(252_900)).toBe('4:12');
    const context = buildReplyContext({ hindi: 'और रोटी चाहिए क्या?', english: 'Do you want more roti?' });
    expect(context).toContain('और रोटी चाहिए क्या?');
    expect(context).toContain('Do you want more roti?');
    expect(REPLY_HELP_QUESTION).toContain('romanization');
  });

  it('keeps the reply question within the chat server\u2019s 500 character message limit', () => {
    const long = { hindi: 'क'.repeat(400), english: 'x'.repeat(400) };
    const payload = buildMobileChatPayload({ clientId: 'mobile-client-123', messages: [{ id: 'a', role: 'you', text: buildReplyContext(long) }], responseLanguage: 'en', structuredReply: true, text: REPLY_HELP_QUESTION });
    expect(payload.text!.length).toBeLessThanOrEqual(500);
    expect(payload.messages[0]!.text.length).toBeLessThanOrEqual(600);
  });

  it('still rejects unknown live modes before any request', async () => {
    const offerSdp = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n';
    await expect(createLiveCall({ clientId: 'mobile-client-123', offerSdp, responseLanguage: 'en', mode: 'freestyle' as never }))
      .rejects.toMatchObject({ message: 'Bolo could not start this live voice session.' });
  });
});
