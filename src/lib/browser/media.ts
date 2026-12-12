import { decode, MAX_BYTES, MAX_SECONDS, monoWav } from "./audio";
import { RATE } from "./turns";

export type MediaSource = {
  file: Blob;
  title: string;
  offset?: number;
  initialTime?: number;
  review?: boolean;
  recorded?: boolean;
};

export type PreparedMedia = {
  file: Blob;
  samples: Float32Array;
  offset: number;
  title: string;
};

export type Preview = {
  duration: number;
  video: boolean;
  samples?: Float32Array;
  url: string;
};

export const MIN_SECONDS = 0.5;

export function selectionProblem(start: number, end: number, duration: number) {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return "Enter both times in seconds.";
  if (start < 0 || end > Math.round(duration * 1000) / 1000)
    return "Keep both times within the recording.";
  const frames = Math.round(end * RATE) - Math.round(start * RATE);
  if (frames < MIN_SECONDS * RATE) return "Select at least half a second after the start.";
  if (frames > MAX_SECONDS * RATE) return "Select up to 10 minutes at a time.";
  return "";
}

export function requireSound(samples: Float32Array) {
  if (samples.length < RATE * MIN_SECONDS) throw Error("Select at least half a second of audio.");
  if (!samples.some((value) => Math.abs(value) > 0.0001))
    throw Error(
      "No audio detected. The selection is silent. Check the sound or choose another passage."
    );
}

export function excerpt(
  source: MediaSource,
  samples: Float32Array,
  start: number,
  end: number
): PreparedMedia {
  const problem = selectionProblem(start, end, samples.length / RATE);
  if (problem) throw Error(problem);
  const from = Math.round(start * RATE);
  const to =
    end === Math.round((samples.length * 1000) / RATE) / 1000
      ? samples.length
      : Math.round(end * RATE);
  const selected = samples.slice(from, to);
  requireSound(selected);
  return {
    title: source.title,
    offset: (source.offset ?? 0) + from / RATE,
    samples: selected,
    file: monoWav(selected),
  };
}

type Metadata = { duration: number; video: boolean; noAudio: boolean };

// A Blob URL lets the media stack inspect the container without reading the
// entire file into JS. Some audio codecs work in Web Audio only.
function metadata(url: string, signal: AbortSignal): Promise<Metadata | undefined> {
  return new Promise((resolve) => {
    const player = document.createElement("video") as HTMLVideoElement & {
      audioTracks?: { length: number };
      mozHasAudio?: boolean;
    };
    function done(result?: Metadata) {
      window.clearTimeout(timeout);
      player.onloadedmetadata = player.onerror = null;
      signal.removeEventListener("abort", abort);
      player.removeAttribute("src");
      player.load();
      resolve(result);
    }
    const abort = () => done();
    const timeout = window.setTimeout(abort, 8000);
    signal.addEventListener("abort", abort);
    player.preload = "metadata";
    player.onloadedmetadata = () =>
      done({
        duration: player.duration,
        video: player.videoWidth > 0 && player.videoHeight > 0,
        noAudio: player.audioTracks?.length === 0 || player.mozHasAudio === false,
      });
    player.onerror = abort;
    player.src = url;
  });
}

const noAudio =
  "No decodable audio track found in this video. Try another file or export the audio as WAV or MP3.";

export async function inspect(
  source: MediaSource,
  url: string,
  signal: AbortSignal
): Promise<Preview> {
  const { file, recorded } = source;
  if (!file.size) throw Error("This recording is empty.");
  if (
    !recorded &&
    /^(#EXTM3U|<\?xml|<MPD\b|<!doctype|<html\b)/i.test(
      (await file.slice(0, 128).text()).trimStart()
    )
  )
    throw Error("This file is a playlist or web page. Share tab audio or choose a playable file.");
  signal.throwIfAborted();
  const info = recorded ? undefined : await metadata(url, signal);
  signal.throwIfAborted();
  const video =
    !recorded &&
    (info?.video ??
      (/^video\//i.test(file.type) || /\.(mp4|webm|mov|mkv|m4v)$/i.test(source.title)));
  if (video && info?.noAudio) throw Error(noAudio);
  if (
    file.size > MAX_BYTES ||
    (info && info.duration > MAX_SECONDS && Number.isFinite(info.duration))
  ) {
    if (!info || !Number.isFinite(info.duration) || info.duration <= 0)
      throw Error(
        "Couldn’t read the duration. Choose a shorter file up to 100 MiB, or capture the playing tab."
      );
    return { duration: info.duration, video, url };
  }
  let samples: Float32Array;
  try {
    samples = await decode(file, recorded);
  } catch (error) {
    if (video && error instanceof Error && error.message.includes("decode")) {
      if (info?.video) throw Error(noAudio);
      throw Error(
        "Couldn’t decode this video format. Try a supported WebM or MP4, or upload audio separately."
      );
    }
    throw error;
  }
  signal.throwIfAborted();
  requireSound(samples);
  return { duration: samples.length / RATE, video: !!info?.video, samples, url };
}

// Capture a bounded passage at playback speed. No raw file buffer or full
// decode is allocated for long media, including multi-gigabyte local files.
export async function captureExcerpt(
  url: string,
  start: number,
  end: number,
  signal: AbortSignal,
  progress: (seconds: number) => void
) {
  if (typeof MediaRecorder === "undefined" || typeof AudioContext === "undefined")
    throw Error(
      "This browser can’t capture excerpts. Upload a shorter file or try desktop Chrome."
    );
  const context = new AudioContext();
  const media = new Audio(url);
  const stream = context.createMediaStreamDestination();
  let timer = 0;
  let flush = 0;
  let recorder: MediaRecorder | undefined;
  try {
    const input = context.createMediaElementSource(media);
    input.connect(stream);
    input.connect(context.destination);
    const capture = new MediaRecorder(stream.stream, { audioBitsPerSecond: 128000 });
    recorder = capture;
    const chunks: Blob[] = [];
    const result = await new Promise<Blob>((resolve, reject) => {
      const abort = () => reject(new DOMException("Cancelled", "AbortError"));
      signal.addEventListener("abort", abort, { once: true });
      const fail = () =>
        reject(Error("Couldn’t capture the audio track. Try a shorter file or share tab audio."));
      const finish = () => {
        if (flush) return;
        window.clearInterval(timer);
        media.pause();
        if (capture.state !== "recording") return fail();
        // Allow the final audio block through the live encoder. The decoded
        // recording is then clamped to exactly the requested maximum length.
        flush = window.setTimeout(() => {
          if (capture.state === "recording") capture.stop();
        }, 100);
      };
      capture.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      capture.onstop = () => {
        signal.removeEventListener("abort", abort);
        resolve(new Blob(chunks, { type: capture.mimeType }));
      };
      media.onerror = capture.onerror = fail;
      media.onended = finish;
      media.onplaying = () => {
        if (media.currentTime + 0.15 < start) return fail();
        if (capture.state === "inactive" && !signal.aborted) {
          try {
            capture.start();
          } catch {
            fail();
          }
        }
      };
      media.currentTime = start;
      let last = start;
      let changed = performance.now();
      timer = window.setInterval(() => {
        if (media.currentTime >= end) finish();
        if (media.currentTime > last) {
          last = media.currentTime;
          changed = performance.now();
          progress(Math.min(end, last) - start);
        }
        if (performance.now() - changed > 15000) fail();
      }, 50);
      void Promise.all([context.resume(), media.play()]).catch(fail);
    });
    signal.throwIfAborted();
    const samples = await decode(result, true);
    const selected = samples.subarray(0, Math.round((end - start) * RATE));
    requireSound(selected);
    return selected;
  } finally {
    window.clearInterval(timer);
    window.clearTimeout(flush);
    media.onended = media.onerror = media.onplaying = null;
    media.pause();
    media.removeAttribute("src");
    media.load();
    if (recorder?.state === "recording") recorder.stop();
    stream.stream.getTracks().forEach((track) => track.stop());
    void context.close();
  }
}
