import { memo, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Layers3,
  ListMusic,
  Play,
  Rewind,
  ScanLine,
  ScatterChart,
  GitMerge,
  Sparkles,
} from "lucide-react";
import { runName, type Run } from "@/lib/browser/demo";
import { edited } from "@/lib/browser/passages";
import { SpeakerMark } from "./speaker-mark";
import { lazyTool } from "./lazy-tool";
import { clock } from "./passage-clock";
import type { Clip } from "./player";
import "./explorer.css";

const Explanation = lazyTool(() => import("./explanation").then((m) => m.Explanation));

export type ExplorerProps = {
  clip: Clip;
  time: number;
  run: Run;
  runs: Run[];
  index: number;
  expanded: boolean;
  step: number;
  explore: (step: number, at?: number) => void;
  collapse: () => void;
  seek: (time: number) => void;
  play: (index: number, start?: number, end?: number) => void;
  edit: (run: Run) => void;
  select: (row: number) => void;
};

const steps = [
  { title: "Detect speech", icon: ScanLine },
  { title: "Compare voices", icon: ScatterChart },
  { title: "Group passages", icon: GitMerge },
  { title: "Assign labels", icon: ListMusic },
];

const question = "Why did this passage get this speaker label?";

export const Explorer = memo(function Explorer({
  clip,
  run,
  runs,
  index,
  expanded,
  step,
  explore,
  collapse,
  seek,
  play,
  edit,
  select,
  time,
}: ExplorerProps) {
  const { original: turns, evidence } = run;
  const offset = clip.offset ?? 0;
  const open = expanded && !!evidence;
  const turn = turns[index];
  const display = run.turns[run.order?.indexOf(index) ?? index];
  const sample = clip.sample;
  const [returnTo, setReturnTo] = useState<{ run: Run; from: number; to: number }>();
  let other = -1;
  if (open && turn) {
    if (returnTo?.run === run && returnTo.to === index) other = returnTo.from;
    else {
      for (let i = index - 1; i >= 0; i--) {
        if (turns[i].speaker === turn.speaker) {
          other = i;
          break;
        }
      }
    }
  }
  const stateLabel = run.guide
    ? "Saved prediction · Accurate"
    : !evidence
      ? runs.some((r) => r.evidence)
        ? "View latest prediction"
        : "Explore saved prediction"
      : "Prediction · " + runName(run);
  const quick = sample?.id === "quick-exchange" || sample?.id === "roundtable";
  const guideStep = sample?.id === "roundtable" ? 2 : 0;
  const guideTime = sample?.id === "roundtable" ? 17.32 : 6.8;
  const seekGuide = () => explore(guideStep, guideTime);
  if (!turn) return null;
  return (
    <section className={"sheet explorer" + (open ? " opened" : "")} aria-label="Under the hood">
      <div className="hood-bar">
        <h2>
          <button
            className="hood-toggle"
            aria-expanded={open}
            onClick={() => (open ? collapse() : explore(evidence ? step : 0))}
          >
            <Layers3 size={24} />
            Under the hood
          </button>
        </h2>
        {!open && <p>{question}</p>}
        {open && runs.length > 1 ? (
          <label className="hood-run">
            {stateLabel}
            <ChevronDown size={15} />
            <select
              aria-label="Selected run"
              value={runs.indexOf(run)}
              onChange={(e) => select(+e.target.value)}
            >
              {runs.map((item, i) => (
                <option value={i} key={item.id}>
                  {!item.evidence
                    ? "Sample reference"
                    : item.guide
                      ? "Saved prediction · Accurate"
                      : "Prediction · " + runName(item)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <button
            className="hood-run"
            onClick={() => (open ? collapse() : explore(evidence ? step : 0))}
          >
            {stateLabel}
            {!open && <ArrowRight size={16} />}
          </button>
        )}
        <button
          className="hood-chevron"
          aria-label={open ? "Collapse explanation" : "Expand explanation"}
          aria-expanded={open}
          onClick={() => (open ? collapse() : explore(evidence ? step : 0))}
        >
          <ChevronDown size={21} />
        </button>
      </div>
      {open && (
        <div className="passage">
          <h3>{question}</h3>
          <div className="passage-nav">
            <button
              aria-label="Previous passage"
              disabled={index === 0}
              onClick={() => play(index - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <span>
              <SpeakerMark id={turn.speaker} />
              Speaker {turn.speaker}
            </span>
            <button
              aria-label="Next passage"
              disabled={index === turns.length - 1}
              onClick={() => play(index + 1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
          <span className="passage-time">
            {clock(turn.start + offset)} – {clock(turn.end + offset)}
          </span>
          <button className="hood-small" onClick={() => play(index)}>
            <Play size={13} fill="currentColor" />
            Replay passage
          </button>
          {other >= 0 && (
            <button
              className="hood-small"
              onClick={() => {
                setReturnTo(other < index ? { run, from: index, to: other } : undefined);
                play(other);
              }}
            >
              <Rewind size={15} />
              {other < index ? "Earlier match" : "Return to passage"} ·{" "}
              {clock(turns[other].start + offset)}
            </button>
          )}
        </div>
      )}
      {open && edited(run) && (
        <p className="edit-note">
          Showing the original prediction.{" "}
          {display !== turn && (
            <>
              Your edited turn is {clock(display.start + offset)} – {clock(display.end + offset)},
              Speaker {display.speaker}.{" "}
            </>
          )}
          Names and tags only change your copy.
        </p>
      )}
      <div className="hood-tabs" role="group" aria-label="Explanation steps">
        {steps.map(({ title, icon: Icon }, i) => (
          <button
            key={title}
            aria-pressed={open && step === i}
            onClick={() => explore(i)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                event.preventDefault();
                const next =
                  (i + (event.key === "ArrowRight" ? 1 : -1) + steps.length) % steps.length;
                (event.currentTarget.parentElement?.children[next] as HTMLButtonElement).focus();
                explore(next);
              }
            }}
          >
            {open ? <b aria-hidden>{i + 1}</b> : <Icon size={19} />} {title}
          </button>
        ))}
      </div>
      {open && (
        <Explanation
          clip={clip}
          run={run}
          step={step}
          index={index}
          time={time}
          play={play}
          seek={seek}
          edit={edit}
          startGuide={quick ? seekGuide : undefined}
        />
      )}
      {(open || quick) && (
        <div className="hood-foot">
          {open ? (
            <p>
              {run.guide
                ? "Saved example from an earlier Accurate run. Choose Run analysis to test this device."
                : "Select a band, a turn or a voice point to follow it through the model."}
            </p>
          ) : (
            <button className="guide-shortcut" onClick={seekGuide}>
              <Sparkles size={17} />
              {guideStep === 2
                ? "Compare the opening line with the question at 17.3 s"
                : "Inspect the interruption at 6.8 s"}
              <ArrowRight size={16} />
            </button>
          )}
          {open && (
            <button
              className="hood-next"
              onClick={() => (step === 3 ? collapse() : explore(step + 1))}
            >
              {step === 3 ? "Back to results" : "Next · " + steps[step + 1].title}
              <ArrowRight size={15} />
            </button>
          )}
        </div>
      )}
    </section>
  );
});
