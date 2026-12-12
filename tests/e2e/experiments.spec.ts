import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function example(page: Page, name: string) {
  const button = page.getByRole("button", { name, exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".turn").first()).toBeVisible();
}

test("keeps the project name and shows the reference samples without loading models", async ({
  page,
}) => {
  const downloads: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/models/")) downloads.push(r.url());
  });
  await page.goto("/");
  await expect(page).toHaveTitle("Diarization Demo");
  await expect(page.locator(".brand")).toHaveText("Diarization Demo");
  await example(page, "Wrong address");
  await expect(page.locator(".turn")).toHaveCount(8);
  await expect(page.locator(".voice")).toHaveCount(2);
  expect(
    await page
      .locator(".bands span")
      .evaluateAll(
        (spans) =>
          new Set(spans.map((el) => el.getAttribute("style")?.match(/top: ([^;]+)/)?.[1])).size
      )
  ).toBeGreaterThan(1);
  await example(page, "Moon café");
  await expect(page.locator(".voice")).toHaveCount(4);
  await page.getByRole("button", { name: "Search turns" }).click();
  await page.getByLabel("Search transcript").fill("flying");
  await expect(page.locator(".turn")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(".turn")).toHaveCount(8);
  expect(downloads).toEqual([]);
});

test("edits a turn, exports subtitles and preserves edits when switching samples", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Edit turn 1", { exact: true }).click();
  const form = page.getByRole("dialog");
  await form.getByRole("combobox", { name: "Speaker", exact: true }).selectOption("2");
  await form.getByLabel("Transcript").fill("Edited words");
  await form.getByLabel("Start (seconds)").fill("9");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await form.getByLabel("Start (seconds)").fill("0.5");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".turn strong").first()).toHaveText("Speaker 2");
  const pending = page.waitForEvent("download");
  await page.getByLabel("Export format").selectOption("vtt");
  const data = await readFile(await (await pending).path(), "utf8");
  expect(data).toContain("WEBVTT");
  expect(data).toContain("00:00:00.500");
  expect(data).toContain("Edited words");
  await example(page, "Moon café");
  await example(page, "Before sunrise");
  await expect(page.locator(".turn").first()).toContainText("Edited words");
  await page.getByRole("button", { name: "Reset edits" }).click();
  await expect(page.locator(".turn").first()).toContainText("Welcome back");
});

test("compares both real modes against the overlapping sample", async ({ page }) => {
  test.setTimeout(125000);
  const downloads: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/models/")) downloads.push(r.url());
  });
  await page.goto("/");
  await example(page, "Wrong address");
  await page.getByRole("button", { name: "Run analysis" }).click();
  await page.getByRole("button", { name: "Fast", exact: true }).click();
  await page.getByLabel("Include English transcript").uncheck();
  await page.getByRole("button", { name: "Compare both modes" }).click();
  await expect(page.locator(".run-list button")).toHaveCount(3, { timeout: 110000 });
  await expect(page.locator(".run-list")).toBeVisible();
  await expect(page.locator(".run-list")).toContainText("DER");
  await expect(page.locator(".turn strong")).toHaveText(
    [1, 2, 1, 2, 1, 2, 1, 2].map((i) => "Speaker " + i)
  );
  expect(downloads.some((url) => /zipformer|tokens/.test(url))).toBe(false);
  const pending = page.waitForEvent("download");
  await page.getByLabel("Download comparison").click();
  const report = JSON.parse(await readFile(await (await pending).path(), "utf8"));
  expect(report.rows.map((r: { settings: { mode: string } }) => r.settings.mode)).toEqual([
    "fast",
    "accurate",
  ]);
  expect(JSON.stringify(report)).not.toMatch(/evidence|masks|points|embedding|regions/i);
  await page.getByRole("button", { name: "Inspect 6.8 s" }).click();
  await expect(page.locator(".scan-labels [data-active=true]")).toHaveText("Overlap");
  await expect(page.locator(".overlap-row").last()).toContainText("Prediction · 2");
  await page.getByRole("button", { name: "Compare voices", exact: true }).click();
  const accurateCount = await page.locator(".vx-plane button").count();
  await page.locator(".run-list button").nth(1).click();
  expect(await page.locator(".vx-plane button").count()).toBeGreaterThan(0);
  expect(await page.locator(".vx-plane button").count()).toBeLessThan(accurateCount);
  expect(report.rows[0].score.der).toBeLessThan(20);
  expect(report.rows[0].settings.timings.speakersMs).toBeGreaterThan(0);
  await page.getByRole("button", { name: /Sample.*Reference/ }).click();
  await expect(page.locator(".turn").first()).toContainText("movie");
  await page.locator(".run-list button").last().click();
  await expect(page.getByRole("heading", { name: "Speaker turns" })).toBeVisible();
});

test("uses only segmentation for one speaker and scores local files using an RTTM", async ({
  page,
}) => {
  test.setTimeout(90000);
  const downloads: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/models/")) downloads.push(r.url());
  });
  await page.goto("/");
  await expect(page.getByText("7 turns")).toBeVisible();
  await page.getByLabel("Audio file").setInputFiles("public/quick-exchange.mp3");
  await page
    .getByRole("dialog")
    .getByRole("combobox", { name: "Speakers", exact: true })
    .selectOption("1");
  await page.getByLabel("Include English transcript").uncheck();
  await page.getByRole("button", { name: "Start analysis" }).click();
  await expect(page.locator(".voice")).toHaveCount(1, { timeout: 75000 });
  expect(downloads.some((url) => /embedding|zipformer|tokens/.test(url))).toBe(false);
  await page.getByRole("button", { name: "Compare voices", exact: true }).click();
  await expect(page.locator(".vx-skip")).toContainText("One speaker selected");
  await page.getByRole("button", { name: "Group passages", exact: true }).click();
  await expect(page.locator(".vx-skip")).toContainText("skipped voice embeddings");
  await page.getByRole("button", { name: "Assign labels", exact: true }).click();
  await expect(page.locator(".appearances button")).toHaveCount(1);
  await page.getByLabel("RTTM reference").setInputFiles({
    name: "reference.rttm",
    mimeType: "text/plain",
    buffer: Buffer.from("SPEAKER clip 1 0.0 21 <NA> <NA> Person <NA> <NA>"),
  });
  await expect(page.locator(".run-list")).toContainText("DER");
  await page.getByLabel("Remove reference").click();
  await expect(page.locator(".run-list")).not.toContainText("DER");
});

test("keeps playback and the editor within narrow viewports", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("7 turns")).toBeVisible();
  for (const width of [320, 375, 430, 770, 1024]) {
    await page.setViewportSize({ width, height: 740 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width
    );
    await page.getByRole("button", { name: "Run analysis" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(
      await page.locator("dialog[open]").evaluate((el) => el.scrollWidth - el.clientWidth)
    ).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
  }
});

test("explains a reordered turn using the unedited prediction", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explain passage 2", exact: true }).click();
  await expect(page.locator(".passage-nav")).toContainText("Speaker 2");
  await expect(page.locator(".hood-tabs [aria-pressed=true]")).toBeFocused();
  await page.getByRole("button", { name: "Edit turn 2", exact: true }).click();
  const edit = page.getByRole("dialog");
  await edit.getByRole("combobox").selectOption("3");
  await edit.getByLabel("Start (seconds)").fill("29");
  await edit.getByLabel("End (seconds)").fill("30");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("button", { name: "Explain passage 7", exact: true }).click();
  await expect(page.locator(".turn").last()).toHaveAttribute("aria-current", "true");
  await expect(page.locator(".passage-nav")).toContainText("Speaker 2");
  await expect(page.locator(".passage-time")).toContainText("00:04");
  await expect(page.locator(".edit-note")).toContainText("00:29.00 – 00:30.00, Speaker 3");
});
