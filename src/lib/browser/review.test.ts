import { describe, expect, it } from "vitest";
import { examples, referenceRun, type Run } from "./demo";
import { correctTurn, edited } from "./passages";
import { availableSpeaker, canReview, mergeSpeakers, reviewEdit } from "./review";
import { scoreTurns } from "./score";

describe("reviewing turns in a single run", () => {
  it("merges a duplicate speaker without losing timing edits or modifying the original run", () => {
    const run: Run = {
      ...referenceRun(examples[1]),
      id: 1,
      analysis: { mode: "accurate", speakers: 0, transcript: false, elapsedMs: 17 },
      names: { 1: "Host", 2: "Guest" },
      tags: { 1: ["Opening", "First"], 2: ["Remote", "Opening"] },
    };
    const moved = reviewEdit(
      run,
      correctTurn(run, 0, { speaker: 1, start: 11, end: 12, text: "Moved" })
    );
    const result = reviewEdit(moved, mergeSpeakers(moved, 2, 1));
    expect(result.turns.every((t) => t.speaker === 1)).toBe(true);
    expect(result.names).toEqual({ 1: "Host" });
    expect(result.tags).toEqual({ 1: ["Opening", "First", "Remote"] });
    expect(result.turns.map((t) => t.start)).toEqual(moved.turns.map((t) => t.start));
    expect(result.order).toBe(moved.order);
    expect(result.original).toBe(run.original);
    expect(result.analysis).toBe(run.analysis);
    expect(scoreTurns(examples[1].turns, result.original).der).toBe(0);
    const undo = reviewEdit(result, result, "undo");
    expect(undo.turns).toBe(moved.turns);
    expect(undo.names).toEqual({ 1: "Host", 2: "Guest" });
    expect(undo.tags).toEqual(run.tags);
    const undoneTwice = reviewEdit(undo, undo, "undo");
    expect(undoneTwice.turns).toBe(run.original);
    expect(undoneTwice.order).toBeUndefined();
    const redo = reviewEdit(undoneTwice, undoneTwice, "redo");
    expect(redo.turns).toBe(moved.turns);
    expect(reviewEdit(redo, redo, "redo").turns).toBe(result.turns);
    expect(JSON.stringify(result)).not.toContain("Guest");
  });
  it("ignores invalid merges and unchanged saves, and clears redo only on a fresh edit", () => {
    const run = referenceRun(examples[0]);
    const first = reviewEdit(run, { ...run, names: { 1: "Host" } });
    const undo = reviewEdit(first, first, "undo");
    expect(edited(undo)).toBe(false);
    expect(canReview(undo, "redo")).toBe(true);
    expect(reviewEdit(undo, correctTurn(undo, 0, { ...run.turns[0] }))).toBe(undo);
    expect(mergeSpeakers(undo, 1, 1)).toBe(undo);
    expect(mergeSpeakers(undo, 1, 9)).toBe(undo);
    expect(reviewEdit(undo, referenceRun(examples[2]))).toBe(undo);
    const replacement = reviewEdit(undo, { ...undo, tags: { 1: ["Host"] } });
    expect(canReview(replacement, "redo")).toBe(false);
    expect(canReview(replacement, "undo")).toBe(true);
    const reset = reviewEdit(replacement, run);
    expect(edited(reset)).toBe(false);
    expect(reviewEdit(reset, reset, "undo").tags).toEqual({ 1: ["Host"] });
  });
  it("reclaims IDs without attaching old labels to a different voice", () => {
    expect(availableSpeaker([1, 3, 4, 5, 6, 7, 8])).toBe(2);
    expect(availableSpeaker([1, 2, 3, 4, 5, 6, 7, 8])).toBeUndefined();
    const base = referenceRun(examples[0]);
    let run: Run = { ...base, names: { 3: "Former" }, tags: { 3: ["Unused"] } };
    for (const index of [2, 4]) {
      run = reviewEdit(run, correctTurn(run, index, { ...run.turns[index], speaker: 1 }));
    }
    expect(run.names[3]).toBeUndefined();
    expect(run.tags?.[3]).toBeUndefined();
    expect(reviewEdit(run, run, "undo").names[3]).toBe("Former");
    for (const index of [2, 4]) run = reviewEdit(run, correctTurn(run, index, base.turns[index]));
    expect(edited(run)).toBe(false);
  });
  it("keeps only the latest 50 undo steps", () => {
    let run = referenceRun(examples[0]);
    for (let i = 1; i <= 60; i++) run = reviewEdit(run, { ...run, names: { 1: String(i) } });
    for (let i = 0; i < 50; i++) run = reviewEdit(run, run, "undo");
    expect(canReview(run, "undo")).toBe(false);
    expect(run.names[1]).toBe("10");
    expect(reviewEdit(run, run, "undo")).toBe(run);
  });
});
