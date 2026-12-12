import { expect, test, type Page } from "@playwright/test";

declare global {
  interface Window {
    captureTest: {
      tracks: MediaStreamTrack[];
      grant: () => void;
      gain: GainNode;
    };
  }
}

async function choose(page: Page, source = "Microphone") {
  await page.getByRole("button", { name: "Record", exact: true }).click();
  await page.getByRole("button", { name: source, exact: true }).click();
}

async function mockSource(page: Page, mode: "pending" | "silent" | "video" | "playing") {
  await page.evaluate((mode) => {
    const source = async () => {
      const context = new AudioContext();
      await context.resume();
      const out = context.createMediaStreamDestination();
      const gain = context.createGain();
      gain.gain.value = mode === "silent" ? 0 : 0.1;
      const oscillator = context.createOscillator();
      oscillator.connect(gain).connect(out);
      oscillator.start();
      const stream = document.createElement("canvas").captureStream();
      if (mode !== "video") stream.addTrack(out.stream.getAudioTracks()[0]);
      return new Promise<MediaStream>((resolve) => {
        window.captureTest = { tracks: stream.getTracks(), grant: () => resolve(stream), gain };
        if (mode !== "pending") resolve(stream);
      });
    };
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: source, getDisplayMedia: source },
    });
  }, mode);
}

async function checkReleased(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => window.captureTest.tracks.every((track) => track.readyState === "ended"))
    )
    .toBe(true);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Run analysis" })).toBeEnabled();
});

test("chooses a recording source by keyboard and returns focus on Escape", async ({ page }) => {
  const trigger = page.getByRole("button", { name: "Record", exact: true });
  await trigger.press("ArrowDown");
  await expect(page.getByRole("button", { name: "Microphone", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: "Tab or system audio" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
});

test("explains denied permission and releases a share missing audio", async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => {
          throw new DOMException("Permission denied", "NotAllowedError");
        },
      },
    });
  });
  await choose(page);
  const alert = page.getByRole("main").getByRole("alert");
  await expect(alert).toContainText("Allow microphone access");
  await mockSource(page, "video");
  await choose(page, "Tab or system audio");
  await expect(alert).toContainText("enable audio sharing");
  await checkReleased(page);
  await expect(page.getByRole("button", { name: "Run analysis" })).toBeEnabled();
});

test("releases tracks granted after cancelling a permission prompt", async ({ page }) => {
  await mockSource(page, "pending");
  await choose(page);
  await page.waitForFunction(() => Boolean(window.captureTest));
  const previous = await page.evaluateHandle(() => window.captureTest);
  await page.getByRole("button", { name: "Cancel recording request" }).click();
  await mockSource(page, "playing");
  await choose(page);
  await expect(page.getByRole("button", { name: /Stop 00/ })).toBeVisible();
  await previous.evaluate((request) => request.grant());
  await expect
    .poll(() =>
      previous.evaluate((request) => request.tracks.every((track) => track.readyState === "ended"))
    )
    .toBe(true);
  await previous.dispose();
  await page.getByRole("button", { name: "Discard recording" }).click();
  await checkReleased(page);
  await expect(page.getByRole("button", { name: "Record", exact: true })).toBeEnabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("keeps the previous clip when the recorded audio is silent", async ({ page }) => {
  await mockSource(page, "silent");
  await choose(page);
  await page.getByRole("button", { name: /Stop 00:0[1-9]/ }).click();
  await checkReleased(page);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("No audio detected");
  await expect(page.getByRole("button", { name: "Run analysis" })).toBeEnabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("releases recording devices if the page is left during capture", async ({ page }) => {
  await mockSource(page, "playing");
  await choose(page);
  await expect(page.getByRole("button", { name: /Stop 00/ })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
  await checkReleased(page);
  await expect(page.getByRole("button", { name: "Record", exact: true })).toBeEnabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("warns on silence, meters real audio, and discards without replacing the sample", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await mockSource(page, "silent");
  await choose(page);
  await expect(page.getByText("No input", { exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.captureTest.gain.gain.value = 0.1;
  });
  const meter = page.getByRole("meter", { name: "Input level" });
  await expect(meter).toBeVisible();
  await expect
    .poll(async () => Number(await meter.getAttribute("aria-valuenow")))
    .toBeGreaterThan(0);
  await expect(page.getByText("No input", { exact: true })).toBeHidden();
  await page.evaluate(() => {
    window.captureTest.tracks.find((track) => track.kind === "audio")!.enabled = false;
  });
  await expect(page.getByRole("region", { name: "Live recording" })).toContainText("Input muted");
  await page.getByRole("button", { name: "Discard recording" }).click();
  await checkReleased(page);
  await expect(page.getByRole("button", { name: "Run analysis" })).toBeEnabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("ending screen sharing finalizes just the audio and releases both tracks", async ({
  page,
}) => {
  await mockSource(page, "playing");
  await choose(page, "Tab or system audio");
  await expect(page.getByRole("button", { name: /Stop 00:0[1-9]/ })).toBeVisible();
  await page.evaluate(() => {
    const track = window.captureTest.tracks.find((item) => item.kind === "video")!;
    track.stop();
    // stop() itself does not fire the browser's sharing-ended event.
    track.dispatchEvent(new Event("ended"));
  });
  await checkReleased(page);
  await expect(page.getByRole("dialog")).toContainText("Tab recording");
});

test("monitors input locally and replays a recording marker without downloading any model", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.includes("/models/") || path.startsWith("/api/") || request.method() === "POST")
      requests.push(path);
  });
  await mockSource(page, "playing");
  await choose(page);
  const monitor = page.getByRole("region", { name: "Live recording" });
  await expect(monitor).toContainText("Sound detected");
  await expect(monitor).toContainText(/RMS\s*-?\d+ dBFS/);
  await expect(monitor).toContainText(/Peak\s*-?\d+ dBFS/);
  await expect(monitor).toContainText(/Active (?:9\d|100)%/);
  await expect(page.getByRole("button", { name: /Stop 00:0[1-9]/ })).toBeVisible();
  await monitor.getByRole("button", { name: "Add marker" }).click();
  await expect(monitor).toContainText("Marker 1 at");
  await page.evaluate(() => {
    window.captureTest.gain.gain.value = 1;
  });
  await expect(monitor).toContainText("Near clipping");
  await page.evaluate(() => {
    window.captureTest.gain.gain.value = 0.1;
  });
  await expect(monitor).toContainText("Sound detected");
  await monitor.getByRole("button", { name: "Stop and review" }).click();
  await checkReleased(page);
  const options = page.getByRole("dialog");
  await expect(options).toContainText("Microphone recording");
  await options.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: /Play marker 1 at/ }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  expect(Number(await page.getByLabel("Seek audio").inputValue())).toBeGreaterThanOrEqual(1);
  expect(
    await page.evaluate(() => document.querySelector("audio")!.currentTime)
  ).toBeGreaterThanOrEqual(1);
  expect(requests).toEqual([]);
});

test("keeps recording when the input monitor cannot access signal samples", async ({ page }) => {
  await mockSource(page, "playing");
  await page.evaluate(() => {
    Object.defineProperty(AnalyserNode.prototype, "getFloatTimeDomainData", {
      value() {
        throw new Error("Meter unavailable");
      },
    });
  });
  await choose(page, "Tab or system audio");
  await expect(page.getByRole("region", { name: "Live recording" })).toContainText(
    "Level meter unavailable"
  );
  await page.getByRole("button", { name: /Stop 00:0[1-9]/ }).click();
  await checkReleased(page);
  await expect(page.getByRole("dialog")).toContainText("Tab recording");
});
