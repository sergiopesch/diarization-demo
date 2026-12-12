// After npm ci and npm run models, run node scripts/generate-guides.mjs.
// Rolldown is installed by the locked Vitest/Vite development toolchain.
// Only the three public samples and local model files are available here.
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { rolldown } from "rolldown";

const ids = ["before-sunrise", "quick-exchange", "roundtable"];
const paths = new Set([
  ...ids.map((id) => "/" + id + ".mp3"),
  "/models/v1/ort-wasm-simd-threaded.wasm",
  "/models/v1/segmentation.onnx",
  "/models/v1/embedding.onnx",
]);

const bundle = await rolldown({ input: "src/lib/browser/analysis.worker.ts", platform: "browser" });
const { output } = await bundle.generate({ format: "es" });
await bundle.close();
if (output.length !== 1 || output[0].type !== "chunk")
  throw Error("Expected a single worker module.");
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
});
try {
  const page = await browser.newPage();
  await page.route("**/*", (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== "http://localhost" || route.request().method() !== "GET") return route.abort();
    if (pathname === "/")
      return route.fulfill({ contentType: "text/html", body: "<!doctype html>" });
    if (pathname === "/worker.mjs") {
      return route.fulfill({ contentType: "text/javascript", body: output[0].code });
    }
    if (!paths.has(pathname)) return route.abort();
    return route.fulfill({ path: "public" + pathname });
  });
  await page.goto("http://localhost/");
  await mkdir("public/guides", { recursive: true });
  for (const id of ids) {
    const { json, matching } = await page.evaluate(async (sample) => {
      const audio = new OfflineAudioContext(1, 1, 16000);
      const bytes = await (await fetch("/" + sample + ".mp3")).arrayBuffer();
      const buffer = await audio.decodeAudioData(bytes);
      if (buffer.numberOfChannels !== 1) throw Error("Guide samples must be mono.");
      const samples = buffer.getChannelData(0);
      const worker = new Worker("/worker.mjs", { type: "module" });
      try {
        const { turns, evidence, cache } = await new Promise((resolve, reject) => {
          worker.onerror = (event) => reject(Error(event.message));
          worker.onmessage = ({ data }) => {
            if (data.error) reject(Error(data.error));
            if (data.turns) resolve(data);
          };
          worker.postMessage({ samples, transcript: false, speakers: 0, mode: "accurate" });
        });
        // Do not persist any feature vectors, audio samples or execution timings.
        const json = JSON.stringify({ turns, evidence }, (key, value) => {
          if (key === "masks") return Array.from(value);
          if (
            key === "vector" ||
            key === "vectors" ||
            ArrayBuffer.isView(value) ||
            value instanceof ArrayBuffer
          )
            throw Error("Unexpected raw model or audio data.");
          return value;
        });
        // Only the bundled samples get a replay fixture. Preserve within-clip
        // similarities in point order, without exporting model coordinates.
        const vectors = cache.embeddings.map(({ buffer }) => new Float32Array(buffer));
        const similarities = vectors.map((a, i) =>
          vectors.slice(0, i).map((b) => {
            let dot = 0;
            for (let k = 0; k < a.length; k++) dot += a[k] * b[k];
            return Number(Math.min(1, Math.max(-1, dot)).toFixed(8));
          })
        );
        const matching = JSON.stringify({ duration: evidence.duration, similarities });
        return { json, matching };
      } finally {
        worker.terminate();
      }
    }, id);
    await writeFile("public/guides/" + id + ".json", json + "\n");
    await writeFile("public/guides/" + id + ".matching.json", matching + "\n");
    console.log("Generated", id);
  }
} finally {
  await browser.close();
}
