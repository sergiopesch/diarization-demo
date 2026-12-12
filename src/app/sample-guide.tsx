import { Play, Sparkles } from "lucide-react";
import type { Example, Run } from "@/lib/browser/demo";
import type { Turn } from "@/lib/browser/turns";

import { color, SpeakerMark } from "./speaker-mark";

type Props = {
  sample: Example;
  run: Run;
  time: number;
  seek: (time: number) => void;
  play: (index: number, start?: number, end?: number) => void;
  start: () => void;
};

function openingMatch(turns: Turn[], line: Turn) {
  const lengths = turns.map((t) =>
    Math.max(0, Math.min(t.end, line.end) - Math.max(t.start, line.start))
  );
  const best = Math.max(...lengths);
  return best > 0 ? lengths.indexOf(best) : -1;
}

function MoonGuide({ sample, run, play, start }: Props) {
  const parts = [sample.turns[0], sample.turns[5]];
  const [first, later] = parts.map((t) => openingMatch(run.original, t));
  const summary =
    first < 0 || later < 0
      ? "The model missed at least one of the two lines."
      : run.evidence?.speakers === 1
        ? "One speaker was requested, so there was no voice comparison."
        : run.original[first].speaker === run.original[later].speaker
          ? "Both lines received the same group label."
          : "The model gave these lines different labels.";
  return (
    <div className="guide moon">
      <div>
        <h4>
          <Sparkles size={17} />
          Moon café · Returning voice
        </h4>
        <p>{summary} Compare the reference lines with the prediction.</p>
        <button className="guide-shortcut" onClick={start}>
          Inspect the decision at 17.3 s
        </button>
      </div>
      {parts.map((line, i) => {
        const index = i === 0 ? first : later;
        const predicted = run.original[index];
        return (
          <button key={i} className="guide-line" onClick={() => play(index, line.start, line.end)}>
            <b>
              <Play size={14} fill="currentColor" />
              {i ? "Question" : "Opening"} · {line.start.toFixed(2)} s
            </b>
            <span>“{line.text}”</span>
            <span>
              Prediction{" "}
              {predicted ? (
                <>
                  <SpeakerMark id={predicted.speaker} /> Speaker {predicted.speaker}
                </>
              ) : (
                "· No turn"
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

const activeCount = (turns: Turn[], time: number) =>
  new Set(turns.filter((t) => t.start <= time && time < t.end).map((t) => t.speaker)).size;

// Measure just the part of the annotated interruption that was also
// labeled as overlap, even if a run splits the reply into multiple turns.
function missedOverlap(turns: Turn[]) {
  const times = [
    6.6,
    ...turns
      .flatMap((t) => [t.start, t.end])
      .filter((t) => t > 6.6 && t < 7)
      .sort((a, b) => a - b),
    7,
  ];
  let missed = 0;
  for (let i = 1; i < times.length; i++) {
    if (activeCount(turns, (times[i - 1] + times[i]) / 2) < 2) missed += times[i] - times[i - 1];
  }
  return Math.round(1000 * missed);
}

const left = 6.25,
  right = 7.35;
function OverlapGuide({ sample, run, time, seek, start, play }: Props) {
  const missed = missedOverlap(run.original);
  const position = (s: number) => ((s - left) / (right - left)) * 100 + "%";
  const summary =
    missed === 0
      ? "The prediction covers the entire 6.60–7.00 s interruption."
      : `The prediction misses ${missed} ms of overlap here. ` +
        (run.evidence?.speakers === 1
          ? "Choosing one speaker combines both voices."
          : "Compare detection and votes. A short interruption can lack a second slot, enough votes or a separate group.");
  const inside = time >= left && time <= right;
  return (
    <div className="guide interruption">
      <div>
        <h4>
          <Sparkles size={17} />
          Wrong address · Interruption
        </h4>
        <p>{summary}</p>
        <div className="guide-controls">
          <button className="guide-shortcut" onClick={start}>
            Inspect 6.8 s
          </button>
          <button className="guide-shortcut" onClick={() => play(-1, left, right)}>
            <Play size={13} fill="currentColor" />
            Hear both
          </button>
        </div>
      </div>
      <div>
        <div className="overlap-plot">
          {[sample.turns, run.original].map((turns, row) => (
            <div className="overlap-row" key={row}>
              <span>
                {row ? "Prediction" : "Reference"}
                {inside && " · " + activeCount(turns, time)}
              </span>
              <div>
                {turns
                  .filter((t) => t.end > left && t.start < right)
                  .map((t, i) => (
                    <span
                      key={i}
                      style={{
                        left: position(Math.max(t.start, left)),
                        width:
                          ((Math.min(t.end, right) - Math.max(t.start, left)) / (right - left)) *
                            100 +
                          "%",
                        top: i * 13,
                        background: color(t.speaker),
                      }}
                    >
                      S{t.speaker}
                    </span>
                  ))}
              </div>
            </div>
          ))}
          <div className="overlap-seek">
            <div
              className="overlap-strip"
              aria-hidden
              style={{ left: position(6.6), right: "calc(100% - " + position(7) + ")" }}
            />
            {inside && <div className="scan-cursor" aria-hidden style={{ left: position(time) }} />}
            <input
              aria-label="Scrub interruption"
              type="range"
              min={left}
              max={right}
              step="0.01"
              value={inside ? time : 6.8}
              aria-valuetext={(inside ? time : 6.8).toFixed(2) + " seconds"}
              onChange={(e) => seek(+e.target.value)}
            />
          </div>
        </div>
        <div className="overlap-axis">
          <span>6.25 s</span>
          <b>{inside ? time.toFixed(2) + " s" : "Scrub here"}</b>
          <span>7.35 s</span>
        </div>
      </div>
    </div>
  );
}

export function SampleGuide(props: Props) {
  return props.sample.id === "roundtable" ? <MoonGuide {...props} /> : <OverlapGuide {...props} />;
}
