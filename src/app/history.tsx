import { useMemo, useRef, useState } from "react";
import { CheckCircle2, Circle, Download, FileUp, X } from "lucide-react";
import { createDownload, parseReference, runName, type Run } from "@/lib/browser/demo";
import { scoreTurns } from "@/lib/browser/score";
import type { ChallengeSettings } from "@/lib/browser/challenge";
import type { Turn } from "@/lib/browser/turns";

type Props = {
  run: Run;
  runs: Run[];
  reference?: Turn[];
  testSettings?: ChallengeSettings;
  duration: number;
  offset: number;
  select: (index: number) => void;
  setReference: (turns?: Turn[]) => void;
};
const seconds = (ms: number) => (ms / 1000).toFixed(2) + " s";
export function History({
  runs,
  run,
  testSettings,
  reference,
  duration,
  offset,
  select,
  setReference,
}: Props) {
  const upload = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const sample = !runs[0].analysis;
  // Tags, names and corrections don't change the original prediction used for scoring.
  const scoreOriginal = useMemo(() => {
    const scores = new WeakMap<Turn[], ReturnType<typeof scoreTurns>>();
    return (turns: Turn[]) => {
      if (!reference) return;
      const existing = scores.get(turns);
      if (existing) return existing;
      const score = scoreTurns(reference, turns);
      scores.set(turns, score);
      return score;
    };
  }, [reference]);
  const rows = useMemo(
    () =>
      runs.map((r) => ({
        id: r.id,
        label: runName(r),
        settings: r.analysis,
        tuning: r.tuning,
        detectedSpeakers: new Set(r.original.map((t) => t.speaker)).size,
        turns: r.original.length,
        score: r.evidence ? scoreOriginal(r.original) : undefined,
      })),
    [runs, scoreOriginal]
  );
  const selected = rows.find((row) => row.id === run.id)!;
  const { score, settings } = selected;
  async function read(file: File) {
    setError("");
    setReading(true);
    try {
      if (file.size > 1024 * 1024) throw Error("Choose an RTTM reference under 1 MiB.");
      setReference(parseReference(await file.text(), duration, offset));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t open that reference.");
    } finally {
      setReading(false);
    }
  }
  return (
    <section className="sheet history">
      <div className="history-title">
        <h2>Run history</h2>
        {rows.some((row) => row.settings || row.tuning) && (
          <button
            aria-label="Download comparison"
            title="Download comparison as JSON"
            onClick={() =>
              createDownload(
                "diarization-runs.json",
                JSON.stringify(
                  {
                    duration,
                    testSettings,
                    sourceOffset: offset || undefined,
                    rows: rows.filter((row) => row.settings || row.tuning),
                  },
                  null,
                  2
                )
              )
            }
          >
            <Download size={18} />
          </button>
        )}
      </div>
      <div className="run-list">
        {rows.map(({ id, label, settings, score, detectedSpeakers }, i) => (
          <button key={id} aria-pressed={id === run.id} onClick={() => select(i)}>
            {id === run.id ? <CheckCircle2 size={19} /> : <Circle size={19} />}
            <strong>{label}</strong>
            <span>{settings ? seconds(settings.elapsedMs) : ""}</span>
            <span>
              {id === 0
                ? "Reference"
                : score
                  ? score.der.toFixed(1) + "% DER"
                  : detectedSpeakers + (detectedSpeakers === 1 ? " voice" : " voices")}
            </span>
          </button>
        ))}
      </div>
      {settings?.timings?.reused && (
        <p>
          Accurate reused work from Fast. Its time shows only the extra work. Run each mode
          separately to compare speeds.
        </p>
      )}
      {run.tuning && (
        <p>
          Regrouped from {runName(runs.find((r) => r.id === run.tuning?.baseId)!)} ·{" "}
          {run.tuning.speakers
            ? "Target of " + run.tuning.speakers
            : "Automatic at " + run.tuning.threshold.toFixed(2)}
          . Reused existing voice comparisons.
        </p>
      )}
      {run.guide && (
        <p>
          Saved prediction from the Accurate model. Run analysis to measure performance on this
          device.
        </p>
      )}
      {settings && (
        <details key={run.id} className="measurements">
          <summary>Run details</summary>
          <dl>
            <dt>Speakers found</dt>
            <dd>{selected.detectedSpeakers}</dd>
            <dt>Requested count</dt>
            <dd>{settings.speakers || "Auto"}</dd>
            {!settings.timings?.reused && (
              <>
                <dt>Processing speed</dt>
                <dd>{((duration * 1000) / settings.elapsedMs).toFixed(2)}×</dd>
              </>
            )}
            {settings.timings && (
              <>
                <dt>Speaker analysis</dt>
                <dd>{seconds(settings.timings.speakersMs)}</dd>
                <dt>Transcription</dt>
                <dd>{settings.transcript ? seconds(settings.timings.transcriptMs) : "Off"}</dd>
              </>
            )}
            {score && (
              <>
                <dt>Reference speech</dt>
                <dd>{score.referenceSeconds.toFixed(2)} s</dd>
                <dt>Missed</dt>
                <dd>{score.missed.toFixed(2)} s</dd>
                <dt>False alarms</dt>
                <dd>{score.falseAlarm.toFixed(2)} s</dd>
                <dt>Wrong speaker</dt>
                <dd>{score.confused.toFixed(2)} s</dd>
              </>
            )}
          </dl>
          <p>Times include loading. The browser may cache models between runs.</p>
          {score && (
            <p>
              Diarization error rate (DER) divides missed, extra and misassigned speaker time by
              reference speech time. Lower is better. It includes overlaps and ignores your edits.{" "}
              {sample ? "The synthetic timings include pauses within each line." : ""}
            </p>
          )}
        </details>
      )}
      {!sample && (
        <div className="reference-tools">
          <button className="link" disabled={reading} onClick={() => upload.current?.click()}>
            <FileUp size={16} />
            {reference ? "Replace RTTM" : "Score against RTTM"}
          </button>
          {reference && (
            <button
              aria-label="Remove reference"
              onClick={() => {
                setReference(undefined);
                setError("");
              }}
            >
              <X size={17} />
            </button>
          )}
          <input
            aria-label="RTTM reference"
            hidden
            type="file"
            accept=".rttm,.txt"
            ref={upload}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void read(file);
            }}
          />
          {offset > 0 && (
            <p>Use source timestamps for the excerpt starting at {offset.toFixed(2)} s.</p>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </section>
  );
}
