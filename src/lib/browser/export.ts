import type { Turn } from "./turns";

export type TurnFormat = "srt" | "vtt" | "rttm" | "csv";

function timecode(ms: number, separator: string) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const hours = pad(Math.floor(ms / 3_600_000));
  const minutes = pad(Math.floor(ms / 60_000) % 60);
  const seconds = pad(Math.floor(ms / 1000) % 60);
  return hours + ":" + minutes + ":" + seconds + separator + String(ms % 1000).padStart(3, "0");
}

function caption(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function cell(value: string) {
  // CSV quoting alone cannot prevent a spreadsheet from evaluating a formula.
  const prefix = /^[\s\u200B-\u200F\u2060]*[=+@-]/.test(value.normalize("NFKC")) ? "'" : "";
  return '"' + prefix + value.replace(/"/g, '""') + '"';
}

export function exportTurns(turns: Turn[], name: (speaker: number) => string, format: TurnFormat) {
  const sorted = turns.slice().sort((a, b) => a.start - b.start);
  const rows = sorted.map(({ start, end, speaker, text }, index) => {
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      end * 1000 >= Number.MAX_SAFE_INTEGER ||
      start < 0 ||
      end <= start ||
      !Number.isSafeInteger(speaker) ||
      speaker < 0
    )
      throw new RangeError("Each turn needs valid times and a speaker number.");
    const label = name(speaker).replace(/\s+/g, " ").trim() || "Speaker " + speaker;
    const words = text?.replace(/\s+/g, " ").trim() ?? "";
    if (format === "rttm") {
      // The numeric ID distinguishes speakers with the same display name.
      const id = "spk" + speaker + "_" + label.replace(/[\s<>#;]+/g, "_");
      const duration = Math.max(0.000001, end - start).toFixed(6);
      return `SPEAKER recording 1 ${start.toFixed(6)} ${duration} <NA> <NA> ${id} <NA> <NA>`;
    }
    if (format === "csv")
      return [speaker, cell(label), start.toFixed(6), end.toFixed(6), cell(words)].join(",");

    const separator = format === "srt" ? "," : ".";
    const from = Math.round(start * 1000);
    const to = Math.max(from + 1, Math.round(end * 1000));
    const timing = timecode(from, separator) + " --> " + timecode(to, separator);
    const cue = caption(words ? label + ": " + words : label);
    return (format === "srt" ? index + 1 + "\n" : "") + timing + "\n" + cue;
  });
  if (format === "rttm") return rows.length ? rows.join("\n") + "\n" : "";
  if (format === "csv")
    return ["speaker_id,speaker,start_seconds,end_seconds,text", ...rows].join("\r\n") + "\r\n";
  return (format === "vtt" ? "WEBVTT\n\n" : "") + (rows.length ? rows.join("\n\n") + "\n" : "");
}
