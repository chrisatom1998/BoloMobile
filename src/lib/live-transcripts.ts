export type LiveTranscriptFragment = {
  delta: string;
  start_ms: number;
  end_ms: number;
  event_id?: string;
};
export type LiveTranscriptRow = {
  id: string;
  speaker: 'you' | 'asha';
  text: string;
  startMs: number;
  endMs: number;
  fragments: LiveTranscriptFragment[];
};

// A display grouping heuristic only. It never finishes a model turn, controls
// playback, or triggers a tool. Late fragments may expand or merge older rows.
const CAPTION_GROUP_GAP_MS = 1_200;
export function createLiveTranscriptStore(prefix: string) {
  const seen = new Set<string>();
  // Delivery order survives group merges without retaining evicted fragments.
  const arrivalOrder = new WeakMap<LiveTranscriptFragment, number>();
  let nextArrival = 0;
  let nextId = 0;
  let rows: LiveTranscriptRow[] = [];
  let inputFromMs = 0;
  let outputFromMs = 0;
  let clearedOutputEndMs = -1;
  let awaitingInput = false;
  let firstInput: Pick<LiveTranscriptFragment, 'start_ms' | 'end_ms'> | null = null;
  let earlyOutput: LiveTranscriptFragment[] = [];

  // Only the last known cleared group and its contiguous tail can extend
  // the cutoff. An unrelated fragment must not swallow a whole fresh reply.
  function keepOutput(fragment: LiveTranscriptFragment) {
    if (fragment.start_ms <= clearedOutputEndMs) {
      if (firstInput) clearedOutputEndMs = Math.max(clearedOutputEndMs, fragment.end_ms);
      return false;
    }
    if (firstInput) {
      if (fragment.start_ms < firstInput.start_ms) {
        clearedOutputEndMs = Math.max(clearedOutputEndMs, fragment.end_ms);
        return false;
      }
      // A fast reply can overlap the end of the first fresh word.
      if (fragment.start_ms < firstInput.end_ms && fragment.end_ms <= firstInput.end_ms) return false;
      outputFromMs = Math.min(fragment.start_ms, firstInput.end_ms);
      firstInput = null;
    }
    return fragment.start_ms >= outputFromMs;
  }

  function addRow(speaker: LiveTranscriptRow['speaker'], fragment: LiveTranscriptFragment) {
    const matching = rows.filter((row) => row.speaker === speaker && row.fragments.length < 200
      && fragment.start_ms <= row.endMs + CAPTION_GROUP_GAP_MS
      && fragment.end_ms >= row.startMs - CAPTION_GROUP_GAP_MS);
    const first = matching[0];
    const incoming = { ...fragment };
    arrivalOrder.set(incoming, nextArrival++);
    // Timestamps only group captions; Live deltas accumulate in delivery order.
    const fragments = [...matching.flatMap((row) => row.fragments), incoming]
      .sort((a, b) => arrivalOrder.get(a)! - arrivalOrder.get(b)!);
    const row: LiveTranscriptRow = {
      id: first?.id ?? `${prefix}-${nextId++}`,
      speaker,
      text: fragments.map((part) => part.delta).join(''),
      startMs: Math.min(...fragments.map((part) => part.start_ms)),
      endMs: Math.max(...fragments.map((part) => part.end_ms)),
      fragments,
    };
    // Existing row positions stay stable while overlapping speakers stream.
    rows = first
      ? rows.flatMap((existing) => existing.id === first.id ? [row] : matching.includes(existing) ? [] : [existing])
      : [...rows, row];
    rows = rows.slice(-100);
    return row;
  }

  return {
    // The connection keeps streaming across Clear. Keep the time boundaries
    // even across repeated clears, without retaining the old caption rows.
    clear() {
      for (const row of rows) {
        if (row.speaker === 'you') inputFromMs = Math.max(inputFromMs, row.endMs);
        else clearedOutputEndMs = Math.max(clearedOutputEndMs, row.endMs);
      }
      for (const fragment of earlyOutput) clearedOutputEndMs = Math.max(clearedOutputEndMs, fragment.end_ms);
      rows = [];
      earlyOutput = [];
      firstInput = null;
      awaitingInput = true;
    },
    append(speaker: LiveTranscriptRow['speaker'], fragment: LiveTranscriptFragment) {
      if (!fragment.delta || !Number.isFinite(fragment.start_ms) || !Number.isFinite(fragment.end_ms)
        || fragment.start_ms < 0 || fragment.end_ms < fragment.start_ms) return null;
      const key = fragment.event_id ?? `${speaker}:${fragment.start_ms}:${fragment.end_ms}:${fragment.delta}`;
      if (seen.has(key)) return null;
      seen.add(key);
      if (seen.size > 8_000) seen.delete(seen.values().next().value!);
      if (speaker === 'you') {
        if (fragment.start_ms < inputFromMs) return null;
        if (awaitingInput) {
          firstInput = { start_ms: fragment.start_ms, end_ms: fragment.end_ms };
          awaitingInput = false;
        }
      } else if (awaitingInput) {
        // The two streams can arrive out of order. Wait for an input
        // timestamp before pairing at most one caption group of output.
        earlyOutput.push({ ...fragment });
        if (earlyOutput.length > 200) earlyOutput.shift();
        return null;
      } else if (!keepOutput(fragment)) return null;
      const row = addRow(speaker, fragment);
      if (earlyOutput.length) {
        for (const output of earlyOutput) if (keepOutput(output)) addRow('asha', output);
        earlyOutput = [];
      }
      return { row, rows: rows.map((entry) => ({ ...entry, fragments: entry.fragments.map((part) => ({ ...part })) })) };
    },
  };
}
