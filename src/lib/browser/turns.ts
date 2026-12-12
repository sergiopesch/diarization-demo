import type { DecisionLog } from "./evidence";

export type Turn = { start: number; end: number; speaker: number; text?: string };
type Activity = { offset: number; frames: number[] };
export type Track = Activity & { vector: Float32Array };
export type Region = Activity & { clean: number[] };
export const DEFAULT_THRESHOLD = 0.5;
export const RATE = 16000;
export const STRIDE = 270;
export const CENTER = 495;
const seconds = STRIDE / RATE;

// A ten-second window may contain more voices than the three available
// slots. Split a slot across a sustained near-silent pause before embedding
// it, so that the next speaker does not inherit the previous identity.
export function quietFrames(samples: Float32Array) {
  const energy = new Float64Array(Math.ceil(samples.length / STRIDE));
  let peak = 0;
  for (let i = 0; i < energy.length; i++) {
    const start = i * STRIDE + CENTER - STRIDE / 2;
    const end = Math.min(samples.length, start + STRIDE);
    for (let j = start; j < end; j++) energy[i] += samples[j] ** 2;
    peak = Math.max(peak, energy[i]);
  }
  // At least 50 dB below the loudest frame and below -72 dBFS.
  const floor = Math.min(peak * 0.00001, STRIDE * 0.00025 ** 2);
  const quiet = new Uint8Array(energy.length);
  let first = 0;
  for (let i = 0; i <= energy.length; i++) {
    if (energy[i] <= floor) continue;
    if (i - first >= 12) quiet.fill(1, first, i);
    first = i + 1;
  }
  return quiet;
}

// The seven classes are silence, three single speakers and three pairs.
// Indices have meaning within one ten-second window only.
const masks = [0, 1, 2, 4, 3, 5, 6];
export function decodeMasks(scores: Float32Array) {
  const active = new Uint8Array(scores.length / masks.length);
  for (let t = 0; t < active.length; t++) {
    const index = t * masks.length;
    let best = 0;
    for (let i = 1; i < masks.length; i++) {
      if (scores[index + i] > scores[index + best]) best = i;
    }
    active[t] = masks[best];
  }
  return active;
}

function cosine(a: Float32Array, b: Float32Array) {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

export function normalize(v: Float32Array) {
  const length = Math.sqrt(v.reduce((sum, x) => sum + x * x, 0));
  if (!Number.isFinite(length) || !length)
    throw Error("Could not isolate a voice. Try clearer audio.");
  return v.map((x) => x / length);
}

function centroid(tracks: Track[]) {
  const sum = new Float32Array(tracks[0].vector.length);
  for (const { frames, vector } of tracks) {
    const weight = Math.min(frames.length, 240);
    for (let i = 0; i < sum.length; i++) sum[i] += vector[i] * weight;
  }
  return normalize(sum);
}

// Join the same speech observed from different windows before clustering
// by voice. Only use unambiguous shared frames for this first pass.
function continuity<T extends Activity>(tracks: T[], log?: DecisionLog) {
  const groups: T[][] = [];
  const seen = new Map<number, number>();
  for (const track of tracks) {
    const counts = new Map<number, number>();
    for (const frame of track.frames) {
      const index = seen.get(frame);
      if (index !== undefined && index >= 0) counts.set(index, (counts.get(index) ?? 0) + 1);
    }
    const best = Array.from(counts).sort((a, b) => b[1] - a[1])[0];
    let index = groups.length;
    if (
      best &&
      best[1] >= 10 &&
      best[1] > track.frames.length * 0.15 &&
      !groups[best[0]].some((t) => t.offset === track.offset)
    ) {
      index = best[0];
      log?.record(groups[index][0], track, {
        reason: "continuity",
        joined: true,
        score: null,
        threshold: null,
        shared: best[1],
        groups: groups.length,
      });
    }
    if (!groups[index]) groups.push([]);
    groups[index].push(track);
    for (const frame of track.frames) {
      if (seen.has(frame) && seen.get(frame) !== index) seen.set(frame, -1);
      else seen.set(frame, index);
    }
  }
  return groups;
}

// An utterance is often observed four times in overlapping windows. Reuse a
// voice vector only inside the same continuous speech and on shared clean PCM.
// Keep each original frame mask for voting, even when its vector is reused.
export function planEmbeddings(regions: Region[], fast: boolean) {
  const tasks: { frames: number[]; indices: number[] }[] = [];
  const indices = new Map(regions.map((region, i) => [region, i]));
  for (const group of continuity(regions)) {
    const sources: { active: Set<number>; indices: number[] }[] = [];
    for (const region of group.sort((a, b) => b.clean.length - a.clean.length)) {
      const frames = region.clean;
      const index = indices.get(region)!;
      const shared = sources.find(({ active }) => {
        // Accurate needs near-identical views. Fast accepts a partial view
        // of a longer utterance when most of its samples already occur there.
        // Short replies need the extra observations in both modes.
        const needed = fast && active.size >= 120 ? frames.length * 0.6 : active.size * 0.98;
        if (frames.length < needed) return false;
        let common = 0;
        for (const frame of frames) if (active.has(frame)) common++;
        return common >= needed;
      });
      if (shared) shared.indices.push(index);
      else {
        const task = { frames, indices: [index] };
        tasks.push(task);
        sources.push({ active: new Set(frames), indices: task.indices });
      }
    }
  }
  return tasks;
}

// If two regions are active together in a window, their voices cannot
// be the same. Require sustained overlap to ignore boundary jitter.
function simultaneous(a: Track[], b: Track[]) {
  for (const left of a) {
    for (const right of b) {
      if (left.offset !== right.offset) continue;
      let shared = 0;
      let j = 0;
      for (const frame of left.frames) {
        while (j < right.frames.length && right.frames[j] < frame) j++;
        if (j === right.frames.length) break;
        if (right.frames[j] === frame) shared++;
      }
      // Reject a merge with 300 ms of overlap, supported by either
      // multiple observations or 300 ms of independent activity on each side.
      if (
        shared >= 18 &&
        (Math.min(a.length, b.length) > 1 ||
          Math.min(left.frames.length, right.frames.length) - shared >= 18)
      )
        return { shared, left, right };
    }
  }
  return null;
}

function bestColumn(row: number[]) {
  let best = 0;
  for (let i = 1; i < row.length; i++) if (row[i] > row[best]) best = i;
  return best;
}

function cluster(tracks: Track[], count: number, threshold: number, log?: DecisionLog) {
  const groups = continuity(tracks, log).map((members) => ({ members, voice: centroid(members) }));
  const similarity = (a: (typeof groups)[number], b: (typeof groups)[number]) => {
    const dot = cosine(a.voice, b.voice);
    const witness = !count && dot > threshold && simultaneous(a.members, b.members);
    if (witness) {
      log?.record(
        a.members[0],
        b.members[0],
        {
          reason: "overlap",
          joined: false,
          score: dot,
          threshold,
          shared: witness.shared,
          groups: groups.length,
        },
        witness
      );
      return -Infinity;
    }
    return dot;
  };
  // Reuse unchanged pair scores. Only the merged centroid needs new comparisons.
  const scores = groups.map((group, i) =>
    groups.slice(0, i).map((other) => similarity(group, other))
  );
  // A merge touches only one row and column of this triangular matrix.
  // Cache the best column per row so finding the next pair is a linear scan.
  const winners = scores.map(bestColumn);
  while (groups.length > Math.max(1, count)) {
    let best = count ? -Infinity : threshold;
    let pair: [number, number] | undefined;
    for (let i = 1; i < groups.length; i++) {
      const j = winners[i];
      if (scores[i][j] <= best) continue;
      best = scores[i][j];
      pair = [i, j];
    }
    if (!pair) break;
    const [i, j] = pair;
    log?.record(groups[j].members[0], groups[i].members[0], {
      reason: count ? "count" : "similarity",
      joined: true,
      score: best,
      threshold: count ? null : threshold,
      groups: groups.length - 1,
    });
    groups[j].members.push(...groups.splice(i, 1)[0].members);
    groups[j].voice = centroid(groups[j].members);
    scores.splice(i, 1);
    winners.splice(i, 1);
    for (let k = 0; k < groups.length; k++) {
      if (k >= i) scores[k].splice(i, 1);
      if (k !== j) scores[Math.max(k, j)][Math.min(k, j)] = similarity(groups[k], groups[j]);
      if (k < j) continue;
      const row = scores[k];
      const prior = winners[k];
      if (k === j || prior === i || prior === j) {
        winners[k] = bestColumn(row);
      } else {
        // Preserve the earlier-column tiebreaker after deleting column i.
        const old = prior > i ? prior - 1 : prior;
        winners[k] = row[j] > row[old] || (row[j] === row[old] && j < old) ? j : old;
      }
    }
  }

  // At the stopping point retain each survivor's closest eligible alternative.
  // This captures actual scores without storing the quadratic pair matrix.
  if (log && groups.length > 1) {
    const nearest = groups.map(() => -1);
    const best = groups.map(() => -Infinity);
    for (let i = 1; i < groups.length; i++) {
      for (let j = 0; j < i; j++) {
        const score = scores[i][j];
        if (score > best[i]) {
          best[i] = score;
          nearest[i] = j;
        }
        if (score > best[j]) {
          best[j] = score;
          nearest[j] = i;
        }
      }
    }
    nearest.forEach((j, i) => {
      if (j < 0 || (j < i && nearest[j] === i)) return;
      log.record(groups[i].members[0], groups[j].members[0], {
        reason: count ? "count" : "similarity",
        joined: false,
        score: best[i],
        threshold: count ? null : threshold,
        groups: groups.length,
      });
    });
  }

  // Short clips give weaker embeddings. Look for a second match against a
  // sustained voice before declaring a new speaker. Count repeated frames
  // only once and keep the manual cluster count independent of this pass.
  if (count) return groups;
  const support = groups.map(
    (group) => new Set(group.members.flatMap((t) => t.frames)).size * seconds
  );
  const anchors = groups.filter((_, i) => support[i] >= 2.5);
  if (!anchors.length) return groups;
  const kept = [...anchors];
  let remaining = groups.length;
  groups.forEach((group, i) => {
    if (support[i] >= 2.5) return;
    const compatible = anchors.filter((a) => {
      const witness = simultaneous(a.members, group.members);
      if (witness)
        log?.record(
          a.members[0],
          group.members[0],
          {
            reason: "overlap",
            joined: false,
            score: null,
            threshold: null,
            shared: witness.shared,
            support: support[i],
            groups: remaining,
          },
          witness
        );
      return !witness;
    });
    if (!compatible.length) {
      kept.push(group);
      return;
    }
    const nearest = compatible.reduce((a, b) =>
      cosine(group.voice, a.voice) >= cosine(group.voice, b.voice) ? a : b
    );
    const score = cosine(group.voice, nearest.voice);
    // Keep a brief, distinct reply corroborated by multiple windows.
    const distinct =
      anchors.length === 1 && group.members.length >= 2 && support[i] >= 0.3 && score < 0.15;
    const joined = (!distinct && support[i] < 1) || score > 0.4;
    if (joined) remaining--;
    log?.record(nearest.members[0], group.members[0], {
      reason: distinct ? "distinct" : "short",
      joined,
      score,
      threshold: distinct ? 0.15 : support[i] < 1 ? null : 0.4,
      support: support[i],
      groups: remaining,
    });
    if (joined) {
      nearest.members.push(...group.members);
    } else {
      kept.push(group);
    }
  });
  return kept;
}

export function buildTurns(
  tracks: Track[],
  coverage: Uint8Array,
  duration: number,
  count: number,
  log?: DecisionLog,
  threshold = DEFAULT_THRESHOLD
): Turn[] {
  return vote(cluster(tracks, count, threshold, log), coverage, duration, log);
}

export function speechTurns(regions: Activity[], coverage: Uint8Array, duration: number) {
  return vote([{ members: regions }], coverage, duration);
}

function vote(
  groups: { members: Activity[] }[],
  coverage: Uint8Array,
  duration: number,
  log?: DecisionLog
) {
  const turns: Turn[] = [];
  const votes = new Uint8Array(coverage.length);
  for (let id = 0; id < groups.length; id++) {
    const group = groups[id];
    votes.fill(0);
    for (const track of group.members) {
      for (const frame of track.frames) votes[frame]++;
    }
    let start = -1;
    for (let i = 0; i <= votes.length; i++) {
      if (votes[i] && votes[i] * 2 >= coverage[i]) {
        if (start === -1) start = i;
      } else if (start !== -1) {
        const from = start * seconds + CENTER / RATE;
        const to = Math.min(duration, i * seconds + CENTER / RATE);
        const last = turns.at(-1);
        if (last?.speaker === id && from - last.end <= 0.45) last.end = to;
        else if (to - from >= 0.18) turns.push({ speaker: id, start: from, end: to });
        start = -1;
      }
    }
  }
  const ids = new Map<number, number>();
  const labeled = turns
    .sort((a, b) => a.start - b.start)
    .map((turn) => {
      if (!ids.has(turn.speaker)) ids.set(turn.speaker, ids.size + 1);
      return { ...turn, speaker: ids.get(turn.speaker)! };
    });
  if (log)
    groups.forEach((group, id) => {
      for (const track of group.members) log.label(track, ids.get(id) ?? 0);
    });
  return labeled;
}

export type Word = { time: number; text: string };

// Assign each sample to one transcription chunk. Favor a nearby pause
// over cutting words at fixed boundaries, even when voices overlap.
export function transcriptionChunks(turns: Turn[], samples: number) {
  const pauses: number[] = [];
  let previousEnd = 0;
  for (const turn of turns) {
    if (turn.start - previousEnd >= 0.2)
      pauses.push(Math.round(((previousEnd + turn.start) / 2) * RATE));
    previousEnd = Math.max(previousEnd, turn.end);
  }
  const chunks: [number, number][] = [];
  for (let start = 0; start < samples;) {
    const target = start + 20 * RATE;
    let end = samples;
    if (samples - target > 2 * RATE) {
      end = target;
      let distance = 2 * RATE;
      for (const pause of pauses) {
        if (Math.abs(pause - target) < distance) {
          distance = Math.abs(pause - target);
          end = pause;
        }
      }
    }
    chunks.push([start, end]);
    start = end;
  }
  return chunks;
}

export function assignWords(turns: Turn[], words: Word[]): Turn[] {
  const result = turns.map((turn) => ({ ...turn, text: "" }));
  for (const word of words) {
    let nearest: (typeof result)[number] | undefined;
    let distance = 0.7;
    for (const turn of result) {
      if (turn.start > word.time + Math.max(distance, 0)) break;
      // Negative inside a turn. During overlap favor the voice closest
      // to the middle of its own turn, assigning each word only once.
      const gap = Math.max(turn.start - word.time, word.time - turn.end);
      const score = gap < 0 ? gap / (turn.end - turn.start) : gap;
      if (score < distance) {
        nearest = turn;
        distance = score;
      }
    }
    if (nearest) nearest.text += nearest.text ? " " + word.text : word.text;
  }
  return result.map((turn) => ({
    ...turn,
    text: (turn.text.charAt(0).toUpperCase() + turn.text.slice(1)).replace(/\bi\b/g, "I"),
  }));
}
