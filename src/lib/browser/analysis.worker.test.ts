import { afterEach, expect, it, vi } from "vitest";
import type { AnalysisEvent, AnalysisRequest } from "./analysis.worker";
import { RATE } from "./turns";

// Real feature extraction, region planning, clustering, CTC decoding and worker
// transfers. Replace only ONNX inference to count exactly how much work runs.
const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("onnxruntime-web/wasm", () => ({
  env: { wasm: {} },
  InferenceSession: { create },
  Tensor: class {
    data: Float32Array;
    constructor(_: string, data: Float32Array) {
      this.data = data;
    }
  },
}));

type Prediction = Extract<AnalysisEvent, { turns: unknown }>;
const worker = {
  location: { origin: "https://demo.test" },
  onmessage: vi.fn<(event: { data: AnalysisRequest }) => Promise<void>>(),
  postMessage: vi.fn(),
};

async function setup() {
  vi.stubGlobal("self", worker);
  const fetch = vi.fn(
    async (url: string) =>
      new Response(url.endsWith("tokens.txt") ? "blank\ns\ne\n▁hello" : url.split("/").pop())
  );
  vi.stubGlobal("fetch", fetch);
  const release = vi.fn();
  const detect = vi.fn((offset: number) => {
    // Two overlapping windows. The second sees most of the first utterance.
    const data = new Float32Array(589 * 7);
    for (let i = 100; i < 400; i++) if (i >= offset) data[(i - offset) * 7 + 1] = 1;
    return { y: { data } };
  });
  const embed = vi.fn(({ feats }: { feats: { data: Float32Array } }) => ({
    embs: { data: Float32Array.of(1, feats.data.length / 40_000) },
  }));
  const recognize = vi.fn(() => {
    const data = new Float32Array(76 * 4);
    data[75 * 4 + 3] = 1;
    return { log_probs: { data, dims: [1, 76, 4] }, log_probs_len: { data: [76] } };
  });
  create.mockImplementation((buffer: ArrayBuffer) => {
    const model = new TextDecoder().decode(buffer);
    let window = 0;
    if (model === "segmentation.onnx") return { run: () => detect(window++ * 148), release };
    if (model === "embedding.onnx") return { run: embed, release };
    if (model === "zipformer.onnx") return { run: recognize, release };
    throw Error("Unexpected model " + model);
  });
  await import("./analysis.worker");
  return { fetch, detect, embed, recognize, release };
}

async function run(settings: Partial<AnalysisRequest>) {
  const predictions: Prediction[] = [];
  worker.postMessage.mockImplementation(
    (event: AnalysisEvent, options?: StructuredSerializeOptions) => {
      if ("turns" in event) predictions.push(structuredClone(event, options));
    }
  );
  const samples = settings.samples ?? new Float32Array(11 * RATE).fill(0.2);
  await worker.onmessage({ data: { samples, transcript: true, speakers: 0, ...settings } });
  return predictions;
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it("compares exact inputs once and preserves independent Fast and Accurate results", async () => {
  const { detect, embed, recognize, release } = await setup();
  const [fast, accurate] = await run({ compare: true });
  expect(detect).toHaveBeenCalledTimes(2);
  expect(embed).toHaveBeenCalledTimes(2);
  expect(recognize).toHaveBeenCalledOnce();
  expect(release).toHaveBeenCalledTimes(4);
  expect(fast.cache?.embeddings).toHaveLength(1);
  expect(accurate.cache?.embeddings).toHaveLength(2);
  expect(accurate.turns[0].text).toBe("Hello");
  expect(fast.timings?.reused).toBeUndefined();
  expect(accurate.timings?.reused).toBe(true);
  const [standaloneFast] = await run({ mode: "fast" });
  const [standaloneAccurate] = await run({ mode: "accurate" });
  expect(detect).toHaveBeenCalledTimes(6);
  expect(embed).toHaveBeenCalledTimes(5);
  expect(recognize).toHaveBeenCalledTimes(3);
  expect(fast).toEqual({ ...standaloneFast, timings: fast.timings });
  expect(accurate).toEqual({ ...standaloneAccurate, timings: accurate.timings });
});

it("loads each model once when comparing speakers without transcription", async () => {
  const { fetch, embed, release } = await setup();
  const results = await run({ compare: true, transcript: false });
  expect(results).toHaveLength(2);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(embed).toHaveBeenCalledTimes(2);
  expect(release).toHaveBeenCalledTimes(2);
});

it("rejects silence before requesting models and skips fully masked windows", async () => {
  const { fetch, detect } = await setup();
  const samples = new Float32Array(20 * RATE);
  await run({ samples });
  expect(worker.postMessage).toHaveBeenCalledWith({ error: expect.stringContaining("No speech") });
  expect(fetch).not.toHaveBeenCalled();
  samples.fill(0.2, 0, 2 * RATE);
  const [prediction] = await run({ samples, speakers: 1, transcript: false });
  expect(detect).toHaveBeenCalledOnce();
  expect(prediction.evidence.windows).toHaveLength(6);
  expect(fetch).toHaveBeenCalledOnce();
});

it("releases model sessions on inference failure", async () => {
  const { embed, release } = await setup();
  embed.mockImplementationOnce(() => {
    throw Error("Inference unavailable");
  });
  await run({ compare: true, transcript: false });
  expect(worker.postMessage).toHaveBeenCalledWith({ error: "Inference unavailable" });
  expect(release).toHaveBeenCalledTimes(2);
});
