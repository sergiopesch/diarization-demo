import { expect, test } from "@playwright/test";

test("merges duplicates on a phone viewport and restores edits without altering scores", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore saved prediction" }).click();
  const score = page.locator(".run-list [aria-pressed=true]").getByText(/% DER/);
  const originalScore = await score.innerText();
  await page.getByLabel("Tag Speaker 1", { exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Display name").fill("Producer");
  await dialog.getByLabel(/Tags/).fill("Music, Guest");
  await dialog.getByRole("button", { name: "Apply to all turns" }).click();
  await page.getByLabel("Tag Speaker 2", { exact: true }).click();
  await dialog.getByLabel("Display name").fill("Host");
  await dialog.getByLabel(/Tags/).fill("Host, Music");
  await dialog.getByRole("button", { name: "Apply to all turns" }).click();
  await page.getByRole("button", { name: "Merge speakers", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText(
    "3 turns from Producer will move to Host."
  );
  await dialog.getByLabel("Swap speakers").click();
  await expect(dialog.getByRole("status")).toContainText(
    "2 turns from Host will move to Producer."
  );
  await dialog.getByLabel("Source speaker").selectOption("1");
  await expect(dialog.getByLabel("Target speaker")).toHaveValue("2");
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await dialog.getByRole("button", { name: "Merge speakers" }).click();
  await expect(page.locator(".voice")).toHaveCount(2);
  await expect(page.locator(".turn strong").getByText("Host", { exact: true })).toHaveCount(5);
  await expect(page.locator(".turn-tags").first().locator("span")).toHaveText([
    "Host",
    "Music",
    "Guest",
  ]);
  await expect(score).toHaveText(originalScore);
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await undo.click();
  await expect(page.locator(".voice")).toHaveCount(3);
  await expect(page.locator(".turn strong").first()).toHaveText("Producer");
  await page.keyboard.press("Control+Shift+z");
  await expect(page.locator(".voice")).toHaveCount(2);
  await page.keyboard.press("Control+z");
  await expect(page.locator(".voice")).toHaveCount(3);
  await page.getByRole("button", { name: "Reset edits" }).click();
  await expect(page.locator(".turn strong").first()).toHaveText("Speaker 1");
  await undo.click();
  await expect(page.locator(".turn strong").first()).toHaveText("Producer");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("filters by tag, highlights literal text and leaves browser field undo untouched", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Tag Speaker 1", { exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/Tags/).fill("Host, Intro");
  await dialog.getByRole("button", { name: "Apply to all turns" }).click();
  await page.getByRole("button", { name: "Search turns" }).click();
  const input = page.getByLabel("Search transcript");
  await page.getByRole("group", { name: "Filter by tag" }).getByText("Intro").click();
  await expect(page.locator(".turn")).toHaveCount(3);
  await input.fill("back.");
  await expect(page.locator(".turn")).toHaveCount(1);
  await expect(page.locator(".turn mark")).toHaveText("back.");
  await input.press("Control+z");
  await expect(page.locator(".result-source")).toHaveText("Edited");
  await input.fill("*[");
  await expect(page.getByText("No matching turns.")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.locator(".turn")).toHaveCount(7);
  await page.getByLabel("Edit turn 1", { exact: true }).click();
  await dialog.getByRole("button", { name: "Close" }).press("Control+z");
  await expect(page.locator(".result-source")).toHaveText("Edited");
  await page.keyboard.press("Escape");
  await page.getByLabel("Seek audio").press("Control+z");
  await expect(page.locator(".result-source")).toHaveText("Edited");
  await page.getByRole("button", { name: "Undo", exact: true }).press("Control+z");
  await expect(page.locator(".result-source")).toHaveText("Reference");
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.locator(".turn-tags")).toHaveCount(3);
});

test("supports keyboard undo and redo of speaker edits from Assign labels across run switches", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore saved prediction" }).click();
  await page.getByRole("button", { name: "Assign labels", exact: true }).click();
  await page.getByRole("button", { name: "Rename or tag Speaker 1" }).click();
  await page.getByLabel("Display name").fill("Interviewer");
  await page.getByRole("button", { name: "Apply to all turns" }).click();
  await expect(page.locator(".turn strong").first()).toHaveText("Interviewer");
  await page.keyboard.press("Meta+z");
  await expect(page.locator(".turn strong").first()).toHaveText("Speaker 1");
  await page.getByLabel("Selected run").selectOption({ label: "Sample reference" });
  await expect(page.getByRole("group", { name: "Edit history" })).toHaveCount(0);
  await page.getByRole("button", { name: "View latest prediction" }).click();
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.locator(".turn strong").first()).toHaveText("Interviewer");
});
