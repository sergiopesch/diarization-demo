import { describe, expect, it } from "vitest";
import { applyChallenge, canOverlap, challengeDefaults } from "./challenge";
import { examples } from "./demo";
import { RATE, type Turn } from "./turns";

const clean = { snrDb: null, room: false, overlapMs: 0 };
const turns = [
  { speaker: 1, start: 0.1, end: 1.1, text: "One" },
  { speaker: 2, start: 1.3, end: 2.3, text: "Two" },
  { speaker: 1, start: 2.6, end: 3.6, text: "Three" },
];

function signal() {
  const samples = new Float32Array(4 * RATE);
  turns.forEach(({ start, end }, index) =>
    samples.fill((index + 1) * 0.05, start * RATE, end * RATE)
  );
  return samples;
}

describe("local sample challenges", () => {
  it("mixes the audio and reference on the same clock, without speeding up the voices", () => {
    const source = signal();
    const mixed = applyChallenge(source, turns, { ...clean, overlapMs: 300 });
    expect(mixed.turns).toEqual([
      turns[0],
      { ...turns[1], start: 0.8, end: 1.8 },
      { ...turns[2], start: 1.5, end: 2.5 },
    ]);
    expect(mixed.samples.length).toBe(RATE * 2.9);
    expect(mixed.samples[0.5 * RATE]).toBeCloseTo(0.05);
    expect(mixed.samples[0.95 * RATE]).toBeCloseTo(0.15);
    expect(mixed.samples[1.3 * RATE]).toBeCloseTo(0.1);
    expect(mixed.samples[1.7 * RATE]).toBeCloseTo(0.25);
    expect(mixed.samples[2 * RATE]).toBeCloseTo(0.15);
    expect(mixed.samples[2.6 * RATE]).toBe(0);
    expect(turns[1].start).toBe(1.3);
    expect(source[0.95 * RATE]).toBeCloseTo(0.05);
  });

  it("preserves existing overlapping speech and skips single-voice changes", () => {
    expect(examples.map((example) => canOverlap(example.turns))).toEqual([true, false, true]);
    expect(canOverlap([turns[0], turns[2]])).toBe(false);
    const original = signal();
    const joined = [turns[0], { ...turns[1], start: 0.8 }];
    const result = applyChallenge(original, joined, { ...clean, overlapMs: 500 });
    expect(result.turns).toEqual(joined);
    expect(result.samples.every((x, i) => x === original[i])).toBe(true);
    expect(result.samples.buffer).not.toBe(original.buffer);
    expect(result.turns[0]).not.toBe(joined[0]);
  });

  it("caps overlaps at half of a short utterance, preventing three-way collisions", () => {
    const short = [turns[0], { ...turns[1], end: 1.5 }, turns[2]];
    const result = applyChallenge(signal(), short, { ...clean, overlapMs: 600 });
    expect(result.turns[1].start).toBeCloseTo(1);
    expect(result.turns[2].start).toBeCloseTo(result.turns[0].end);
  });

  it("sets reproducible signal-to-noise ratios over the union of speech regions", () => {
    const ranges: Turn[] = [
      { speaker: 1, start: 0, end: 1.5 },
      { speaker: 2, start: 1, end: 2 },
    ];
    const src = new Float32Array(4 * RATE);
    src.fill(0.04, 0, 2 * RATE);
    src.fill(0.09, RATE, 1.5 * RATE);
    for (const snrDb of [0, 12, 30]) {
      const settings = { ...clean, snrDb };
      const a = applyChallenge(src, ranges, settings).samples;
      const b = applyChallenge(src, ranges, settings).samples;
      expect(a.every((x, i) => x === b[i])).toBe(true);
      let speech = 0,
        noise = 0;
      for (let i = 0; i < 2 * RATE; i++) {
        speech += src[i] ** 2;
        noise += (a[i] - src[i]) ** 2;
      }
      expect(10 * Math.log10(speech / noise)).toBeCloseTo(snrDb, 4);
      expect(a.subarray(2 * RATE).some((x) => x !== 0)).toBe(true);
    }
  });

  it("adds a delayed, decaying room tail without shifting the direct sound", () => {
    const impulse = new Float32Array(RATE);
    impulse[100] = 0.6;
    const { samples } = applyChallenge(impulse, [], { ...clean, room: true });
    expect(samples.findIndex((x) => x !== 0)).toBe(100);
    expect(samples[100]).toBeCloseTo(0.6);
    const peak = (a: Float32Array) => a.reduce((p, x) => Math.max(p, Math.abs(x)), 0);
    expect(peak(samples.subarray(200, RATE / 4))).toBeGreaterThan(0.1);
    expect(peak(samples.subarray(RATE / 2))).toBeLessThan(0.001);
  });

  it("retains headroom in a loud combined challenge and keeps silence silent", () => {
    const settings = { ...challengeDefaults, snrDb: 0, room: true, overlapMs: 450 };
    const samples = signal();
    const loud = applyChallenge(
      samples.map((x) => x * 6),
      turns,
      settings
    );
    expect(loud.samples.every((x) => Math.abs(x) <= 0.971)).toBe(true);
    const quiet = applyChallenge(new Float32Array(samples.length), turns, settings);
    expect(quiet.samples.every((x) => x === 0)).toBe(true);
  });
});
