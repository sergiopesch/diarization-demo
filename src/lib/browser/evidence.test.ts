import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  collectEvidence,
  DecisionLog,
  evidenceAt,
  projectVoices,
  windowBands,
  type Evidence,
} from "./evidence";
import { buildTurns, speechTurns, type Track, type Turn } from "./turns";

function guide(id: string): { turns: Turn[]; evidence: Evidence } {
  const text = readFileSync("public/guides/" + id + ".json", "utf8");
  expect(text).not.toMatch(/"(?:vector|vectors|samples|timings|transcriptMs|speakersMs)":/);
  return JSON.parse(text, (key, value) => (key === "masks" ? Uint8Array.from(value) : value));
}

const track = (offset: number, start: number, end: number, x: number): Track => ({
  offset,
  frames: Array.from({ length: end - start }, (_, i) => start + i),
  vector: Float32Array.of(x, Math.sqrt(1 - x * x)),
});

describe("speaker evidence", () => {
  it("uses a deterministic projection, keeps relative scale and handles rank deficiencies", () => {
    const vectors = [
      Float32Array.of(-2, 0, 0),
      Float32Array.of(2, 0, 0),
      Float32Array.of(0, -1, 0),
      Float32Array.of(0, 1, 0),
    ];
    const points = projectVoices(vectors);
    expect(projectVoices(vectors)).toEqual(points);
    expect(Math.abs(points[0].x - points[1].x)).toBeCloseTo(1);
    expect(Math.abs(points[2].y - points[3].y)).toBeCloseTo(0.5);
    expect(projectVoices([vectors[0]])).toEqual([{ x: 0.5, y: 0.5 }]);
    expect(projectVoices([vectors[0], vectors[1]]).every((p) => p.y === 0.5)).toBe(true);
    expect(projectVoices([])).toEqual([]);
  });

  it("keeps the same output with logging enabled for automatic and manual grouping", () => {
    const tracks = [track(0, 0, 200, 1), track(0, 120, 320, 0.8), track(1, 360, 560, 0.1)];
    const coverage = new Uint8Array(560).fill(1);
    for (const count of [0, 2, 3]) {
      const log = new DecisionLog(tracks);
      expect(buildTurns(tracks, coverage, 10, count, log)).toEqual(
        buildTurns(tracks, coverage, 10, count)
      );
      if (!count) {
        expect(log.comparisons).toContainEqual(
          expect.objectContaining({
            reason: "overlap",
            joined: false,
            shared: 80,
            threshold: 0.5,
          })
        );
      } else {
        expect(log.comparisons.filter((c) => c.joined)).toHaveLength(3 - count);
        expect(log.comparisons).toContainEqual(
          expect.objectContaining({
            reason: "count",
            joined: false,
            groups: count,
            threshold: null,
          })
        );
      }
    }
  });

  it("keeps the original tie order as rows and columns are removed after each merge", () => {
    const tracks = [0, 1, 0, 2, 1, 2].map((dimension, i) => {
      const activity = track(0, i * 80, i * 80 + 50, 1);
      const vector = new Float32Array(3);
      vector[dimension] = 1;
      return { ...activity, vector };
    });
    const log = new DecisionLog(tracks);
    buildTurns(tracks, new Uint8Array(480).fill(1), 8, 2, log);
    expect(log.comparisons.filter((d) => d.joined).map((d) => d.nodes)).toEqual([
      [0, 2],
      [1, 4],
      [3, 5],
      [0, 1],
    ]);
  });

  it("distinguishes subsecond reassignment from preservation of a distinct short reply", () => {
    const tracks = [
      track(0, 0, 170, 1),
      track(0, 200, 225, 0),
      track(1, 200, 225, 0),
      track(1, 260, 275, 0.4),
    ];
    // Make the last voice distinct from both earlier voices.
    tracks[3].vector[1] *= -1;
    const log = new DecisionLog(tracks);
    buildTurns(tracks, new Uint8Array(275).fill(1), 5, 0, log);
    expect(log.comparisons).toContainEqual(
      expect.objectContaining({
        reason: "distinct",
        joined: false,
        score: 0,
        threshold: 0.15,
      })
    );
    expect(log.comparisons).toContainEqual(
      expect.objectContaining({
        reason: "short",
        joined: true,
        threshold: null,
      })
    );
  });

  it("explains single-speaker detection without inventing a voice vector", () => {
    const regions = [{ ...track(0, 0, 80, 1), slot: 0, clean: [] }];
    const turns = speechTurns(regions, new Uint8Array(80).fill(1), 1.4);
    const evidence = collectEvidence({
      windows: [{ id: 0, offset: 0, start: 0, end: 1.4, masks: new Uint8Array(80).fill(3) }],
      regions,
      turns,
      speakers: 1,
      duration: 1.4,
    });
    const query = evidenceAt(evidence, turns, 0, 0.7);
    expect(query.points).toEqual([]);
    expect(query.decisions).toEqual([]);
    expect(query.votes).toBe(1);
    expect(query.windows[0].slots).toEqual([1, 2]);
  });

  it("distinguishes a filled pause from a frame that has real supporting votes", () => {
    const regions = [
      { ...track(0, 0, 30, 1), slot: 0, clean: [] },
      { ...track(0, 48, 80, 1), slot: 0, clean: [] },
    ];
    const turns = speechTurns(regions, new Uint8Array(80).fill(1), 1.4);
    const masks = new Uint8Array(80).fill(1).fill(0, 30, 48);
    const evidence = collectEvidence({
      windows: [{ id: 0, offset: 0, start: 0, end: 1.4, masks }],
      regions,
      turns,
      speakers: 1,
      duration: 1.4,
    });
    expect(turns).toHaveLength(1);
    expect(evidenceAt(evidence, turns, 0, 0.7)).toMatchObject({
      accepted: false,
      bridged: true,
      votes: 0,
      required: 1,
    });
    expect(evidenceAt(evidence, turns, 0, turns[0].start).accepted).toBe(true);
    expect(evidenceAt(evidence, turns, 0, 0).bridged).toBe(false);
  });

  it("traces the Moon café returning voice back to the opening line", () => {
    const { turns, evidence } = guide("roundtable");
    const passage = evidenceAt(evidence, turns, 5, 17.32);
    expect(passage).toMatchObject({ first: 0, previous: 0, votes: 3, required: 2 });
    expect(passage.windows).toHaveLength(4);
    const join = passage.decisions.find(
      (d) =>
        d.reason === "similarity" &&
        d.joined &&
        evidence.points[d.left].turn === 0 &&
        evidence.points[d.right].turn === 5
    );
    expect(join?.score).toBeCloseTo(0.68, 2);
    expect(join?.threshold).toBe(0.5);
    expect(passage.points.every((p) => p.speaker === turns[5].speaker)).toBe(true);
  });

  it("reports the simultaneous slots and votes in Wrong address", () => {
    const { turns, evidence } = guide("quick-exchange");
    for (const index of [1, 2]) {
      const passage = evidenceAt(evidence, turns, index, 6.8);
      expect(passage.votes).toBe(3);
      for (const w of passage.windows) {
        expect(w.slots).toEqual([2, 3]);
        expect(w.speakers).toEqual([2, 1]);
        const band = windowBands(w).find((b) => b.start <= 6.8 && b.end > 6.8);
        expect(band?.mask).toBe(w.mask);
      }
    }
  });

  it("keeps actual embedding spans and original turn indices in every stored guide", () => {
    for (const id of ["before-sunrise", "quick-exchange", "roundtable"]) {
      const { turns, evidence } = guide(id);
      expect(evidence.speakers).toBe(0);
      for (const point of evidence.points) {
        const w = evidence.windows[point.window];
        expect(
          point.spans.every((s) => s.start >= w.start && s.end <= w.end && s.end > s.start)
        ).toBe(true);
        if (point.turn >= 0) expect(point.speaker).toBe(turns[point.turn].speaker);
        for (const region of point.regions) expect(evidence.regions[region].point).toBe(point.id);
      }
    }
  });
});
