// Stage verified static assets at build time. Clients only need this origin.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const output = "public/models/v1";
const releases = "https://github.com/k2-fsa/sherpa-onnx/releases/download/";
const segmentation = "sherpa-onnx-pyannote-segmentation-3-0";
const asr = "sherpa-onnx-zipformer-ctc-en-2023-10-02";
const embedding = "wespeaker_en_voxceleb_resnet34_LM.onnx";
const bundles = [
  {
    path: "speaker-segmentation-models/" + segmentation + ".tar.bz2",
    sha: "24615ee884c897d9d2ba09bb4d30da6bb1b15e685065962db5b02e76e4996488",
    files: [
      [
        segmentation + "/model.onnx",
        "segmentation.onnx",
        "220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079",
      ],
    ],
  },
  {
    // The release tag is spelled this way upstream.
    path: "speaker-recongition-models/" + embedding,
    files: [
      [
        embedding,
        "embedding.onnx",
        "ce2c5db3fb2c438f1d58de35577c951bc27ea0d41ef74968de4a480a1a59e39b",
      ],
    ],
  },
  {
    path: "asr-models/" + asr + ".tar.bz2",
    sha: "8e695f9e6609f82d826742f71bbb6c4693950abdb5f06f6938a1dbaa0dcdb60e",
    files: [
      [
        asr + "/model.int8.onnx",
        "zipformer.onnx",
        "dc67cb957de8685201fe6a2858fe9f82ed8c8b5799742fbec564bc0889b57be8",
      ],
      [
        asr + "/tokens.txt",
        "tokens.txt",
        "49e3c2646595fd907228b3c6787069658f67b17377c60aeb8619c4551b2316fb",
      ],
    ],
  },
];

async function matches(file, expected) {
  const hash = createHash("sha256");
  try {
    for await (const bytes of createReadStream(file)) hash.update(bytes);
    return hash.digest("hex") === expected;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

await mkdir(output, { recursive: true });
const wasm = "ort-wasm-simd-threaded.wasm";
await copyFile(join("node_modules/onnxruntime-web/dist", wasm), join(output, wasm));
for (const { path, sha, files } of bundles) {
  const ready = await Promise.all(files.map(([, name, hash]) => matches(join(output, name), hash)));
  if (ready.every(Boolean)) continue;
  const dir = await mkdtemp(join(tmpdir(), "speaker-models-"));
  try {
    const source = join(dir, path.split("/").pop());
    console.log("Preparing", path);
    execFileSync(
      "curl",
      ["-fsSL", "--retry", "2", "--max-time", "300", "-o", source, releases + path],
      { stdio: "inherit" }
    );
    if (sha) {
      if (!(await matches(source, sha))) throw Error("Archive checksum mismatch: " + path);
      execFileSync("tar", ["-xjf", source, "-C", dir, ...files.map(([file]) => file)]);
    }
    for (const [file, name, hash] of files) {
      if (!(await matches(join(dir, file), hash))) throw Error("Model checksum mismatch: " + file);
      await copyFile(join(dir, file), join(output, name));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
