import { FlaskConical, AudioLines, SlidersHorizontal, Columns2 } from "lucide-react";
import type { Run } from "@/lib/browser/demo";
import type { Turn } from "@/lib/browser/turns";
import type { ChallengeSettings } from "@/lib/browser/challenge";
import type { Clip } from "./player";
import type { TestMix } from "./stress-test";
import { lazyTool } from "./lazy-tool";
import "./lab.css";

// Keep the tab strip available for immediate keyboard focus while a tool loads.
const StressTest = lazyTool(() => import("./stress-test").then((m) => m.StressTest));
const TuneGroups = lazyTool(() => import("./tune-groups").then((m) => m.TuneGroups));
const CompareRuns = lazyTool(() => import("./compare-runs").then((m) => m.CompareRuns));

const tabs = [
  { id: "stress", label: "Stress test", icon: AudioLines },
  { id: "tune", label: "Tune groups", icon: SlidersHorizontal },
  { id: "compare", label: "Compare", icon: Columns2 },
] as const;
export type LabTab = (typeof tabs)[number]["id"];
export type LabProps = Pick<React.ComponentProps<typeof TuneGroups>, "cache" | "keep"> & {
  panel: React.RefObject<HTMLElement>;
  draft?: ChallengeSettings;
  updateDraft: (draft: ChallengeSettings) => void;
  tab: LabTab;
  change: (tab: LabTab) => void;
  run: Run;
  runs: Run[];
  select: (index: number) => void;
  clip: Clip;
  reference?: Turn[];
  time: number;
  main: React.RefObject<HTMLAudioElement>;
  analyze: (mix: TestMix) => void;
  configure: () => void;
  play: (index: number, from?: number, to?: number) => void;
  seek: (time: number) => void;
};

export function ExperimentLab({ panel, draft, updateDraft, main, ...props }: LabProps) {
  const { run, clip, tab, change, analyze, time, reference, play, configure, cache, keep } = props;
  const sample = clip.sample ?? clip.mix?.sample;
  return (
    <section ref={panel} className="sheet experiment" aria-labelledby="lab-title" tabIndex={-1}>
      <div className="lab-heading">
        <div>
          <h2 id="lab-title">
            <FlaskConical size={23} />
            Experiment lab
          </h2>
          <p>
            {tab === "stress"
              ? "Change the audio and see what the model misses."
              : tab === "tune"
                ? "See how similarity shapes speaker labels."
                : "Find and listen to differences between timelines."}
          </p>
        </div>
        <div className="lab-tabs" role="group" aria-label="Experiments">
          {tabs.map(
            ({ id, label, icon: Icon }) =>
              (sample || id !== "stress") && (
                <button key={id} aria-pressed={tab === id} onClick={() => change(id)}>
                  <Icon size={17} />
                  {label}
                </button>
              )
          )}
        </div>
      </div>
      {tab === "stress" && sample && (
        <StressTest
          sample={sample}
          original={clip.mix?.original ?? clip.samples}
          draft={draft ?? clip.mix?.settings}
          updateDraft={updateDraft}
          main={main}
          analyze={analyze}
        />
      )}
      {tab === "tune" && (
        <TuneGroups
          key={run.id}
          run={run}
          reference={reference}
          guideId={run.guide ? clip.sample?.id : undefined}
          cache={cache}
          time={time}
          offset={clip.offset ?? 0}
          play={play}
          keep={keep}
          selectBase={configure}
        />
      )}
      {tab === "compare" && <CompareRuns {...props} />}
    </section>
  );
}
