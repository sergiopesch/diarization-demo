import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

// Capture a real WebM in the browser without device permissions or an
// external media encoder. Exercise both silent audio and absent tracks.
async function video(page: Page, sound: "speech" | "mute" | "missing") {
  const encoded = await page.evaluate(async (sound) => {
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 90;
    const paint = canvas.getContext("2d")!;
    const stream = canvas.captureStream(12);
    const context = new AudioContext();
    const output = context.createMediaStreamDestination();
    const speech = context.createBufferSource();
    const response = await fetch("/before-sunrise.mp3");
    speech.buffer = await context.decodeAudioData(await response.arrayBuffer());
    const volume = context.createGain();
    volume.gain.value = sound === "speech" ? 1 : 0;
    speech.connect(volume).connect(output);
    if (sound !== "missing") stream.addTrack(output.stream.getAudioTracks()[0]);
    const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
    const parts: Blob[] = [];
    const ended = new Promise<void>((done) => {
      recorder.onstop = () => done();
    });
    recorder.ondataavailable = (e) => parts.push(e.data);
    const interval = window.setInterval(() => {
      paint.fillStyle = Math.floor(performance.now() / 100) % 2 ? "#5926ad" : "#123abb";
      paint.fillRect(0, 0, 160, 90);
    }, 65);
    await context.resume();
    recorder.start();
    speech.start();
    await new Promise((done) => window.setTimeout(done, 1700));
    recorder.stop();
    await ended;
    window.clearInterval(interval);
    stream.getTracks().forEach((t) => t.stop());
    await context.close();
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    let data = "";
    bytes.forEach((byte) => {
      data += String.fromCharCode(byte);
    });
    return btoa(data);
  }, sound);
  return { name: "interview.webm", mimeType: "video/webm", buffer: Buffer.from(encoded, "base64") };
}

async function importLink(page: Page, url: string) {
  await page.getByRole("button", { name: "Paste a link", exact: true }).click();
  await page.getByRole("textbox", { name: "Audio or video link" }).fill(url);
  await page.getByRole("button", { name: "Import media" }).click();
}

// PCM with one second of tone near the end. A wrong seek silently fails.
function longWav() {
  const rate = 8000;
  const frames = rate * 605;
  const wav = Buffer.alloc(44 + frames);
  wav.write("RIFF");
  wav.writeUInt32LE(36 + frames, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(frames, 40);
  wav.fill(128, 44);
  for (let i = 0; i < rate; i++)
    wav[44 + rate * 601 + i] = 128 + Math.round(10 * Math.sin((i * Math.PI) / 20));
  return { name: "long.wav", mimeType: "audio/wav", buffer: wav };
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Run analysis" })).toBeEnabled();
});

test("downloads direct audio with progress, previews a time fragment and keeps the old run on cancel", async ({
  page,
}) => {
  const mp3 = await readFile("public/before-sunrise.mp3");
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const server = createServer(async (_, response) => {
    response.writeHead(200, {
      "Access-Control-Allow-Origin": "*",
      "Content-Type": "audio/mpeg",
      "Content-Length": mp3.length,
    });
    response.write(mp3.subarray(0, 16384));
    await wait;
    response.end(mp3.subarray(16384));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw Error("Expected a local port");
    await importLink(page, `http://127.0.0.1:${address.port}/clip.mp3?key=private#t=3.5`);
    await expect(page.getByLabel("Import progress")).toHaveAttribute("value", "16384");
    release();
    const review = page.getByRole("dialog", { name: "Review audio" });
    await expect(review).toBeVisible();
    await expect(review).not.toContainText("private");
    await expect(review.getByLabel("Start (seconds)")).toHaveValue("3.5");
    await review.getByLabel("End (seconds)").fill("3.7");
    await expect(review.getByRole("alert")).toContainText("half a second");
    await expect(review.getByRole("button", { name: "Use selection" })).toBeDisabled();
    await review.getByLabel("End (seconds)").fill("8.5");
    await review.getByRole("button", { name: "Play selection" }).click();
    await expect(review.getByRole("button", { name: "Pause preview" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(review).toBeHidden();
    await expect(page.locator(".turn")).toHaveCount(7);
  } finally {
    release();
    server.close();
  }
});

test("a local video dropped into the studio becomes a playable PCM excerpt", async ({ page }) => {
  const file = await video(page, "speech");
  const dataTransfer = await page.evaluateHandle((base64) => {
    const data = new DataTransfer();
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    data.items.add(new File([bytes], "interview.webm", { type: "video/webm" }));
    return data;
  }, file.buffer.toString("base64"));
  await page.getByRole("main").dispatchEvent("drop", { dataTransfer });
  await dataTransfer.dispose();
  const review = page.getByRole("dialog", { name: "Review audio" });
  await expect(review.getByLabel("Video preview")).toBeVisible();
  await review.getByLabel("Adjust start").press("ArrowRight");
  await expect(review.getByLabel("Start (seconds)")).toHaveValue("0.01");
  await review.getByLabel("Start (seconds)").fill("0.25");
  await review.getByLabel("End (seconds)").fill("1.25");
  await review.getByRole("button", { name: "Use selection" }).click();
  await expect(page.getByRole("dialog", { name: "Analyze audio" })).toContainText("interview.webm");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByLabel("Seek audio")).toHaveAttribute("max", "1");
  await expect(page.locator(".source-offset")).toContainText("0.25 s");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
});

test("reviews a direct video and uses the whole clip on a phone-sized screen", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  const file = await video(page, "speech");
  const server = createServer((_, response) => {
    response.writeHead(200, { "Access-Control-Allow-Origin": "*", "Content-Type": file.mimeType });
    response.end(file.buffer);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw Error("Expected a local port");
    await importLink(page, `http://127.0.0.1:${address.port}/interview.webm`);
    const review = page.getByRole("dialog", { name: "Review audio" });
    await expect(review.getByLabel("Video preview")).toBeVisible();
    expect(await review.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await review.getByRole("button", { name: "Use selection" }).click();
    await expect(page.getByRole("dialog", { name: "Analyze audio" })).toContainText(
      "Linked media.webm"
    );
  } finally {
    server.close();
  }
});

test("a silent or video-only upload leaves the current analysis intact", async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 780 });
  for (const kind of ["mute", "missing"] as const) {
    await page.getByLabel("Audio file").setInputFiles(await video(page, kind));
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
      kind === "mute" ? "silent" : "audio track"
    );
    await expect(page.locator(".turn")).toHaveCount(7);
  }
});

test("captures only a selected passage from a long local file in real time", async ({ page }) => {
  await page.getByLabel("Audio file").setInputFiles(longWav());
  const review = page.getByRole("dialog", { name: "Review audio" });
  await expect(review).toContainText("real-time capture");
  await review.getByLabel("End (seconds)").fill("603");
  await expect(review.getByRole("alert")).toContainText("10 minutes");
  await review.getByLabel("Start (seconds)").fill("601");
  await review.getByRole("button", { name: "Capture selection" }).click();
  await expect(page.getByLabel("Capture progress")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Analyze audio" })).toContainText("long.wav");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator(".source-offset")).toContainText("601.00 s");
});

test("cancelled excerpt capture leaves the active recording and stops the stream", async ({
  page,
}) => {
  await page.evaluate(() => {
    const original = AudioContext.prototype.createMediaStreamDestination;
    AudioContext.prototype.createMediaStreamDestination = function () {
      const destination = original.call(this);
      const [track] = destination.stream.getTracks();
      Object.defineProperty(window, "excerptTrack", { value: track });
      return destination;
    };
  });
  await page.getByLabel("Audio file").setInputFiles(longWav());
  const review = page.getByRole("dialog", { name: "Review audio" });
  await review.getByRole("button", { name: "Capture selection" }).click();
  await review.getByRole("button", { name: "Cancel capture" }).click();
  await expect(page.locator(".turn")).toHaveCount(7);
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, "excerptTrack")?.readyState))
    .toBe("ended");
});
test("analyzes a direct excerpt and exports source times without passing on its private address", async ({
  page,
}) => {
  test.setTimeout(60000);
  const token = "private-example-key";
  const url = "https://media.example.test/clip.mp3?access=" + token;
  const outbound: string[] = [];
  const mp3 = await readFile("public/before-sunrise.mp3");
  await page.route(url, (route) =>
    route.fulfill({
      body: mp3,
      contentType: "audio/mpeg",
      headers: { "Access-Control-Allow-Origin": "*" },
    })
  );
  page.on("request", (request) => {
    if (
      request.url() !== url &&
      ((/^https?:/.test(request.url()) &&
        !request.url().startsWith(new URL(page.url()).origin + "/")) ||
        request.method() !== "GET")
    )
      outbound.push(request.url());
  });
  await importLink(page, url + "#t=10");
  const review = page.getByRole("dialog", { name: "Review audio" });
  await review.getByLabel("End (seconds)").fill("14");
  await review.getByRole("button", { name: "Use selection" }).click();
  await expect(page.getByLabel("Download audio")).toHaveAttribute("download", /\.wav$/);
  await page
    .getByRole("dialog")
    .getByRole("combobox", { name: "Speakers", exact: true })
    .selectOption("1");
  await page.getByLabel("Include English transcript").uncheck();
  await page.getByRole("button", { name: "Start analysis" }).click();
  await expect(page.locator(".turn").first()).toContainText("00:10", { timeout: 45000 });
  await expect(page.locator(".passage-time")).toContainText("00:10");
  await page.getByLabel("Edit turn 1", { exact: true }).click();
  const edit = page.getByRole("dialog");
  await edit.getByLabel("Start (seconds)").fill("10.25");
  await edit.getByRole("button", { name: "Save changes" }).click();
  const download = page.waitForEvent("download");
  await page.getByLabel("Export format").selectOption("json");
  const data = await readFile(await (await download).path(), "utf8");
  expect(data).not.toMatch(/private-example-key|example\.test|embedding|masks/);
  expect(JSON.parse(data)[0]).toMatchObject({ start: 10.25, sourceOffset: 10 });
  expect(outbound).toEqual([]);
});
