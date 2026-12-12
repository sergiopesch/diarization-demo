import { DEFAULT_THRESHOLD, regroup, type MatchingCache } from "./regroup";
import { scoreTurns } from "./score";
import type { Turn } from "./turns";

export type SweepRequest = { cache: MatchingCache; reference?: Turn[] };
export type Measurement = {
  threshold: number;
  speakers: number;
  passages: number;
  same: boolean;
  der?: number;
};
export type SweepEvent = { completed: number } | { results: Measurement[] } | { error: string };

self.onmessage = ({ data: { cache, reference } }: MessageEvent<SweepRequest>) => {
  try {
    // The chart compares final labels and boundaries, not text. Each cutoff
    // gets a fresh clustering pass over the same detections and vectors.
    const predict = (threshold: number) => regroup(cache, { speakers: 0, threshold }).turns;
    const baseline = predict(DEFAULT_THRESHOLD);
    const results: Measurement[] = [];
    for (let step = 20; step <= 90; step += 5) {
      const threshold = step / 100;
      const turns = threshold === DEFAULT_THRESHOLD ? baseline : predict(threshold);
      results.push({
        threshold,
        speakers: new Set(turns.map((t) => t.speaker)).size,
        passages: turns.length,
        same:
          turns.length === baseline.length &&
          turns.every(({ start, end, speaker }, i) => {
            const original = baseline[i];
            return original.start === start && original.end === end && original.speaker === speaker;
          }),
        der: reference ? scoreTurns(reference, turns).der : undefined,
      });
      self.postMessage({ completed: results.length } satisfies SweepEvent);
    }
    self.postMessage({ results } satisfies SweepEvent);
  } catch {
    self.postMessage({ error: "Couldn’t compare these cutoffs." } satisfies SweepEvent);
  }
};
