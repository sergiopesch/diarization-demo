import { expect, test } from "@playwright/test";

test("explores the measured cutoff curve without changing the original prediction", async ({
  page,
}) => {
  const models: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/models/")) models.push(r.url());
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Experiment lab", exact: true }).click();
  await page.getByRole("button", { name: "Tune groups", exact: true }).click();

  const chart = page.getByRole("region", { name: "Cutoff comparison" });
  const bars = chart.getByRole("button", { name: /^Cutoff / });
  const slider = page.getByRole("slider", { name: "Similarity cutoff" });
  await expect(bars).toHaveCount(15);
  await expect(bars.nth(6)).toHaveAccessibleName(/0\.50.*3 speakers.*7 passages.*1\.08%\sDER/);
  await expect(bars.nth(6)).toHaveAttribute("aria-pressed", "true");
  await expect(slider).toHaveValue("0.5");
  await bars.nth(6).press("ArrowLeft");
  await expect(bars.nth(5)).toBeFocused();
  await bars.nth(5).press("Home");
  await expect(bars.first()).toBeFocused();
  await bars.first().press("End");
  await expect(bars.last()).toBeFocused();
  await bars.last().press("ArrowLeft");
  await expect(bars.nth(13)).toBeFocused();
  await expect(slider).toHaveValue("0.5");
  await bars.nth(13).press("Enter");
  await expect(slider).toHaveValue("0.85");
  await expect(bars.nth(13)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".tune-preview .mini-lane")).toHaveCount(4);

  await page.setViewportSize({ width: 360, height: 800 });
  await bars.nth(3).click();
  await expect(slider).toHaveValue("0.35");
  await expect(page.locator(".tune-preview .mini-lane")).toHaveCount(2);
  await expect(chart).toContainText("2 speakers");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await slider.fill("0.62");
  await expect(chart.locator('[aria-pressed="true"]')).toHaveCount(0);
  await expect(chart).toContainText("Between tested cutoffs");
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(bars.nth(6)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".turn")).toHaveCount(7);
  expect(models).toEqual([]);
});

test("makes a long comparison opt-in, cancellable and restartable", async ({ page }) => {
  // Simulate a long recording by adding silence after the real guide windows.
  await page.route("**/guides/before-sunrise*.json", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    (json.evidence ?? json).duration = 120;
    await route.fulfill({ response, json });
  });
  // Hold the first comparison to avoid racing a fast desktop worker. All
  // other worker messages, including the restart, run on the actual models'
  // saved comparisons.
  await page.addInitScript(() => {
    let hold = true;
    Worker.prototype.postMessage = new Proxy(Worker.prototype.postMessage, {
      apply(send, worker, args) {
        if (hold && args[0]?.cache && "reference" in args[0]) {
          hold = false;
          return;
        }
        return Reflect.apply(send, worker, args);
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Experiment lab", exact: true }).click();
  await page.getByRole("button", { name: "Tune groups", exact: true }).click();
  const chart = page.getByRole("region", { name: "Cutoff comparison" });
  const start = chart.getByRole("button", { name: "Compare cutoffs" });
  const bars = chart.getByRole("button", { name: /^Cutoff / });
  await expect(start).toBeVisible();
  await expect(bars).toHaveCount(0);
  await start.click();
  await chart.getByRole("button", { name: "Cancel comparison" }).click();
  await expect(start).toBeVisible();
  await start.click();
  await expect(bars).toHaveCount(15);
});
