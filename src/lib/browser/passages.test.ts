import { describe, it, expect } from "vitest";
import { examples, parseReference, referenceRun } from "./demo";
import { exportTurns } from "./export";
import { correctTurn, edited, passageAt, withSourceTime } from "./passages";

describe("exploring a passage", () => {
  it("keeps the first and last turns reachable through silence and follows interruptions", () => {
    const { turns } = examples[1];
    expect(passageAt(turns, 0)).toBe(0);
    expect(passageAt(turns, 6.4)).toBe(1);
    expect(passageAt(turns, 6.8)).toBe(2);
    expect(passageAt(turns, 7.1)).toBe(2);
    expect(passageAt(turns, 24)).toBe(turns.length - 1);
    expect(passageAt([], 0)).toBe(-1);
  });
  it("preserves the original passage across edits that move it past other turns", () => {
    const run = referenceRun(examples[1]);
    const second = correctTurn(run, 0, { speaker: 2, start: 7.5, end: 8 });
    const third = correctTurn(second, 1, { speaker: 2, start: 0.5, end: 2 });
    expect(third.order?.slice(0, 3)).toEqual([2, 1, 0]);
    expect(third.original[third.order![0]]).toEqual(run.original[2]);
    expect(edited(run)).toBe(false);
    expect(edited(second)).toBe(true);
    expect(edited({ ...run, tags: { 1: ["Host"] } })).toBe(true);
  });
  it("round-trips trimmed media in source time without changing the inference clock", () => {
    const turns = [
      { speaker: 1, start: 0, end: 2 },
      { speaker: 2, start: 3.125, end: 5 },
    ];
    const absolute = withSourceTime(turns, 601.125);
    const converted = exportTurns(absolute, String, "rttm");
    expect(parseReference(converted, 5, 601.125)).toEqual(turns);
    expect(exportTurns(absolute, String, "vtt")).toContain("00:10:01.125");
    expect(turns[0].start).toBe(0);
    expect(() => parseReference(converted, 5, 650)).toThrow();
  });
});
