import { RATE, type Turn } from "./turns";

export const MAX_SECONDS = 600;
export const MAX_BYTES = 100 * 1024 * 1024;

export async function decode(blob: Blob, recorded = false) {
  if (!blob.size) throw Error("This recording is empty.");
  if (blob.size > MAX_BYTES) throw Error("Choose an audio file smaller than 100 MB.");
  const context = new OfflineAudioContext(1, 1, RATE);
  const buffer = await context.decodeAudioData(await blob.arrayBuffer()).catch(() => {
    throw Error("Couldn’t decode this recording. Try WAV, MP3 or WebM audio.");
  });
  if (!recorded && buffer.duration > MAX_SECONDS)
    throw Error("Choose a recording up to 10 minutes long.");
  if (buffer.duration < 0.5) throw Error("Record at least half a second of speech.");
  // MediaRecorder timers and codec padding can run past the stop time.
  const samples = buffer.getChannelData(0).subarray(0, MAX_SECONDS * RATE);
  for (let i = 1; i < buffer.numberOfChannels; i++) {
    const channel = buffer.getChannelData(i);
    for (let j = 0; j < samples.length; j++) samples[j] += channel[j];
  }
  if (buffer.numberOfChannels > 1) {
    for (let j = 0; j < samples.length; j++) samples[j] /= buffer.numberOfChannels;
  }
  return samples;
}

export function wavePeaks(samples: Float32Array, bars = 360) {
  const stride = samples.length / bars;
  const peaks = Array.from({ length: bars }, (_, bar) => {
    let peak = 0;
    for (let i = Math.floor(bar * stride); i < (bar + 1) * stride; i++) {
      peak = Math.max(peak, Math.abs(samples[i] ?? 0));
    }
    return peak;
  });
  const max = Math.max(0.001, ...peaks);
  return peaks.map((peak) => Math.round(100 * (peak / max) ** 0.64));
}

export function timestamp(seconds: number) {
  return [Math.floor(seconds / 60), Math.floor(seconds % 60)]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

export function speakerStats(turns: Turn[]) {
  const durations = new Map<number, number>();
  const lastEnd = new Map<number, number>();
  let total = 0;
  // The editor can reassign overlapping turns to the same person.
  for (const { start, end, speaker } of turns) {
    const previous = lastEnd.get(speaker) ?? 0;
    const seconds = Math.max(0, end - Math.max(start, previous));
    lastEnd.set(speaker, Math.max(previous, end));
    durations.set(speaker, (durations.get(speaker) ?? 0) + seconds);
    total += seconds;
  }
  const stats = Array.from(durations, ([id, seconds]) => {
    const share = (seconds / total) * 100;
    return { id, seconds, share, percent: Math.floor(share) };
  });
  // Allocate leftover percentage points to the largest fractional parts.
  const points = 100 - stats.reduce((sum, item) => sum + item.percent, 0);
  const remainder = [...stats].sort((a, b) => b.share - b.percent - (a.share - a.percent));
  for (const stat of remainder.slice(0, points)) stat.percent++;
  return stats;
}

export function exportText(turns: Turn[], name: (speaker: number) => string) {
  return turns
    .map(
      (t) =>
        `[${timestamp(t.start)} – ${timestamp(t.end)}] ${name(t.speaker)}${t.text ? "  " + t.text : ""}`
    )
    .join("\n\n");
}
// Render just the requested turns from the original 16 kHz mix. Intersections
// are included once, so a correction never duplicates a stretch of audio.
export function speakerWav(samples: Float32Array, turns: Turn[], speaker: number) {
  const spans: [number, number][] = [];
  for (const turn of turns) {
    if (turn.speaker !== speaker) continue;
    const from = Math.max(0, Math.round(turn.start * RATE));
    const to = Math.min(samples.length, Math.round(turn.end * RATE));
    if (to <= from) continue;
    const previous = spans.at(-1);
    if (previous && from <= previous[1]) previous[1] = Math.max(previous[1], to);
    else spans.push([from, to]);
  }
  return monoWav(samples, spans, Math.round(RATE * 0.15));
}

// A standalone PCM file keeps a video excerpt's playback and analysis on
// the same sample grid and lets us release the original video immediately.
export function monoWav(
  samples: Float32Array,
  spans: [number, number][] = [[0, samples.length]],
  gap = 0
) {
  const frames = spans.reduce((count, [a, b], i) => count + (b - a) + (i ? gap : 0), 0);
  const data = new ArrayBuffer(44 + 2 * frames);
  const view = new DataView(data);
  const tag = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  tag(0, "RIFF");
  view.setUint32(4, data.byteLength - 8, true);
  tag(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, frames * 2, true);
  let cursor = 44;
  for (const [start, end] of spans) {
    for (let i = start; i < end; i++) {
      // A 4 ms ramp at the cuts prevents clicks.
      const taper = gap ? Math.min(1, (i - start) / 64, (end - 1 - i) / 64) : 1;
      const amplitude = Math.max(-1, Math.min(1, samples[i])) * taper;
      view.setInt16(cursor, Math.round(amplitude * 32767), true);
      cursor += 2;
    }
    cursor += 2 * gap;
  }
  return new Blob([data], { type: "audio/wav" });
}
