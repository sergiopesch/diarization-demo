import { speakerCounts, type Run } from "./demo";

type Fields = Pick<Run, "turns" | "order" | "names" | "tags">;
type History = { undo: Fields[]; redo: Fields[] };
type Direction = keyof History;

// Never put the edit history into JSON exports or compare it as model output.
// Snapshots share unchanged turn objects and exclude the worker evidence.
const history = Symbol("review");
type Reviewed = Run & { [history]?: History };
const limit = 50;

function fields({ turns, order, names, tags }: Run): Fields {
  return { turns, order, names, tags };
}

export function canReview(run: Reviewed, direction: Direction) {
  return Boolean(run[history]?.[direction].length);
}

function sameTurns(a: Fields, b: Fields) {
  return (
    a.turns === b.turns ||
    (a.turns.length === b.turns.length &&
      a.turns.every((turn, i) => {
        const other = b.turns[i];
        return (
          (a.order?.[i] ?? i) === (b.order?.[i] ?? i) &&
          turn.speaker === other.speaker &&
          turn.start === other.start &&
          turn.end === other.end &&
          (turn.text ?? "") === (other.text ?? "")
        );
      }))
  );
}

function equalFields(a: Fields, b: Fields) {
  if (!sameTurns(a, b)) return false;
  // Label records have integer keys and only contain strings or arrays of strings.
  return (
    JSON.stringify(a.names) === JSON.stringify(b.names) &&
    JSON.stringify(a.tags ?? {}) === JSON.stringify(b.tags ?? {})
  );
}

export function reviewEdit(run: Reviewed, next: Run, action?: Direction): Reviewed {
  if (run.id !== next.id || run.original !== next.original) return run;
  const { undo = [], redo = [] } = run[history] ?? {};
  const before = fields(run);
  const after = action === "undo" ? undo.at(-1) : action === "redo" ? redo.at(-1) : fields(next);
  if (!after || (!action && equalFields(before, after))) return run;
  if (!action && after.turns !== run.turns) {
    // Reassigning a speaker's last turn frees that ID for a new voice.
    const speakers = new Set(after.turns.map((t) => t.speaker));
    after.names = { ...after.names };
    after.tags = { ...after.tags };
    for (const id of Object.keys({ ...after.names, ...after.tags })) {
      if (!speakers.has(+id)) {
        delete after.names[+id];
        delete after.tags[+id];
      }
    }
    if (sameTurns(after, { turns: run.original, names: {} })) {
      after.turns = run.original;
      after.order = undefined;
    }
  }
  return {
    ...run,
    ...after,
    [history]: {
      undo: action === "undo" ? undo.slice(0, -1) : [...undo, before].slice(-limit),
      redo: action === "undo" ? [...redo, before] : action === "redo" ? redo.slice(0, -1) : [],
    },
  };
}

export function availableSpeaker(speakers: number[]) {
  return speakerCounts.find((id) => !speakers.includes(id));
}

export function mergeSpeakers(run: Run, source: number, target: number): Run {
  const current = new Set(run.turns.map((t) => t.speaker));
  if (source === target || !current.has(source) || !current.has(target)) return run;
  const turns = run.turns.map((turn) =>
    turn.speaker === source ? { ...turn, speaker: target } : turn
  );
  const names = { ...run.names };
  const tags = { ...run.tags };
  const combined = Array.from(new Set([...(tags[target] ?? []), ...(tags[source] ?? [])]));
  if (combined.length) tags[target] = combined;
  delete tags[source];
  delete names[source];
  return { ...run, turns, names, tags };
}
