import { describe, expect, it } from "vitest";
import {
  assignWords,
  buildTurns,
  decodeMasks,
  planEmbeddings,
  quietFrames,
  RATE,
  speechTurns,
  STRIDE,
  transcriptionChunks,
  type Track,
} from "./turns";
import { speakerStats, exportText } from "./audio";

const track = (offset: number, start: number, end: number, vector: number[]): Track => ({
  offset,
  frames: Array.from({ length: end - start }, (_, i) => start + i),
  vector: Float32Array.from(vector),
});

describe("local speaker attribution", () => {
  it("splits sustained silence without removing quiet speech or a single short dropout", () => {
    const pcm = new Float32Array(100 * STRIDE).fill(0.1);
    pcm.fill(0, 10 * STRIDE, 14 * STRIDE);
    pcm.fill(0, 30 * STRIDE, 50 * STRIDE);
    pcm.fill(0.004, 70 * STRIDE, 90 * STRIDE);
    const quiet = quietFrames(pcm);
    expect(quiet[11]).toBe(0);
    expect(quiet[39]).toBe(1);
    expect(quiet[76]).toBe(0);
  });

  it("reuses redundant views but preserves distinct short or simultaneous regions", () => {
    const region = (offset: number, start: number, end: number) => {
      const { frames } = track(offset, start, end, []);
      return { offset, frames, clean: frames };
    };
    const regions = [
      region(0, 0, 180),
      region(1, 2, 180),
      region(2, 40, 180),
      region(2, 120, 200),
      region(3, 270, 320),
      region(4, 280, 320),
    ];
    expect(planEmbeddings(regions, false).map((task) => task.indices)).toEqual([
      [0, 1],
      [2],
      [3],
      [4],
      [5],
    ]);
    expect(planEmbeddings(regions, true).map((task) => task.indices)).toEqual([
      [0, 1, 2],
      [3],
      [4],
      [5],
    ]);
  });

  it("keeps concurrent voices distinct even if their embeddings are similar", () => {
    const tracks = [track(0, 0, 210, [1, 0]), track(0, 130, 320, [0.8, 0.6])];
    const coverage = new Uint8Array(320).fill(1);
    expect(buildTurns(tracks, coverage, 6, 0).map((t) => t.speaker)).toEqual([1, 2]);
    expect(speechTurns(tracks, coverage, 6).map((t) => t.speaker)).toEqual([1]);
    expect(speechTurns([], coverage, 6)).toEqual([]);
  });

  it("keeps a distinct short reply corroborated by more than one window", () => {
    const tracks = [
      track(0, 0, 180, [1, 0]),
      track(0, 200, 225, [0, 1]),
      track(1, 200, 225, [0, 1]),
    ];
    const coverage = new Uint8Array(225).fill(1);
    coverage.fill(2, 200);
    expect(buildTurns(tracks, coverage, 4, 0).map((t) => t.speaker)).toEqual([1, 2]);
  });

  it("uses pauses outside overlapping turns to split English recognition with no skipped samples", () => {
    const turns = [
      { speaker: 1, start: 1, end: 20 },
      { speaker: 2, start: 17, end: 19 },
      { speaker: 1, start: 21, end: 38 },
    ];
    expect(transcriptionChunks(turns, 40 * RATE)).toEqual([
      [0, 20.5 * RATE],
      [20.5 * RATE, 40 * RATE],
    ]);
    expect(transcriptionChunks([], 21 * RATE)).toEqual([[0, 21 * RATE]]);
  });

  it("treats the overlap classes as pairs of voices, not extra speakers", () => {
    const scores = new Float32Array(21);
    scores[4] = scores[12] = scores[20] = 1;
    expect(Array.from(decodeMasks(scores))).toEqual([3, 5, 6]);
  });

  it("preserves simultaneous speech and links a returning speaker across windows", () => {
    const turns = buildTurns(
      [track(0, 0, 110, [1, 0]), track(0, 80, 200, [0, 1]), track(1, 250, 320, [1, 0])],
      new Uint8Array(320).fill(1),
      5.35,
      0
    );
    expect(turns.map((turn) => turn.speaker)).toEqual([1, 2, 1]);
    expect(turns[0].end).toBeGreaterThan(turns[1].start);
    expect(turns[2].end).toBe(5.35);
  });

  it("consolidates duplicate detections and respects the requested cluster count", () => {
    const tracks = [
      track(0, 0, 120, [1, 0]),
      track(1, 40, 120, [1, 0]),
      track(2, 200, 260, [0, 1]),
    ];
    const coverage = new Uint8Array(260).fill(1);
    coverage.fill(2, 40, 120);
    const result = buildTurns(tracks, coverage, 5, 1);
    expect(result.map((turn) => turn.speaker)).toEqual([1, 1]);
    expect(speakerStats(result)[0].share).toBeCloseTo(100);
  });

  it("attaches boundary words once, excludes distant noise, and exports the edited names", () => {
    const result = assignWords(
      [
        { speaker: 1, start: 0, end: 1 },
        { speaker: 2, start: 1.2, end: 3 },
      ],
      [
        { time: 0.3, text: "hello" },
        { time: 1.15, text: "hi" },
        { time: 5, text: "noise" },
      ]
    );
    expect(exportText(result, (id) => (id === 1 ? "Host" : "Guest"))).toBe(
      "[00:00 – 00:01] Host  Hello\n\n[00:01 – 00:03] Guest  Hi"
    );
  });

  it("assigns words on both sides of an overlap without duplication", () => {
    const turns = assignWords(
      [
        { speaker: 1, start: 0, end: 3 },
        { speaker: 2, start: 2.5, end: 5.5 },
      ],
      [
        { time: 2.6, text: "ready" },
        { time: 2.9, text: "yes" },
      ]
    );
    expect(turns.map((turn) => turn.text)).toEqual(["Ready", "Yes"]);
  });
});
