import { useMemo, useState } from "react";
import { ArrowRight, Check, ChevronLeft, ChevronRight, MoveHorizontal, Tags } from "lucide-react";
import { timestamp, wavePeaks } from "@/lib/browser/audio";
import type { Run } from "@/lib/browser/demo";
import { windowBands, type Evidence, type evidenceAt } from "@/lib/browser/evidence";
import { RATE, STRIDE, type Turn } from "@/lib/browser/turns";
import { color, SpeakerMark } from "./speaker-mark";
import { SpeakerEditor } from "./results";

type StepProps = {
  evidence: Evidence;
  data: ReturnType<typeof evidenceAt>;
  offset: number;
  time: number;
};

export function clock(seconds: number) {
  const ticks = Math.round(seconds * 100);
  return timestamp(ticks / 100) + "." + String(ticks % 100).padStart(2, "0");
}

type DetectProps = StepProps & { seek: (time: number) => void; samples: Float32Array };
const states = ["Silence", "Speech", "Overlap"];

export function DetectSpeech({ data, evidence, offset, time, seek, samples }: DetectProps) {
  const { windows, duration } = evidence;
  const active = windows.reduce((best, w) =>
    Math.abs(w.start + 5 - time) < Math.abs(best.start + 5 - time) ? w : best
  );
  const start = Math.min(Math.max(0, duration - 30), Math.max(0, active.start - 10));
  const length = Math.min(30, duration);
  const width = active.end - active.start;
  const pos = (t: number) => ((t - start) / length) * 100 + "%";
  const bars = useMemo(
    () =>
      wavePeaks(
        samples.subarray(Math.round(start * RATE), Math.round((start + length) * RATE)),
        146
      ),
    [samples, length, start]
  );
  const bands = useMemo(() => windowBands(active), [active]);
  const current = data.windows.find((w) => w.id === active.id);
  const state = current?.slots.length;
  const center = (i: number) => seek(Math.min(windows[i].start + 5, duration));
  return (
    <div className="vx-step">
      <div className="vx-card scan-card">
        <div className="vx-head">
          <h4>Speech activity</h4>
          <div className="scan-pager">
            <button
              aria-label="Previous window"
              disabled={!active.id}
              onClick={() => center(active.id - 1)}
            >
              <ChevronLeft size={16} />
            </button>
            Window {active.id + 1} of {windows.length}
            <button
              aria-label="Next window"
              disabled={active.id === windows.length - 1}
              onClick={() => center(active.id + 1)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
        <div className="scan-overview">
          <div className="scan-wave" aria-hidden>
            {bars.map((bar, i) => (
              <i key={i} style={{ height: Math.max(4, bar) + "%" }} />
            ))}
          </div>
          <div
            className="scan-window"
            style={{ left: pos(active.start), width: (100 * width) / length + "%" }}
            aria-hidden
          >
            <strong>
              <MoveHorizontal size={14} />
              {width.toFixed(1)} s
            </strong>
          </div>
          <div className="scan-cursor" aria-hidden style={{ left: pos(time) }} />
          <input
            type="range"
            aria-label="Scrub speech detection"
            min={start}
            max={start + length}
            step="0.01"
            value={time}
            aria-valuetext={clock(time + offset)}
            onChange={(e) => seek(+e.target.value)}
          />
        </div>
        <div className="scan-axis">
          <span>{clock(start + offset)}</span>
          <span>{clock(start + length + offset)}</span>
        </div>
        <div className="scan-zoom">
          <div className="scan-labels">
            {states.map((name, i) => (
              <span key={name} data-state={i} data-active={state === i}>
                <i />
                {name}
              </span>
            ))}
          </div>
          <div className="scan-tracks">
            {states.map((name, i) => (
              <div key={name} data-state={i} className="scan-lane">
                {bands.map(
                  (band, j) =>
                    band.slots.length === i && (
                      <i
                        key={j}
                        style={{
                          left: (100 * (band.start - active.start)) / width + "%",
                          width: (100 * (band.end - band.start)) / width + "%",
                        }}
                      />
                    )
                )}
              </div>
            ))}
            <div
              className="scan-cursor"
              aria-hidden
              style={{ left: (100 * (time - active.start)) / width + "%" }}
            />
            <input
              type="range"
              min={active.start}
              max={active.end}
              step="0.01"
              value={time}
              aria-label="Scrub active window"
              aria-valuetext={clock(time + offset)}
              onChange={(e) => seek(+e.target.value)}
            />
            <div className="scan-axis">
              <span>{clock(active.start + offset)}</span>
              <span>{clock(active.end + offset)}</span>
            </div>
          </div>
        </div>
      </div>
      <div className="vx-explain">
        <h4>
          {state === undefined
            ? "Between frames"
            : state === 0
              ? "No speech"
              : state === 1
                ? "One voice"
                : "Voices overlap"}{" "}
          at {clock(time + offset)}
        </h4>
        <p>
          Drag the playhead to scan the recording. The model listens in overlapping 10-second
          windows, marking silence, one voice or two voices at once.
        </p>
        <div className="scan-stat">
          {states.map((name, i) => (
            <div key={name} data-state={i}>
              <span>
                <i />
                {name}
              </span>
              <strong>
                {bands
                  .reduce((sum, b) => sum + (b.slots.length === i ? b.end - b.start : 0), 0)
                  .toFixed(2)}{" "}
                s
              </strong>
            </div>
          ))}
        </div>
        <p>
          Each window starts with three empty voice slots. The same voice might be slot 1 here and
          slot 3 in the next window. Matching connects them later.
        </p>
        <details>
          <summary>Window details</summary>
          <p>
            pyannote scores a frame every {((STRIDE / RATE) * 1000).toFixed(3)} ms. The highest
            scoring class gives zero, one or two active slots. A filter removes activity in
            sustained quiet sections. Times above count measured frames in this window.
          </p>
          {data.windows.map((w) => (
            <p key={w.id}>
              Window {w.id + 1} · {clock(w.start + offset)}–{clock(w.end + offset)} ·{" "}
              {w.slots.length ? "Slot " + w.slots.join(" + ") : "Silence"}
            </p>
          ))}
        </details>
      </div>
    </div>
  );
}

type AssignProps = StepProps & {
  turns: Turn[];
  index: number;
  run: Run;
  edit: (r: Run) => void;
  play: (i: number) => void;
};

export function AssignLabels({
  data,
  offset,
  time,
  turns,
  index,
  run,
  edit,
  play,
  evidence,
}: AssignProps) {
  const [editing, setEditing] = useState<number>();
  const turn = turns[index];
  const { speaker } = turn;
  const labelId=run.turns[run.order?.indexOf(index) ?? index]?.speaker ?? speaker;
  const { votes, required, accepted, bridged, windows, first } = data;
  const retained = turn.start <= time && time < turn.end;
  const unique = turns.filter(
    (t, i) => i === turns.findIndex((item) => item.speaker === t.speaker)
  );
  return (
    <div className="vx-step">
      <div className="vx-card">
        <div className="vx-head">
          <h4>Votes for Speaker {speaker}</h4>
          <span>{clock(time + offset)}</span>
        </div>
        <div className="votes">
          <div className="ballots">
            {!windows.length && <p>No frame here. Replay the passage to follow the votes.</p>}
            {windows.map((w, i) => (
              <div
                className="ballot"
                key={w.id + "-" + w.votes}
                data-vote={!!w.votes}
                style={{ animationDelay: i * 75 + "ms" }}
              >
                <span>Window {w.id + 1}</span>
                <div>
                  {w.speakers.map((id, j) => (
                    <span key={j}>
                      <SpeakerMark id={id} size={14} /> {id}
                    </span>
                  ))}
                  {!w.speakers.length && (w.slots.length ? "No label" : "Silence")}
                </div>
                {w.votes ? (
                  <b>
                    <Check size={14} /> +{w.votes}
                  </b>
                ) : (
                  <span>—</span>
                )}
              </div>
            ))}
          </div>
          <ArrowRight size={22} />
          <div className="verdict">
            <SpeakerMark id={speaker} size={26} />
            <strong>
              {votes} {votes === 1 ? "vote" : "votes"}
            </strong>
            <span>{required ? required + " needed" : "No window"}</span>
            <b>{bridged ? "Gap joined" : accepted ? "Passes vote" : "Below threshold"}</b>
          </div>
        </div>
        <h4>First appearances</h4>
        <div className="appearances">
          {unique.map((t) => (
            <button
              key={t.speaker}
              aria-pressed={t.speaker === speaker}
              onClick={() => play(turns.indexOf(t))}
            >
              <span>
                <SpeakerMark id={t.speaker} /> Speaker {t.speaker}
              </span>
              {clock(t.start + offset)}
            </button>
          ))}
        </div>
        <div className="turn-ribbon" aria-hidden>
          {turns.map((t, i) => (
            <i
              key={i}
              data-current={index === i}
              style={{
                background: color(t.speaker),
                left: (t.start * 100) / evidence.duration + "%",
                width: (100 * (t.end - t.start)) / evidence.duration + "%",
              }}
            />
          ))}
        </div>
      </div>
      <div className="vx-explain">
        <h4>{index === first ? "A new group appears" : "A returning voice"}</h4>
        <p>
          Groups get numbers in the order they first speak.{" "}
          {index === first
            ? "This group first appears here"
            : `This group first appeared at ${clock(turns[first].start + offset)} and keeps its number here`}
          . The number describes a group of sounds. It cannot establish a person’s identity.
        </p>
        <p>
          {!retained
            ? "The playhead is outside the selected turn. Replay it to follow this label."
            : bridged
              ? "The vote fell short here, but a pause of 0.45 seconds or less was joined to the previous speech."
              : "A label needs votes from at least half the windows at this moment. Two labels can pass together."}
        </p>
        {evidence.speakers === 1 && (
          <p>You requested one speaker, so all speech contributes to a single label.</p>
        )}
        <button className="hood-small label-action" onClick={() => setEditing(labelId)}>
          <Tags size={16} />
          Rename or tag Speaker {labelId}
        </button>
        {(run.names[labelId] || run.tags?.[labelId]) && (
          <p className="assigned-name">
            Your label ·{" "}
            {[run.names[labelId] || "Speaker " + labelId, ...(run.tags?.[labelId] ?? [])].join(
              " · "
            )}
          </p>
        )}
        <details>
          <summary>Voting details</summary>
          <p>
            The model counts each active track mapped to this group. It rounds half the number of
            covering windows up. A new turn needs 0.18 seconds of support. Gaps of up to 0.45
            seconds within a group are joined.
          </p>
          {windows.map((w) => (
            <p key={w.id}>
              Window {w.id + 1} ·{" "}
              {w.assignments
                .map(
                  (a) =>
                    (a.slot ? "Slot " + a.slot : "Speech") +
                    " → " +
                    (a.speaker ? "Speaker " + a.speaker : "No label")
                )
                .join(", ") || "No retained tracks"}
            </p>
          ))}
        </details>
      </div>
      {editing !== undefined && (
        <SpeakerEditor id={editing} run={run} edit={edit} close={() => setEditing(undefined)} />
      )}
    </div>
  );
}
