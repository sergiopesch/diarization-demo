// Only these short-lived summaries leave the analyser. No PCM is held in
// React state or written to storage.
export type Levels = { rms: number; peak: number };
export type Frame = Levels & { time: number };
export const WINDOW_SECONDS = 12;
export const SAMPLE_MS = 50;
export const ACTIVE_DB = -45;
export const WARNING_DB = -1;
export const FLOOR_DB = -90;

function db(amplitude: number) {
  if (!(amplitude > 0)) return FLOOR_DB;
  return Math.max(FLOOR_DB, Math.min(0, 20 * Math.log10(amplitude)));
}

export function measure(samples: Float32Array): Levels {
  let power = 0;
  let peak = 0;
  for (let index = 0; index < samples.length; index++) {
    const value = samples[index];
    if (!Number.isFinite(value)) continue;
    peak = Math.max(peak, Math.abs(value));
    power += value * value;
  }
  return { rms: samples.length ? db(Math.sqrt(power / samples.length)) : FLOOR_DB, peak: db(peak) };
}

// Display a linear -60 to 0 dBFS scale, including silence at the left edge.
export function meterPercent(db: number) {
  return Number.isFinite(db) ? Math.round(Math.min(1, Math.max(0, 1 + db / 60)) * 100) : 0;
}

export function appendFrame(history: Frame[], time: number, levels?: Levels) {
  const recent = history.filter((frame) => frame.time > time - WINDOW_SECONDS);
  if (levels) recent.push({ ...levels, time });
  return recent;
}

// Average in the power domain so words register clearly across brief pauses.
// Hold transient peaks long enough to read their level and adjust the gain.
export function meterLevels(history: Frame[]): Levels | undefined {
  const current = history.at(-1);
  if (!current) return;
  let peak = FLOOR_DB;
  let power = 0;
  let count = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const frame = history[i];
    const age = current.time - frame.time;
    if (age >= 1) break;
    peak = Math.max(peak, frame.peak);
    if (age < 0.35) {
      power += 10 ** (frame.rms / 10);
      count++;
    }
  }
  return { rms: db(Math.sqrt(power / count)), peak };
}

// Summarize observed windows only. A suspended or throttled tab may leave
// gaps in the waveform which do not establish either silence or speech.
export function activityPercent(history: Frame[]) {
  if (!history.length) return undefined;
  const active = history.reduce((sum, frame) => sum + Number(frame.rms >= ACTIVE_DB), 0);
  return Math.round((100 * active) / history.length);
}
