"use client";

import { memo, useMemo, useState, type CSSProperties } from "react";
import {
  ArrowRight,
  AudioLines,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Clock3,
  Crosshair,
  Minus,
  Play,
  Plus,
  Shuffle,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { timestamp } from "@/lib/browser/audio";
import {
  comparisonTrack,
  contextWindow,
  differences,
  type DifferenceFilter,
} from "@/lib/browser/comparisons";
import {
  compareTurns,
  type ErrorCounts,
  type ErrorSpan,
  type SpeakerMatch,
} from "@/lib/browser/score";
import type { Turn } from "@/lib/browser/turns";
import { color, SpeakerMark } from "./speaker-mark";
import "./comparison.css";

type Props = {
  reference: Turn[];
  predicted: Turn[];
  referenceName: string;
  predictionName: string;
  groundTruth: boolean;
  duration: number;
  time: number;
  offset: number;
  seek: (time: number) => void;
  play: (index: number, start?: number, end?: number) => void;
};

type Track = ReturnType<typeof comparisonTrack>;
type Interval = { start: number; end: number };
type Category = keyof ErrorCounts;
const categories: Category[] = ["missed", "falseAlarm", "confused"];
const metrics: DifferenceFilter[] = ["all", ...categories];
const icons = { all: AudioLines, missed: Minus, falseAlarm: Plus, confused: Shuffle };
const errorLabels = {
  all: "Diarization error",
  missed: "Missed speech",
  falseAlarm: "False alarms",
  confused: "Wrong speaker",
};
const runLabels = {
  all: "Disagreement",
  missed: "Only in baseline",
  falseAlarm: "Only in comparison",
  confused: "Different speaker",
};

function clock(seconds: number, digits = 3) {
  const scale = 10 ** digits;
  const units = Math.round(seconds * scale);
  return (
    timestamp(units / scale) + (digits ? "." + String(units % scale).padStart(digits, "0") : "")
  );
}

function lengthLabel(seconds: number) {
  if (!seconds) return "0 s";
  if (seconds < 0.001) return "<1 ms";
  if (seconds < 1) return Math.round(seconds * 1000) + " ms";
  return Number(seconds.toFixed(2)) + " s";
}

function position(time: number, range: Interval) {
  return ((time - range.start) / (range.end - range.start)) * 100 + "%";
}

function place(span: Interval, range: Interval) {
  const start = Math.max(span.start, range.start);
  const end = Math.min(span.end, range.end);
  return {
    left: "min(" + position(start, range) + ", 100% - var(--cmp-min, 2px))",
    width: ((end - start) / (range.end - range.start)) * 100 + "%",
  };
}

function intersects(span: Interval, range: Interval) {
  return span.start < range.end && span.end > range.start;
}

function Speaker({ id, track }: { id: number; track: Track }) {
  return (
    <span className="cmp-speaker">
      <SpeakerMark id={track.ids.get(id) ?? 0} size={14} />S{id}
    </span>
  );
}

const SpeakerPairs = memo(function SpeakerPairs({
  mapping,
  first,
  second,
  baseline,
  other,
  groundTruth,
}: {
  mapping: SpeakerMatch[];
  first: Track;
  second: Track;
  baseline: string;
  other: string;
  groundTruth: boolean;
}) {
  const matched = new Set(mapping.map((pair) => pair.reference));
  const paired = new Set(mapping.map((pair) => pair.predicted));
  const hasExtra = paired.size < second.ids.size;
  return (
    <details className="cmp-pairs">
      <summary>
        <span>How speakers align</span>
        <ArrowRight size={15} />
        <span>
          {mapping.length} matched {mapping.length === 1 ? "pair" : "pairs"}
        </span>
        <ChevronDown size={16} />
      </summary>
      <div>
        <p>
          Each row keeps its original speaker numbers. Colors link the one-to-one speaker pairs that
          share the most speech time in total.{" "}
          {hasExtra && "Gray stripes mark unpaired voices in the second row."}
        </p>
        <div className="cmp-table">
          <table>
            <thead>
              <tr>
                <th>{baseline}</th>
                <th>{other}</th>
                <th>Shared speech</th>
              </tr>
            </thead>
            <tbody>
              {mapping.map((pair) => (
                <tr key={pair.reference}>
                  <td>
                    <Speaker id={pair.reference} track={first} />
                  </td>
                  <td>
                    <Speaker id={pair.predicted} track={second} />
                  </td>
                  <td>{lengthLabel(pair.seconds)}</td>
                </tr>
              ))}
              {Array.from(first.ids.keys())
                .filter((id) => !matched.has(id))
                .map((id) => (
                  <tr key={"r" + id}>
                    <td>
                      <Speaker id={id} track={first} />
                    </td>
                    <td>Unpaired</td>
                    <td>0 s</td>
                  </tr>
                ))}
              {Array.from(second.ids.keys())
                .filter((id) => !paired.has(id))
                .map((id) => (
                  <tr key={"p" + id}>
                    <td>Unpaired</td>
                    <td>
                      <Speaker id={id} track={second} />
                    </td>
                    <td>0 s</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <p>
          Each active speaker counts separately, so two voices together for one second contribute
          two speaker-seconds. Every boundary counts, even a few milliseconds.{" "}
          {groundTruth ? "Diarization error rate (DER)" : "Disagreement"} divides the three totals
          above by all {baseline.toLowerCase()} speaker-seconds. Extra speech can take the rate
          above 100%. {!groundTruth && "Swapping the baseline can change the percentage."}
        </p>
      </div>
    </details>
  );
});

const Bands = memo(function Bands({ track, range }: { track: Track; range: Interval }) {
  return (
    <>
      {track.bars.map((bar, index) => {
        if (!intersects(bar, range)) return null;
        const voice = track.ids.get(bar.speaker);
        return (
          <span
            className="cmp-bar"
            key={index}
            data-unmatched={!voice || undefined}
            aria-hidden="true"
            style={{
              ...place(bar, range),
              top: bar.lane * 32 + 3,
              backgroundColor: voice ? color(voice) : undefined,
            }}
          >
            <b>
              {!!voice && <SpeakerMark id={voice} size={11} />}S{bar.speaker}
            </b>
          </span>
        );
      })}
      {!track.bars.length && <span className="cmp-empty">No speech</span>}
    </>
  );
});

function Timeline({
  track,
  range,
  role,
  name,
  time,
  offset,
  seek,
  active,
}: { track: Track; range: Interval; role: string; name: string; active?: ErrorSpan } & Pick<
  Props,
  "time" | "offset" | "seek"
>) {
  const cursor = Math.max(range.start, Math.min(time, range.end));
  const voices = track.bars
    .filter((bar) => cursor >= bar.start && cursor < bar.end)
    .map((bar) => "Speaker " + bar.speaker);
  return (
    <div className="cmp-track">
      <div className="cmp-caption">
        <span>{role}</span>
        <strong title={name}>{name}</strong>
        <small>
          {track.ids.size} {track.ids.size === 1 ? "speaker" : "speakers"}
        </small>
      </div>
      <div className="cmp-rail" style={{ height: track.lanes * 32 }}>
        <Bands track={track} range={range} />
        {active && <span className="cmp-highlight" style={place(active, range)} />}
        <span className="cmp-cursor" />
        <input
          type="range"
          min={range.start}
          max={range.end}
          step={Math.min(0.01, (range.end - range.start) / 1000)}
          value={cursor}
          onChange={(e) => seek(e.currentTarget.valueAsNumber)}
          aria-label={"Scrub " + role.toLowerCase() + " timeline, " + name}
          aria-valuetext={clock(cursor + offset) + ", " + (voices.join(", ") || "silence")}
        />
      </div>
    </div>
  );
}

const Options = memo(function Options({ items, offset }: { items: ErrorSpan[]; offset: number }) {
  return (
    <>
      {items.map((item, i) => (
        <option key={i} value={i}>
          #{i + 1} · {clock(item.start + offset)} · {lengthLabel(item.end - item.start)}
        </option>
      ))}
    </>
  );
});

function Voices({ name, track, ids }: { name: string; track: Track; ids: number[] }) {
  return (
    <div className="cmp-voices">
      <span>{name}</span>
      <div>
        {ids.length ? ids.map((id) => <Speaker key={id} id={id} track={track} />) : "Silence"}
      </div>
    </div>
  );
}

export function Comparison({
  reference,
  predicted,
  referenceName,
  predictionName,
  groundTruth,
  duration,
  time,
  offset,
  seek,
  play,
}: Props) {
  const data = useMemo(() => {
    if (!reference.length) return null;
    const result = compareTurns(reference, predicted);
    return {
      ...result,
      first: comparisonTrack(reference),
      second: comparisonTrack(predicted, result.mapping),
    };
  }, [reference, predicted]);
  const [choice, setChoice] = useState<{
    data: typeof data;
    filter: DifferenceFilter;
    index: number;
    zoom: boolean;
  }>();
  const selection = choice?.data === data ? choice : undefined;
  const zoom = selection?.zoom ?? false;
  const filter = selection?.filter ?? "all";
  const { items, biggest } = useMemo(() => differences(data?.spans ?? [], filter), [data, filter]);
  const index = selection?.index ?? biggest;
  const active = items[index];
  const range = useMemo(
    () => (zoom && active ? contextWindow(active, duration) : { start: 0, end: duration }),
    [active, duration, zoom]
  );
  const labels = groundTruth ? errorLabels : runLabels;
  const baseline = groundTruth ? "Reference" : "Baseline";
  const other = groundTruth ? "Prediction" : "Comparison";
  const markers = useMemo(
    () =>
      items.map((item, i) => {
        if (!intersects(item, range)) return null;
        const parts = categories.filter((kind) => item[kind]);
        const label =
          parts.map((kind) => labels[kind]).join(" + ") + " at " + clock(item.start + offset);
        return (
          <button
            type="button"
            className="cmp-marker"
            key={i}
            data-index={i}
            tabIndex={i === index ? 0 : -1}
            title={label}
            aria-label={"Inspect " + label}
            aria-pressed={i === index}
            style={place(item, range)}
          >
            {parts.map((kind) => (
              <span key={kind} data-kind={kind} />
            ))}
          </button>
        );
      }),
    [items, index, labels, range, offset]
  );

  if (!data || duration <= 0)
    return (
      <p className="cmp-empty">
        Choose a {baseline.toLowerCase()} with speech to compare speakers.
      </p>
    );
  const { score, first, second, mapping, spans } = data;
  const total = score.missed + score.falseAlarm + score.confused;
  const main = categories.reduce((a, b) => (score[a] >= score[b] ? a : b));
  const cause = groundTruth
    ? { missed: "missed speech", falseAlarm: "false alarms", confused: "speaker mix-ups" }
    : {
        missed: "speech only in the baseline",
        falseAlarm: "speech only in the comparison",
        confused: "different speaker labels",
      };
  const rate = score.der > 0 && score.der < 0.1 ? "<0.1%" : score.der.toFixed(1) + "%";
  function show(i: number) {
    setChoice({ data, filter, index: i, zoom });
    seek(items[i].start);
  }
  function choose(kind: DifferenceFilter) {
    const next = differences(spans, kind);
    setChoice({ data, filter: kind, index: next.biggest, zoom });
    if (next.items.length) seek(next.items[next.biggest].start);
  }
  function listen() {
    const preview = contextWindow(active, duration);
    play(-1, preview.start, preview.end);
  }

  const zoomed = range.start > 0 || range.end < duration;
  const axisPrecision = range.end - range.start < 8 ? 2 : range.end - range.start < 90 ? 1 : 0;
  const simultaneous = active && active.missed + active.falseAlarm + active.confused;
  const timeline = { range, time, offset, seek, active };
  return (
    <section
      className="cmp"
      aria-label={groundTruth ? "Diarization error analysis" : "Run disagreement analysis"}
    >
      <div className="cmp-metrics" role="group" aria-label="Filter differences">
        {metrics.map((kind) => {
          const Icon = icons[kind];
          const isTotal = kind === "all";
          return (
            <button
              type="button"
              key={kind}
              data-kind={kind}
              aria-pressed={filter === kind}
              title={isTotal ? "Show all differences" : "Filter by " + labels[kind].toLowerCase()}
              disabled={!isTotal && !score[kind]}
              onClick={() => choose(kind)}
            >
              <span className="cmp-icon">
                <Icon size={19} />
              </span>
              <span>{labels[kind]}</span>
              <strong>{isTotal ? rate : lengthLabel(score[kind])}</strong>
            </button>
          );
        })}
      </div>
      <div className="cmp-summary">
        {total > 0 ? (
          <p>
            <strong>{Math.round((100 * score[main]) / total)}%</strong> of the{" "}
            {groundTruth ? "error" : "disagreement"} comes from <strong>{cause[main]}</strong>.
          </p>
        ) : (
          <p>
            <strong>All speech aligns</strong> after matching speaker labels.
          </p>
        )}
        <span>
          {lengthLabel(total)} across {lengthLabel(score.referenceSeconds)} of{" "}
          {baseline.toLowerCase()} speech
        </span>
      </div>
      <div className="cmp-panels">
        <div
          className="cmp-plot"
          style={
            {
              "--cmp-cursor":
                time >= range.start && time <= range.end ? position(time, range) : "-10px",
            } as CSSProperties
          }
        >
          <div className="cmp-header">
            <strong>Aligned timelines</strong>
            {active && (
              <button
                type="button"
                className="cmp-zoom"
                aria-label={zoomed ? "Full clip" : "Zoom in on selected difference"}
                aria-pressed={zoomed}
                onClick={() => setChoice({ data, filter, index, zoom: !zoomed })}
                disabled={!zoomed && active.start <= 1.5 && active.end + 1.5 >= duration}
              >
                {zoomed ? <ZoomOut size={16} /> : <ZoomIn size={16} />}
                {zoomed ? "Full clip" : "Zoom in"}
              </button>
            )}
          </div>
          <Timeline {...timeline} role={baseline} name={referenceName} track={first} />
          <Timeline {...timeline} role={other} name={predictionName} track={second} />
          <div>
            <div className="cmp-caption">
              <strong>{filter === "all" ? "All differences" : labels[filter]}</strong>
              <small>
                {items.length} {items.length === 1 ? "interval" : "intervals"}
              </small>
            </div>
            <div
              className="cmp-rail cmp-markers"
              role="group"
              aria-label="Differences, use the left and right arrows to move between them"
              onKeyDown={(event) => {
                const i =
                  event.key === "ArrowLeft"
                    ? index - 1
                    : event.key === "ArrowRight"
                      ? index + 1
                      : index;
                if (i === index || !items[i]) return;
                event.preventDefault();
                const rail = event.currentTarget;
                show(i);
                requestAnimationFrame(() =>
                  rail
                    .querySelector<HTMLButtonElement>("button[aria-pressed=true]")
                    ?.focus({ preventScroll: true })
                );
              }}
              onClick={(event) => {
                const target = (event.target as Element).closest<HTMLButtonElement>(
                  "button[data-index]"
                );
                if (target) show(Number(target.dataset.index));
              }}
            >
              {markers}
              <span className="cmp-cursor" />
            </div>
            <div className="cmp-axis" aria-hidden="true">
              {[0, 0.25, 0.5, 0.75, 1].map((f) => {
                const t = offset + range.start + f * (range.end - range.start);
                return <span key={f}>{clock(t, axisPrecision)}</span>;
              })}
            </div>
          </div>
          <p>
            {active && "Use the totals to filter. "}Scrub either row
            {active ? " or select a difference" : ""}. Colors link paired voices.
          </p>
        </div>
        {active ? (
          <aside className="cmp-inspector" aria-label="Selected difference">
            <div className="cmp-header">
              <label className="cmp-select">
                Difference {index + 1} of {items.length}
                <ChevronDown size={15} />
                <select
                  aria-label="Choose difference"
                  value={index}
                  onChange={(e) => show(Number(e.currentTarget.value))}
                >
                  <Options items={items} offset={offset} />
                </select>
              </label>
              <div className="cmp-nav">
                <button
                  type="button"
                  aria-label="Previous difference"
                  disabled={!index}
                  onClick={() => show(index - 1)}
                >
                  <ChevronLeft size={18} />
                </button>
                <button
                  type="button"
                  aria-label="Next difference"
                  disabled={index === items.length - 1}
                  onClick={() => show(index + 1)}
                >
                  <ChevronRight size={18} />
                </button>
              </div>
            </div>
            <div className="cmp-reading" aria-live="polite" aria-atomic="true">
              <div className="cmp-types">
                {categories
                  .filter((kind) => active[kind])
                  .map((kind) => {
                    const Icon = icons[kind];
                    return (
                      <span data-kind={kind} key={kind}>
                        <Icon size={16} />
                        {labels[kind]}
                        {active[kind] > 1 ? " ×" + active[kind] : ""}
                      </span>
                    );
                  })}
              </div>
              <strong>{lengthLabel(active.end - active.start)}</strong>
              <p>
                <Clock3 size={14} />
                {clock(active.start + offset)} – {clock(active.end + offset)}
              </p>
              <Voices name={baseline} track={first} ids={active.reference} />
              <Voices name={other} track={second} ids={active.predicted} />
              {simultaneous > 1 && (
                <p className="cmp-multiple">
                  {simultaneous} simultaneous differences add{" "}
                  {lengthLabel((active.end - active.start) * simultaneous)} to the total.
                </p>
              )}
            </div>
            <div className="cmp-actions">
              <button
                type="button"
                onClick={listen}
                title="Listen with up to 1.5 seconds on either side"
              >
                <Play size={16} fill="currentColor" />
                Play with context
              </button>
              <button
                type="button"
                onClick={() => seek(active.start)}
                aria-label="Jump to difference start"
                title="Jump to difference start"
              >
                <Crosshair size={18} />
              </button>
            </div>
          </aside>
        ) : (
          <aside className="cmp-inspector cmp-agree">
            <CircleCheck size={28} />
            <strong>No differences</strong>
            <p>Both timelines agree on who speaks when, including overlaps.</p>
          </aside>
        )}
      </div>
      <SpeakerPairs {...{ mapping, first, second, baseline, other, groundTruth }} />
    </section>
  );
}
