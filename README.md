# Diarization Demo

Test **who spoke when** in your browser. The homepage runs pyannote segmentation, WeSpeaker voice matching and optional English transcription on your device. No account, GPU, API key or inference server is needed. Your recordings and voice embeddings stay in the tab.

![Diarization Demo showing three speaker timelines and the transcript for Before sunrise](docs/assets/diarization-demo.png)

## Try it in a minute

1. Choose **Before sunrise** for three distinct voices, **Wrong address** for interruptions, or **Moon café** for a four-person roundtable. The initial sample shows a reviewed script and reference timings.
2. Choose **Under the hood** or the layers icon beside any turn. Try **Compare voices** to play the points on the voice map. The first visit opens a saved prediction from a real Accurate run, so you can explore before downloading the models.
3. Click **Run analysis**. Keep **Auto-detect** and uncheck **Include English transcript** to test speaker labeling alone. Choose **Start analysis** for the selected mode, or **Compare both modes** to run Fast and then Accurate on the same audio. Accurate reuses the shared computations and reports its additional time. Run the modes separately for an independent speed comparison.
4. Switch between the reference and predictions under **Run history**. Select **Run details** for elapsed time per stage, processing speed and speaker errors. The download icon saves a comparison report as JSON. Repeat after models have loaded for a fairer timing comparison.

**Fast** reuses more voice comparisons across overlapping windows. **Accurate** checks more individual observations. Both process the entire clip. The modes can make the same mistakes, especially on brief replies and simultaneous speech. A lower diarization error rate (DER) is better. It measures missed, extra and misattributed speaker time, including overlap. It does not measure spelling or word accuracy. The synthetic examples were used in development. See the [measurements and limitations](docs/browser-diarization.md) for results on harder recordings.

Press **Space** to play or pause, **/** to search the transcript and **?** for keyboard shortcuts. On a touch screen, use the corresponding buttons.

## Try the Experiment lab

Choose **Experiment lab** (the flask beside **Run analysis**). Each tool loads on demand, so you can play the samples and search the transcript without opening the lab.

- **Stress test**. Try 12 dB of signal-to-noise ratio, 300 ms of overlap and room echo on **Before sunrise**. Click A and B to hear the handoffs. **Analyze test mix** runs Accurate on the changed recording and scores it against the adjusted reference. Select **Original** to recover the original runs and edits.
- **Tune groups**. Choose a bar to preview one of 15 automatic similarity cutoffs, or try a fixed count. The worker reuses the detected speech, voice comparisons and existing word timings. **Keep as new run** saves a separate prediction. The sample guides work before the first model download. For your own audio, run multi-speaker analysis first.
- **Compare**. Pick an error type and play a highlighted interval in context. Compare two model runs to measure disagreement, or compare with a reference for an error rate. On **Before sunrise**, our Accurate run still found three speakers when we added all three effects, yet its error rate rose from 1.08% to 8.79%. The [experiment guide](docs/interactive-guide.md#experiment-lab) explains why speaker count alone can be misleading.

## Follow a decision

- In **Moon café**, choose **Compare the opening line**. Play the opening and the question at 17.3 seconds. Step through **Group passages** to inspect the measured similarity and cutoff. Switch to **Assign labels** to follow the returning voice’s votes.
- In **Wrong address**, choose **Inspect the interruption**. Scrub from 6.60 to 7.00 seconds and compare the two rows. Try 7.03 seconds to see where the saved prediction disagrees with the reference. Run again with **1** speaker to see how this setting affects overlap.
- Click a waveform band, turn or voice point. The selection follows playback across the four steps. Use **Earlier match** and **Return to passage** to compare a returning voice. The [interactive guide and verification notes](docs/interactive-guide.md) explain the evidence, sample generation and test coverage.

## Try your own recording

- Choose **Paste a link**. A direct link needs a browser-readable audio or video response up to 100 MiB. Confirm the host and click **Import media**. The recording is fetched directly from the site. Use **Open and share tab audio** for YouTube and other player pages. Return to the demo, share the playing tab with audio enabled, check the level meter, then stop to review. Playback takes real time. Site permissions, protected players and browser support can limit access.
- Drop a file or choose **Upload audio or video**. Preview videos, choose up to 10 minutes and confirm. Larger local files and recordings over 10 minutes need readable duration metadata and real-time excerpt capture. Browser codecs vary. A short local audio file opens analysis options directly. **Record** also supports a microphone or tab. Watch the input level and mark moments to revisit after recording.
- Use a modern browser with WebAssembly SIMD and Web Audio. Recording needs HTTPS or localhost. Only use media you have permission to process. The arrow beside an imported recording saves the loaded audio. Selected excerpts are WAV files.
- If you know the speaker count, set a target of 1–8. One speaker skips voice matching. For non-English recordings, turn off **Include English transcript**.
- To test against reference annotations, choose **Score against RTTM** after analysis. Supply one recording and channel with up to eight reference speakers. The file stays in the browser. The app uses these timings for scoring only.
- On first use the browser fetches about 48 MB from this site for speaker labeling, or 21 MB with one speaker. English transcription adds about 70 MB. Subsequent runs can reuse browser-cached assets.

## Review and export

Click a turn or scrub the waveform to replay an exchange. Stacked colored bands mark overlapping speech. Zoom and pan to inspect short passages, then loop the selection. **S** plays only intervals for a speaker and **M** mutes their intervals. Both controls act on the whole mix, including interruptions. Use Space to toggle playback and the left and right arrow keys to move five seconds when focus is outside a control.

Filter with a speaker’s colored shape to download just their turns as a WAV file. The clips use the original mix, so simultaneous voices remain audible. Search for words, speaker names or tags. The tag icon applies a name and comma-separated tags to every turn by that speaker in the selected run. The pencils let you rename people or correct turn labels, boundaries and text. **Merge speakers** previews a label change and preserves the combined tags. Use Ctrl/⌘ + Z to undo and add Shift to redo. **Reset edits** restores the selected result. Scores always use the original predictions.

**Export** saves all turns, including edits, as TXT, JSON, CSV, RTTM, WebVTT or SubRip. JSON includes tags. For a trimmed file, the player, editor and exports use the original source times. Supply matching source times for an RTTM reference. Tab captures start from zero because the player clock is unavailable. Sample runs survive switching between samples in the same tab. Export local results before changing audio or closing the tab.

## Run the web app

Use Node 24, npm, curl and tar with bzip2 support. From the checkout:

```sh
npm ci
npm run dev
```

The first dev or production build downloads about 420 MB of upstream releases, checks SHA-256 hashes, and stages just the needed files in ignored `public/models/v1/`. Run `npm run models` separately to prepare these in advance. The installer reuses files whose hashes still match. GitHub Releases access is needed on the build machine for a cold build. No network calls to Hugging Face are needed by end users.

For **static hosting**, run `npm run build:web`. Serve the contents of `out/` at the root of a site with the WebAssembly MIME type `application/wasm` and support for a 71 MB file. Keep the `_next`, `guides` and `models` directories. For example, run `python3 -m http.server 3000 --directory out` to test locally. Opening the HTML as a file will not load the worker. This export excludes the API and provider routes.

For the full comparison project, use `npm run build` and `npm start`. Run `npm run verify` against the production build with Playwright Chromium installed or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to a compatible Chromium executable. The browser tests run real models on the supplied audio and check that inference sends no recordings to a server. Recording tests use simulated input streams.

See [model selection, measurements and limitations](docs/browser-diarization.md) and [asset credits](public/model-credits.txt).

## Optional server provider comparison

The original server-backed demo lives at `/providers` in the full Next.js build. The rest of this document describes that separate workflow. Its audio is sent to the chosen backend.

![Diarization Demo live speaker diarization interface](docs/assets/readme-hero.png)

A Next.js application that captures live audio, uploads short WebM audio, sends it to `/api/transcribe`, and renders a diarized transcript with per-speaker styling.

The comparison demo supports multiple execution modes behind the same UI:

- `assemblyai`: hosted live streaming diarization over WebSocket
- `google`: Google Cloud Speech-to-Text as a cloud baseline
- `whisperx`: local ASR, alignment, and diarization routed through a Python worker
- `parakeet-pyannote`, `nemo`: scaffolded for future local worker implementations

## Local worker setup for the provider comparison

To compare a Python worker with the browser pipeline, use this setup.

- Next.js stays as the browser and orchestration layer
- a separate Python worker handles local ASR and diarization
- start with `WhisperX + pyannote` using one CPU-friendly model, `tiny.en`
- compare against Google Cloud from the same recording flow

That architecture is the lowest-friction way to test different local models without trying to embed Python ML stacks inside a Next.js route.

## Server provider status

- `google`: implemented in the Node route
- `assemblyai`: implemented for live `System` and `Mic` capture through temporary streaming tokens
- `whisperx`: implemented in the local worker
- `parakeet-pyannote`: present in shared provider types and worker routing, disabled in the UI until implemented
- `nemo`: present in shared provider types and worker routing, disabled in the UI until implemented

## Provider comparison features

- the frontend can select implemented providers and models
- the comparison page defaults to `assemblyai` for live capture on Vercel
- chunked providers share the same live mic, live system/tab audio, and WebM upload transcription path
- AssemblyAI live capture streams audio continuously instead of using 6-second chunks
- detected speakers can be renamed in the transcript view
- the Next.js route can dispatch to cloud or local backends
- Google remains the working baseline
- the local Python worker is in place
- WhisperX is the first local path
- `tiny.en` is the only local ASR model exposed in the UI for now
- the worker validates decoded audio size, normalizes language codes for WhisperX, and caches loaded model components between requests
- Parakeet and NeMo are scaffolded for later implementation

## Project structure

```text
src/app/providers/provider-demo.tsx  Provider UI for live capture, upload, and backend selection
src/app/api/transcribe/route.ts   Provider-dispatching Node route
src/lib/transcription.ts          Shared request validation and types
src/lib/google-transcription.ts   Google Cloud transcription adapter
src/lib/local-transcription.ts    HTTP adapter for the local Python worker
local-stt-worker/app.py           FastAPI worker for local models
docker-compose.local.yml          App + local worker development stack
docker-compose.prod.yml           Production Compose stack for a Docker VPS
Caddyfile                         Optional HTTPS proxy for the production stack
```

## Provider requirements

- Node.js 24.x for Vercel/GitHub builds; Node.js 20.9+ also satisfies Next.js 16 locally
- npm
- Python 3.11+ if you want to run the local worker outside Docker
- `ffmpeg` for local WhisperX usage
- optional Google Cloud credentials if you want the cloud baseline
- a Hugging Face token with access to pyannote gated models for WhisperX diarization
- Docker if you want the recommended local worker path and persisted model cache

## Environment setup

Copy the example file:

```bash
cp .env.example .env.local
```

Important variables:

- `TRANSCRIPTION_PROVIDER`: default backend for the route
- `LOCAL_TRANSCRIPTION_API_URL`: local worker base URL; defaults to `http://127.0.0.1:8000` in local development when unset
- `LOCAL_TRANSCRIPTION_TIMEOUT_MS`: timeout for local worker requests
- `LOCAL_WORKER_API_KEY`: shared secret sent from the app to protected worker endpoints
- `ASSEMBLYAI_API_KEY`: server-side key used to mint temporary browser streaming tokens
- `GOOGLE_CLOUD_CREDENTIALS`: Google fallback credentials
- `LOCAL_STT_DEVICE`: `cpu` or `cuda` for the worker
- `WHISPERX_MODEL`: default Whisper model for the local worker
- `PYANNOTE_AUTH_TOKEN`: token used by WhisperX diarization
- `LOCAL_STT_MAX_AUDIO_BYTES`: decoded audio size limit enforced by the worker

### AssemblyAI key setup

For local testing, put the key in `.env.local`:

```bash
ASSEMBLYAI_API_KEY=your_new_key
```

Then restart the Next.js dev server so the API routes reload the environment.
Do not use a `NEXT_PUBLIC_` prefix; this key must stay server-side.

For Vercel, add the same variable name in the project environment settings:

```text
ASSEMBLYAI_API_KEY=your_new_key
```

Apply it to Production, Preview, and Development if you want the same behavior
across all deployments. Redeploy after adding or rotating the key.

## Vercel Deployment

[Diarization Demo](https://diarization-demo.vercel.app) runs on Vercel as a Next.js app.
The homepage performs inference in the browser with no API key. The optional
provider comparison lives at `/providers`. Deploy with `npm run build` to keep
its API routes. Use `npm run build:web` only for a standalone static export.

### Publish and verify

1. In Vercel, set **Settings → Environments → Production → Branch Tracking**
   to `main`. Check that the production domain is assigned to Production and
   automatic assignment is enabled. Use Node.js 24.x and expose Vercel's
   system environment variables so the build can read `VERCEL_GIT_COMMIT_SHA`.
2. Push to `main`. Vercel's Git integration handles deployment. [vercel.json](vercel.json)
   uses `npm ci` and the production build, including the verified model downloads.
3. Check the deployment environment and the live domain. A successful Preview
   can leave the public URL on an older release. From a clean checkout of the
   release commit, run `npm run check:production`. The check compares the homepage
   commit with local `HEAD` and verifies the sample and model asset headers.
   The **Verify production** workflow runs this check after Vercel reports a
   successful deployment of the current `main` commit, including a Preview.
   Run the workflow manually on `main` for a full smoke test. Chromium plays
   the public sample, edits and exports a transcript, and verifies the speaker
   order and transcript from real in-browser inference using the bundled MP3.
4. If the release is still a Preview, open **Deployments**, confirm the commit,
   and select **Promote to Production**. Check the public URL again. For a bad
   release, restore the last known good deployment in Vercel before fixing `main`.

### Optional provider configuration

Set `ASSEMBLYAI_API_KEY` for AssemblyAI. To connect the separate WhisperX worker,
set `LOCAL_TRANSCRIPTION_API_URL` and `LOCAL_WORKER_API_KEY` on Vercel. Run the
worker on Docker or a VPS and keep `PYANNOTE_AUTH_TOKEN` there.

## Local development

### Option 1: Run Next.js locally and the worker in Docker

With this mode, keep `LOCAL_TRANSCRIPTION_API_URL=http://127.0.0.1:8000`
in `.env.local` because the Next.js process runs on your host.

Start the app:

```bash
npm install
npm run dev
```

Start the local worker:

```bash
docker compose -f docker-compose.local.yml up local-stt-worker
```

Compose stores Hugging Face, Torch, and related model files in the
`local-stt-model-cache` Docker volume so repeated worker restarts do not
redownload `tiny.en`.

### Option 2: Run both services with Docker Compose

With this mode, Compose overrides `LOCAL_TRANSCRIPTION_API_URL` to
`http://local-stt-worker:8000` for the app container. Do not use
`127.0.0.1` inside the app container for worker traffic. `.env.local` is
optional for Compose; values can also be provided through your shell
environment. The app container uses the same Node.js 24 runtime as Vercel and
GitHub CI.

```bash
docker compose -f docker-compose.local.yml up
```

### Option 3: Run the worker directly in Python

```bash
cd local-stt-worker
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app:app --reload
```

Then open `http://localhost:3000/providers`, choose a backend and model, and start `System`, `Mic`, or `Upload`.

For system audio, the browser opens a screen-sharing picker. Select the tab,
window, or screen that is playing the interview and enable audio sharing in the
browser prompt. Browsers do not allow silent background capture of computer
audio.

## Recommended evaluation flow

1. Keep one short two-speaker WebM clip and reuse it.
2. Use `System` for a live interview or event playing on the computer.
3. Use `assemblyai` first for the simplest real live diarization path.
4. Run `google` as the upload/chunked baseline if credentials are configured.
5. Use `whisperx` / `tiny.en` when you want to compare against self-hosted local diarization.
6. Only after that add larger Whisper models, `parakeet-pyannote`, or `nemo` worker implementations.

That sequence gives you a strong baseline quickly and keeps the comparisons clean.

## AssemblyAI live streaming

AssemblyAI live mode is the easiest deployment path for real-time diarization.
The browser asks the Next.js API for a temporary token, opens a WebSocket to
AssemblyAI, streams PCM audio from `System` or `Mic`, and appends speaker turns
as they arrive. The long-lived `ASSEMBLYAI_API_KEY` stays on the server.

File upload remains handled by the existing `/api/transcribe` providers.
AssemblyAI in this app currently supports live capture and direct media links.

## AssemblyAI media links

The `Link` control accepts YouTube video links and direct public audio or video
file URLs.

YouTube links use live System-audio capture. Paste the link, press `Link`, play
the embedded clip, share this tab's audio when the browser asks, and watch
speaker turns appear as AssemblyAI receives the audio.

Direct public HTTPS media URLs such as `.mp4`, `.webm`, `.mp3`, `.wav`, or
cloud-storage media links are submitted directly to AssemblyAI async
transcription with `speaker_labels`. The app rejects local network hosts,
embedded credentials, plain HTTP, and custom-port URLs before submitting them.

Vimeo and article page URLs are not extracted by this app yet. Use System audio
while those pages play, or add a dedicated extractor later if the product needs
them.

## Runtime hardening

The Next.js app adds conservative security headers for content sniffing,
framing, referrers, and browser permissions. AssemblyAI token, submit, and poll
routes use upstream request timeouts so unavailable services fail quickly
instead of leaving the UI waiting indefinitely.

## WhisperX notes

The worker uses WhisperX for:

- Whisper-family ASR
- alignment for better word timestamps
- pyannote-backed speaker diarization

The local worker expects `PYANNOTE_AUTH_TOKEN` because pyannote diarization models are gated on Hugging Face.
The worker fails fast when the token is missing, validates base64 audio before
writing a temporary file, maps locale-style language codes such as `en-US` to
WhisperX language codes such as `en`, and caches the WhisperX ASR, alignment,
and diarization components for repeated requests.

Warm the configured model before manual testing:

```bash
curl -X POST http://127.0.0.1:8000/warmup \
  -H "Content-Type: application/json" \
  --data '{"model":"tiny.en","languageCode":"en-US"}'
```

The warmup endpoint downloads and loads the ASR/alignment model. It also loads
the diarization pipeline when `PYANNOTE_AUTH_TOKEN` is present. Without that
token, warmup can still prepare ASR/alignment, but real diarization requests
will fail before transcription.

The Docker worker pins CPU-compatible Torch packages and `transformers==4.56.2`
because the current WhisperX release is sensitive to upstream ML dependency
versions.

## Validation commands

- `npm run lint`
- `npm run test`
- `npm run test:e2e`
- `npm run typecheck`
- `npm run build`
- `npm run verify`

Recommended local validation flow:

```bash
npm run verify
```

## Docker VPS deployment

For a Hetzner VPS, use the production Compose stack in
`docker-compose.prod.yml`. It runs the Next app and local worker as separate
containers with a private Docker network and persistent model cache. The
included Caddy proxy is optional so this stack can coexist with OpenClaw or any
other reverse proxy already using ports `80` and `443`.

See `docs/deployment-hetzner.md` for the full server setup.
Use `docs/codex-hetzner-vps-build-spec.md` as a Codex prompt/spec when running
an assisted deployment session directly on the VPS.

## Evals

Recorded evals live in `docs/evals/`.

- `docs/evals/performance-2026-04-27.md`: app shell, API validation, and
  local-provider overhead against a mock worker.
- `docs/evals/end-to-end-2026-04-27.md`: browser E2E coverage for render,
  upload, live mic capture, and live system-audio capture against a mock worker.
- `docs/evals/real-worker-tiny-en-2026-04-28.md`: real Docker worker build and
  `tiny.en` warmup against the persisted model cache.

## Provider comparison constraints

- Google and local live transcription are chunked, not true token streaming
- Google and local live chunks are captured about every six seconds, then transcribed by the selected backend
- speaker labels can reset between chunks because each chunk is transcribed independently
- AssemblyAI live capture streams continuously and does not use the chunked path
- browser system-audio capture requires the user to explicitly share a tab/window/screen with audio
- the browser still handles short synchronous WebM clips for upload
- the provider upload path uses WebM audio because the Google adapter is configured for WebM Opus
- the UI disables local providers whose worker paths are still pending
- `parakeet-pyannote` and `nemo` are scaffolded but not yet implemented in `local-stt-worker/app.py`
- overlapping speech remains hard for all current local stacks

## Further provider testing

If you want to expand this repo beyond the current baseline, the next useful additions are:

1. configure `PYANNOTE_AUTH_TOKEN` and run a real `tiny.en` worker eval
2. add larger Whisper models after the CPU path is proven
3. implement `parakeet-pyannote` in `local-stt-worker/app.py`
4. add a NeMo diarization path for `Sortformer` or `MSDD`
5. persist run metadata so you can compare multiple transcripts side by side
6. add server-side transcoding if you need WAV, MP3, M4A, or Ogg uploads
