import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Evidence } from "./evidence";
import { DEFAULT_THRESHOLD, decodeGuideCache, regroup, type MatchingCache } from "./regroup";
import type { Turn } from "./turns";

const automatic = { speakers: 0, threshold: DEFAULT_THRESHOLD };

function pair(): MatchingCache {
  const masks = new Uint8Array(400).fill(1, 0, 190).fill(2, 200);
  return {
    duration: 6.75,
    coverage: new Uint8Array(400).fill(1),
    windows: [{ id: 0, offset: 0, start: 0, end: 6.75, masks }],
    embeddings: [
      { indices: [0], buffer: Float32Array.of(1, 0).buffer, x: 0, y: 0.5 },
      { indices: [1], buffer: Float32Array.of(0.6, 0.8).buffer, x: 1, y: 0.5 },
    ],
    words: [
      { text: "left", time: 0.2 },
      { text: "right", time: 4.2 },
    ],
  };
}

function guide(id: string) {
  const path = "public/guides/" + id;
  const { turns, evidence }: { turns: Turn[]; evidence: Evidence } = JSON.parse(
    readFileSync(path + ".json", "utf8"),
    (key, value) => (key === "masks" ? Uint8Array.from(value) : value)
  );
  const fixture = readFileSync(path + ".matching.json", "utf8");
  expect(fixture).not.toMatch(/"(?:buffer|embeddings|vectors|cache|words|samples)":/);
  const matching = JSON.parse(fixture);
  return { turns, evidence, matching, cache: decodeGuideCache(evidence, matching) };
}

describe("instant voice matching", () => {
  it("reassigns original words, preserves map positions and is reversible after transfer", () => {
    const source = pair();
    const transfer = source.embeddings.map(({ buffer }) => buffer);
    const cache = structuredClone(source, { transfer });
    expect(transfer.every((buffer) => !buffer.byteLength)).toBe(true);
    const merged = regroup(cache, automatic);
    const split = regroup(cache, { speakers: 0, threshold: 0.7 });
    expect(merged.turns.map((turn) => turn.text)).toEqual(["Left right"]);
    expect(split.turns.map((turn) => turn.text)).toEqual(["Left", "Right"]);
    expect(split.evidence.decisions[0]).toMatchObject({
      reason: "similarity",
      joined: false,
      threshold: 0.7,
    });
    expect(split.evidence.points.map(({ x, y }) => [x, y])).toEqual([[0, 0.5], [1, 0.5]]);
    expect(split.evidence.points.map((point) => point.speaker)).toEqual([1, 2]);
    expect(regroup(cache, automatic)).toEqual(merged);
    expect(JSON.stringify(merged)).not.toMatch(/"(?:cache|embeddings|buffer|words)":/);
  });

  it("uses the requested count independently of the automatic threshold", () => {
    const cache = pair();
    const low = regroup(cache, { speakers: 2, threshold: 0.1 });
    expect(low).toEqual(regroup(cache, { speakers: 2, threshold: 0.9 }));
    expect(low.turns.map((t) => t.speaker)).toEqual([1, 2]);
    expect(low.evidence.decisions[0]).toMatchObject({
      reason: "count",
      threshold: null,
      joined: false,
    });
    expect(() => regroup(cache, { speakers: -1, threshold: 0.5 })).toThrow();
    expect(() => regroup(cache, { speakers: 0, threshold: NaN })).toThrow();
  });

  it("collapses overlapping slots for a single speaker, then restores the interruption", () => {
    const { turns, cache } = guide("quick-exchange");
    const solo = regroup(cache, { speakers: 1, threshold: 0.5 });
    expect(solo.evidence.regions.every(({ slot }) => slot === 0)).toBe(true);
    expect(solo.evidence.points).toEqual([]);
    expect(solo.evidence.decisions).toEqual([]);
    const audible = (turn: Turn) => turn.start <= 6.8 && 6.8 < turn.end;
    expect(solo.turns.filter(audible)).toHaveLength(1);
    expect(turns.filter(audible)).toHaveLength(2);
    expect(regroup(cache, automatic).turns).toEqual(turns);
  });

  it("honors overlap constraints at a custom threshold", () => {
    const cache = pair();
    cache.windows[0].masks.fill(3, 150, 230);
    const { turns, evidence } = regroup(cache, { speakers: 0, threshold: 0.3 });
    expect(turns.map((t) => t.speaker)).toEqual([1, 2]);
    expect(evidence.decisions).toContainEqual(
      expect.objectContaining({ reason: "overlap", joined: false, shared: 80, threshold: 0.3 })
    );
  });

  it.each(["before-sunrise", "quick-exchange", "roundtable"])(
    "reproduces the real worker's labels, geometry and decisions for %s",
    (id) => {
      const { turns, evidence, cache } = guide(id);
      const actual = regroup(cache, automatic);
      expect(actual.turns).toEqual(turns);
      expect(actual.evidence.regions).toEqual(evidence.regions);
      expect(actual.evidence.points).toEqual(evidence.points);
      expect(actual.evidence.decisions).toEqual(
        evidence.decisions.map((decision) => ({
          ...decision,
          score: decision.score === null ? null : expect.closeTo(decision.score, 6),
        }))
      );
      const strict = regroup(cache, { speakers: 0, threshold: 0.85 });
      const count = (ts: Turn[]) => new Set(ts.map((t) => t.speaker)).size;
      expect(count(strict.turns)).toBeGreaterThan(count(turns));
    }
  );

  it("rejects mismatched and malformed sample data before clustering", () => {
    const { evidence, matching } = guide("before-sunrise");
    expect(() => decodeGuideCache(evidence, null)).toThrow();
    expect(() => decodeGuideCache(evidence, { ...matching, duration: 1 })).toThrow();
    matching.similarities[1][0] = 2;
    expect(() => decodeGuideCache(evidence, matching)).toThrow();
  });
});
