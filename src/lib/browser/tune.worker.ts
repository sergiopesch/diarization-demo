import { regroup, type MatchingCache } from "./regroup";

export type TuneRequest =
  { cache: MatchingCache } | { speakers: number; threshold: number; id: number };
export type TuneEvent =
  ({ id: number } & ReturnType<typeof regroup>) | { id: number; error: string };

// A long meeting can have hundreds of tracks. Keep grouping off the UI thread
// and copy the matching data only once for this inspection.
let cache: MatchingCache;
self.onmessage = ({ data }: MessageEvent<TuneRequest>) => {
  if ("cache" in data) {
    cache = data.cache;
    return;
  }
  try {
    const result = regroup(cache, data);
    if (!result.turns.length) throw Error("No supported turns");
    self.postMessage({ id: data.id, ...result } satisfies TuneEvent);
  } catch {
    self.postMessage({
      id: data.id,
      error: "These settings did not produce a usable grouping. Try a different count or cutoff.",
    } satisfies TuneEvent);
  }
};
