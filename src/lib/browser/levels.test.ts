import { describe, expect, it } from "vitest";
import {
  ACTIVE_DB,
  FLOOR_DB,
  WINDOW_SECONDS,
  activityPercent,
  appendFrame,
  measure,
  meterLevels,
  meterPercent,
} from "./levels";

describe("local input metering", () => {
  it("measures the peak and root mean square independently on bipolar PCM", () => {
    const levels = measure(Float32Array.of(0, -1, 0, 1));
    expect(levels.peak).toBe(0);
    expect(levels.rms).toBeCloseTo(-3.0103, 4);
    expect(measure(Float32Array.of(-0.1, 0.1)).rms).toBeCloseTo(-20, 4);
  });

  it("keeps silence and invalid input finite, and bounds full-scale readings", () => {
    for (const samples of [
      new Float32Array(),
      new Float32Array(50),
      Float32Array.of(Infinity, NaN),
    ]) {
      expect(measure(samples)).toEqual({ rms: FLOOR_DB, peak: FLOOR_DB });
    }
    expect(measure(Float32Array.of(1.1, -1.1))).toEqual({ rms: 0, peak: 0 });
    expect([FLOOR_DB, -60, -30, 0, 10, NaN].map(meterPercent)).toEqual([0, 0, 50, 100, 100, 0]);
  });

  it("computes recent activity only from measured windows and expires stale values", () => {
    let history = appendFrame([], 0, { rms: ACTIVE_DB, peak: -1 });
    expect(activityPercent(history)).toBe(100);
    history = appendFrame(history, 1);
    expect(activityPercent(history)).toBe(100);
    history = appendFrame(history, 2, { rms: ACTIVE_DB - 1, peak: -4 });
    expect(activityPercent(history)).toBe(50);
    history = appendFrame(history, WINDOW_SECONDS);
    expect(activityPercent(history)).toBe(0);
    history = appendFrame(history, WINDOW_SECONDS + 2);
    expect(history).toEqual([]);
    expect(activityPercent(history)).toBeUndefined();
  });

  it("smooths power readings and briefly holds peaks without filling observation gaps", () => {
    const quiet = { rms: FLOOR_DB, peak: FLOOR_DB };
    expect(meterLevels([])).toBeUndefined();
    let history = appendFrame([], 0, { rms: 0, peak: 0 });
    history = appendFrame(history, 0.05, quiet);
    expect(meterLevels(history)?.rms).toBeCloseTo(-3.0103, 4);
    history = appendFrame(history, 0.5, quiet);
    expect(meterLevels(history)).toEqual({ rms: FLOOR_DB, peak: 0 });
    history = appendFrame(history, 2, quiet);
    expect(meterLevels(history)).toEqual(quiet);
  });
});
