import { CENTER, RATE, STRIDE, type Region, type Turn } from "./turns";

export type Span = { start: number; end: number };
export type EvidenceWindow = Span & { id: number; offset: number; masks: Uint8Array };
export type EvidenceRegion = Span & {
  id: number;
  window: number;
  slot: number;
  spans: Span[];
  speaker: number;
  turn: number;
  point: number;
};

export type VoicePoint = Span & {
  id: number;
  x: number;
  y: number;
  spans: Span[];
  turn: number;
  speaker: number;
  regions: number[];
  window: number;
};

export type Decision = {
  id: number;
  left: number;
  right: number;
  reason: "continuity" | "similarity" | "overlap" | "count" | "short" | "distinct";
  joined: boolean;
  score: number | null;
  threshold: number | null;
  support?: number;
  shared?: number;
  groups: number;
  // Playable region IDs. Overlap examples use the two actual simultaneous tracks.
  nodes: [number, number];
  // Only needed when those two tracks differ from their groups' stable IDs.
  roots?: [number, number];
};

export type Evidence = {
  windows: EvidenceWindow[];
  regions: EvidenceRegion[];
  points: VoicePoint[];
  decisions: Decision[];
  speakers: number;
  duration: number;
};

export type WindowVote = EvidenceWindow & {
  mask: number;
  slots: number[];
  speakers: number[];
  assignments: { slot: number; speaker: number; region: number }[];
  votes: number;
};

const frameTime = (frame: number) => (frame * STRIDE + CENTER) / RATE;
const slots = (mask: number) => [1, 2, 3].filter((slot) => mask & (1 << (slot - 1)));

export function windowBands(window: EvidenceWindow) {
  const bands: (Span & { mask: number; slots: number[] })[] = [];
  const { offset, masks } = window;
  for (let i = 0; i < masks.length;) {
    const first = i;
    const mask = masks[i++];
    while (i < masks.length && masks[i] === mask) i++;
    const start = frameTime(offset + first);
    const end = Math.min(window.end, frameTime(offset + i));
    if (start < end) bands.push({ start, end, mask, slots: slots(mask) });
  }
  return bands;
}

export function evidenceAt(evidence: Evidence, original: Turn[], turnIndex: number, time: number) {
  const selected = original[turnIndex];
  const speaker = selected?.speaker;
  const frame = Math.floor((time * RATE - CENTER) / STRIDE + 1e-8);
  const tick = frameTime(frame);
  const windows: WindowVote[] = [];
  let votes = 0;
  for (const window of evidence.windows) {
    const mask = window.masks[frame - window.offset];
    if (mask === undefined || time >= window.end) continue;
    const assignments = evidence.regions
      .filter(
        (region) =>
          region.window === window.id &&
          region.spans.some((span) => span.start <= tick && tick < span.end)
      )
      .map(({ slot, speaker, id }) => ({ slot, speaker, region: id }));
    const speakers = assignments.map((a) => a.speaker).filter(Boolean);
    const matching = speakers.filter((id) => id === speaker).length;
    votes += matching;
    windows.push({ ...window, mask, slots: slots(mask), speakers, assignments, votes: matching });
  }
  const first = original.findIndex((turn) => turn.speaker === speaker);
  let previous = -1;
  for (let i = 0; i < turnIndex; i++) if (original[i]?.speaker === speaker) previous = i;

  const nodes = new Set<number>();
  const ids = new Set<number>();
  if (selected) {
    for (const region of evidence.regions) {
      if (
        region.speaker === speaker &&
        region.spans.some((span) => span.start < selected.end && span.end > selected.start)
      ) {
        nodes.add(region.id);
        ids.add(region.point);
      }
    }
  }
  const points = evidence.points.filter((point) => ids.has(point.id));
  const decisions = evidence.decisions.filter((decision) => {
    const [a, b] = decision.roots ?? decision.nodes;
    if (!nodes.has(a) && !nodes.has(b)) return false;
    if (decision.joined) nodes.add(a);
    return true;
  });
  const required = Math.ceil(windows.length / 2);
  const accepted = votes > 0 && votes >= required;
  // vote() joins segments across small gaps. A point in a retained gap has
  // a final label even though its raw window votes did not pass.
  const bridged = !!selected && selected.start <= time && time < selected.end && !accepted;
  return { windows, votes, required, accepted, bridged, points, decisions, first, previous };
}

// Compute a deterministic PCA projection of the actual normalized embeddings.
// Multiplying by XᵀX without materializing the covariance matrix keeps the work
// linear in the number of points. Deflation gives an orthogonal second axis.
export function projectVoices(vectors: Float32Array[]) {
  if (!vectors.length) return [];
  const dimensions = vectors[0].length;
  const mean = new Float64Array(dimensions);
  for (const vector of vectors)
    for (let j = 0; j < dimensions; j++) mean[j] += vector[j] / vectors.length;
  const rows = vectors.map((v) => mean.map((m, j) => v[j] - m));
  const dot = (a: Float64Array, b: Float64Array) => {
    let sum = 0;
    for (let j = 0; j < dimensions; j++) sum += a[j] * b[j];
    return sum;
  };
  function axis(previous?: Float64Array) {
    let current = mean.map((_, j) => Math.sin((j + 1) * (previous ? 3 : 1)));
    for (let step = 0; step < 64; step++) {
      const next = new Float64Array(dimensions);
      for (const row of rows) {
        const weight = dot(row, current);
        for (let j = 0; j < dimensions; j++) next[j] += weight * row[j];
      }
      if (previous) {
        const weight = dot(next, previous);
        for (let j = 0; j < dimensions; j++) next[j] -= weight * previous[j];
      }
      const norm = Math.sqrt(dot(next, next));
      if (norm < 1e-10) return next.fill(0);
      for (let j = 0; j < dimensions; j++) next[j] /= norm;
      const agreement = dot(current, next);
      current = next;
      if (step && agreement > 1 - 1e-10) break;
    }
    return current;
  }
  const first = axis();
  const second = axis(first);
  const xs = rows.map((row) => dot(row, first));
  const ys = rows.map((row) => dot(row, second));
  const width = Math.max(...xs) - Math.min(...xs);
  const height = Math.max(...ys) - Math.min(...ys);
  const scale = Math.max(width, height) || 1;
  const cx = Math.min(...xs) + width / 2;
  const cy = Math.min(...ys) + height / 2;
  return rows.map((_, i) => ({ x: 0.5 + (xs[i] - cx) / scale, y: 0.5 + (ys[i] - cy) / scale }));
}

// Adjacent grid frames share one span. PCM used for the voice vector starts
// half a frame before the center used by the final turn-voting grid.
function intervals(frames: number[], duration: number, shift = 0): Span[] {
  const spans: Span[] = [];
  for (let i = 0; i < frames.length;) {
    const start = frameTime(frames[i]) + shift;
    while (i + 1 < frames.length && frames[i + 1] === frames[i] + 1) i++;
    const end = Math.min(duration, frameTime(frames[i++] + 1) + shift);
    if (start < end) spans.push({ start, end });
  }
  return spans;
}

function passage(spans: Span[], speaker: number, turns: Turn[]) {
  let best = -1;
  let length = 0;
  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i];
    if (turn.speaker !== speaker) continue;
    let overlap = 0;
    for (const span of spans)
      overlap += Math.max(0, Math.min(span.end, turn.end) - Math.max(span.start, turn.start));
    if (overlap > length) {
      length = overlap;
      best = i;
    }
  }
  return best;
}

type Comparison = Omit<Decision, "id" | "nodes" | "left" | "right">;

// The grouping code reports actual decisions using its own track objects.
// The surviving group's first track remains its stable ID after a merge.
// No high-dimensional voice vectors are attached to the returned evidence.
export class DecisionLog {
  private readonly ids = new Map<object, number>();
  private readonly blocked = new Set<number>();
  readonly labels: number[];
  readonly comparisons: (Comparison & { nodes: [number, number] })[] = [];

  constructor(tracks: object[]) {
    tracks.forEach((track, i) => this.ids.set(track, i));
    this.labels = tracks.map(() => 0);
  }

  record(
    left: object,
    right: object,
    comparison: Comparison,
    witness?: { left: object; right: object }
  ) {
    const a = this.ids.get(left)!;
    const b = this.ids.get(right)!;
    // A pair can be rejected every time another centroid gets updated.
    // Keep each group's first blocked comparison to bound memory on long clips.
    if (comparison.reason === "overlap") {
      if (this.blocked.has(a) && this.blocked.has(b)) return;
      this.blocked.add(a);
      this.blocked.add(b);
    }
    if (witness) {
      const x = this.ids.get(witness.left)!;
      const y = this.ids.get(witness.right)!;
      if (x !== a || y !== b) {
        this.comparisons.push({ ...comparison, nodes: [x, y], roots: [a, b] });
        return;
      }
    }
    this.comparisons.push({ ...comparison, nodes: [a, b] });
  }

  label(track: object, speaker: number) {
    this.labels[this.ids.get(track)!] = speaker;
  }
}

type Sources = {
  windows: EvidenceWindow[];
  regions: (Region & { slot: number })[];
  speakers: number;
  duration: number;
  turns: Turn[];
  log?: DecisionLog;
  tasks?: { frames: number[]; indices: number[]; x: number; y: number }[];
};

export function collectEvidence({
  windows,
  regions: raw,
  speakers,
  duration,
  turns,
  log,
  tasks = [],
}: Sources): Evidence {
  const windowIds = new Map(windows.map((w) => [w.offset, w.id]));
  const regions: EvidenceRegion[] = raw.map(({ frames, offset, slot }, id) => {
    const spans = intervals(frames, duration);
    const speaker = log?.labels[id] ?? 1;
    return {
      id,
      window: windowIds.get(offset)!,
      slot,
      spans,
      speaker,
      start: spans[0].start,
      end: spans[spans.length - 1].end,
      turn: passage(spans, speaker, turns),
      point: -1,
    };
  });
  const points: VoicePoint[] = tasks.map(({ frames, indices, x, y }, id) => {
    const spans = intervals(frames, duration, -STRIDE / (2 * RATE));
    const { window, speaker } = regions[indices[0]];
    for (const index of indices) regions[index].point = id;
    return {
      id,
      x,
      y,
      start: spans[0].start,
      end: spans[spans.length - 1].end,
      spans,
      turn: passage(spans, speaker, turns),
      speaker,
      regions: indices,
      window,
    };
  });
  const decisions = (log?.comparisons ?? []).map((comparison, id) => {
    const [a, b] = comparison.nodes;
    return { id, left: regions[a].point, right: regions[b].point, ...comparison };
  });
  return { windows, regions, points, decisions, speakers, duration };
}
