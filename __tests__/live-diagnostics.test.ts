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
      toolsDeclared: 'tools+corrections', delegations: 2, toolCalls: ['show_learner_correction>shown'], correctionsStored: 1, correctionsShown: 1,
    });
    expect(text).toContain('tools tools+corrections | handoffs 2 | corrections stored 1 shown 1 | calls show_learner_correction>shown');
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
});
