import { test, expect } from "@playwright/test";

test("listens to solo and muted time ranges and follows playback in a zoomed window", async ({
  page,
}) => {
  await page.goto("/");
  const player = page.getByRole("region", { name: "Audio player" });
  const audio = player.locator("audio");
  const seek = player.getByLabel("Seek audio");
  const toggle = player.getByRole("button", { name: "Speaker tracks" });
  const lanes = player.getByRole("group", { name: "Speaker intervals" });
  await expect(lanes.getByRole("button", { name: /Hear Speaker/ })).toHaveCount(7);
  await player.getByRole("button", { name: "Solo Speaker 2" }).click();
  await expect(audio).toHaveJSProperty("muted", true);
  await seek.fill("6");
  await expect(audio).toHaveJSProperty("muted", false);
  await player.getByRole("button", { name: "Mute Speaker 2" }).click();
  await expect(audio).toHaveJSProperty("muted", true);
  await expect(player.getByRole("button", { name: "Solo Speaker 2" })).toHaveAttribute(
    "aria-pressed",
    "false"
  );
  await toggle.click();
  await expect(lanes).toBeHidden();
  await player.getByRole("button", { name: "Reset mix" }).click();
  await expect(audio).toHaveJSProperty("muted", false);
  await toggle.click();
  const duration = Number(await seek.getAttribute("max"));
  await player.getByRole("button", { name: "Zoom in" }).click();
  await player.getByRole("button", { name: "Zoom in" }).click();
  expect(
    Number(await seek.getAttribute("max")) - Number(await seek.getAttribute("min"))
  ).toBeCloseTo(duration / 4, 2);
  await player.getByLabel("Pan timeline").fill("20");
  await expect(seek).toHaveAttribute("min", "20");
  await player.getByRole("button", { name: "Fit recording" }).click();
  await expect(seek).toHaveAttribute("min", "0");
  await expect(lanes.getByRole("button", { name: /Hear Speaker/ })).toHaveCount(7);
});

test("looping replays the selected passage and seeking exits the loop", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 690 });
  await page.goto("/");
  const player = page.getByRole("region", { name: "Audio player" });
  const audio = player.locator("audio");
  await player.getByLabel("Playback speed").selectOption("2");
  await player.getByLabel("Seek audio").fill("15");
  const repeat = player.getByRole("button", { name: "Loop selected passage" });
  await repeat.click();
  await expect(repeat).toHaveAttribute("aria-pressed", "true");
  await expect(audio).toHaveJSProperty("paused", false);
  await expect
    .poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime))
    .toBeGreaterThan(15);
  await expect
    .poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime), { intervals: [40, 70, 80] })
    .toBeLessThan(15);
  await expect(audio).toHaveJSProperty("paused", false);
  await player.getByRole("button", { name: "Forward 10 seconds" }).click();
  await expect(repeat).toHaveAttribute("aria-pressed", "false");
  expect(Number(await player.getByLabel("Seek audio").inputValue())).toBeGreaterThan(24);
  await player.getByRole("button", { name: "Pause", exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("keeps the transcript in sync without scrolling away from the mixer", async ({ page }) => {
  const clips: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/before-sunrise.mp3")) clips.push(request.url());
  });
  await page.goto("/");
  const rows = page.locator(".turn");
  await expect(rows).toHaveCount(7);
  const lab = page.getByRole("button", { name: "Experiment lab" });
  await expect(lab).toHaveAttribute("aria-expanded", "false");
  const seek = page.getByLabel("Seek audio", { exact: true });
  await seek.fill("28");
  await expect(rows.last()).toHaveAttribute("aria-current", "true");
  await expect.poll(() => page.locator(".turns").evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeInViewport();
  await seek.fill("0");
  await expect(rows.first()).toHaveAttribute("aria-current", "true");
  await expect.poll(() => page.locator(".turns").evaluate((el) => el.scrollTop)).toBe(0);
  expect(clips).toHaveLength(1);
});
