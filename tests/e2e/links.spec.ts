import { expect, test, type Page } from "@playwright/test";

async function showLinks(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Paste a link", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Paste a link" });
  const input = dialog.getByRole("textbox", { name: "Audio or video link" });
  await expect(input).toBeFocused();
  return { dialog, input };
}

// Intercept popup navigation at context level. The destination is deliberately
// independent of the demo and has no access to the originating window.
async function openPlayer(page: Page, url: string) {
  await page.context().route(url, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Player fixture</title>",
    })
  );
  const opened = page.context().waitForEvent("page");
  await page.getByRole("link", { name: "Open and share tab audio" }).click();
  const player = await opened;
  await expect(player).toHaveURL(url);
  expect(await player.evaluate(() => [window.opener === null, document.referrer])).toEqual([
    true,
    "",
  ]);
  await player.close();
}

test("rejects unsafe links, distinguishes YouTube shapes, and waits for a click", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (/youtube|youtu\.be|player\.invalid|\/api\//.test(request.url()))
      requests.push(request.url());
  });
  const { dialog, input } = await showLinks(page);
  await expect(dialog).toContainText("10 minutes");
  await expect(dialog).toContainText("100 MiB");
  for (const url of ["javascript:alert(1)", "https://user:secret@player.invalid/a.mp3"]) {
    await input.fill(url);
    await expect(dialog.getByRole("alert")).toContainText("HTTP");
    await expect(dialog.getByRole("link")).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Import media" })).toHaveCount(0);
  }
  for (const url of [
    "https://www.youtube.com/watch?v=abcd1234",
    "https://youtube.com/shorts/abcd1234",
    "https://youtu.be/abcd1234?t=7",
  ]) {
    await input.fill(url);
    await expect(dialog.getByText("YouTube", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Import media" })).toHaveCount(0);
    await expect(dialog.getByRole("link", { name: "Open and share tab audio" })).toHaveAttribute(
      "href",
      url
    );
  }
  expect(requests).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

async function simulatedShare(page: Page, denyFirst = false) {
  await page.evaluate((deny) => {
    let denied = deny;
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getDisplayMedia: async () => {
          if (denied) {
            denied = false;
            throw new DOMException("cancelled", "NotAllowedError");
          }
          const context = new AudioContext();
          await context.resume();
          const stream = document.createElement("canvas").captureStream();
          const oscillator = context.createOscillator();
          const output = context.createMediaStreamDestination();
          oscillator.connect(output);
          oscillator.start();
          stream.addTrack(output.stream.getAudioTracks()[0]);
          Object.assign(window, { linkedTracks: stream.getTracks() });
          return stream;
        },
      },
    });
  }, denyFirst);
}

async function verifyReleased(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as Window & { linkedTracks?: MediaStreamTrack[] }).linkedTracks?.map(
          (t) => t.readyState
        )
      )
    )
    .toEqual(["ended", "ended"]);
}

test("opens a YouTube tab, recovers from declined sharing, then records and reviews audio", async ({
  page,
}) => {
  const { dialog, input } = await showLinks(page);
  const url = "https://youtu.be/abcd1234?t=30";
  await input.fill(url);
  await simulatedShare(page, true);
  await openPlayer(page, url);
  const share = dialog.getByRole("button", { name: "Share tab audio", exact: true });
  await share.click();
  await expect(dialog.getByRole("alert")).toContainText("Sharing cancelled");
  await share.click();
  await expect(dialog.getByRole("meter", { name: "Input level" })).toBeVisible();
  await dialog.getByRole("button", { name: /Stop 00:0[1-9]/ }).click();
  const review = page.getByRole("dialog", { name: "Review audio" });
  await expect(review).toContainText("YouTube recording");
  await expect(review.getByRole("spinbutton", { name: "Start (seconds)" })).toHaveValue("0");
  await verifyReleased(page);
  await review.getByRole("button", { name: "Cancel import" }).click();
  await expect(page.getByRole("button", { name: "Run analysis" })).toBeEnabled();
});

test("closing an active link capture releases both tracks and clears the URL", async ({ page }) => {
  const { dialog, input } = await showLinks(page);
  const url = "https://player.invalid/watch/episode?signed=private";
  await input.fill(url);
  await simulatedShare(page);
  await openPlayer(page, url);
  await dialog.getByRole("button", { name: "Share tab audio", exact: true }).click();
  await expect(dialog.getByRole("meter", { name: "Input level" })).toBeVisible();
  await dialog.getByRole("button", { name: "Close and discard recording" }).click();
  await verifyReleased(page);
  await expect(page.getByRole("button", { name: "Run analysis" })).toBeEnabled();
  await page.getByRole("button", { name: "Paste a link", exact: true }).click();
  await expect(input).toHaveValue("");
});

test("a player page can request sharing and recover when the request is cancelled", async ({
  page,
}) => {
  const { dialog, input } = await showLinks(page);
  const url = "https://player.invalid/watch/12";
  await input.fill(url);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getDisplayMedia: () => new Promise(() => {}) },
    });
  });
  await openPlayer(page, url);
  await dialog.getByRole("button", { name: "Share tab audio", exact: true }).click();
  await dialog.getByRole("button", { name: "Cancel recording request" }).click();
  await expect(dialog.getByRole("button", { name: "Share tab audio", exact: true })).toBeEnabled();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("button", { name: "Run analysis" })).toBeEnabled();
});

test("offers a fallback when a direct URL is restricted or resolves to a player", async ({
  page,
}) => {
  await page.route("https://media.invalid/**", (route) =>
    route.fulfill({
      status: route.request().url().includes("/blocked") ? 403 : 200,
      contentType: "text/html",
      headers: { "access-control-allow-origin": "*" },
      body: "<title>Restricted player</title>",
    })
  );
  const { dialog, input } = await showLinks(page);
  for (const [path, message] of [
    ["blocked.mp3", "restricts direct access"],
    ["player.mp4", "web page"],
  ]) {
    await input.fill("https://media.invalid/" + path + "?token=no-leak");
    await dialog.getByRole("button", { name: "Import media" }).click();
    await expect(dialog.getByRole("alert")).toContainText(message);
    await expect(dialog).not.toContainText("no-leak");
    await expect(dialog.getByRole("link", { name: "Open and share tab audio" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Upload a file instead" })).toBeEnabled();
  }
});

test("shows stream progress and aborts a pending import without changing the sample", async ({
  page,
}) => {
  const { dialog, input } = await showLinks(page);
  await page.evaluate(() => {
    const original = window.fetch;
    window.fetch = async (target, init) => {
      if (!String(target).includes("media.invalid")) return original(target, init);
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(1024));
          init?.signal?.addEventListener("abort", () => {
            document.body.dataset.aborted = "yes";
            controller.error(new DOMException("cancelled", "AbortError"));
          });
        },
      });
      return new Response(stream, {
        headers: { "Content-Type": "audio/wav", "Content-Length": "2048" },
      });
    };
  });
  await input.fill("https://media.invalid/slow.wav");
  await dialog.getByRole("button", { name: "Import media" }).click();
  await expect(dialog.getByRole("progressbar")).toHaveAttribute("value", "1024");
  await dialog.getByRole("button", { name: "Cancel import" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-aborted", "yes");
  await expect(dialog.getByRole("button", { name: "Import media" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("button", { name: "Run analysis" })).toBeEnabled();
});

test("mobile without tab capture offers a local file and keeps the page within the viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 680 });
  await page.addInitScript(() => Object.defineProperty(navigator, "mediaDevices", { value: {} }));
  const { dialog, input } = await showLinks(page);
  await input.fill("https://youtube.com/shorts/abcd1234");
  await expect(dialog).toContainText("Tab sharing isn’t available");
  await expect(dialog.getByRole("link", { name: "Open and share tab audio" })).toHaveCount(0);
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const select = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Upload a file instead" }).click();
  await (await select).setFiles([]);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Run analysis" })).toBeEnabled();
});
