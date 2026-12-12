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
};
export type AnalysisTimings = { speakersMs: number; transcriptMs: number };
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

async function identify({ samples, speakers, transcript, mode }: AnalysisRequest) {
  const segmentation = await session("segmentation", "Loading speech detection", 0.01, 0.05);
  const windows: EvidenceWindow[] = [];
  const quiet = quietFrames(samples);
  const coverage = new Uint8Array(quiet.length);
  const size = 10 * RATE;
  const hop = Math.round((2.5 * RATE) / STRIDE);
  const steps = Math.max(0, Math.ceil((samples.length - size) / (hop * STRIDE)));
  const end = transcript ? 0.67 : 0.98;
  const scanEnd = speakers === 1 ? end : mode === "fast" ? 0.27 : 0.19;
  const input = new Float32Array(size);
  for (let i = 0; i <= steps; i++) {
    progress(
      `Detecting speech · ${i + 1} of ${steps + 1}`,
      0.05 + ((scanEnd - 0.05) * i) / (steps + 1)
    );
    const offset = i * hop;
    const slice = samples.subarray(offset * STRIDE, offset * STRIDE + size);
    input.set(slice);
    input.fill(0, slice.length);
    const { y } = await segmentation.run({ x: new Tensor("float32", input, [1, 1, size]) });
    const masks = decodeMasks(y.data as Float32Array).subarray(0, coverage.length - offset);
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
  await segmentation.release();
  const detection = { windows, coverage, duration: samples.length / RATE };
  if (speakers === 1) return { ...singleSpeaker(detection), cache: undefined };

  const regions = speechRegions(windows);
  if (!regions.length)
    throw Error("No speech detected. Try a clearer recording with audible voices.");
  const tasks = planEmbeddings(regions, mode === "fast");
  const start = scanEnd + 0.08;
  const embedding = await session("embedding", "Loading voice matching", scanEnd, start);
  const vectors: Float32Array<ArrayBuffer>[] = [];
  const total = tasks.reduce((sum, task) => sum + task.frames.length, 0);
  let processed = 0;
  for (const { frames } of tasks) {
    progress("Matching speakers", start + ((end - start) * processed) / total);
    const pcm = new Float32Array(frames.length * STRIDE);
    frames.forEach((frame, index) => {
      const from = frame * STRIDE + CENTER - STRIDE / 2;
      pcm.set(samples.subarray(from, from + STRIDE), index * STRIDE);
    });
    const data = features(pcm, true);
    const { embs } = await embedding.run({
      feats: new Tensor("float32", data, [1, data.length / 80, 80]),
    });
    vectors.push(normalize(embs.data as Float32Array));
    processed += frames.length;
  }
  await embedding.release();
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
async function transcribe(samples: Float32Array, turns: Turn[]) {
  progress("Loading English transcription", 0.68);
  const tokens = (await (await load("tokens.txt")).text())
    .split("\n")
    .map((line) => line.split(" ")[0]);
  const recognizer = await session("zipformer", "Loading English transcription", 0.68, 0.78);
  const words: Word[] = [];
  for (const [start, end] of transcriptionChunks(turns, samples.length)) {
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
  }
  await recognizer.release();
  return words.filter((word) => word.text);
}

self.onmessage = async ({ data }: MessageEvent<AnalysisRequest>) => {
  const start = performance.now();
  try {
    const { turns, evidence, cache } = await identify(data);
    if (!turns.length)
      throw Error("No speech detected. Try a clearer recording with audible voices.");
    const detected = performance.now();
    const timings = { speakersMs: Math.round(detected - start), transcriptMs: 0 };
    let result = turns;
    let warning: string | undefined;
    if (data.transcript) {
      try {
        const words = await transcribe(data.samples, turns);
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
    const transfer = cache?.embeddings.map(({ buffer }) => buffer);
    self.postMessage({ turns: result, warning, timings, evidence, cache }, { transfer });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : "Analysis failed. Try a shorter clip.",
    });
  }
};
