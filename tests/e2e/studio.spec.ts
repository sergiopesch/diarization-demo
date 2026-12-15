import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

test(
  "seeks, filters, renames and exports the three-voice example",
  { tag: "@smoke" },
  async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /My first surprise/ }).click();
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    expect(Number(await page.getByLabel("Seek audio").inputValue())).toBeGreaterThan(4);
    await page.getByLabel("Filter by Speaker 1").click();
    await expect(page.locator(".turn")).toHaveCount(3);
    const wav = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download these turns (.wav)" }).click();
    const clip = await readFile(await (await wav).path());
    expect(clip.toString("ascii", 0, 4)).toBe("RIFF");
    expect(clip.readUInt32LE(24)).toBe(16000);
    expect(clip.readUInt32LE(40)).toBe(clip.length - 44);
    await page.getByLabel("Rename Speaker 1").click();
    await page.getByLabel("Name for speaker 1").fill("Host");
    await page.getByLabel("Name for speaker 1").press("Enter");
    await expect(page.locator(".turn strong").first()).toHaveText("Host");
    await page.getByText("Show all", { exact: true }).click();
    await expect(page.locator(".turn")).toHaveCount(7);
    const download = page.waitForEvent("download");
    await page.getByLabel("Export format").selectOption("json");
    const entries = JSON.parse(await readFile(await (await download).path(), "utf8"));
    expect(entries).toHaveLength(7);
    expect(entries[6].name).toBe("Host");
  }
);

test(
  "runs actual ONNX inference on an uploaded MP3 without submitting audio",
  { tag: "@smoke" },
  async ({ page, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    test.setTimeout(150_000);
    const requests: string[] = [];
    const models = new Set<string>();
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.includes("/models/")) models.add(url.pathname.split("/").pop()!);
      if (
        url.pathname.startsWith("/api/") ||
        request.method() === "POST" ||
        (url.origin !== origin && url.protocol.startsWith("http"))
      ) {
        requests.push(request.method() + " " + request.url());
      }
    });
    await page.goto("/");
    await expect(page.getByText("7 turns")).toBeVisible();
    await page.getByLabel("Audio file").setInputFiles("public/before-sunrise.mp3");
    await page.getByRole("button", { name: "Start analysis" }).click();
    await expect(page.getByText("7 turns")).toBeVisible({ timeout: 130_000 });
    expect(await page.locator(".turn strong").allTextContents()).toEqual(
      [1, 2, 3, 1, 3, 2, 1].map((n) => "Speaker " + n)
    );
    await expect(page.locator(".turn").nth(1)).toContainText(/birds/i);
    expect(models).toEqual(
      new Set([
        "segmentation.onnx",
        "embedding.onnx",
        "ort-wasm-simd-threaded.wasm",
        "zipformer.onnx",
        "tokens.txt",
      ])
    );
    expect(requests).toEqual([]);
  }
);

test("cancels analysis, recovers from an unreadable file and keeps the current audio", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Run analysis" }).click();
  await page.getByLabel("Include English transcript").uncheck();
  await page.getByRole("button", { name: "Start analysis" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page
    .getByLabel("Audio file")
    .setInputFiles({ name: "broken.wav", mimeType: "audio/wav", buffer: Buffer.from("broken") });
  await expect(page.getByRole("main").getByRole("alert")).toContainText("decode");
  await expect(page.getByText("7 turns")).toBeVisible();
});

for (const source of ["Microphone", "Tab or system audio"]) {
  test(`records and decodes ${source} locally`, async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => {
      const stream = async () => {
        const ctx = new AudioContext();
        const out = ctx.createMediaStreamDestination();
        const voice = ctx.createBufferSource();
        voice.buffer = await ctx.decodeAudioData(
          await (await fetch("/before-sunrise.mp3")).arrayBuffer()
        );
        voice.connect(out);
        await ctx.resume();
        voice.start();
        return out.stream;
      };
      Object.defineProperty(navigator, "mediaDevices", {
        value: { getUserMedia: stream, getDisplayMedia: stream },
      });
    });
    await page.getByRole("button", { name: "Record" }).click();
    await page.getByRole("button", { name: source, exact: true }).click();
    await page.getByRole("button", { name: /Stop 00:0[1-9]/ }).click();
    await expect(page.getByRole("dialog")).toContainText(
      source === "Microphone" ? "Microphone recording" : "Tab recording"
    );
    await page.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  });
}
