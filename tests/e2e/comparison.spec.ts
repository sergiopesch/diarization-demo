import { expect, test, type Page } from "@playwright/test";

async function openLab(page: Page, name = "Moon café") {
  await page.goto("/");
  await expect(page.locator(".turn").first()).toBeVisible();
  const sample = page.getByRole("button", { name, exact: true });
  await sample.click();
  await expect(sample).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Experiment lab", exact: true }).click();
}

test("locates, filters and plays actual differences against the Moon café reference", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(new URL(request.url()).pathname));
  await openLab(page);
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  const chart = page.getByRole("region", { name: "Diarization error analysis" });
  await expect(chart.getByRole("button", { name: /^Diarization error/ })).toContainText("1.1%");
  await expect(chart.getByRole("button", { name: /^Missed speech/ })).toContainText("175 ms");
  await expect(chart.getByRole("button", { name: /^False alarms/ })).toContainText("66 ms");
  await expect(chart.getByRole("button", { name: /^Wrong speaker/ })).toBeDisabled();
  await expect(chart.getByRole("button", { name: /^Inspect / })).toHaveCount(16);
  const choice = chart.getByLabel("Choose difference");
  const clock = page.getByLabel("Seek audio", { exact: true });
  await chart.getByRole("button", { name: /^False alarms/ }).click();
  await expect(chart.getByRole("button", { name: /^Inspect / })).toHaveCount(6);
  await expect(choice).toHaveValue("0");
  const marker = chart.getByRole("button", { name: "Inspect False alarms at 00:07.662" });
  await marker.press("ArrowRight");
  await expect(choice).toHaveValue("1");
  await expect(clock).toHaveValue("14.54");
  await marker.click();
  await expect(choice).toHaveValue("0");
  await expect(clock).toHaveValue("7.66");
  await chart.getByRole("button", { name: "Zoom in" }).click();
  const row = chart.getByRole("slider", { name: /^Scrub reference/ });
  expect(Number(await row.getAttribute("min"))).toBeCloseTo(6.162, 3);
  expect(Number(await row.getAttribute("max"))).toBeCloseTo(9.192, 3);
  await row.press("Home");
  await expect(clock).toHaveValue("6.16");
  await chart.getByRole("button", { name: "Jump to difference start" }).click();
  await expect(clock).toHaveValue("7.66");
  await chart.getByRole("button", { name: "Play with context" }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  expect(Number(await clock.inputValue())).toBeCloseTo(9.19, 1);
  await chart.getByRole("button", { name: "Full clip" }).click();
  await chart.getByRole("button", { name: /^Missed speech/ }).click();
  await expect(chart.getByRole("button", { name: /^Inspect / })).toHaveCount(10);
  await choice.selectOption("0");
  await expect(clock).toHaveValue("0.24");
  expect(requests).toContain("/guides/roundtable.json");
  expect(requests.filter((path) => /^\/(models|api)\//.test(path))).toEqual([]);
});

test("shows both overlapping speakers when one voice drops out", async ({ page }) => {
  await openLab(page, "Wrong address");
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  const chart = page.getByRole("region", { name: "Diarization error analysis" });
  await chart.getByRole("button", { name: /^Missed speech/ }).click();
  await chart.getByRole("button", { name: "Inspect Missed speech at 00:16.923" }).click();
  const detail = chart.getByRole("complementary");
  await expect(detail).toContainText("171 ms");
  await expect(detail.locator(".cmp-voices").first().locator(".cmp-speaker")).toHaveText([
    "S1",
    "S2",
  ]);
  await expect(detail.locator(".cmp-voices").last().locator(".cmp-speaker")).toHaveText(["S1"]);
  await expect(chart.getByRole("slider", { name: /^Scrub reference/ })).toHaveAttribute(
    "aria-valuetext",
    /Speaker 2, Speaker 1/
  );
  await expect(chart.getByRole("slider", { name: /^Scrub prediction/ })).toHaveAttribute(
    "aria-valuetext",
    "00:16.923, Speaker 1"
  );
});

test("distinguishes reference errors from disagreement between two runs on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openLab(page);
  await page.getByRole("button", { name: "Tune groups", exact: true }).click();
  await page.getByLabel("Grouping speaker count").selectOption("1");
  await page.getByRole("button", { name: "Keep as new run" }).click();
  const baseline = page.getByRole("combobox", { name: "Baseline", exact: true });
  const reference = page.getByRole("region", { name: "Diarization error analysis" });
  await reference.getByRole("button", { name: /^Wrong speaker/ }).click();
  await expect(reference.getByRole("complementary")).toContainText("Wrong speaker");
  await reference.getByText("How speakers align").click();
  // The longest total activity belongs to speaker 2 and matches the one
  // remaining speaker regardless of the label number in the tuned run.
  const pair = reference.getByRole("table").getByRole("row").nth(1);
  await expect(pair.getByRole("cell").nth(0)).toHaveText("S2");
  await expect(pair.getByRole("cell").nth(1)).toHaveText("S1");
  await expect(reference.getByRole("cell", { name: "Unpaired" })).toHaveCount(3);

  await baseline.selectOption({ label: "Saved · Accurate" });
  const comparison = page.getByRole("region", { name: "Run disagreement analysis" });
  await expect(comparison.getByRole("button", { name: /^Disagreement/ })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await expect(comparison).not.toContainText(
    /Diarization error|Wrong speaker|Missed speech|False alarms/
  );
  await comparison.getByRole("button", { name: /^Different speaker/ }).click();
  await expect(comparison.getByRole("complementary")).toContainText("Different speaker");
  await comparison.getByLabel("Choose difference").selectOption("0");
  await comparison.getByRole("button", { name: "Next difference" }).click();
  await expect(comparison.getByLabel("Choose difference")).toHaveValue("1");
  await comparison.getByRole("button", { name: "Zoom in" }).click();
  expect(await comparison.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});
