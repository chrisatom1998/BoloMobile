import { formatLiveDiagnostics } from '@/lib/live-diagnostics';

type Diagnostics = typeof import('@/lib/live-diagnostics');

function load(enabled: boolean): Diagnostics {
  let loaded!: Diagnostics;
  jest.isolateModules(() => {
    jest.doMock('expo-constants', () => ({
      __esModule: true,
      default: { expoConfig: { extra: enabled ? { liveDiagnostics: true } : {} } },
    }));
    loaded = require('@/lib/live-diagnostics') as Diagnostics;
  });
  return loaded;
}

describe('live voice diagnostics', () => {
  it('counts events and transcript deltas when enabled', () => {
    const diagnostics = load(true);
    diagnostics.countLiveEvent('session.started');
    diagnostics.countLiveEvent('session.input_transcript.delta');
    diagnostics.countLiveEvent('session.output_transcript.delta');
    diagnostics.countLiveEvent('session.output_transcript.delta');
    diagnostics.updateLiveDiagnostics({ permission: 'granted', audioMode: 'realtime', peerState: 'recording' });
    diagnostics.updateLiveDiagnostics({ mic: { trackEnabled: true, trackState: 'live', packetsSent: 12, bytesSent: 900, audioLevel: 0.0421, totalAudioEnergy: 0.5 } });

    const text = formatLiveDiagnostics(diagnostics.getLiveDiagnostics());
    expect(text).toContain('perm granted | mode realtime | peer recording');
    diagnostics.updateLiveDiagnostics({ audioSession: 'PlayAndRecord/VoiceChat active in:iPhone Microphone' });
    expect(formatLiveDiagnostics(diagnostics.getLiveDiagnostics())).toContain('mode realtime | session PlayAndRecord/VoiceChat active in:iPhone Microphone | peer recording');
    expect(text).toContain('track on/live | sent 12pkt 900B lvl 0.042 peak 0.000 energy 0.500000');
    expect(text).toContain('events 4 (you 1 / asha 2) last session.output_transcript.delta');
  });

  it('stays silent and empty when disabled (production)', () => {
    const diagnostics = load(false);
    expect(diagnostics.liveDiagnosticsEnabled).toBe(false);
    diagnostics.countLiveEvent('session.input_transcript.delta');
    diagnostics.updateLiveDiagnostics({ permission: 'granted' });

    const text = formatLiveDiagnostics(diagnostics.getLiveDiagnostics());
    expect(text).toContain('perm ? |');
    expect(text).toContain('events 0 (you 0 / asha 0)');
  });

  it('clears counters when a new connection starts', () => {
    const diagnostics = load(true);
    diagnostics.countLiveEvent('session.input_transcript.delta');
    diagnostics.resetLiveDiagnostics();

    expect(diagnostics.getLiveDiagnostics().inputDeltas).toBe(0);
  });

  it('keeps the last five event types, with error text', () => {
    const diagnostics = load(true);
    ['session.started', 'a', 'b', 'c', 'd'].forEach((type) => diagnostics.countLiveEvent(type));
    diagnostics.countLiveEvent('error', 'Unknown parameter: session.audio');

    const text = formatLiveDiagnostics(diagnostics.getLiveDiagnostics());
    expect(text).toContain('recent a > b > c > d > error: Unknown parameter: session.audio');
    expect(text).not.toContain('recent session.started');
  });

  it('keeps the loudest mic level seen this call', () => {
    const diagnostics = load(true);
    diagnostics.recordLiveMicStats({ trackEnabled: true, audioLevel: 0.12 });
    diagnostics.recordLiveMicStats({ trackEnabled: true, audioLevel: 0.01, totalAudioEnergy: 0.000042 });

    const text = formatLiveDiagnostics(diagnostics.getLiveDiagnostics());
    expect(text).toContain('lvl 0.010 peak 0.120 energy 0.000042');
  });

  it('reads the audio direction from offer and answer SDP', () => {
    const { sdpAudioDirection } = load(true);
    const answer = 'v=0\r\no=- 1 2 IN IP4 0.0.0.0\r\na=group:BUNDLE 0 1\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=mid:0\r\na=recvonly\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=sendrecv\r\n';
    expect(sdpAudioDirection(answer)).toBe('recvonly');
    expect(sdpAudioDirection('v=0\r\nm=audio 9 RTP 111\r\na=sendrecv\r\n')).toBe('sendrecv');
    expect(sdpAudioDirection('v=0\r\nm=application 9 x\r\na=sendrecv\r\n')).toBe('?');
    expect(sdpAudioDirection(undefined)).toBe('?');
  });

  it('reports a muted or ended track and an error', () => {
    const text = formatLiveDiagnostics({
      permission: 'granted', audioMode: 'realtime', audioModeError: '', audioSession: '', peerState: 'recording',
      mic: { trackEnabled: false, trackMuted: true, trackState: 'ended' }, events: 0, inputDeltas: 0, outputDeltas: 0,
      lastEvent: '-', recentEvents: [], lastError: 'boom', micPeak: 0, sdpAudio: 'sendrecv/sendrecv', sessionNow: '', audioEvents: [],
      toolsDeclared: 'tools+corrections', delegations: 2, toolCalls: ['show_learner_correction>shown'], correctionsStored: 1, correctionsShown: 1, lineChecks: 3, lineCorrections: 1, lineCheckOutcomes: [],
    });
    expect(text).toContain('tools tools+corrections | handoffs 2 | corrections stored 1 shown 1 | calls show_learner_correction>shown');
    expect(text).toContain('line checks 3 found 1');
    expect(text).toContain('peer recording | sdp sendrecv/sendrecv');
    expect(text).toContain('track off/ended/muted | sent ?pkt ?B lvl ? peak 0.000 energy ?');
    expect(text).toContain('error boom');
  });

  it('shows the audio session sampled now, apart from the activation reading', () => {
    const diagnostics = load(true);
    diagnostics.updateLiveDiagnostics({ audioSession: 'PlayAndRecord/VoiceChat active in:iPhone Microphone' });
    diagnostics.updateLiveDiagnostics({ sessionNow: 'Playback/Default in:no input app:active inMute:no 0ch' });

    const text = formatLiveDiagnostics(diagnostics.getLiveDiagnostics());
    expect(text).toContain('session PlayAndRecord/VoiceChat active in:iPhone Microphone');
    expect(text).toContain('\nnow Playback/Default in:no input app:active inMute:no 0ch\n');
  });

  it('stamps audio-session changes with seconds since the call started and keeps the last eight', () => {
    jest.useFakeTimers({ now: 1_000_000 });
    const diagnostics = load(true);
    diagnostics.resetLiveDiagnostics();
    diagnostics.noteLiveAudioEvent('mode:realtime');
    jest.setSystemTime(1_000_000 + 12_400);
    diagnostics.noteLiveAudioEvent('route:categoryChange -> Playback/Default in:no input');

    expect(formatLiveDiagnostics(diagnostics.getLiveDiagnostics()))
      .toContain('audio +0s mode:realtime > +12s route:categoryChange -> Playback/Default in:no input');

    for (let index = 0; index < 8; index += 1) diagnostics.noteLiveAudioEvent(`e${index}`);
    const events = diagnostics.getLiveDiagnostics().audioEvents;
    expect(events).toHaveLength(8);
    expect(events[0]).toBe('+12s e0');
    jest.useRealTimers();
  });

  it('starts the audio-event clock over for each new connection', () => {
    jest.useFakeTimers({ now: 5_000 });
    const diagnostics = load(true);
    diagnostics.noteLiveAudioEvent('old');
    jest.setSystemTime(65_000);
    diagnostics.resetLiveDiagnostics();
    diagnostics.noteLiveAudioEvent('mode:realtime');

    expect(diagnostics.getLiveDiagnostics().audioEvents).toEqual(['+0s mode:realtime']);
    jest.useRealTimers();
  });

  it('counts hand-offs and records the status each tool call returned', () => {
    const diagnostics = load(true);
    diagnostics.countLiveEvent('session.delegation.created');
    diagnostics.noteLiveToolCall('show_learner_correction', '{"status":"shown"}');
    diagnostics.noteLiveToolCall('save_confirmed_phrase', '{"error":"not_confirmed"}');
    diagnostics.noteLiveToolCall('read_active_lesson', undefined);

    const text = formatLiveDiagnostics(diagnostics.getLiveDiagnostics());
    expect(text).toContain('tools - | handoffs 1 | corrections stored 0 shown 0 | calls show_learner_correction>shown , save_confirmed_phrase>error:not_confirmed , read_active_lesson>?');
  });

  it('records content-free line-check outcomes, keeps the last eight, and clears on reset', () => {
    const diagnostics = load(true);
    diagnostics.updateLiveDiagnostics({ lineChecks: 3, lineCorrections: 1 });
    diagnostics.recordLiveLineCheckOutcome('sent');
    diagnostics.recordLiveLineCheckOutcome('null');
    diagnostics.recordLiveLineCheckOutcome('stored');
    diagnostics.recordLiveLineCheckOutcome('drop:stale');
    diagnostics.recordLiveLineCheckOutcome('drop:row_gone');
    diagnostics.recordLiveLineCheckOutcome('drop:has_tool');
    diagnostics.recordLiveLineCheckOutcome('drop:no_match');
    diagnostics.recordLiveLineCheckOutcome('drop:invalid');
    diagnostics.recordLiveLineCheckOutcome('drop:limit');
    diagnostics.recordLiveLineCheckOutcome('err:502');

    const outcomes = diagnostics.getLiveDiagnostics().lineCheckOutcomes;
    expect(outcomes).toEqual([
      'stored',
      'drop:stale',
      'drop:row_gone',
      'drop:has_tool',
      'drop:no_match',
      'drop:invalid',
      'drop:limit',
      'err:502',
    ]);
    expect(formatLiveDiagnostics(diagnostics.getLiveDiagnostics())).toContain(
      'line checks 3 found 1 | outcomes stored , drop:stale , drop:row_gone , drop:has_tool , drop:no_match , drop:invalid , drop:limit , err:502',
    );

    diagnostics.resetLiveDiagnostics();
    expect(diagnostics.getLiveDiagnostics().lineCheckOutcomes).toEqual([]);
    expect(formatLiveDiagnostics(diagnostics.getLiveDiagnostics())).toContain('line checks 0 found 0');
    expect(formatLiveDiagnostics(diagnostics.getLiveDiagnostics())).not.toContain('| outcomes');
  });

  it('ignores line-check outcomes when diagnostics are disabled', () => {
    const diagnostics = load(false);
    diagnostics.recordLiveLineCheckOutcome('stored');
    expect(diagnostics.getLiveDiagnostics().lineCheckOutcomes).toEqual([]);
  });

  it('sanitizes unexpected outcome strings so no transcript text, URLs, or raw errors leak', () => {
    const diagnostics = load(true);
    diagnostics.recordLiveLineCheckOutcome('err:aborted' as never);
    diagnostics.recordLiveLineCheckOutcome('err:https://live.example.test/api?token=secret' as never);
    diagnostics.recordLiveLineCheckOutcome('err:999' as never);
    diagnostics.recordLiveLineCheckOutcome('Main kitaab khareedataa' as never);
    diagnostics.recordLiveLineCheckOutcome('drop:row-id-12345' as never);

    expect(diagnostics.getLiveDiagnostics().lineCheckOutcomes).toEqual([
      'err:abort',
      'err:unknown',
      'err:unknown',
      'unknown',
      'unknown',
    ]);
  });

  it('maps caught errors to content-free line-check outcome codes', () => {
    const { liveLineCheckErrorOutcome } = load(true);
    expect(liveLineCheckErrorOutcome({ kind: 'http', status: 502, message: 'Bad Gateway https://api.test' })).toBe('err:502');
    expect(liveLineCheckErrorOutcome({ kind: 'http', status: 429 })).toBe('err:429');
    expect(liveLineCheckErrorOutcome({ kind: 'http' })).toBe('err:http');
    expect(liveLineCheckErrorOutcome({ kind: 'timeout', message: 'timed out' })).toBe('err:timeout');
    expect(liveLineCheckErrorOutcome({ kind: 'network' })).toBe('err:network');
    expect(liveLineCheckErrorOutcome({ kind: 'aborted' })).toBe('err:abort');
    expect(liveLineCheckErrorOutcome({ kind: 'config' })).toBe('err:config');
    expect(liveLineCheckErrorOutcome({ kind: 'invalid_payload' })).toBe('err:invalid_payload');
    expect(liveLineCheckErrorOutcome(Object.assign(new Error('Main kitaab'), { name: 'AbortError' }))).toBe('err:abort');
    expect(liveLineCheckErrorOutcome(Object.assign(new Error('secret'), { name: 'TimeoutError' }))).toBe('err:timeout');
    expect(liveLineCheckErrorOutcome(new Error('raw error with https://secret.test and user text'))).toBe('err:unknown');
    expect(liveLineCheckErrorOutcome('raw string')).toBe('err:unknown');
  });
});
