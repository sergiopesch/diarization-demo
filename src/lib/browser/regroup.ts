import { collectEvidence, DecisionLog, type Evidence, type EvidenceWindow } from "./evidence";
import {
  assignWords,
  buildTurns,
  RATE,
  STRIDE,
  speechTurns,
  type Region,
  type Turn,
  type Word,
} from "./turns";

export { DEFAULT_THRESHOLD } from "./turns";

type Detection = { windows: EvidenceWindow[]; coverage: Uint8Array; duration: number };

// Private to the active browser session. Transfer one buffer per actual model
// output, including when multiple regions reused the same embedding. Plain
// ArrayBuffers also keep the raw voice vectors out of accidental JSON dumps.
export type MatchingCache = Detection & {
  embeddings: { indices: number[]; buffer: ArrayBuffer; x: number; y: number }[];
  words?: Word[];
};

type Settings = { speakers: number; threshold: number };
type Prediction = { turns: Turn[]; evidence: Evidence };

// Reconstruct the exact run order from the masks instead of retaining a
// duplicate list of every active frame in every overlapping window.
export function speechRegions(windows: EvidenceWindow[], single = false) {
  const regions: (Region & { slot: number })[] = [];
  for (const { masks, offset } of windows) {
    for (const bit of single ? [7] : [1, 2, 4]) {
      const runs: number[][] = [[]];
      for (let t = 0; t < masks.length; t++) {
        if (!(masks[t] & bit)) continue;
        const run = runs[runs.length - 1];
        if (run.length && t + offset - run[run.length - 1] > 10) runs.push([]);
        runs[runs.length - 1].push(t + offset);
      }
      for (const frames of runs) {
        if (frames.length < 11) continue;
        const solo = single ? frames : frames.filter((t) => masks[t - offset] === bit);
        const slot = bit === 7 ? 0 : Math.log2(bit) + 1;
        regions.push({ offset, frames, slot, clean: solo.length >= 30 ? solo : frames });
      }
    }
  }
  return regions;
}

export function singleSpeaker({ windows, coverage, duration }: Detection): Prediction {
  // Collapse local slots before filtering out short runs, as in a fresh
  // one-speaker analysis. Relabeling existing turns can double-count overlaps.
  const regions = speechRegions(windows, true);
  const turns = speechTurns(regions, coverage, duration);
  const evidence = collectEvidence({ windows, regions, speakers: 1, duration, turns });
  return { turns, evidence };
}

function match(cache: MatchingCache, { speakers, threshold }: Settings): Prediction {
  if (speakers === 1) return singleSpeaker(cache);
  const { windows, coverage, duration } = cache;
  const regions = speechRegions(windows);
  const vectors: Float32Array[] = [];
  const tasks = cache.embeddings.map(({ indices, buffer, x, y }) => {
    const vector = new Float32Array(buffer);
    for (const index of indices) vectors[index] = vector;
    return { indices, frames: regions[indices[0]].clean, x, y };
  });
  const tracks = regions.map(({ offset, frames }, i) => ({ offset, frames, vector: vectors[i] }));
  const log = new DecisionLog(tracks);
  const turns = buildTurns(tracks, coverage, duration, speakers, log, threshold);
  const evidence = collectEvidence({ windows, regions, speakers, duration, turns, log, tasks });
  return { turns, evidence };
}

// Reuse the original recognition timestamps. A fresh transcription could cut
// chunks at different pauses and recognize different words.
export function regroup(cache: MatchingCache, settings: Settings): Prediction {
  const { speakers, threshold } = settings;
  if (!Number.isInteger(speakers) || speakers < 0) throw Error("Invalid speaker count.");
  if (!speakers && (!Number.isFinite(threshold) || threshold < 0 || threshold > 1))
    throw Error("Invalid matching threshold.");
  const { turns, evidence } = match(cache, settings);
  return { turns: cache.words ? assignWords(turns, cache.words) : turns, evidence };
}

// Built-in guides store only pairwise similarities, local to each sample.
// Cholesky factorization reconstructs a new coordinate system in which inner
// products (including those of weighted groups) agree up to rounding. The
// coordinates have no shared reference frame across different recordings.
export function decodeGuideCache(evidence: Evidence, matching: unknown): MatchingCache {
  const { windows, duration, points } = evidence;
  const invalid = Error("Matching data does not fit this guide.");
  if (
    !matching ||
    typeof matching !== "object" ||
    !("duration" in matching) ||
    matching.duration !== duration ||
    !("similarities" in matching) ||
    !Array.isArray(matching.similarities) ||
    matching.similarities.length !== points.length ||
    !points.length ||
    points.length > 256
  )
    throw invalid;
  const rows: Float64Array[] = [];
  const embeddings = matching.similarities.map((values: unknown, i: number) => {
    if (!Array.isArray(values) || values.length !== i) throw invalid;
    const row = new Float64Array(points.length);
    let residual = 1;
    for (let j = 0; j < i; j++) {
      let dot = values[j];
      if (!Number.isFinite(dot) || Math.abs(dot) > 1) throw invalid;
      for (let k = 0; k < j; k++) dot -= row[k] * rows[j][k];
      // Identical PCM in two windows can produce duplicate vectors and a
      // zero pivot. Allow only rounding error in that dependent column.
      if (rows[j][j]) row[j] = dot / rows[j][j];
      else if (Math.abs(dot) > 1e-7) throw invalid;
      residual -= row[j] ** 2;
    }
    if (!(residual >= -1e-7)) throw invalid;
    row[i] = residual > 1e-12 ? Math.sqrt(residual) : 0;
    rows.push(row);
    const { regions, x, y } = points[i];
    return { indices: regions, buffer: new Float32Array(row).buffer, x, y };
  });
  const coverage = new Uint8Array(Math.ceil((duration * RATE) / STRIDE));
  for (const { masks, offset } of windows) {
    for (let i = 0; i < masks.length; i++) coverage[offset + i]++;
  }
  return { windows, duration, coverage, embeddings };
}
