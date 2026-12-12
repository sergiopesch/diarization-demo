import { describe, expect, it } from "vitest";
import { comparisonTrack, contextWindow, differences } from "./comparisons";
import { compareTurns } from "./score";

const source = [
  { speaker: 1, start: 0, end: 3 },
  { speaker: 2, start: 0, end: 2 },
  { speaker: 3, start: 5, end: 8 },
];

describe("exploring speaker differences", () => {
  it("finds the largest contribution in speaker-seconds within each filter", () => {
    const { spans } = compareTurns(source, [{ speaker: 7, start: 8, end: 9 }]);
    const { items, biggest } = differences(spans, "all");
    expect(items[biggest]).toMatchObject({ start: 0, end: 2, missed: 2 });
    expect(differences(spans, "missed").items.map((s) => s.start)).toEqual([0, 2, 5]);
    expect(differences(spans, "falseAlarm").items.map((s) => s.start)).toEqual([8]);
    expect(differences(spans, "confused").items).toEqual([]);
    expect(contextWindow(spans[0], 9)).toEqual({ start: 0, end: 3.5 });
    expect(contextWindow(spans[3], 9)).toEqual({ start: 6.5, end: 9 });
  });

  it("uses matched colors while preserving original numbers and concurrent voices", () => {
    const turns = [...source, { speaker: 1, start: 2, end: 4 }].reverse();
    const { bars, lanes, ids } = comparisonTrack(turns, [
      { reference: 5, predicted: 1, seconds: 3 },
    ]);
    expect(bars).toEqual([
      { speaker: 1, start: 0, end: 4, lane: 0 },
      { speaker: 2, start: 0, end: 2, lane: 1 },
      { speaker: 3, start: 5, end: 8, lane: 0 },
    ]);
    expect(lanes).toBe(2);
    expect(Array.from(ids.entries())).toEqual([
      [1, 5],
      [2, 0],
      [3, 0],
    ]);
    expect(comparisonTrack(turns).ids.get(2)).toBe(2);
    expect(turns.at(-1)?.end).toBe(3);
  });
});
