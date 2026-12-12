import { RATE, type Turn } from "./turns";

export type ChallengeSettings = {
  snrDb: number | null;
  room: boolean;
  overlapMs: number;
};

export const challengeDefaults: ChallengeSettings = {
  snrDb: 12,
  room: false,
  overlapMs: 0,
};

// The mono mix can only be separated at clean handoffs. A voice already
// sharing the same samples as another cannot be moved independently.
export function canOverlap(turns: Turn[]) {
  return (
    turns.length > 1 &&
    turns.every(
      ({ start, end, speaker }, i) =>
        start >= 0 &&
        end > start &&
        (!i || (turns[i - 1].end <= start && turns[i - 1].speaker !== speaker))
    )
  );
}

function handoffs(samples: Float32Array, turns: Turn[], overlapMs: number) {
  const frames = turns.map(({ start, end }) => ({
    from: Math.round(start * RATE),
    to: Math.round(end * RATE),
  }));
  const result = new Float32Array(samples.length);
  const requested = Math.round((overlapMs * RATE) / 1000);
  let shift = 0;
  for (let t = 0; t < frames.length; t++) {
    const current = frames[t];
    const prev = frames[t - 1];
    const next = frames[t + 1];
    if (prev) {
      // Cap very short lines to prevent three-way collisions.
      const limit = Math.floor(Math.min(prev.to - prev.from, current.to - current.from) / 2);
      shift += current.from - prev.to + Math.min(requested, limit);
    }
    // Cut in the middle of the pause, keeping the quiet consonants on
    // either side. A short edge taper avoids clicks at the splice.
    const from = prev ? Math.floor((prev.to + current.from) / 2) : 0;
    const to = next ? Math.floor((current.to + next.from) / 2) : samples.length;
    const fade = RATE * 0.005;
    for (let i = Math.max(from, shift); i < to && i < samples.length; i++) {
      const gain = Math.min(1, prev ? (i - from) / fade : 1, next ? (to - 1 - i) / fade : 1);
      result[i - shift] += samples[i] * gain;
    }
    turns[t].start = (current.from - shift) / RATE;
    turns[t].end = (current.to - shift) / RATE;
  }
  return result.subarray(0, samples.length - shift);
}

// Short early reflections, then four independent, damped delay lines and
// two all-pass diffusers. The direct sound stays at its original time.
function roomSound(samples: Float32Array) {
  const tail = new Float32Array(samples.length);
  for (const delay of [443, 541, 617, 733]) {
    const line = new Float32Array(delay);
    const feedback = 10 ** ((-3 * delay) / (0.58 * RATE));
    let damped = 0;
    for (let i = 0; i < samples.length; i++) {
      const index = i % delay;
      damped += 0.63 * (line[index] - damped);
      line[index] = samples[i] + damped * feedback;
      tail[i] += damped;
    }
  }
  for (const delay of [83, 31]) {
    const line = new Float32Array(delay);
    for (let i = 0; i < tail.length; i++) {
      const index = i % delay;
      const delayed = line[index];
      line[index] = tail[i] + 0.6 * delayed;
      tail[i] = delayed - 0.6 * line[index];
    }
  }
  for (let i = 0; i < samples.length; i++) {
    tail[i] =
      samples[i] +
      0.33 * (samples[i - 127] ?? 0) +
      0.22 * (samples[i - 229] ?? 0) +
      0.15 * (samples[i - 349] ?? 0) +
      0.18 * tail[i];
  }
  return tail;
}

// Filtered, gently shifting background murmur, with occasional quiet
// glass clinks. No extra voices, recordings or network requests. Reset
// the seed each run so the slider changes level, never the noise pattern.
function cafeNoise(length: number) {
  const noise = new Float32Array(length);
  let seed = 0x51ce43;
  function random() {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 0x100000000;
  }
  let floor = 0,
    bass = 0,
    mid = 0,
    high = 0;
  let murmur = 1,
    target = 1;
  for (let i = 0; i < length; i++) {
    if (i % 3200 === 0) target = 0.45 + random() * 1.1;
    murmur += 0.001 * (target - murmur);
    const white = random() + random() - 1;
    floor += 0.014 * (white - floor);
    bass += 0.075 * (white - bass);
    mid += 0.28 * (white - mid);
    high += 0.55 * (white - high);
    noise[i] = bass - floor + murmur * (mid - bass) + 0.3 * (high - mid) + 0.04 * (white - high);
  }
  for (let at = RATE; at < length; at += Math.round((1.4 + random() * 3) * RATE)) {
    const pitch = ((1300 + random() * 1100) * 2 * Math.PI) / RATE;
    let gain = 0.18;
    for (let j = 0; j < 2400 && at + j < length; j++) {
      noise[at + j] += gain * (Math.sin(j * pitch) + 0.42 * Math.sin(j * pitch * 1.73));
      gain *= 0.998;
    }
  }
  return noise;
}

function addBackground(samples: Float32Array, turns: Turn[], snrDb: number) {
  const noise = cafeNoise(samples.length);
  let signalPower = 0,
    noisePower = 0,
    previousEnd = 0;
  // Measure power only inside the union of the annotated speech intervals.
  // Long gaps and simultaneous speakers should not skew the requested SNR.
  for (const turn of turns) {
    const end = Math.min(samples.length, Math.round(turn.end * RATE));
    for (let i = Math.max(previousEnd, Math.round(turn.start * RATE)); i < end; i++) {
      signalPower += samples[i] ** 2;
      noisePower += noise[i] ** 2;
    }
    previousEnd = Math.max(previousEnd, end);
  }
  if (!noisePower) return;
  const gain = Math.sqrt(signalPower / noisePower) * 10 ** (-snrDb / 20);
  for (let i = 0; i < samples.length; i++) samples[i] += noise[i] * gain;
}

// Always start from the clean decoded sample, not the previous mix.
export function applyChallenge(
  original: Float32Array,
  reference: Turn[],
  settings: ChallengeSettings
) {
  const turns = reference.map((turn) => ({ ...turn }));
  const { snrDb, room, overlapMs } = settings;
  let samples =
    overlapMs > 0 && canOverlap(turns) ? handoffs(original, turns, overlapMs) : original.slice();
  if (room) samples = roomSound(samples);
  if (snrDb !== null) addBackground(samples, turns, snrDb);
  // A single gain preserves relative levels and the calibrated SNR.
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  if (peak > 0.97) {
    const gain = 0.97 / peak;
    for (let i = 0; i < samples.length; i++) samples[i] *= gain;
  }
  return { samples, turns };
}
