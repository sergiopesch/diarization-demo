import { describe, expect, it } from "vitest";
import { speakerStats, speakerWav } from "./audio";
import { examples, parseReference, speakerBands } from "./demo";
import { exportTurns } from "./export";
import { scoreTurns } from "./score";
import { RATE } from "./turns";

const line = "SPEAKER clip 1 0.25 0.5 <NA> <NA> A <NA> <NA>";
describe("experiment references", () => {
  it("round-trips timing references for all three examples without text", () => {
    for (const { turns } of examples) {
      const rttm = exportTurns(turns, (id) => "Voice " + id, "rttm");
      const decoded = parseReference(rttm, turns.at(-1)!.end);
      expect(scoreTurns(turns, decoded).der).toBeCloseTo(0, 6);
      expect(decoded[0].text).toBeUndefined();
    }
  });
  it("rejects ambiguous files and invalid times", () => {
    for (const data of [
      "",
      "SPEAKER x",
      line.replace("0.5", "Infinity"),
      line.replace("0.5", "-1"),
      line + "\n" + line.replace("clip", "another"),
      line.replace("0.5", "20"),
    ])
      expect(() => parseReference(data, 4)).toThrow();
  });
  it("supports comments, speaker aliases and sorting", () => {
    const turns = parseReference("# hi\n;; hi\n" + line + "\n" + line.replace("0.25", "0"), 1);
    expect(turns.map(({ start, speaker }) => [start, speaker])).toEqual([
      [0, 1],
      [0.25, 1],
    ]);
  });
  it("prevents scoring more than eight speakers", () => {
    const rows = Array.from({ length: 9 }, (_, i) => line.replace(" A ", " S" + i + " ")).join(
      "\n"
    );
    expect(() => parseReference(rows, 1)).toThrow(/eight/);
  });
});

describe("speaker audio review", () => {
  const turns = [
    { start: 0, end: 1, speaker: 1 },
    { start: 0.25, end: 1.75, speaker: 2 },
    { start: 0.5, end: 1.5, speaker: 1 },
    { start: 2, end: 3, speaker: 1 },
  ];
  it("keeps overlaps visible and reuses free lanes", () => {
    expect(speakerBands(turns).map((t) => t.lane)).toEqual([0, 1, 2, 0]);
  });
  it("does not double-count a speaker after a correction", () => {
    expect(speakerStats(turns).map(({ seconds, percent }) => [seconds, percent])).toEqual([
      [2.5, 63],
      [1.5, 37],
    ]);
  });
  it("combines overlapping turns, separates disjoint turns and writes valid PCM", async () => {
    const wav = speakerWav(new Float32Array(3 * RATE).fill(2), turns, 1);
    const view = new DataView(await wav.arrayBuffer());
    expect(wav.type).toBe("audio/wav");
    expect(view.byteLength).toBe(44 + 2 * (RATE * 2.5 + RATE * 0.15));
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getInt16(44 + 200, true)).toBe(32767);
    expect(view.getInt16(44 + 3 * RATE + 200, true)).toBe(0);
  });
});
