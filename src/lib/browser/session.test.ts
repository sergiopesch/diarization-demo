import { describe, expect, it } from "vitest";
import { examples, referenceRun } from "./demo";
import { createSession, addPrediction, appendRun } from "./session";

const turns = examples[0].turns;
const evidence = { windows: [], regions: [], points: [], decisions: [], speakers: 0, duration: 31 };
const prediction = { turns, evidence };
const analysis = { mode: "accurate", speakers: 0, transcript: false, elapsedMs: 1500 } as const;

describe("analysis sessions", () => {
  it("starts personal recordings without a sample or reference", () => {
    const original = createSession();
    const session = addPrediction(original, prediction, { analysis });
    expect(original.runs).toHaveLength(0);
    expect(session.reference).toBeUndefined();
    expect(session.selected).toBe(0);
    expect(session.runs[0].id).toBe(1);
    expect(session.runs[0].evidence).toBe(evidence);
    expect(session.runs[0].original).toBe(turns);
  });

  it("preserves saved runs and assigns unique IDs when tuning an earlier prediction", () => {
    const reference = createSession(turns);
    const guide = { ...referenceRun(examples[0]), guide: true, id: -1, evidence };
    const saved = appendRun(reference, guide);
    const measured = addPrediction(saved, prediction, { analysis });
    const tuning = { baseId: guide.id, speakers: 2, threshold: 0.5 };
    const tuned = addPrediction({ ...measured, selected: 1 }, prediction, { tuning });
    expect(tuned.runs.map((r) => r.id)).toEqual([0, -1, 1, 2]);
    expect(tuned.selected).toBe(3);
    expect(tuned.reference).toBe(reference.reference);
    expect(tuned.runs[1]).toBe(guide);
    expect(tuned.runs[3].tuning).toBe(tuning);
    expect(tuned.runs[3].analysis).toBeUndefined();
    expect(measured.selected).toBe(2);
  });
});
