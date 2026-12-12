import { describe, expect, it } from "vitest";
import { compareTurns, scoreTurns } from "./score";

const turn = (speaker: number, start: number, end: number) => ({ speaker, start, end });

describe("speaker attribution scoring", () => {
  it("ignores label numbers, input order and duplicate activity of the same voice", () => {
    const reference = [turn(4, 0, 2), turn(4, 1, 3), turn(1, 2, 4)];
    const predicted = [turn(0, 2, 4), turn(8, 2, 3), turn(0, 2, 3), turn(8, 0, 2)];
    expect(scoreTurns(reference, predicted)).toEqual({
      der: 0,
      referenceSeconds: 5,
      missed: 0,
      falseAlarm: 0,
      confused: 0,
      referenceSpeakers: 2,
      detectedSpeakers: 2,
    });
  });

  it("matches all speakers jointly even when the largest individual overlap is misleading", () => {
    const result = scoreTurns(
      [turn(1, 0, 10), turn(2, 10, 14)],
      [turn(1, 0, 6), turn(2, 6, 10), turn(1, 10, 14)]
    );
    // Assign 2 to 1 and 1 to 2 for eight correct seconds. Greedy would get six.
    expect(result.confused).toBe(6);
    expect(result.der).toBeCloseTo((6 / 14) * 100);
  });

  it("counts exact missed overlap and false speech without a collar", () => {
    const result = scoreTurns(
      [turn(1, 1, 5), turn(2, 3, 6)],
      [turn(4, 0.9999, 5), turn(8, 4, 6.5)]
    );
    expect(result.referenceSeconds).toBe(7);
    expect(result.missed).toBe(1);
    expect(result.falseAlarm).toBeCloseTo(0.5001, 10);
    expect(result.confused).toBeCloseTo(0, 10);
    expect(result.der).toBeCloseTo((1.5001 / 7) * 100, 10);
  });

  it("allows no detections and does not cap error at 100%", () => {
    const reference = [turn(1, 0, 2)];
    expect(scoreTurns(reference, [])).toMatchObject({ der: 100, missed: 2, detectedSpeakers: 0 });
    expect(scoreTurns(reference, [turn(5, 2, 6)])).toMatchObject({
      der: 300,
      missed: 2,
      falseAlarm: 4,
      confused: 0,
    });
  });

  it("supports eight reference voices with arbitrarily fragmented predictions", () => {
    const reference = Array.from({ length: 8 }, (_, i) => turn(i, i, i + 1));
    const predicted = Array.from({ length: 128 }, (_, i) => turn(i, i / 16, (i + 1) / 16));
    expect(scoreTurns(reference, predicted)).toMatchObject({
      referenceSpeakers: 8,
      detectedSpeakers: 128,
      confused: 7.5,
      der: 93.75,
    });
  });

  it("rejects missing references, excessive reference counts and invalid turns", () => {
    expect(() => scoreTurns([], [])).toThrow(RangeError);
    expect(() =>
      scoreTurns(
        Array.from({ length: 9 }, (_, i) => turn(i, 0, 1)),
        []
      )
    ).toThrow(RangeError);
    for (const bad of [
      turn(1, -1, 2),
      turn(1, 2, 2),
      turn(1, 3, 1),
      turn(1, NaN, 2),
      turn(1, 0, Infinity),
      turn(-1, 0, 1),
      turn(1.5, 0, 1),
    ]) {
      expect(() => scoreTurns([turn(2, 0, 1)], [bad])).toThrow(RangeError);
    }
  });
});

describe("comparison timeline", () => {
  it("returns the global mapping and localizes a swap even when label numbers differ", () => {
    const reference = [turn(1, 0, 10), turn(2, 10, 14)];
    const predicted = [turn(9, 0, 6), turn(7, 6, 10), turn(9, 10, 14)];
    const result = compareTurns(reference, predicted);
    expect(result.score).toEqual(scoreTurns(reference, predicted));
    expect(result.mapping).toEqual([
      { reference: 1, predicted: 7, seconds: 4 },
      { reference: 2, predicted: 9, seconds: 4 },
    ]);
    expect(result.spans).toEqual([
      { start: 0, end: 6, reference: [1], predicted: [9], missed: 0, falseAlarm: 0, confused: 1 },
    ]);
  });

  it("locates simultaneous errors, counting overlapping voices independently", () => {
    const reference = [turn(1, 0, 4), turn(2, 1, 3), turn(3, 5, 10)];
    const predicted = [turn(7, 0, 1), turn(8, 1, 2), turn(8, 5, 10), turn(7, 6, 8)];
    const { score, spans } = compareTurns(reference, predicted);
    expect(spans).toEqual([
      {
        start: 1,
        end: 2,
        reference: [1, 2],
        predicted: [8],
        missed: 1,
        falseAlarm: 0,
        confused: 1,
      },
      { start: 2, end: 3, reference: [1, 2], predicted: [], missed: 2, falseAlarm: 0, confused: 0 },
      { start: 3, end: 4, reference: [1], predicted: [], missed: 1, falseAlarm: 0, confused: 0 },
      {
        start: 6,
        end: 8,
        reference: [3],
        predicted: [7, 8],
        missed: 0,
        falseAlarm: 1,
        confused: 0,
      },
    ]);
    expect(score).toMatchObject({ missed: 4, falseAlarm: 2, confused: 1, referenceSeconds: 11 });
    for (const kind of ["missed", "falseAlarm", "confused"] as const)
      expect(spans.reduce((sum, s) => sum + (s.end - s.start) * s[kind], 0)).toBeCloseTo(
        score[kind]
      );
  });

  it("merges duplicate activity but separates differences across silences", () => {
    const { spans, mapping } = compareTurns(
      [turn(1, 0, 4), turn(1, 2, 3), turn(1, 4, 5), turn(1, 6, 7)],
      [turn(2, 8, 9)]
    );
    expect(mapping).toEqual([]);
    expect(spans.map(({ start, end }) => [start, end])).toEqual([
      [0, 5],
      [6, 7],
      [8, 9],
    ]);
  });

  it("supports large model baselines and matches labels deterministically in either direction", () => {
    const baseline = Array.from({ length: 16 }, (_, i) => turn(i, i, i + 1));
    const other = baseline.slice(0, 12).map((t) => ({ ...t, speaker: t.speaker + 20 }));
    const result = compareTurns(baseline, other);
    expect(result.score.der).toBe(25);
    expect(result.mapping).toHaveLength(12);
    expect(compareTurns(other, baseline).score.der).toBeCloseTo(100 / 3);
    const a = [turn(2, 0, 1), turn(1, 0, 1)];
    const b = [turn(7, 0, 1), turn(9, 0, 1)];
    const tied = compareTurns(a, b);
    expect(tied.spans).toEqual([]);
    expect(compareTurns(a.reverse(), b.reverse())).toEqual(tied);
  });
});
