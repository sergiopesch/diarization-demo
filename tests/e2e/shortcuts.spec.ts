import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Run analysis" })).toBeEnabled();
});

test("opens shortcut help, returns focus and allows opting out of single-key commands", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const trigger = page.getByRole("button", { name: "Keyboard shortcuts" });
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await trigger.click();
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await page.keyboard.press("?");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("checkbox").uncheck();
  await dialog.getByRole("button", { name: "Close" }).click();
  await page.keyboard.press("?");
  await page.keyboard.press("/");
  await expect(dialog).toBeHidden();
  await expect(page.getByLabel("Search transcript")).toBeHidden();
  await trigger.click();
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
});

test("focuses search, preserves existing queries and ignores typing and dialogs", async ({
  page,
}) => {
  const input = page.getByLabel("Search transcript");
  await page.keyboard.press("Control+/");
  await expect(input).toBeHidden();
  await page.keyboard.press("/");
  await expect(input).toBeFocused();
  await page.keyboard.type("welcome/?");
  await expect(input).toHaveValue("welcome/?");
  await input.press("Tab");
  await page.keyboard.press("/");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("welcome/?");
  await input.press("Escape");
  await page.getByRole("button", { name: "Run analysis" }).click();
  await page.keyboard.press("?");
  await page.keyboard.press("/");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(input).toBeHidden();
});

test("leaves a pending recording request in control", async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: () => new Promise(() => {}) },
    });
  });
  await page.getByRole("button", { name: "Record", exact: true }).click();
  await page.getByRole("button", { name: "Microphone", exact: true }).click();
  const trigger = page.getByRole("button", { name: "Keyboard shortcuts" });
  await expect(trigger).toBeDisabled();
  await page.keyboard.press("?");
  await page.keyboard.press("/");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByLabel("Cancel recording request").click();
  await expect(trigger).toBeEnabled();
  await expect(page.getByLabel("Search transcript")).toBeHidden();
});
