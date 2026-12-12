import type { Turn } from "./turns";

export type SpeakerMatch = { reference: number; predicted: number; seconds: number };
export type ErrorCounts = { missed: number; falseAlarm: number; confused: number };
export type ErrorSpan = ErrorCounts & {
  start: number;
  end: number;
  reference: number[];
  predicted: number[];
};
type Boundary = { time: number; speaker: number; reference: boolean; delta: number };

// Rectangular Hungarian assignment. Minimize negative shared time, keeping
// the smaller label set on the row side. An unmatched label costs zero.
// Sorted label IDs give deterministic results even when the input is shuffled.
function bestMatch(overlap: Map<number, Map<number, number>>): SpeakerMatch[] {
  const refs = Array.from(overlap.keys()).sort((a, b) => a - b);
  const predictions = new Set<number>();
  overlap.forEach((row) => row.forEach((_, id) => predictions.add(id)));
  const detections = Array.from(predictions).sort((a, b) => a - b);
  const transpose = refs.length > detections.length;
  const rows = transpose ? detections : refs;
  const cols = transpose ? refs : detections;
  const seconds = (i: number, j: number) => {
    const ref = transpose ? cols[j - 1] : rows[i - 1];
    const prediction = transpose ? rows[i - 1] : cols[j - 1];
    return overlap.get(ref)?.get(prediction) ?? 0;
  };

  // Index zero denotes the start of an augmenting path. Each pass assigns
  // one more row, potentially reassigning several earlier pairs.
  const assigned = new Int32Array(cols.length + 1);
  const parent = new Int32Array(cols.length + 1);
  const u = new Float64Array(rows.length + 1);
  const v = new Float64Array(cols.length + 1);
  const distance = new Float64Array(cols.length + 1);
  const visited = new Uint8Array(cols.length + 1);
  for (let i = 1; i <= rows.length; i++) {
    assigned[0] = i;
    let col = 0;
    distance.fill(Infinity);
    visited.fill(0);
    do {
      visited[col] = 1;
      const row = assigned[col];
      let next = 0;
      let step = Infinity;
      for (let j = 1; j <= cols.length; j++) {
        if (visited[j]) continue;
        const cost = -seconds(row, j) - u[row] - v[j];
        if (cost < distance[j]) {
          distance[j] = cost;
          parent[j] = col;
        }
        if (distance[j] < step) {
          step = distance[j];
          next = j;
        }
      }
      if (!Number.isFinite(step)) throw new RangeError("Invalid speaker overlap.");
      for (let j = 0; j <= cols.length; j++) {
        if (visited[j]) {
          u[assigned[j]] += step;
          v[j] -= step;
        } else distance[j] -= step;
      }
      col = next;
    } while (assigned[col] !== 0);
    do {
      const previous = parent[col];
      assigned[col] = assigned[previous];
      col = previous;
    } while (col !== 0);
  }
  const matches: SpeakerMatch[] = [];
  for (let j = 1; j <= cols.length; j++) {
    const i = assigned[j];
    if (!i) continue;
    const shared = seconds(i, j);
    if (shared > 0)
      matches.push({
        reference: transpose ? cols[j - 1] : rows[i - 1],
        predicted: transpose ? rows[i - 1] : cols[j - 1],
        seconds: shared,
      });
  }
  return matches.sort((a, b) => a.reference - b.reference);
}

function evaluate(reference: Turn[], predicted: Turn[], detailed: boolean) {
  const events: Boundary[] = [];
  function add(turns: Turn[], isReference: boolean) {
    const ids = new Set<number>();
    for (const { start, end, speaker } of turns) {
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        end <= start ||
        !Number.isSafeInteger(speaker) ||
        speaker < 0
      )
        throw new RangeError("Each turn needs valid times and a speaker number.");
      ids.add(speaker);
      events.push(
        { time: start, speaker, reference: isReference, delta: 1 },
        { time: end, speaker, reference: isReference, delta: -1 }
      );
    }
    return ids.size;
  }
  const referenceSpeakers = add(reference, true);
  if (!referenceSpeakers) throw new RangeError("A baseline needs at least one speaker.");
  if (!detailed && referenceSpeakers > 8)
    throw new RangeError("Scoring supports up to eight reference speakers.");
  const detectedSpeakers = add(predicted, false);
  events.sort((a, b) => a.time - b.time);

  // A voice can appear in several simultaneous turns. Count the active
  // speaker once, even when two annotated spans of that speaker overlap.
  const refs = new Map<number, number>();
  const detections = new Map<number, number>();
  function sweep(visit: (start: number, end: number) => void) {
    let last = 0;
    for (const { time, speaker, reference, delta } of events) {
      if (time > last && (refs.size || detections.size)) visit(last, time);
      const active = reference ? refs : detections;
      const count = (active.get(speaker) ?? 0) + delta;
      if (count) active.set(speaker, count);
      else active.delete(speaker);
      last = time;
    }
  }

  const overlap = new Map<number, Map<number, number>>();
  let referenceSeconds = 0;
  sweep((start, end) => {
    const seconds = end - start;
    referenceSeconds += seconds * refs.size;
    if (!detections.size) return;
    refs.forEach((_, ref) => {
      const row = overlap.get(ref) ?? new Map<number, number>();
      detections.forEach((_, id) => row.set(id, (row.get(id) ?? 0) + seconds));
      overlap.set(ref, row);
    });
  });
  const mapping = bestMatch(overlap);
  const partners = new Map(mapping.map((pair) => [pair.reference, pair.predicted]));
  const spans: ErrorSpan[] = [];
  const errors: ErrorCounts = { missed: 0, falseAlarm: 0, confused: 0 };

  // Use the *global* mapping at every instant. Matching each interval
  // independently would make voices switching labels look perfectly correct.
  sweep((start, end) => {
    let correct = 0;
    refs.forEach((_, id) => {
      const match = partners.get(id);
      if (match !== undefined && detections.has(match)) correct++;
    });
    const missed = Math.max(0, refs.size - detections.size);
    const falseAlarm = Math.max(0, detections.size - refs.size);
    const confused = Math.min(refs.size, detections.size) - correct;
    const seconds = end - start;
    errors.missed += seconds * missed;
    errors.falseAlarm += seconds * falseAlarm;
    errors.confused += seconds * confused;
    if (!detailed || !(missed || falseAlarm || confused)) return;
    const previous = spans.at(-1);
    if (
      previous &&
      previous.end === start &&
      previous.reference.length === refs.size &&
      previous.reference.every((id) => refs.has(id)) &&
      previous.predicted.length === detections.size &&
      previous.predicted.every((id) => detections.has(id))
    ) {
      previous.end = end;
      return;
    }
    spans.push({
      start,
      end,
      missed,
      falseAlarm,
      confused,
      reference: Array.from(refs.keys()).sort((a, b) => a - b),
      predicted: Array.from(detections.keys()).sort((a, b) => a - b),
    });
  });
  const der = ((errors.missed + errors.falseAlarm + errors.confused) / referenceSeconds) * 100;
  if (!Number.isFinite(der) || !Number.isFinite(referenceSeconds))
    throw new RangeError("Clip times exceed the supported range.");
  return {
    score: { der, ...errors, referenceSeconds, referenceSpeakers, detectedSpeakers },
    mapping,
    spans,
  };
}

// Full-clip speaker error in percent, with overlaps and no boundary collar.
export function scoreTurns(reference: Turn[], predicted: Turn[]) {
  return evaluate(reference, predicted, false).score;
}

// An arbitrary model run can also serve as the baseline here. The resulting
// rate then describes disagreement. Span values are counts, score values seconds.
export function compareTurns(reference: Turn[], predicted: Turn[]) {
  return evaluate(reference, predicted, true);
}
