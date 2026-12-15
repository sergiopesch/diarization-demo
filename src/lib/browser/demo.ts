import type { AnalysisTimings } from "./analysis.worker";
import type { Evidence } from "./evidence";
import { extraExamples } from "./examples";
import type { Turn } from "./turns";

// The reference follows script changes and silences measured in the MP3.
// Keep the reference separate from the output of any diarization model.
const sampleTurns: Turn[] = [
  {
    speaker: 1,
    start: 0,
    end: 4.484,
    text: "Welcome back. Today we’re talking about what a city sounds like before the sun comes up.",
  },
  {
    speaker: 2,
    start: 4.949,
    end: 9.591,
    text: "My first surprise was just how loud the birds are. You can hear them over the trains.",
  },
  {
    speaker: 3,
    start: 10.047,
    end: 13.846,
    text: "We put a microphone on the roof at four in the morning, and left it there for a week.",
  },
  { speaker: 1, start: 14.318, end: 15.829, text: "What did you hear when you played it back?" },
  {
    speaker: 3,
    start: 16.327,
    end: 19.914,
    text: "The same little tune every day. Three notes, a pause, and then two more.",
  },
  {
    speaker: 2,
    start: 20.369,
    end: 25.194,
    text: "We thought it was a bird. Turns out it was the baker next door, whistling on his way to work.",
  },
  {
    speaker: 1,
    start: 25.651,
    end: 30.451,
    text: "I love that. Sometimes the best part of a recording is the thing you never meant to capture.",
  },
];

export const examples = [
  {
    id: "before-sunrise",
    title: "Before sunrise",
    description: "3 voices · Interview",
    turns: sampleTurns,
  },
  ...extraExamples,
];

export type Example = (typeof examples)[number];
// Manual labels are limited to eight. Automatic clustering can find more.
export const speakerCounts = [1, 2, 3, 4, 5, 6, 7, 8] as const;
export type Mode = "fast" | "accurate";
export type Run = {
  id: number;
  original: Turn[];
  evidence?: Evidence;
  tags?: Record<number, string[]>;
  // Indices into the immutable predictions, even after a timing edit reorders the rows.
  order?: number[];
  guide?: boolean;
  tuning?: { speakers: number; threshold: number; baseId: number };
  turns: Turn[];
  names: Record<number, string>;
  // Only measured runs have settings. Reference turns never enter inference.
  analysis?: {
    mode: Mode;
    elapsedMs: number;
    timings?: AnalysisTimings;
    speakers: number;
    transcript: boolean;
  };
};

export function referenceRun(example: Pick<Example, "turns">): Run {
  return { id: 0, original: example.turns, turns: example.turns, names: {} };
}

export function runName(run: Run) {
  if (run.tuning) return "Tuned · " + run.id;
  if (run.guide) return "Saved · Accurate";
  if (!run.analysis) return "Sample";
  return (run.analysis.mode === "fast" ? "Fast" : "Accurate") + " · " + run.id;
}

export function createDownload(fileName: string, data: string | Blob) {
  const a = document.createElement("a");
  const types: Record<string, string> = {
    json: "application/json",
    vtt: "text/vtt",
    csv: "text/csv",
    srt: "application/x-subrip",
  };
  a.download = fileName;
  a.href = URL.createObjectURL(
    data instanceof Blob
      ? data
      : new Blob([data], {
          type: (types[fileName.split(".").pop()!] ?? "text/plain") + ";charset=utf-8",
        })
  );
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// A reference file is never sent to the worker. Mapping its labels to numbers
// here prevents a label match from influencing the scoring assignment.
export function parseReference(input: string, duration: number, offset = 0): Turn[] {
  const speakers = new Map<string, number>();
  const result: Turn[] = [];
  let recording = "";
  for (const row of input.split(/\r?\n/)) {
    const line = row.trim();
    if (!line || line.startsWith(";;") || line.startsWith("#")) continue;
    const [kind, id, channel, onset, length, , , label] = line.split(/\s+/);
    if (kind === "SPKR-INFO") continue;
    const start = Number(onset) - offset;
    const end = start + Number(length);
    if (
      kind !== "SPEAKER" ||
      !id ||
      !label ||
      !Number.isFinite(end) ||
      start < -0.001 ||
      end <= start ||
      end <= 0
    )
      throw Error("Expected RTTM speaker rows with valid start times, durations and speaker IDs.");
    if (recording && recording !== id + "/" + channel)
      throw Error("Choose an RTTM for a single recording and channel.");
    if (end > duration + 0.15 || start >= duration)
      throw Error("The reference extends beyond this recording.");
    if (!speakers.has(label)) speakers.set(label, speakers.size + 1);
    if (speakers.size > 8) throw Error("Scoring supports up to eight reference speakers.");
    recording = id + "/" + channel;
    result.push({
      speaker: speakers.get(label)!,
      start: Math.max(0, start),
      end: Math.min(duration, end),
    });
  }
  if (!result.length) throw Error("No speaker turns found in this RTTM file.");
  return result.sort((a, b) => a.start - b.start);
}

// Short vertically stacked bands preserve simultaneous speakers in the player.
export function speakerBands(turns: Turn[]) {
  const ends: number[] = [];
  return turns.map((turn) => {
    let lane = ends.findIndex((end) => end <= turn.start);
    if (lane < 0) lane = ends.length;
    ends[lane] = turn.end;
    return { ...turn, lane };
  });
}
