// Read only the public homepage and asset headers. No Vercel credentials required.
import { execFileSync } from "node:child_process";

const origin = new URL(process.argv[2] ?? "https://diarization-demo.vercel.app").origin;
const expected = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const assets = [
  "/before-sunrise.mp3",
  "/models/v1/segmentation.onnx",
  "/models/v1/embedding.onnx",
  "/models/v1/zipformer.onnx",
  "/models/v1/tokens.txt",
  "/models/v1/ort-wasm-simd-threaded.wasm",
];

async function request(path, method) {
  const response = await fetch(origin + path, {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
    headers: { "Cache-Control": "no-cache" },
  });
  if (response.status !== 200) throw Error(`${path} returned HTTP ${response.status}`);
  return response;
}

try {
  const html = await (await request("/", "GET")).text();
  const actual = html.match(/<meta name="deployment-commit" content="([0-9a-f]{40})"/)?.[1];
  if (!actual) {
    if (/<h1\b[^>]*>\s*Live diarization\s*<\/h1>/i.test(html)) {
      throw Error(
        "The legacy Live diarization homepage is still live. Check Vercel's production branch and domain assignment."
      );
    }
    throw Error(
      "Homepage has no deployment marker. Check VERCEL_GIT_COMMIT_SHA in the build environment."
    );
  }
  if (actual !== expected) throw Error(`Expected ${expected}, found ${actual} on the homepage`);
  await Promise.all(
    assets.map(async (path) => {
      const { headers } = await request(path, "HEAD");
      if (
        headers.get("content-type")?.includes("text/html") ||
        headers.get("content-length") === "0"
      ) {
        throw Error(`${path} returned HTML or an empty file`);
      }
    })
  );
  console.log(`${origin} serves ${expected} and all ${assets.length} demo assets are reachable.`);
} catch (error) {
  console.error(`${origin}: ${error.message}`, error.cause?.message ?? "");
  process.exitCode = 1;
}
