import { referenceRun, type Run } from "./demo";
import type { Evidence } from "./evidence";
import type { Turn } from "./turns";

export type Session = { runs: Run[]; selected: number; reference?: Turn[] };

export function createSession(reference?: Turn[]): Session {
  return { runs: reference ? [referenceRun({ turns: reference })] : [], selected: 0, reference };
}

export function appendRun(session: Session, run: Run): Session {
  return { ...session, runs: [...session.runs, run], selected: session.runs.length };
}

type Source = { analysis: NonNullable<Run["analysis"]> } | { tuning: NonNullable<Run["tuning"]> };

export function addPrediction(
  session: Session,
  { turns, evidence }: { turns: Turn[]; evidence: Evidence },
  source: Source
): Session {
  // The reference and saved guide use 0 and -1. Measured and tuned runs
  // share a positive sequence even when the selected run is an older one.
  const id = session.runs.reduce((max, run) => Math.max(max, run.id), 0) + 1;
  return appendRun(session, { id, original: turns, turns, evidence, names: {}, ...source });
}
