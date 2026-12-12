"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, GitFork, GitMerge, Play } from "lucide-react";
import { wavePeaks } from "@/lib/browser/audio";
import { evidenceAt, type Decision, type Evidence, type VoicePoint } from "@/lib/browser/evidence";
import { RATE, STRIDE, type Turn } from "@/lib/browser/turns";
import { color, SpeakerMark } from "./speaker-mark";
import "./voice-steps.css";

type Props = {
  evidence: Evidence;
  turns: Turn[];
  index: number;
  time: number;
  samples: Float32Array;
  play: (index: number, start?: number, end?: number) => void;
  offset: number;
};

type Choice = { run: Evidence; index: number; id: number };

function clock(seconds: number) {
  const ticks = Math.round(seconds * 100);
  const two = (n: number) => String(n).padStart(2, "0");
  return (
    [two(Math.floor(ticks / 6000)), two(Math.floor(ticks / 100) % 60)].join(":") +
    "." +
    two(ticks % 100)
  );
}

const label = (id: number) => (id ? "Speaker " + id : "Unassigned");

function Mark({ id }: { id: number }) {
  return id ? <SpeakerMark id={id} size={14} /> : <span className="vx-none" aria-hidden />;
}

function usePassage({ evidence, turns, index }: Props) {
  return useMemo(() => {
    const turn = turns[index];
    return evidenceAt(evidence, turns, index, turn ? (turn.start + turn.end) / 2 : 0);
  }, [evidence, turns, index]);
}

function Skipped({ single }: { single: boolean }) {
  return (
    <div className="vx-skip">
      <h4>{single ? "One speaker selected" : "No voice comparison for this passage"}</h4>
      <p>
        {single
          ? "This run detected speech and gave all of it one label. It skipped voice embeddings and grouping. Run again with automatic detection to compare voices."
          : "No voice sample was linked to this passage in the run. Try a longer passage to explore the voice map."}
      </p>
    </div>
  );
}

// Use the actual PCM intervals. A single embedding may stitch together several
// disjoint spans from a window, e.g. to avoid concurrent speakers.
function HighlightedWave({
  samples,
  point,
  time,
  start,
  end,
}: Pick<Props, "samples" | "time"> & {
  point: Pick<VoicePoint, "spans" | "speaker">;
  start: number;
  end: number;
}) {
  const length = end - start;
  const waveform = useMemo(() => {
    const clip = samples.subarray(Math.round(start * RATE), Math.round(end * RATE));
    const bars = wavePeaks(clip, 110);
    return (
      <svg aria-hidden viewBox="0 0 440 108" preserveAspectRatio="none">
        {point.spans.map((span, i) => (
          <rect
            key={i}
            fill="currentColor"
            fillOpacity=".17"
            x={((span.start - start) / length) * 440}
            y={0}
            width={((span.end - span.start) / length) * 440}
            height={108}
          />
        ))}
        {bars.map((level, i) => {
          const t = start + ((i + 0.5) * length) / bars.length;
          const used = point.spans.some((s) => s.start <= t && t < s.end);
          const h = Math.max(4, level);
          return (
            <rect
              key={i}
              x={4 * i + 0.5}
              y={(108 - h) / 2}
              width={3}
              height={h}
              rx={1.5}
              fill={used ? "currentColor" : "#bdc1d3"}
            />
          );
        })}
      </svg>
    );
  }, [point, samples, start, end, length]);
  return (
    <span className="vx-wave" style={{ color: point.speaker ? color(point.speaker) : "#69718a" }}>
      {waveform}
      {time >= start && time < end && <i style={{ left: ((time - start) / length) * 100 + "%" }} />}
    </span>
  );
}

function StepButtons({
  noun,
  position,
  options,
  change,
}: {
  noun: string;
  position: number;
  options: string[];
  change: (position: number) => void;
}) {
  const items = useMemo(
    () =>
      options.map((text, i) => (
        <option key={i} value={i}>
          {i + 1} · {text}
        </option>
      )),
    [options]
  );
  return (
    <div className="vx-nav">
      <button
        aria-label={"Previous " + noun}
        disabled={position === 0}
        onClick={() => change(position - 1)}
      >
        <ChevronLeft size={17} />
      </button>
      <label>
        {position + 1} / {options.length} <ChevronDown size={14} />
        <select
          aria-label={"Choose " + noun}
          value={position}
          onChange={(e) => change(Number(e.target.value))}
        >
          {items}
        </select>
      </label>
      <button
        aria-label={"Next " + noun}
        disabled={position === options.length - 1}
        onClick={() => change(position + 1)}
      >
        <ChevronRight size={17} />
      </button>
    </div>
  );
}

function VoiceMap({
  points,
  point,
  offset,
  select,
}: {
  points: VoicePoint[];
  point: VoicePoint;
  offset: number;
  select: (p: VoicePoint) => void;
}) {
  const ids = useMemo(
    () => Array.from(new Set(points.map((p) => p.speaker))).sort((a, b) => a - b),
    [points]
  );
  const buttons = useMemo(
    () =>
      points.map((p) => {
        const selected = p.id === point.id;
        const title = label(p.speaker) + " · " + clock(p.start + offset) + " · Point " + (p.id + 1);
        return (
          <button
            key={p.id}
            aria-label={
              "Play voice point " +
              (p.id + 1) +
              ", " +
              label(p.speaker) +
              " at " +
              clock(p.start + offset)
            }
            aria-pressed={selected}
            title={title}
            tabIndex={selected ? 0 : -1}
            data-id={p.id}
            style={{ left: p.x * 100 + "%", top: (1 - p.y) * 100 + "%" }}
          >
            <Mark id={p.speaker} />
          </button>
        );
      }),
    [points, offset, point.id]
  );

  return (
    <div className="vx-map">
      <div
        className="vx-plane"
        role="group"
        aria-label="Voice map. Use arrow keys to move between points, then Enter to play."
        onClick={(event) => {
          const target = (event.target as Element).closest("button");
          if (target) select(points[Number(target.dataset.id)]);
        }}
        onKeyDown={(event) => {
          const keys = ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown", "Home", "End"];
          if (!keys.includes(event.key)) return;
          event.preventDefault();
          const buttons = event.currentTarget.querySelectorAll("button");
          const i = Array.prototype.indexOf.call(buttons, event.target);
          const step = keys.indexOf(event.key) < 2 ? -1 : 1;
          const next =
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? buttons.length - 1
                : (i + step + buttons.length) % buttons.length;
          buttons[next]?.focus();
        }}
      >
        {buttons}
      </div>
      <div className="vx-key">
        {ids.map((id) => (
          <span key={id}>
            <Mark id={id} />
            {label(id)}
          </span>
        ))}
      </div>
    </div>
  );
}

export function CompareVoices(props: Props) {
  const { evidence, index, play, time, samples, offset } = props;
  const passage = usePassage(props);
  const [choice, setChoice] = useState<Choice>();
  const clicked = choice?.run === evidence ? evidence.points[choice.id] : undefined;
  const current =
    clicked &&
    (clicked.turn === index || (clicked.turn < 0 && time >= clicked.start && time < clicked.end))
      ? clicked
      : undefined;
  const options = useMemo(
    () => evidence.points.map((p) => label(p.speaker) + " · " + clock(p.start + offset)),
    [evidence, offset]
  );
  const point = current ?? passage.points.find((p) => p.turn === index) ?? passage.points[0];
  if (!point || evidence.speakers === 1) return <Skipped single={evidence.speakers === 1} />;
  const window = evidence.windows[point.window];
  const duration = point.spans.reduce((sum, span) => sum + span.end - span.start, 0);
  function select(p: VoicePoint) {
    setChoice({ run: evidence, index: p.turn, id: p.id });
    play(p.turn, p.start, p.end);
  }
  return (
    <div className="vx-step">
      <div className="vx-card">
        <div className="vx-head">
          <h4>Voice map</h4>
          <span>
            {evidence.points.length} {evidence.points.length === 1 ? "embedding" : "embeddings"}
          </span>
        </div>
        <div className="vx-map-row">
          <VoiceMap points={evidence.points} point={point} offset={offset} select={select} />
          <div className="vx-source">
            <div className="vx-head">
              <strong>Voice point</strong>
              <StepButtons
                noun="voice point"
                position={point.id}
                options={options}
                change={(i) => select(evidence.points[i])}
              />
            </div>
            <div className="vx-label">
              <Mark id={point.speaker} />
              {label(point.speaker)}
              <span>{clock(point.start + offset)}</span>
            </div>
            <HighlightedWave
              samples={samples}
              point={point}
              time={time}
              start={window.start}
              end={window.end}
            />
            <div className="vx-ticks">
              <span>{clock(window.start + offset)}</span>
              <span>{clock(window.end + offset)}</span>
            </div>
            <p>
              The model used {duration.toFixed(2)} s of highlighted audio
              {point.spans.length > 1 ? " across " + point.spans.length + " intervals" : ""}.
            </p>
            {point.turn < 0 && <p>This point has no matching passage in the final prediction.</p>}
            <button className="vx-listen" onClick={() => select(point)}>
              <Play size={14} fill="currentColor" />
              Play excerpt
            </button>
          </div>
        </div>
      </div>
      <div className="vx-explain">
        <h4>What does a point mean?</h4>
        <p>
          Each point represents one voice embedding, a list of 256 numbers that describes how a
          voice sounds. Several windows can cover the same passage.
        </p>
        <p>
          Select a point to hear it. Use the numbered list when points overlap. Nearby points often
          sound similar, but this flat map only approximates distances.
        </p>
        <details>
          <summary>How the map is drawn</summary>
          <p>
            WeSpeaker uses the highlighted audio. Playback includes any gaps between those pieces.
            Principal component analysis projects the 256 numbers onto two axes. Grouping uses all
            256.
          </p>
          <dl>
            <dt>Source window</dt>
            <dd>{point.window + 1}</dd>
            <dt>Uses of this embedding</dt>
            <dd>{point.regions.length}</dd>
            <dt>Map coordinates</dt>
            <dd>
              {point.x.toFixed(3)}, {point.y.toFixed(3)}
            </dd>
          </dl>
          <div className="vx-spans">
            {point.spans.map(({ start, end }, i) => (
              <button
                key={i}
                onClick={() => play(point.turn, start, end)}
                aria-label={"Play used interval " + (i + 1)}
              >
                <Play size={13} fill="currentColor" />
                {clock(start + offset)} – {clock(end + offset)}
              </button>
            ))}
          </div>
        </details>
      </div>
    </div>
  );
}

function explain(decision: Decision, count: number) {
  const { reason, threshold, support, joined, shared } = decision;
  const length = support?.toFixed(2) + " s";
  const overlap = (((shared ?? 0) * STRIDE) / RATE).toFixed(2) + " s";
  switch (reason) {
    case "continuity":
      return (
        "The incoming window repeated " +
        overlap +
        " of speech already in the group. Timing linked these observations before the model compared voices."
      );
    case "overlap":
      return (
        "Both groups contained voices active together for " +
        overlap +
        " in one window. That overlap blocked a match, even if they sounded similar."
      );
    case "count":
      return joined
        ? "The run requested " +
            count +
            " speakers. The closest remaining groups joined to move toward that target."
        : "The model stopped at " +
            decision.groups +
            " groups. You requested " +
            count +
            " speakers, so it made no further matches.";
    case "short":
      if (threshold === null)
        return (
          "This group had just " +
          length +
          " of speech. The model attached it to the most similar compatible longer voice because it was under one second."
        );
      return (
        "This brief group had " +
        length +
        " of speech. Its closest eligible longer voice " +
        (joined ? "cleared" : "didn’t clear") +
        " the 0.40 cutoff used for short replies."
      );
    case "distinct":
      return (
        "Several windows detected this " +
        length +
        " reply. Its low similarity to the only sustained voice kept the reply separate."
      );
    case "similarity":
      return joined
        ? "These were the most similar eligible groups. Their score exceeded the automatic cutoff, so the model joined them."
        : "The closest eligible alternative scored at or below the automatic cutoff. Short replies may get another check later.";
  }
}

function Similarity({ decision }: { decision: Decision }) {
  const { score, threshold, shared } = decision;
  if (score === null)
    return (
      <div className="vx-rule">
        <strong>
          {shared} {decision.reason === "continuity" ? "shared" : "simultaneous"} frames
        </strong>
        <span>Timing rule</span>
      </div>
    );
  const at = (value: number) => Math.min(100, Math.max(0, (value + 1) * 50)) + "%";
  const precision = threshold !== null && Math.abs(score - threshold) < 0.001 ? 6 : 3;
  return (
    <div className="vx-meter">
      <div className="vx-head">
        <span>
          Similarity <strong>{score.toFixed(precision)}</strong>
        </span>
        {threshold !== null && (
          <span>
            {decision.reason === "distinct" ? "Below " : "Cutoff "}
            <strong>{threshold.toFixed(2)}</strong>
          </span>
        )}
      </div>
      <div className="vx-scale" aria-hidden>
        {threshold !== null && <i style={{ left: at(threshold) }} />}
        <b style={{ left: at(score) }} />
      </div>
      <div className="vx-ticks" aria-hidden>
        <span>−1</span>
        <span>0</span>
        <span>+1</span>
      </div>
    </div>
  );
}

export function GroupPassages(props: Props) {
  const { evidence, index, play, time, samples, offset } = props;
  const { decisions, first } = usePassage(props);
  const options = useMemo(
    () =>
      decisions.map(
        (d) =>
          (d.joined ? "Joined" : "Separate") +
          " · " +
          d.nodes.map((id) => clock(evidence.regions[id].start + offset)).join(" & ")
      ),
    [decisions, evidence, offset]
  );
  const [choice, setChoice] = useState<Choice>();
  const d = useMemo(() => {
    if (choice?.run === evidence && choice.index === index) {
      const clicked = decisions.find((d) => d.id === choice.id);
      if (clicked) return clicked;
    }
    // Prefer a comparison to the first occurrence of a returning voice.
    const match =
      first !== index &&
      decisions.find((d) => {
        const labels = d.nodes.map((node) => evidence.regions[node].turn);
        return labels.includes(index) && labels.includes(first);
      });
    return (
      match ||
      decisions.find((d) => d.joined && d.reason !== "continuity") ||
      decisions.find((d) => d.reason !== "continuity") ||
      decisions[0]
    );
  }, [choice, decisions, evidence, first, index]);

  if (evidence.speakers === 1) return <Skipped single />;
  if (!d)
    return (
      <div className="vx-skip">
        <h4>No comparison recorded</h4>
        <p>
          This passage had no recorded grouping decisions. Try another passage or a clip with more
          speakers.
        </p>
      </div>
    );
  function side(slot: 0 | 1) {
    const region = evidence.regions[d.nodes[slot]];
    const { start, end, turn, speaker } = region;
    return (
      <button
        className="vx-fragment"
        aria-label={
          "Play comparison " +
          (slot === 0 ? "A" : "B") +
          ", " +
          label(speaker) +
          " at " +
          clock(start + offset)
        }
        onClick={() => {
          setChoice({ run: evidence, index: turn < 0 ? index : turn, id: d.id });
          play(turn, start, end);
        }}
      >
        <span className="vx-label">
          <Mark id={speaker} />
          {label(speaker)}
          <Play size={15} fill="currentColor" />
        </span>
        <HighlightedWave samples={samples} point={region} time={time} start={start} end={end} />
        <span className="vx-ticks">
          <span>{clock(start + offset)}</span>
          <span>{clock(end + offset)}</span>
        </span>
      </button>
    );
  }
  return (
    <div className="vx-step">
      <div className="vx-card">
        <div className="vx-head">
          <h4>Comparisons</h4>
          <StepButtons
            noun="comparison"
            position={decisions.indexOf(d)}
            options={options}
            change={(i) => setChoice({ run: evidence, index, id: decisions[i].id })}
          />
        </div>
        <div className="vx-pair">
          {side(0)}
          <div className="vx-verdict" data-joined={d.joined}>
            <span>{d.joined ? <GitMerge size={20} /> : <GitFork size={20} />}</span>
            <strong>{d.joined ? "Joined" : "Separate"}</strong>
          </div>
          {side(1)}
        </div>
        <Similarity decision={d} />
      </div>
      <div className="vx-explain">
        <div aria-live="polite">
          <h4>{d.joined ? "Why they joined" : "Why they stayed apart at this step"}</h4>
          <p>{explain(d, evidence.speakers)}</p>
          {d.score !== null && d.score < 0 && (
            <p>A negative score means these voice patterns have little in common.</p>
          )}
        </div>
        <p>Play an excerpt from each group. The shapes and colors show the final speaker labels.</p>
        <details>
          <summary>Decision details</summary>
          {d.score !== null && (
            <p>
              Cosine similarity compares the groups’ weighted average embeddings. Higher means more
              alike. The score is not a probability.
            </p>
          )}
          <p>
            Choosing a speaker count makes the model merge the closest groups until it reaches that
            number, bypassing the automatic cutoff and overlap rule.
          </p>
          <dl>
            <dt>Grouping</dt>
            <dd>{evidence.speakers ? evidence.speakers + " speakers" : "Automatic"}</dd>
            <dt>Decision in run</dt>
            <dd>{d.id + 1}</dd>
            <dt>Groups at this step</dt>
            <dd>{d.groups}</dd>
            <dt>Source windows</dt>
            <dd>{d.nodes.map((id) => evidence.regions[id].window + 1).join(" & ")}</dd>
            {d.shared !== undefined && (
              <>
                <dt>Shared frames</dt>
                <dd>{d.shared}</dd>
              </>
            )}
            {d.support !== undefined && (
              <>
                <dt>Short group</dt>
                <dd>{d.support.toFixed(3)} s</dd>
              </>
            )}
            {d.score !== null && (
              <>
                <dt>Cosine similarity</dt>
                <dd>{d.score.toFixed(6)}</dd>
              </>
            )}
          </dl>
        </details>
      </div>
    </div>
  );
}
