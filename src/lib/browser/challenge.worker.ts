import { applyChallenge, type ChallengeSettings } from "./challenge";
import type { Turn } from "./turns";

export type MixRequest =
  { samples: Float32Array; turns: Turn[] } | { settings: ChallengeSettings; sequence: number };
export type MixResult = ReturnType<typeof applyChallenge> & { sequence: number };

// Keep the clean waveform in this worker for the lifetime of the open preview.
// The UI only has to send a few numbers as the user adjusts the sliders.
let original: Float32Array;
let reference: Turn[];
self.onmessage = ({ data }: MessageEvent<MixRequest>) => {
  if ("samples" in data) {
    original = data.samples;
    reference = data.turns;
    return;
  }
  const result = applyChallenge(original, reference, data.settings);
  self.postMessage({ ...result, sequence: data.sequence } satisfies MixResult, {
    transfer: [result.samples.buffer],
  });
};
