import { useEffect, useState, type RefObject } from "react";
import { Check, Cpu, Gauge, ScanLine, Sparkles, X } from "lucide-react";
import { speakerCounts, type Mode } from "@/lib/browser/demo";

export type Settings = { mode: Mode; speakers: number; transcript: boolean };
export const defaults: Settings = { mode: "accurate", speakers: 0, transcript: true };

export function Options({
  dialog,
  title,
  settings,
  onChange,
  onStart,
}: {
  dialog: RefObject<HTMLDialogElement>;
  title?: string;
  settings: Settings;
  onChange: (value: Settings) => void;
  onStart: (compare: boolean) => void;
}) {
  const { mode, transcript, speakers } = settings;
  return (
    <dialog aria-labelledby="options-label" ref={dialog}>
      <button className="close" aria-label="Close" onClick={() => dialog.current?.close()}>
        <X />
      </button>
      <h2 id="options-label">Analyze audio</h2>
      <p className="chosen">{title}</p>
      <div className="mode-select" role="group" aria-label="Analysis mode">
        {(["fast", "accurate"] as const).map((value) => (
          <button
            key={value}
            aria-pressed={mode === value}
            onClick={() => onChange({ ...settings, mode: value })}
          >
            {value === "fast" ? <Gauge size={20} /> : <ScanLine size={20} />}
            {value === "fast" ? "Fast" : "Accurate"}
            {mode === value && <Check size={17} />}
          </button>
        ))}
      </div>
      <p className="mode-hint">
        {speakers === 1
          ? "For a single voice, both modes detect speech without comparing voices."
          : mode === "fast"
            ? "Reuse voice samples from overlapping windows to reduce processing time."
            : "Compare more voice samples across the recording to match returning speakers."}
      </p>
      <label className="setting">
        Speakers
        <select
          value={speakers}
          onChange={(e) => onChange({ ...settings, speakers: Number(e.target.value) })}
        >
          <option value={0}>Auto-detect</option>
          {speakerCounts.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <label className="setting">
        <input
          type="checkbox"
          checked={transcript}
          onChange={(e) => onChange({ ...settings, transcript: e.target.checked })}
        />
        Include English transcript
      </label>
      <div className="model-notes">
        <strong>
          <Cpu size={16} />
          On this device · ~{(speakers === 1 ? 21 : 48) + (transcript ? 70 : 0)} MB first run
        </strong>
        <p>
          pyannote 3.0{speakers !== 1 ? " + WeSpeaker" : ""}
          {transcript ? " + Zipformer" : ""}. Audio stays here. Longer recordings can take several
          minutes.
        </p>
      </div>
      <button className="action primary" onClick={() => onStart(false)}>
        <Sparkles size={18} />
        Start analysis
      </button>
      {speakers !== 1 && (
        <button className="link compare" onClick={() => onStart(true)}>
          Compare both modes
        </button>
      )}
    </dialog>
  );
}

export function Progress({
  stage,
  progress,
  cancel,
}: {
  stage: string;
  progress: number;
  cancel: () => void;
}) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const timer = window.setInterval(
      () => setSeconds(Math.floor((performance.now() - start) / 1000)),
      500
    );
    return () => window.clearInterval(timer);
  }, []);
  return (
    <section className="sheet pending">
      <div role="status">{stage}</div>
      <progress aria-label="Analysis progress" value={progress} max="100" />
      <span>
        {progress}% · {seconds}s
      </span>
      <button className="action" onClick={cancel}>
        Cancel
      </button>
    </section>
  );
}

export function Help({ dialog }: { dialog: RefObject<HTMLDialogElement> }) {
  return (
    <dialog aria-labelledby="help-label" ref={dialog}>
      <button className="close" aria-label="Close" onClick={() => dialog.current?.close()}>
        <X />
      </button>
      <h2 id="help-label">How it works</h2>
      <p>
        <strong>Listen first.</strong> Try the three-voice interview, overlapping dialogue or
        four-person roundtable. Each sample opens with a reviewed script and reference timings.
      </p>
      <p>
        <strong>Experiment lab.</strong> Choose the flask to add noise, echo or an interruption to a
        sample. Use A and B to hear the difference. Try a new grouping using the same voice
        comparisons. Then compare timelines to find missed speech, extra speech and wrong labels.
      </p>
      <p>
        <strong>Listen closely.</strong> Zoom in with +, click a passage and loop it. S plays only a
        speaker’s time ranges. M mutes them. Overlapping voices share the same audio.
      </p>
      <p>
        <strong>Test your browser.</strong> Choose Run analysis to process the audio from scratch.
        Choose <strong>Compare both modes</strong> to run Fast and then Accurate. Select a run to
        inspect the speaker turns and timing. Try specifying a speaker count for short replies.
        Overlapping words can be missed.
      </p>
      <p>
        <strong>Under the hood.</strong> Choose a step or the layers icon beside a turn to inspect
        the model’s decisions. For the samples, this opens a saved prediction or your latest run.
        Try the returning speaker in Moon café and the interruption in Wrong address.
      </p>
      <p>
        <strong>Bring a recording.</strong> Upload audio or video, record a mic or tab, or paste a
        link. Direct imports need a readable file up to 100 MiB. For a player page, share the
        playing tab with audio enabled where allowed. Recording takes as long as playback. Choose up
        to 10 minutes. Turn off English transcription for other languages.
      </p>
      <p>
        <strong>Review.</strong> Click a turn to play it, a speaker shape to filter, or a pencil to
        edit. Use the tag icon to label all turns by a speaker. Filter a speaker to download their
        turns as WAV. Merge duplicate labels and undo changes with Ctrl or ⌘ + Z. Export saves all
        turns. Use Space to play and pause, and the arrow keys to skip five seconds.
      </p>
      <p>
        <strong>Private by design.</strong> Models run locally in WebAssembly. Your audio, edits and
        runs stay in this tab. Export results before changing files or closing the page.
      </p>
      <a className="link" href="/model-credits.txt" target="_blank" rel="noreferrer">
        Models and credits
      </a>
    </dialog>
  );
}
