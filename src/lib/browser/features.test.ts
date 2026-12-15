import { expect, it } from "vitest";
import { features } from "./features";

it("keeps Kaldi filter responses at reflected edges and interior frames", () => {
  // Includes both low and high frequencies and a partial frame at the end.
  const pcm = Float32Array.from(
    { length: 677 },
    (_, i) => Math.sin(i * 0.16) * 0.2 + Math.cos(i * 0.0005) * 0.1
  );
  const embedding = features(pcm, true);
  const transcript = features(pcm, false);
  expect(embedding).toHaveLength(4 * 80);
  expect(transcript).toHaveLength(4 * 80);
  // Reference values from the original sparse filterbank implementation.
  for (const [index, speaker, word] of [
    [0, 0.98649, -6.623056],
    [13, -0.534533, 1.67056],
    [78, 1.476722, -9.071599],
    [90, -2.163682, -4.756083],
    [245, -1.063794, -8.352809],
    [319, -0.795682, -14.547791],
  ]) {
    expect(embedding[index]).toBeCloseTo(speaker, 5);
    expect(transcript[index]).toBeCloseTo(word, 5);
  }
});

it("produces zero-centered speaker features and finite log energy for silence", () => {
  const silence = new Float32Array(1600);
  expect(features(silence, true).every((value) => Math.abs(value) < 1e-6)).toBe(true);
  expect(features(silence, false).every(Number.isFinite)).toBe(true);
});
