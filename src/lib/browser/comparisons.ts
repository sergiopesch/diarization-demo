import { speakerBands } from "./demo";
import type { ErrorCounts, ErrorSpan, SpeakerMatch } from "./score";
import type { Turn } from "./turns";

export type DifferenceFilter = "all" | keyof ErrorCounts;

// An interval with two missing voices contributes twice as much as a
// single missing voice. Start at the interval contributing most to the
// selected metric, while keeping navigation in chronological order.
export function differences(spans: ErrorSpan[], filter: DifferenceFilter) {
  const items = filter === "all" ? spans : spans.filter((span) => span[filter] > 0);
  let biggest = 0;
  let max = 0;
  items.forEach((span, index) => {
    const count = filter === "all" ? span.missed + span.falseAlarm + span.confused : span[filter];
    const contribution = (span.end - span.start) * count;
    if (contribution > max) {
      biggest = index;
      max = contribution;
    }
  });
  return { items, biggest };
}

export function contextWindow(span: ErrorSpan, duration: number) {
  return { start: Math.max(0, span.start - 1.5), end: Math.min(duration, span.end + 1.5) };
}

// Visualize simultaneous voices exactly as scored. Edits may leave two
// overlapping entries for the same speaker, which still count only once.
export function comparisonTrack(turns: Turn[], mapping?: SpeakerMatch[]) {
  const colors = mapping && new Map(mapping.map((pair) => [pair.predicted, pair.reference]));
  const ids = new Map<number, number>();
  const latest = new Map<number, Turn>();
  const unique: Turn[] = [];
  for (const { speaker, start, end } of turns
    .slice()
    .sort((a, b) => a.start - b.start || a.speaker - b.speaker)) {
    const previous = latest.get(speaker);
    if (previous && previous.end >= start) {
      previous.end = Math.max(previous.end, end);
    } else {
      const next = { speaker, start, end };
      unique.push(next);
      latest.set(speaker, next);
    }
    ids.set(speaker, colors ? (colors.get(speaker) ?? 0) : speaker);
  }
  const bars = speakerBands(unique);
  const lanes = bars.reduce((n, bar) => Math.max(n, bar.lane + 1), 1);
  return { bars, lanes, ids };
}
