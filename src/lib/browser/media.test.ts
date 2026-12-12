import { describe, expect, it } from "vitest";
import { RATE } from "./turns";
import { excerpt, requireSound, selectionProblem } from "./media";

describe("media excerpts", () => {
  it("checks the analysis limit independently of the source duration", () => {
    expect(selectionProblem(1000, 1600, 2000)).toBe("");
    expect(selectionProblem(1000, 1600.1, 2000)).toContain("10 minutes");
    expect(selectionProblem(1, 1.5, 2000)).toBe("");
    expect(selectionProblem(1, 1.25, 2000)).toContain("half a second");
    expect(selectionProblem(3, 1, 2000)).toBeTruthy();
    expect(selectionProblem(-1, 1, 2000)).toBeTruthy();
    expect(selectionProblem(1, 2001, 2000)).toBeTruthy();
    expect(selectionProblem(Number.NaN, 5, 2000)).toBeTruthy();
  });

  it("stores only selected audio at the original source time", async () => {
    const samples = new Float32Array(RATE * 3);
    samples.fill(0.5, RATE, RATE * 2);
    const source = { file: new Blob(), title: "A walk", offset: 60 };
    const selected = excerpt(source, samples, 1, 2);
    expect(selected.offset).toBe(61);
    expect(selected.samples.length).toBe(RATE);
    expect(selected.samples.buffer).not.toBe(samples.buffer);
    const wav = new DataView(await selected.file.arrayBuffer());
    expect(wav.byteLength).toBe(44 + RATE * 2);
    expect(wav.getUint32(24, true)).toBe(RATE);
    expect(wav.getInt16(44, true)).toBe(16384);
    expect(wav.getInt16(wav.byteLength - 2, true)).toEqual(wav.getInt16(44, true));
    expect(() => excerpt(source, samples, 0, 1)).toThrow(/silent/);
  });

  it("rejects silence and clips too short for analysis", () => {
    expect(() => requireSound(new Float32Array(RATE))).toThrow(/silent/);
    expect(() => requireSound(new Float32Array(128))).toThrow(/half a second/);
  });
});
