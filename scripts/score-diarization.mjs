// Score one recording, including overlaps, with no boundary exclusion.
import { readFileSync } from "node:fs";

const [, , path, uri, output] = process.argv;
if (!output) {
  throw Error("Usage: node scripts/score-diarization.mjs reference.rttm clip-id speaker-turns.json");
}
const reference = readFileSync(path, "utf8")
  .trim()
  .split(/\r?\n/)
  .map((line) => line.trim().split(/\s+/))
  .filter((row) => row[0] === "SPEAKER" && row[1] === uri)
  .map((row) => ({ start: +row[3], end: +row[3] + +row[4], speaker: row[7] }));
const predicted = JSON.parse(readFileSync(output, "utf8"));
if (!reference.length) throw Error("No reference speech for " + uri);
if (!Array.isArray(predicted)) throw Error("Expected the JSON array exported from Diarization Demo.");
const all = reference.concat(predicted);
for (const { start, end, speaker } of all) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || !speaker)
    throw Error("Invalid turn. Check the reference file and the exported JSON.");
}
const boundaries = [...new Set(all.flatMap((t) => [t.start, t.end]))].sort((a, b) => a - b);
const labels = (rows) => [...new Set(rows.map((t) => t.speaker))];
const active = (rows, time) => labels(rows.filter((t) => t.start <= time && t.end > time));
const truth = labels(reference);
const detected = labels(predicted);
if (truth.length > 12) throw Error("This small-clip scorer supports up to 12 reference speakers.");
const overlap = detected.map(() => truth.map(() => 0));
let total = 0;
let missed = 0;
let extra = 0;
for (let i = 1; i < boundaries.length; i++) {
  const time = boundaries[i - 1];
  const seconds = boundaries[i] - time;
  const r = active(reference, time);
  const p = active(predicted, time);
  total += seconds * r.length;
  missed += seconds * Math.max(0, r.length - p.length);
  extra += seconds * Math.max(0, p.length - r.length);
  for (const a of p) {
    for (const b of r) overlap[detected.indexOf(a)][truth.indexOf(b)] += seconds;
  }
}

// Find the one-to-one speaker mapping with the most correctly attributed time.
// Each bit represents one reference speaker already assigned to a prediction.
let scores = new Map([[0, 0]]);
for (const row of overlap) {
  const next = new Map(scores);
  for (const [mask, score] of scores) {
    row.forEach((seconds, index) => {
      const bit = 1 << index;
      if (mask & bit || !seconds) return;
      next.set(mask | bit, Math.max(next.get(mask | bit) ?? 0, score + seconds));
    });
  }
  scores = next;
}
const confused = Math.max(0, total - missed - Math.max(...scores.values()));
console.log({
  uri,
  referenceSpeakers: truth.length,
  detectedSpeakers: detected.length,
  referenceSeconds: total,
  missed,
  falseAlarm: extra,
  confused,
  derPercent: (100 * (missed + extra + confused)) / total,
});
