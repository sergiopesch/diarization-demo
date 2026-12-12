import type { Run } from "./demo";
import type { Turn } from "./turns";
import type { Evidence, Span } from "./evidence";

// Keep simultaneous turns individually selectable. When scrubbing freely,
// follow the most recent onset. In a gap keep the nearer passage in view.
export function passageAt(turns: Span[], time: number) {
  let best = -1;
  let distance = Infinity;
  for (let i = 0; i < turns.length; i++) {
    const { start, end } = turns[i];
    const gap = Math.max(0, start - time, time - end);
    if (gap < distance || (gap === 0 && start <= time && time < end)) {
      best = i;
      distance = gap;
    }
    if (start > time) break;
  }
  return best;
}

export function correctTurn(run: Run, index: number, turn: Turn): Run {
  const rows = run.turns
    .map((item, i) => ({ turn: i === index ? turn : item, id: run.order?.[i] ?? i }))
    .sort((a, b) => a.turn.start - b.turn.start);
  return { ...run, turns: rows.map((r) => r.turn), order: rows.map((r) => r.id) };
}

export function edited(run: Run) {
  return (
    run.turns !== run.original ||
    !!Object.keys(run.names).length ||
    !!Object.keys(run.tags ?? {}).length
  );
}

export function withSourceTime(turns: Turn[], offset: number) {
  return offset
    ? turns.map((turn) => ({ ...turn, start: turn.start + offset, end: turn.end + offset }))
    : turns;
}

export async function savedPrediction(id: string, signal: AbortSignal): Promise<Run> {
  const response = await fetch("/guides/" + id + ".json", { signal });
  if (!response.ok) throw Error("Sample evidence unavailable");
  const { turns, evidence }: { turns: Turn[]; evidence: Evidence } = await response.json();
  for (const window of evidence.windows) window.masks = Uint8Array.from(window.masks);
  return { id: -1, original: turns, turns, evidence, guide: true, names: {} };
}
