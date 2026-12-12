import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronRight, RotateCcw, SlidersHorizontal } from "lucide-react";
import { type Run, runName, speakerCounts } from "@/lib/browser/demo";
import { type Turn, DEFAULT_THRESHOLD } from "@/lib/browser/turns";
import { type MatchingCache, decodeGuideCache } from "@/lib/browser/regroup";
import type { TuneEvent, TuneRequest } from "@/lib/browser/tune.worker";
import { scoreTurns } from "@/lib/browser/score";
import { CutoffChart } from "./cutoff-chart";
import { color, SpeakerMark } from "./speaker-mark";
import { speakerStats, timestamp } from "@/lib/browser/audio";

type Preview = { turns: Turn[]; evidence: NonNullable<Run["evidence"]> };
type Tuning = NonNullable<Run["tuning"]>;
type Props = {
  run: Run;
  reference?: Turn[];
  guideId?: string;
  cache?: MatchingCache;
  time: number;
  offset: number;
  play: (index: number, from: number, to: number) => void;
  keep: (result: Preview, settings: Tuning, cache: MatchingCache) => void;
  selectBase: () => void;
};

function SettingsPreview({
  result,
  run,
  reference,
  play,
  time,
  offset,
}: Omit<Props, "keep" | "selectBase"> & { result: Preview }) {
  const { turns, evidence } = result;
  const stats = useMemo(() => speakerStats(turns), [turns]);
  const baseline = useMemo(
    () => (reference ? scoreTurns(reference, run.original) : undefined),
    [reference, run]
  );
  const score = useMemo(
    () => (reference ? scoreTurns(reference, turns) : undefined),
    [reference, turns]
  );
  const positions = useMemo(
    () =>
      turns.map((t) => ({
        turn: t,
        left: (t.start * 100) / evidence.duration + "%",
        width: ((t.end - t.start) * 100) / evidence.duration + "%",
      })),
    [turns, evidence]
  );
  const changed =
    turns.length !== run.original.length ||
    turns.some(
      (t, i) =>
        t.speaker !== run.original[i].speaker ||
        t.end !== run.original[i].end ||
        t.start !== run.original[i].start
    );
  return (
    <div className="tune-preview lab-card">
      <div className="lab-line">
        <h3>Grouping preview</h3>
        <b>{changed ? "Changed" : "Same turns"}</b>
      </div>
      <div className="tune-stats" aria-live="polite" aria-atomic="true">
        <div>
          <small>Speakers</small>
          <strong>{stats.length}</strong>
        </div>
        <div>
          <small>Passages</small>
          <strong>{turns.length}</strong>
        </div>
        {score && baseline && (
          <div>
            <small>Error rate</small>
            <strong>{score.der.toFixed(2)}%</strong>
            {changed && <span>from {baseline.der.toFixed(2)}%</span>}
          </div>
        )}
      </div>
      <div className="mini-tracks">
        {stats.map(({ id, seconds }) => (
          <div className="mini-lane" key={id}>
            <span>
              <SpeakerMark id={id} size={14} /> {id}
            </span>
            <div>
              {positions.map(
                ({ turn, left, width }, i) =>
                  turn.speaker === id && (
                    <button
                      key={i}
                      title={"Speaker " + id + " · " + (turn.start + offset).toFixed(2) + " s"}
                      aria-label={`Listen to preview speaker ${id} at ${(turn.start + offset).toFixed(2)} seconds`}
                      onClick={() => play(-1, turn.start, turn.end)}
                      style={{ left, width, background: color(id) }}
                    />
                  )
              )}
              <i style={{ left: (time * 100) / evidence.duration + "%" }} />
            </div>
            <span>{timestamp(Math.round(seconds))}</span>
          </div>
        ))}
      </div>
      <p>
        Click a bar to listen.{" "}
        {score
          ? "The error rate uses the reference, including overlapping speech."
          : "Add an RTTM reference in Run history to measure errors."}
      </p>
    </div>
  );
}

export function TuneGroups({
  run,
  reference,
  cache,
  guideId,
  time,
  offset,
  play,
  keep,
  selectBase,
}: Props) {
  const initial = run.tuning ?? {
    speakers: run.evidence?.speakers ?? 0,
    threshold: DEFAULT_THRESHOLD,
  };
  const [threshold, setThreshold] = useState(initial.threshold);
  const [speakers, setSpeakers] = useState(initial.speakers);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [ready, setReady] = useState<MatchingCache>();
  const worker = useRef<Worker>();
  const sequence = useRef(0);
  const [preview, setPreview] = useState<Preview>();
  const unchanged =
    initial.speakers === speakers && (speakers > 0 || threshold === initial.threshold);
  const possible = !!cache || !!guideId;
  useEffect(() => {
    if (!possible || !run.evidence) return;
    const evidence = run.evidence;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        let data = cache;
        if (!data && guideId) {
          const response = await fetch("/guides/" + guideId + ".matching.json", { signal });
          if (!response.ok) throw Error("Missing matching data");
          data = decodeGuideCache(evidence, await response.json());
        }
        if (signal.aborted || !data) return;
        const instance = new Worker(new URL("../lib/browser/tune.worker.ts", import.meta.url), {
          type: "module",
        });
        worker.current = instance;
        instance.onmessage = ({ data }: MessageEvent<TuneEvent>) => {
          if (signal.aborted || data.id !== sequence.current) return;
          setPending(false);
          if ("error" in data) setError(data.error);
          else {
            setPreview(data);
            setError("");
          }
        };
        instance.onerror = instance.onmessageerror = () => {
          if (!signal.aborted) {
            setPending(false);
            setReady(undefined);
            setError("Live grouping is unavailable. Reopen this tab to retry.");
          }
        };
        instance.postMessage({ cache: data } satisfies TuneRequest);
        setReady(data);
      } catch {
        if (!signal.aborted)
          setError("Couldn’t load the comparisons. Run a new multi-speaker analysis to try again.");
      }
    }
    void load();
    return () => {
      controller.abort();
      worker.current?.terminate();
      worker.current = undefined;
    };
  }, [cache, guideId, possible, run.evidence]);
  useEffect(() => {
    if (!ready || unchanged) return;
    const id = sequence.current;
    const timer = setTimeout(
      () => worker.current?.postMessage({ id, threshold, speakers } satisfies TuneRequest),
      ready.duration > 90 ? 180 : 45
    );
    return () => clearTimeout(timer);
  }, [ready, threshold, speakers, unchanged]);
  function change(next: number, value: number) {
    if (next === speakers && value === threshold) return;
    sequence.current++;
    setError("");
    setPending(!(next === initial.speakers && (next > 0 || value === initial.threshold)));
    setSpeakers(next);
    setThreshold(value);
  }
  if (!possible || !run.evidence)
    return (
      <div className="lab-empty">
        <h3>This run has no voice comparisons</h3>
        <p>
          One-speaker analysis skips voice matching. Choose an automatic or multi-speaker run to
          regroup its voices.
        </p>
        <button className="lab-primary" onClick={selectBase}>
          Set up analysis
        </button>
      </div>
    );
  const result = !unchanged && preview ? preview : { turns: run.original, evidence: run.evidence };
  return (
    <div className="tune-layout">
      <div className="lab-card tune-settings">
        <div className="lab-line">
          <h3>Try another grouping</h3>
          <SlidersHorizontal size={18} />
        </div>
        <p>
          Reuse the voice comparisons from <strong>{runName(run)}</strong>. Changes are a preview
          until you keep a new run.
        </p>
        <label>
          Speaker count
          <select
            aria-label="Grouping speaker count"
            value={speakers}
            disabled={!ready}
            onChange={(e) => change(+e.target.value, threshold)}
          >
            <option value={0}>Automatic</option>
            {speakerCounts.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        {speakers === 0 ? (
          <div className="cutoff">
            <label>
              Similarity cutoff <output>{threshold.toFixed(2)}</output>
              <input
                type="range"
                min=".20"
                max=".90"
                step=".01"
                disabled={!ready}
                value={threshold}
                style={
                  { "--progress": (100 * (threshold - 0.2)) / 0.7 + "%" } as React.CSSProperties
                }
                aria-label="Similarity cutoff"
                onChange={(e) => change(0, +e.target.value)}
              />
            </label>
            <div>
              <span>Merge more</span>
              <span>Keep apart</span>
            </div>
            <p>
              Lower values join less similar sounds. Overlap safeguards and short-reply rules still
              apply. The default is 0.50.
            </p>
          </div>
        ) : (
          <p className="lab-note">
            {speakers === 1
              ? "Combine all detected speech under one label. Simultaneous voices will count as one."
              : "The closest groups merge toward your target, even across overlaps. Some groups can be too short to form a turn."}
          </p>
        )}
        <div className="lab-line">
          <button
            className="quiet"
            onClick={() => change(initial.speakers, initial.threshold)}
            disabled={unchanged}
          >
            <RotateCcw size={15} />
            Reset
          </button>
          <button
            className="lab-primary"
            disabled={unchanged || pending || !!error || !preview || !ready}
            onClick={() => {
              if (ready && preview) keep(preview, { speakers, threshold, baseId: run.id }, ready);
            }}
          >
            {pending ? (
              "Regrouping…"
            ) : (
              <>
                <Check size={17} />
                Keep as new run
                <ChevronRight size={16} />
              </>
            )}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
      <SettingsPreview
        run={run}
        result={result}
        reference={reference}
        offset={offset}
        play={play}
        time={time}
      />
      {ready && speakers === 0 && (
        <CutoffChart
          cache={ready}
          reference={reference}
          threshold={threshold}
          setThreshold={(n) => change(0, n)}
        />
      )}
    </div>
  );
}
