import { evidenceAt } from "@/lib/browser/evidence";
import type { ExplorerProps } from "./explorer";
import { SampleGuide } from "./sample-guide";
import { CompareVoices, GroupPassages } from "./voice-steps";
import { AssignLabels, DetectSpeech } from "./window-steps";

type Props = Pick<
  ExplorerProps,
  "clip" | "run" | "step" | "index" | "time" | "play" | "seek" | "edit"
> & {
  startGuide?: () => void;
};

// Load the four steps together on first expansion so keyboard navigation stays instant.
export function Explanation({ clip, run, step, index, time, play, seek, edit, startGuide }: Props) {
  const { original: turns, evidence } = run;
  if (!evidence) return null;
  const props = {
    turns,
    evidence,
    index,
    time,
    offset: clip.offset ?? 0,
    play,
    samples: clip.samples,
  };
  // Voice steps calculate their own passage evidence and don't need per-frame window votes.
  const data = step === 0 || step === 3 ? evidenceAt(evidence, turns, index, time) : undefined;
  return (
    <>
      <div className="hood-body" key={step + ":" + run.id}>
        {step === 0 && data && <DetectSpeech {...props} seek={seek} data={data} />}
        {step === 1 && <CompareVoices {...props} />}
        {step === 2 && <GroupPassages {...props} />}
        {step === 3 && data && <AssignLabels {...props} data={data} run={run} edit={edit} />}
      </div>
      {clip.sample && startGuide && (
        <SampleGuide
          sample={clip.sample}
          run={run}
          time={time}
          play={play}
          seek={seek}
          start={startGuide}
        />
      )}
    </>
  );
}
