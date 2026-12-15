import { useEffect, useMemo, useState } from "react";
import { runName, type Run } from "@/lib/browser/demo";
import { savedPrediction } from "@/lib/browser/passages";
import { RATE, type Turn } from "@/lib/browser/turns";
import { scoreTurns } from "@/lib/browser/score";
import type { Clip } from "./player";
import type { LabProps } from "./experiment-lab";
import { Comparison } from "./comparison";

function MixScore({
  mix,
  reference,
  run,
}: {
  mix: NonNullable<Clip["mix"]>;
  reference: Turn[];
  run: Run;
}) {
  const {
    sample,
    settings: { snrDb, room, overlapMs },
  } = mix;
  const [clean, setClean] = useState<number>();
  useEffect(() => {
    const controller = new AbortController();
    savedPrediction(sample.id, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setClean(scoreTurns(sample.turns, result.original).der);
      })
      .catch(() => {
        /* Comparison still works without the optional saved benchmark. */
      });
    return () => controller.abort();
  }, [sample]);
  const score = useMemo(() => scoreTurns(reference, run.original).der, [reference, run.original]);
  return (
    <div className="mix-summary">
      <strong>
        {[
          snrDb !== null && snrDb + " dB SNR",
          room && "Room echo",
          overlapMs > 0 && overlapMs + " ms overlap",
        ]
          .filter(Boolean)
          .join(" · ")}
      </strong>
      {clean !== undefined && (
        <span>
          Clean sample (saved Accurate) <b>{clean.toFixed(2)}%</b> → Test mix ({runName(run)}){" "}
          <b>{score.toFixed(2)}%</b> DER
        </span>
      )}
    </div>
  );
}

export function CompareRuns({
  run,
  runs,
  clip,
  reference,
  time,
  select,
  play,
  seek,
  change,
  configure,
}: Pick<
  LabProps,
  | "run"
  | "runs"
  | "clip"
  | "reference"
  | "time"
  | "select"
  | "play"
  | "seek"
  | "change"
  | "configure"
>) {
  const [preferred, setPreferred] = useState<number>();
  const alternatives = runs.filter((r) => r.evidence && r.id !== run.id);
  const baseline =
    alternatives.find((r) => r.id === preferred) ??
    (reference
      ? undefined
      : (alternatives.find((r) => r.id === run.tuning?.baseId) ?? alternatives.at(-1)));
  const original = baseline?.original ?? reference;
  if (!original)
    return (
      <div className="lab-empty">
        <h3>Choose a baseline</h3>
        <p>
          Add a reference RTTM file in Run history for an error score. To see where two predictions
          differ, keep another grouping or analyze the clip again.
        </p>
        <div className="lab-line">
          {!!run.evidence?.points.length && (
            <button className="lab-primary" onClick={() => change("tune")}>
              Try a different grouping
            </button>
          )}
          <button className="quiet" onClick={configure}>
            Set up analysis
          </button>
        </div>
      </div>
    );
  const referenceLabel = clip.mix
    ? "Test reference"
    : clip.sample
      ? "Sample reference"
      : "RTTM reference";
  return (
    <div className="compare-lab">
      <div className="lab-selects">
        <label>
          Baseline
          <select value={baseline?.id ?? 0} onChange={(e) => setPreferred(+e.target.value)}>
            {reference && <option value={0}>{referenceLabel}</option>}
            {alternatives.map((r) => (
              <option key={r.id} value={r.id}>
                {runName(r)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Prediction
          <select
            value={run.id}
            onChange={(e) => select(runs.findIndex((r) => r.id === +e.target.value))}
          >
            {runs
              .filter((r) => r.evidence)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {runName(r)}
                </option>
              ))}
          </select>
        </label>
        {clip.mix && !baseline && reference && (
          <MixScore mix={clip.mix} reference={reference} run={run} />
        )}
      </div>
      <Comparison
        key={run.id + "/" + (baseline?.id ?? 0)}
        reference={original}
        predicted={run.original}
        referenceName={baseline ? runName(baseline) : referenceLabel}
        predictionName={runName(run)}
        groundTruth={!baseline}
        duration={clip.samples.length / RATE}
        time={time}
        offset={clip.offset ?? 0}
        play={play}
        seek={seek}
      />
    </div>
  );
}
