import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { examples } from "../../src/lib/browser/demo";
import { scoreTurns } from "../../src/lib/browser/score";

function watchModels(page: Page) {
  const files = new Set<string>();
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.includes("/models/")) files.add(path.split("/").pop()!);
  });
  return files;
}

test("previews both mixes locally and respects overlap already in a sample", async ({ page }) => {
  const files = watchModels(page);
  await page.setViewportSize({ width: 390, height: 820 });
  await page.goto("/");
  await page.getByRole("button", { name: "Experiment lab", exact: true }).click();
  const original = page.getByRole("button", { name: "A Original", exact: true });
  const mix = page.getByRole("button", { name: "B Test mix", exact: true });
  const sync = page.getByRole("checkbox", { name: "Sync playback" });
  await expect(sync).toBeChecked();
  await page.getByLabel("Preview original from").click();
  await expect(original).toHaveAttribute("aria-pressed", "true");
  await mix.click();
  await expect(mix).toHaveAttribute("aria-pressed", "true");
  await expect(original).toHaveAttribute("aria-pressed", "false");
  await mix.click();
  await expect(mix).toHaveAttribute("aria-pressed", "false");
  expect(Number(await page.getByLabel("Preview test mix from").inputValue())).toBeGreaterThan(1);
  await sync.press("Space");
  await expect(page.getByLabel("Preview original from")).toHaveValue("0");

  const noise = page.getByRole("slider", { name: "Background noise" });
  await noise.press("Home");
  await expect(noise).toHaveAttribute("aria-valuetext", "Off");
  await expect(page.getByRole("button", { name: "Analyze test mix" })).toBeDisabled();
  await page.getByRole("button", { name: "Reset test settings" }).click();
  await expect(page.getByRole("button", { name: "Analyze test mix" })).toBeEnabled();
  const overlapping = page.getByRole("button", { name: "Wrong address", exact: true });
  await overlapping.click();
  await expect(overlapping).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Experiment lab" }).click();
  await expect(page.getByRole("slider", { name: "Speech overlap" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Analyze test mix" })).toBeEnabled();
  expect(files.size).toBe(0);
});

test("scores the analyzed mix against the moved handoffs and preserves original edits", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const files = watchModels(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Experiment lab", exact: true }).click();
  await page.getByLabel("Edit turn 1", { exact: true }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Transcript").fill("Only on my original");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".turn").first()).toContainText("Only on my original");

  const noise = page.getByRole("slider", { name: "Background noise" });
  const oldLevel = await noise.inputValue();
  await noise.press("ArrowRight");
  await expect(noise).not.toHaveValue(oldLevel);
  const overlap = page.getByRole("slider", { name: "Speech overlap" });
  await overlap.fill("300");
  const room = page.getByRole("checkbox", { name: "Room echo" });
  await room.check();
  await expect(room).toBeChecked();
  const analyze = page.getByRole("button", { name: "Analyze test mix" });
  await expect(analyze).toBeEnabled();
  const originalDuration = Number(
    await page.getByLabel("Preview original from").getAttribute("max")
  );
  const mixDuration = Number(await page.getByLabel("Preview test mix from").getAttribute("max"));
  expect(mixDuration).toBeLessThan(originalDuration);
  expect(files.size).toBe(0);

  await analyze.click();
  await expect(page.getByRole("button", { name: "Download comparison" })).toBeVisible({
    timeout: 95_000,
  });
  expect(files.has("segmentation.onnx")).toBe(true);
  expect(files.has("embedding.onnx")).toBe(true);
  expect(files.has("zipformer.onnx")).toBe(false);
  expect(files.has("tokens.txt")).toBe(false);
  const reportDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download comparison" }).click();
  const report = JSON.parse(await readFile(await (await reportDownload).path(), "utf8"));
  expect(report.duration).toBeCloseTo(mixDuration, 3);
  expect(report.rows[0].settings).toMatchObject({
    mode: "accurate",
    speakers: 0,
    transcript: false,
  });
  const turnsDownload = page.waitForEvent("download");
  await page.getByLabel("Export format").selectOption("json");
  const predicted = JSON.parse(await readFile(await (await turnsDownload).path(), "utf8"));

  // Reconstruct the requested 300 ms overlaps independently of the mixer.
  // A comparison against the unmodified sample would give a different DER.
  const original = examples[0].turns;
  let next = original[0].start;
  const shifted = original.map((turn) => {
    const start = next;
    const end = start + (turn.end - turn.start);
    next = end - 0.3;
    return { ...turn, start, end };
  });
  const expected = scoreTurns(shifted, predicted).der;
  expect(report.rows[0].score.der).toBeCloseTo(expected, 5);
  expect(report.rows[0].score.der).not.toBeCloseTo(scoreTurns(original, predicted).der, 3);
  const comparison = page.getByRole("region", { name: "Diarization error analysis" });
  await expect(comparison.getByRole("button", { name: /Diarization error/ })).toContainText(
    expected.toFixed(1) + "%"
  );
  await page.getByRole("button", { name: "Original", exact: true }).click();
  await expect(page.locator(".turn").first()).toContainText("Only on my original");
  expect(Number(await page.getByLabel("Seek audio").getAttribute("max"))).toBeCloseTo(
    originalDuration,
    3
  );
});
