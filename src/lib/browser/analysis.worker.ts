import { env, InferenceSession, Tensor } from "onnxruntime-web/wasm";
import { features } from "./features";
import { projectVoices, type Evidence, type EvidenceWindow } from "./evidence";
import {
  DEFAULT_THRESHOLD,
  regroup,
  singleSpeaker,
  speechRegions,
  type MatchingCache,
} from "./regroup";
import {
  assignWords,
  CENTER,
  decodeMasks,
  normalize,
  planEmbeddings,
  quietFrames,
  RATE,
  STRIDE,
  transcriptionChunks,
  type Turn,
  type Word,
} from "./turns";

export type AnalysisRequest = {
  samples: Float32Array;
  speakers: number;
  transcript: boolean;
  mode?: "fast" | "accurate";
  compare?: boolean;
};
export type AnalysisTimings = { speakersMs: number; transcriptMs: number; reused?: boolean };
export type AnalysisEvent =
  | { stage: string; progress: number }
  | {
      turns: Turn[];
      warning?: string;
      timings?: AnalysisTimings;
      evidence: Evidence;
      cache?: MatchingCache;
    }
  | { error: string };

const base = self.location.origin + "/models/v1/";
env.wasm.numThreads = 1;
env.wasm.wasmPaths = { wasm: base + "ort-wasm-simd-threaded.wasm" };

function progress(stage: string, fraction: number) {
  self.postMessage({ stage, progress: Math.floor(fraction * 100) });
}

async function load(name: string) {
  const response = await fetch(base + name, { cache: "force-cache" });
  if (!response.ok) throw Error("Model unavailable. Check your connection and try again.");
  return response;
}

async function session(name: string, stage: string, from: number, to: number) {
  progress(stage, from);
  const response = await load(name + ".onnx");
  const size = Number(response.headers.get("content-length"));
  // Only preallocate for uncompressed bodies with a useful content length.
  // Let the browser decode compressed transfers or unknown sizes itself.
  let bytes: ArrayBuffer;
  if (
    response.body &&
    size > 0 &&
    size < 100_000_000 &&
    !response.headers.get("content-encoding")
  ) {
    const buffer = new Uint8Array(size);
    const reader = response.body.getReader();
    let offset = 0;
    let last = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer.set(value, offset);
      offset += value.length;
      const percent = Math.floor((100 * offset) / size);
      if (percent >= last + 5) {
        const loaded = Math.round(offset / 1e6);
        const total = Math.round(size / 1e6);
        progress(`${stage} · ${loaded} of ${total} MB`, from + ((to - from) * percent) / 100);
        last = percent;
      }
    }
    if (offset !== size) throw Error("Incomplete model download. Check your connection and retry.");
    bytes = buffer.buffer;
  } else {
    bytes = await response.arrayBuffer();
  }
  return InferenceSession.create(bytes, { executionProviders: ["wasm"] });
}

// Only a single Compare request can share work. The two modes use the same PCM,
// frame grid and deterministic region order, but group the regions differently.
type Comparison = {
  detection?: Pick<MatchingCache, "windows" | "coverage" | "duration">;
  voices: Map<number, Float32Array<ArrayBuffer>>;
  matcher?: InferenceSession;
  chunks: Map<number, { end: number; words: Word[] }>;
};

async function detect(samples: Float32Array, scanEnd: number) {
  const quiet = quietFrames(samples);
  if (!quiet.includes(0))
    throw Error("No speech detected. Try a clearer recording with audible voices.");
  const segmentation = await session("segmentation", "Loading speech detection", 0.01, 0.05);
  const windows: EvidenceWindow[] = [];
  const coverage = new Uint8Array(quiet.length);
  const size = 10 * RATE;
  const hop = Math.round((2.5 * RATE) / STRIDE);
  const steps = Math.max(0, Math.ceil((samples.length - size) / (hop * STRIDE)));
  const input = new Float32Array(size);
  const tensor = new Tensor("float32", input, [1, 1, size]);
  try {
    for (let i = 0; i <= steps; i++) {
      progress(
        `Detecting speech · ${i + 1} of ${steps + 1}`,
        0.05 + ((scanEnd - 0.05) * i) / (steps + 1)
      );
      const offset = i * hop;
      const slice = samples.subarray(offset * STRIDE, offset * STRIDE + size);
      // Every quiet frame gets a zero mask anyway. Keep the first window to
      // learn the output size and preserve the original coverage for later votes.
      const length = Math.min(windows[0]?.masks.length ?? 0, coverage.length - offset);
      let masks: Uint8Array;
      if (length && !quiet.subarray(offset, offset + length).includes(0)) {
        masks = new Uint8Array(length);
      } else {
        input.set(slice);
        input.fill(0, slice.length);
        const { y } = await segmentation.run({ x: tensor });
        masks = decodeMasks(y.data as Float32Array).subarray(0, coverage.length - offset);
      }
      for (let t = 0; t < masks.length; t++) {
        coverage[offset + t]++;
        if (quiet[offset + t]) masks[t] = 0;
      }
      windows.push({
        id: i,
        offset,
        start: (offset * STRIDE) / RATE,
        end: (offset * STRIDE + slice.length) / RATE,
        masks,
      });
    }
  } finally {
    await segmentation.release();
  }
  return { windows, coverage, duration: samples.length / RATE };
}

// Most regions are contiguous. Pass a view directly to feature extraction.
// Otherwise concatenate runs between interruptions, padding the final frame.
function regionAudio(samples: Float32Array, frames: number[]) {
  const start = (frame: number) => frame * STRIDE + CENTER - STRIDE / 2;
  const length = frames.length * STRIDE;
  const from = start(frames[0]);
  if (frames.at(-1)! - frames[0] + 1 === frames.length && from + length <= samples.length)
    return samples.subarray(from, from + length);

  const pcm = new Float32Array(length);
  for (let i = 0; i < frames.length;) {
    const first = i;
    while (i + 1 < frames.length && frames[i + 1] === frames[i] + 1) i++;
    pcm.set(samples.subarray(start(frames[first]), start(frames[i++]) + STRIDE), first * STRIDE);
  }
  return pcm;
}

async function identify(
  { samples, speakers, transcript, mode }: AnalysisRequest,
  shared?: Comparison
) {
  const end = transcript ? 0.67 : 0.98;
  const scanEnd = speakers === 1 ? end : mode === "fast" ? 0.27 : 0.19;
  const detection = shared?.detection ?? (await detect(samples, scanEnd));
  if (shared) shared.detection = detection;
  const { windows } = detection;
  if (speakers === 1) return { ...singleSpeaker(detection), cache: undefined };

  const regions = speechRegions(windows);
  if (!regions.length)
    throw Error("No speech detected. Try a clearer recording with audible voices.");
  const tasks = planEmbeddings(regions, mode === "fast");
  const start = scanEnd + 0.08;
  let embedding = shared?.matcher;
  const vectors: Float32Array<ArrayBuffer>[] = [];
  const total = tasks.reduce((sum, task) => sum + task.frames.length, 0);
  let processed = 0;
  try {
    for (const { frames, indices } of tasks) {
      // Only the first region supplied this task's actual PCM. Other indices
      // may have borrowed its vector in Fast and need their own in Accurate.
      const source = indices[0];
      const cached = shared?.voices.get(source);
      if (cached) {
        vectors.push(cached);
        processed += frames.length;
        continue;
      }
      embedding ??= await session("embedding", "Loading voice matching", scanEnd, start);
      progress("Matching speakers", start + ((end - start) * processed) / total);
      const data = features(regionAudio(samples, frames), true);
      const { embs } = await embedding.run({
        feats: new Tensor("float32", data, [1, data.length / 80, 80]),
      });
      const vector = normalize(embs.data as Float32Array);
      vectors.push(vector);
      shared?.voices.set(source, vector);
      processed += frames.length;
    }
  } finally {
    // The next pass can reuse this session unless Zipformer needs the memory.
    if (shared && !transcript) shared.matcher = embedding;
    else await embedding?.release();
  }
  progress("Linking speaker turns", end);
  const coordinates = projectVoices(vectors);
  const cache: MatchingCache = {
    ...detection,
    embeddings: tasks.map(({ indices }, i) => ({
      indices,
      buffer: vectors[i].buffer,
      ...coordinates[i],
    })),
  };
  return { ...regroup(cache, { speakers, threshold: DEFAULT_THRESHOLD }), cache };
}

// Greedy CTC decoding with 40 ms output frames. Each chunk has extra
// context on both sides, but owns only words starting inside its core.
async function transcribe(samples: Float32Array, turns: Turn[], shared?: Comparison) {
  let recognizer: InferenceSession | undefined;
  let tokens: string[] = [];
  const words: Word[] = [];
  try {
    for (const [start, end] of transcriptionChunks(turns, samples.length)) {
      // Different labels can move the preferred pause. Reuse only exact chunks,
      // including the identical context on both sides of each boundary.
      const cached = shared?.chunks.get(start);
      if (cached?.end === end) {
        words.push(...cached.words);
        continue;
      }
      if (!recognizer) {
        progress("Loading English transcription", 0.68);
        tokens = (await (await load("tokens.txt")).text())
          .split("\n")
          .map((line) => line.split(" ")[0]);
        recognizer = await session("zipformer", "Loading English transcription", 0.68, 0.78);
      }
      const firstWord = words.length;
      progress("Transcribing speech", 0.78 + (0.21 * start) / samples.length);
      const from = Math.max(0, start - RATE * 2);
      const clip = samples.subarray(from, end + RATE * 2);
      const padded = new Float32Array(clip.length + RATE / 2);
      padded.set(clip);
      const data = features(padded, false);
      const frames = data.length / 80;
      const { log_probs: logits, log_probs_len: length } = await recognizer.run({
        x: new Tensor("float32", data, [1, frames, 80]),
        x_lens: new Tensor("int64", BigInt64Array.of(BigInt(frames)), [1]),
      });
      const scores = logits.data as Float32Array;
      const size = logits.dims[2];
      let last = -1;
      let current: Word | undefined;
      for (let t = 0; t < Number(length.data[0]); t++) {
        let token = 0;
        for (let j = 1; j < size; j++) {
          if (scores[t * size + j] > scores[t * size + token]) token = j;
        }
        if (token !== last && token > 2) {
          const text = tokens[token].toLowerCase();
          const time = from / RATE + t * 0.04;
          if (text.startsWith("▁") || !current) {
            // CTC fires near the onset. Use a short offset to assign the word inside speech.
            current = { text: "", time: time + 0.1 };
            if (time >= start / RATE && time < end / RATE) words.push(current);
          }
          current.text += text.replace("▁", "");
        }
        last = token;
      }
      shared?.chunks.set(start, { end, words: words.slice(firstWord) });
    }
  } finally {
    await recognizer?.release();
  }
  return words.filter((word) => word.text);
}

async function analyze(data: AnalysisRequest, shared?: Comparison) {
  const start = performance.now();
  const reused = Boolean(shared?.detection);
  if (reused) progress("Reusing speech detection", 0.01);
  const { turns, evidence, cache } = await identify(data, shared);
  if (!turns.length)
    throw Error("No speech detected. Try a clearer recording with audible voices.");
  const detected = performance.now();
  const timings: AnalysisTimings = { speakersMs: Math.round(detected - start), transcriptMs: 0 };
  if (reused) timings.reused = true;
  let result = turns;
  let warning: string | undefined;
  if (data.transcript) {
    try {
      const words = await transcribe(data.samples, turns, shared);
      result = assignWords(turns, words);
      if (cache) cache.words = words;
      if (!result.some((turn) => turn.text))
        warning = "Speakers found, but no English words recognized.";
    } catch (error) {
      console.error("Transcription failed", error);
      warning =
        "Speakers found, but English transcription failed. Check your connection and try again.";
    }
    timings.transcriptMs = Math.round(performance.now() - detected);
  }
  // Fast must keep its buffers attached until Accurate has used them.
  const transfer = shared && !reused ? [] : cache?.embeddings.map(({ buffer }) => buffer);
  self.postMessage({ turns: result, warning, timings, evidence, cache }, { transfer });
}

self.onmessage = async ({ data }: MessageEvent<AnalysisRequest>) => {
  try {
    if (data.compare) {
      const shared: Comparison = { voices: new Map(), chunks: new Map() };
      try {
        await analyze({ ...data, mode: "fast" }, shared);
        await analyze({ ...data, mode: "accurate" }, shared);
      } finally {
        await shared.matcher?.release();
      }
    } else await analyze(data);
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : "Analysis failed. Try a shorter clip.",
    });
  }
};
