import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("regroups a private upload using live voice matches and original word timings", async ({
  page,
}) => {
  test.setTimeout(165_000);
  await page.goto("/");
  await expect(page.locator(".turn")).toHaveCount(7);
  const models: string[] = [];
  const unexpected: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/models/")) models.push(url.pathname.split("/").pop()!);
    if (
      url.pathname.startsWith("/api/") ||
      url.pathname.startsWith("/guides/") ||
      (url.protocol.startsWith("http") && !["localhost", "127.0.0.1"].includes(url.hostname))
    )
      unexpected.push(url.pathname);
  });

  await page.getByLabel("Audio file").setInputFiles({
    name: "private-recording.mp3",
    mimeType: "audio/mpeg",
    buffer: await readFile("public/quick-exchange.mp3"),
  });
  await page.getByLabel("Include English transcript").check();
  await page.getByRole("button", { name: "Start analysis" }).click();
  const words = page.locator(".turn .words");
  await expect(words).toHaveCount(8, { timeout: 135_000 });
  const original = await words.allTextContents();
  expect(original[0]).toMatch(/movie/i);
  expect(models).toEqual(
    expect.arrayContaining(["segmentation.onnx", "embedding.onnx", "zipformer.onnx", "tokens.txt"])
  );
  const loaded = models.slice();

  // Make any second inference fail even if the first request primed the HTTP cache.
  await page.route("**/models/**", (route) => route.abort());
  await expect(page.getByRole("button", { name: "Under the hood", exact: true })).toHaveAttribute(
    "aria-expanded",
    "true"
  );
  await page.getByRole("button", { name: "Experiment lab" }).click();
  const count = page.getByRole("combobox", { name: "Grouping speaker count" });
  const cutoff = page.getByRole("slider", { name: "Similarity cutoff" });
  const lanes = page.locator(".tune-preview .mini-lane");
  const keep = page.getByRole("button", { name: "Keep as new run" });
  const runs = page.locator(".run-list button");
  await expect(cutoff).toBeEnabled();
  await expect(lanes).toHaveCount(2);
  await expect(keep).toBeDisabled();

  await cutoff.fill("0.85");
  await expect(lanes).toHaveCount(3);
  await expect(keep).toBeEnabled();
  await expect(runs).toHaveCount(1);
  await expect(words).toHaveText(original);
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(cutoff).toHaveValue("0.5");
  await expect(lanes).toHaveCount(2);
  await expect(keep).toBeDisabled();

  await count.selectOption("1");
  await expect(lanes).toHaveCount(1);
  await keep.click();
  await expect(runs).toHaveCount(2);
  await expect(runs.last()).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".turn strong")).toHaveText(["Speaker 1", "Speaker 1"]);
  const combined = await words.allTextContents();
  // The interruption is now part of one long passage. All recognized words
  // must occur once, with only sentence-initial capitalization changing.
  expect(combined.map((line) => line.toLowerCase())).toEqual([
    original.slice(0, 7).join(" ").toLowerCase(),
    original[7].toLowerCase(),
  ]);

  const exportTurns = page.waitForEvent("download");
  await page.getByLabel("Export format").selectOption("json");
  const turns = JSON.parse(await readFile(await (await exportTurns).path(), "utf8"));
  expect(turns).toEqual(
    combined.map((text) => ({
      speaker: 1,
      name: "Speaker 1",
      start: expect.any(Number),
      end: expect.any(Number),
      text,
    }))
  );
  const exportHistory = page.waitForEvent("download");
  await page.getByLabel("Download comparison").click();
  const history = await readFile(await (await exportHistory).path(), "utf8");
  const { rows } = JSON.parse(history);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({ detectedSpeakers: 2, settings: { transcript: true } });
  expect(rows[1]).toMatchObject({
    detectedSpeakers: 1,
    tuning: { baseId: rows[0].id, speakers: 1 },
  });
  expect(history).not.toMatch(
    /"(?:cache|embeddings?|vectors?|buffer|samples|words|coverage|windows|masks|regions|points|evidence)":/i
  );
  await runs.first().click();
  await expect(words).toHaveText(original);
  await expect(runs.first()).toHaveAttribute("aria-pressed", "true");
  expect(models).toEqual(loaded);
  expect(unexpected).toEqual([]);
});
