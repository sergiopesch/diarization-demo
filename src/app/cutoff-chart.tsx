import { useEffect, useId, useState } from "react";
import { DEFAULT_THRESHOLD, type MatchingCache } from "@/lib/browser/regroup";
import type { Measurement, SweepEvent, SweepRequest } from "@/lib/browser/sweep.worker";
import type { Turn } from "@/lib/browser/turns";
import "./cutoff-chart.css";

type Props = {
  cache: MatchingCache;
  reference?: Turn[];
  threshold: number;
  setThreshold: (value: number) => void;
};

function describe(row: Measurement) {
  const speakers = row.speakers + (row.speakers === 1 ? " speaker" : " speakers");
  const passages = row.passages + (row.passages === 1 ? " passage" : " passages");
  const score = row.der === undefined ? "" : " · " + row.der.toFixed(2) + "%\u00a0DER";
  return speakers + " · " + passages + score;
}

function insight(rows: Measurement[]) {
  const index = rows.findIndex((r) => r.threshold === DEFAULT_THRESHOLD);
  let left = index;
  let right = index;
  while (rows[left - 1]?.same) left--;
  while (rows[right + 1]?.same) right++;
  if (left === 0 && right === rows.length - 1)
    return "All 15 cutoffs produced the same labels and timing on this recording.";
  if (left === right)
    return "Even a 0.05 shift from the default changed the labels or timing on this recording.";
  return (
    "The tested cutoffs from " +
    rows[left].threshold.toFixed(2) +
    " to " +
    rows[right].threshold.toFixed(2) +
    " gave the same labels and timing as 0.50."
  );
}

function Bars({
  rows,
  threshold,
  setThreshold,
}: Pick<Props, "threshold" | "setThreshold"> & {
  rows: Measurement[];
}) {
  const help = useId();
  const [inspected, inspect] = useState<number>();
  const max = Math.max(1, ...rows.map((r) => r.speakers));
  const selected = rows.findIndex((r) => r.threshold === threshold);
  const current = rows[inspected ?? selected];
  const position = (threshold * 100 - 20) / 5;
  return (
    <>
      <div className="sweep-header">
        <h3>Speakers by similarity cutoff</h3>
        <div className="sweep-readout" aria-live="polite" aria-atomic="true">
          <b>{(current?.threshold ?? threshold).toFixed(2)}</b>
          {current ? describe(current) : "Between tested cutoffs"}
        </div>
      </div>
      <div
        className="sweep-bars"
        role="group"
        aria-label="Speaker counts by cutoff"
        aria-describedby={help}
        onMouseLeave={() => inspect(undefined)}
      >
        {rows.map((row, i) => (
          <button
            key={row.threshold}
            type="button"
            tabIndex={i === Math.round(position) ? 0 : -1}
            aria-pressed={i === selected}
            aria-label={"Cutoff " + row.threshold.toFixed(2) + ", " + describe(row)}
            onFocus={() => inspect(i)}
            onBlur={() => inspect(undefined)}
            onMouseEnter={() => inspect(i)}
            onClick={() => {
              if (row.threshold !== threshold) setThreshold(row.threshold);
            }}
            onKeyDown={(e) => {
              const next =
                e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? rows.length - 1
                    : e.key === "ArrowRight"
                      ? Math.min(i + 1, rows.length - 1)
                      : e.key === "ArrowLeft"
                        ? Math.max(i - 1, 0)
                        : undefined;
              if (next === undefined) return;
              e.preventDefault();
              e.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
            }}
          >
            <span>
              <i style={{ height: (100 * row.speakers) / max + "%" }}>
                <strong>{row.speakers}</strong>
              </i>
            </span>
            <em>{row.threshold.toFixed(2)}</em>
          </button>
        ))}
        {selected === -1 && <i style={{ left: ((position + 0.5) / rows.length) * 100 + "%" }} />}
      </div>
      <span id={help} hidden>
        Use the arrow keys to compare cutoffs. Press Enter to preview a grouping.
      </span>
      <div className="sweep-footer">
        <p>{insight(rows)}</p>
        <small>
          Select a bar to preview.{rows[0].der !== undefined && " Lower DER means fewer errors."}
        </small>
      </div>
    </>
  );
}

type Status = { reference?: Turn[]; event: SweepEvent };

export function CutoffChart({ cache, reference, threshold, setThreshold }: Props) {
  const [running, setRunning] = useState(cache.duration <= 90);
  const [status, setStatus] = useState<Status>();
  const event = status?.reference === reference ? status?.event : undefined;
  useEffect(() => {
    if (!running) return;
    let active = true;
    let worker: Worker | undefined;
    function finish(event: SweepEvent) {
      if (!active) return;
      setStatus({ reference, event });
      if (!("completed" in event)) worker?.terminate();
    }
    try {
      worker = new Worker(new URL("../lib/browser/sweep.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = ({ data }: MessageEvent<SweepEvent>) => finish(data);
      worker.onerror = worker.onmessageerror = () => finish({ error: "Comparison unavailable." });
      worker.postMessage({
        cache: { ...cache, words: undefined },
        reference,
      } satisfies SweepRequest);
    } catch {
      finish({ error: "Comparison unavailable." });
    }
    return () => {
      active = false;
      worker?.terminate();
    };
  }, [running, cache, reference]);
  return (
    <section className="lab-card cutoff-chart" aria-label="Cutoff comparison">
      {event && "results" in event ? (
        <Bars rows={event.results} threshold={threshold} setThreshold={setThreshold} />
      ) : (
        <div className="sweep-header">
          <div>
            <h3>Speakers by similarity cutoff</h3>
            <p role="status">
              {!running
                ? "Compare 15 cutoffs locally. Longer recordings take more time."
                : event && "error" in event
                  ? event.error
                  : "Comparing cutoffs · " + (event?.completed ?? 0) + " of 15"}
            </p>
          </div>
          <button
            className="quiet"
            type="button"
            onClick={() => {
              setStatus(undefined);
              setRunning(!running);
            }}
          >
            {!running
              ? "Compare cutoffs"
              : event && "error" in event
                ? "Dismiss"
                : "Cancel comparison"}
          </button>
        </div>
      )}
    </section>
  );
}
