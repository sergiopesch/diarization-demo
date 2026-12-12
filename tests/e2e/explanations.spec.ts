import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function chooseSample(page: Page, name: string) {
  await page.goto("/");
  await expect(page.locator(".turn").first()).toBeVisible();
  const sample = page.getByRole("button", { name, exact: true });
  await sample.click();
  await expect(sample).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".result-source")).toHaveText("Reference");
}

async function selectedPassage(page: Page, number: number, speaker: number) {
  const band = page
    .getByRole("group", { name: "Waveform passages" })
    .getByRole("button")
    .nth(number - 1);
  await expect(band).toHaveAttribute("aria-current", "true");
  const turn = page.locator(".turn").nth(number - 1);
  await expect(turn).toHaveAttribute("aria-current", "true");
  await expect(turn.locator("strong")).toHaveText("Speaker " + speaker);
  await expect(page.locator(".passage-nav")).toContainText("Speaker " + speaker);
}

test("follows transcript, waveform and playable voice points without downloading models", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/(guides|models|api)\//.test(path)) requests.push(path);
  });
  await chooseSample(page, "Before sunrise");
  await page.getByRole("button", { name: /My first surprise/ }).click();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.getByRole("button", { name: "Explore saved prediction" }).click();
  await expect(page.getByRole("heading", { name: "Speaker turns", exact: true })).toBeVisible();
  await selectedPassage(page, 2, 2);

  await page.getByRole("button", { name: /^Play passage 3,/ }).click();
  await selectedPassage(page, 3, 3);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const detect = page.getByRole("button", { name: "Detect speech", exact: true });
  await detect.press("ArrowRight");
  await expect(page.getByRole("button", { name: "Compare voices", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  const points = page.getByRole("group", { name: /^Voice map/ });
  await expect(points.getByRole("button")).toHaveCount(26);
  await expect(points.locator("[aria-pressed=true]")).toHaveAccessibleName(/Speaker 3/);
  await points.getByRole("button", { name: /^Play voice point 16,/ }).click();
  await selectedPassage(page, 5, 3);
  await expect(page.getByLabel("Choose voice point")).toHaveValue("15");
  await expect
    .poll(async () => Number(await page.getByLabel("Seek audio").inputValue()))
    .toBeGreaterThan(17.5);
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  expect(Number(await page.getByLabel("Seek audio").inputValue())).toBeCloseTo(17.86, 1);
  await points.locator("[aria-pressed=true]").press("Home");
  await page.keyboard.press("Enter");
  await selectedPassage(page, 2, 2);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.locator(".turn").first().click();
  await selectedPassage(page, 1, 1);
  await expect(points.locator("[aria-pressed=true]")).toHaveAccessibleName(/Speaker 1/);
  expect(requests).toEqual(["/guides/before-sunrise.json"]);
});

test("explains the Moon café match and exports speaker edits without changing the prediction", async ({
  page,
}) => {
  await chooseSample(page, "Moon café");
  await page.getByRole("button", { name: /Compare the opening line/ }).click();
  await selectedPassage(page, 6, 1);
  await expect(page.getByLabel("Seek audio")).toHaveValue("17.32");
  await expect(page.getByRole("button", { name: /^Play comparison A,/ })).toHaveAccessibleName(
    /Speaker 1 at 00:00\.25/
  );
  await expect(page.getByRole("button", { name: /^Play comparison B,/ })).toHaveAccessibleName(
    /Speaker 1 at 00:17\.29/
  );
  await expect(page.locator(".vx-verdict")).toHaveText("Joined");
  await expect(page.locator(".vx-meter")).toContainText("Cutoff 0.50");
  await page.getByText("Decision details", { exact: true }).click();
  await expect(page.getByText("0.680722", { exact: true })).toBeVisible();
  await page.getByLabel("Next comparison").click();
  await expect(page.locator(".vx-verdict")).toHaveText("Separate");
  await page.getByLabel("Previous comparison").click();
  await expect(page.locator(".vx-meter")).toContainText("Similarity 0.681");

  const run = page.locator(".run-list [aria-pressed=true]").getByText(/% DER/);
  await expect(run).toBeVisible();
  const score = await run.innerText();
  await page.getByRole("button", { name: "Assign labels", exact: true }).click();
  await expect(page.locator(".verdict")).toContainText("3 votes");
  await expect(page.locator(".verdict")).toContainText("2 needed");
  await expect(page.getByText("A returning voice", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Rename or tag Speaker 1" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Display name").fill("Maya");
  await form.getByLabel(/Tags/).fill("Host, Menu, Host");
  await form.getByRole("button", { name: "Apply to all turns" }).click();
  await expect(page.locator(".result-source")).toHaveText("Edited");
  await expect(page.locator(".edit-note")).toContainText("original prediction");
  await expect(page.locator(".turn").filter({ hasText: "Maya" })).toHaveCount(2);
  await expect(page.locator(".turn-tags")).toHaveCount(2);
  await expect(run).toHaveText(score);
  await page.getByRole("button", { name: "Group passages", exact: true }).click();
  await expect(page.locator(".vx-meter")).toContainText("Similarity 0.681");
  await expect(page.locator(".passage-nav")).toContainText("Speaker 1");

  const download = page.waitForEvent("download");
  await page.getByLabel("Export format").selectOption("json");
  const rows = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(rows).toHaveLength(8);
  for (const index of [0, 5])
    expect(rows[index]).toMatchObject({ speaker: 1, name: "Maya", tags: ["Host", "Menu"] });
  expect(rows[1]).toMatchObject({ speaker: 2, name: "Speaker 2" });
  expect(rows[1]).not.toHaveProperty("tags");
  await page.getByRole("button", { name: /Earlier match/ }).click();
  await expect(page.locator(".turn").first()).toHaveAttribute("aria-current", "true");
  await page.getByRole("button", { name: /Return to passage/ }).click();
  await expect(page.locator(".turn").nth(5)).toHaveAttribute("aria-current", "true");
  // User edits apply to this saved prediction only.
  await page.getByLabel("Selected run").selectOption({ label: "Sample reference" });
  await expect(page.locator(".result-source")).toHaveText("Reference");
  await expect(page.locator(".turn").nth(5)).toContainText("And what do we call this place?");
  await expect(page.locator(".turn-tags")).toHaveCount(0);
  await page.getByRole("button", { name: "View latest prediction" }).click();
  await expect(page.locator(".turn-tags")).toHaveCount(2);
  await expect(run).toHaveText(score);
});

test("scrubs both voices in Wrong address on a narrow screen with reduced motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await chooseSample(page, "Wrong address");
  await page.getByRole("button", { name: /Inspect the interruption/ }).click();
  const slider = page.getByRole("slider", { name: "Scrub interruption" });
  await expect(slider).toHaveValue("6.8");
  await expect(page.locator(".interruption")).toContainText("covers the entire");
  const lanes = page.locator(".overlap-row");
  for (const time of [6.6, 6.8, 7]) {
    await slider.fill(String(time));
    await expect(page.getByLabel("Scrub speech detection")).toHaveAttribute(
      "aria-valuetext",
      "00:0" + time.toFixed(2)
    );
    await expect(page.locator(".scan-labels [data-active=true]")).toHaveText("Overlap");
    await expect(lanes.nth(0)).toContainText("Reference · 2");
    await expect(lanes.nth(1)).toContainText("Prediction · 2");
  }
  // The prediction extends slightly beyond the annotated interruption.
  await slider.fill("7.03");
  await expect(lanes.nth(0)).toContainText("Reference · 1");
  await expect(lanes.nth(1)).toContainText("Prediction · 2");
  await slider.press("End");
  await expect(lanes.nth(1)).toContainText("Prediction · 1");
  await expect(page.locator(".scan-labels [data-active=true]")).toHaveText("Speech");
  for (const step of ["Detect speech", "Compare voices", "Group passages", "Assign labels"]) {
    const button = page.getByRole("button", { name: step, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360
    );
  }
  await expect(page.locator(".ballot[data-vote=true]").first()).toHaveCSS("animation-name", "none");
});
