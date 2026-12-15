import { defineConfig, devices } from "@playwright/test";

const appPort = Number(process.env.E2E_APP_PORT ?? 3100);
const workerPort = Number(process.env.E2E_WORKER_PORT ?? 18000);

const live = process.env.E2E_LIVE === "1";
const production = process.env.E2E_PRODUCTION === "1" || !!process.env.CI;
const reuseExistingServer = !production;

export default defineConfig({
  testDir: "./tests/e2e",
  grep: live ? /@smoke/ : undefined,
  timeout: 30_000,
  workers: 1,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
    baseURL: live ? "https://diarization-demo.vercel.app" : `http://localhost:${appPort}`,
    trace: "retain-on-failure",
  },
  webServer: live
    ? undefined
    : [
        {
          command: `node tests/e2e/mock-local-worker.mjs --port ${workerPort}`,
          url: `http://127.0.0.1:${workerPort}/health`,
          reuseExistingServer,
          timeout: 10_000,
        },
        {
          command: `npm run ${production ? "start" : "dev"} -- --port ${appPort}`,
          env: { LOCAL_TRANSCRIPTION_API_URL: `http://127.0.0.1:${workerPort}` },
          url: `http://localhost:${appPort}`,
          reuseExistingServer,
          // First startup may also download and verify the model bundles.
          timeout: 360_000,
        },
      ],
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
