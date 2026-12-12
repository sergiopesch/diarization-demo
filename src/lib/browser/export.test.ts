import { describe, expect, it } from "vitest";
import { exportTurns } from "./export";

describe("speaker turn exports", () => {
  const label = (id: number) => (id === 1 ? "Maya" : "Alex");

  it("numbers SRT cues in order, rounds across hour boundaries and preserves short turns", () => {
    const turns = [
      { start: 3600, end: 3600.0001, speaker: 2 },
      { start: 59.9996, end: 3599.9999, speaker: 1, text: "Ready?" },
    ];
    expect(exportTurns(turns, label, "srt")).toBe(
      "1\n00:01:00,000 --> 01:00:00,000\nMaya: Ready?\n\n" +
        "2\n01:00:00,000 --> 01:00:00,001\nAlex\n"
    );
    expect(turns[0].speaker).toBe(2);
  });

  it("writes overlapping VTT cues and escapes markup, arrows and blank lines", () => {
    const turns = [
      { start: 0.125, end: 2, speaker: 1, text: "Now\n\n--> later" },
      { start: 1.5, end: 3, speaker: 2, text: " " },
    ];
    expect(exportTurns(turns, (id) => (id === 1 ? "<A> & B" : ""), "vtt")).toBe(
      "WEBVTT\n\n00:00:00.125 --> 00:00:02.000\n&lt;A&gt; &amp; B: Now --&gt; later\n\n" +
        "00:00:01.500 --> 00:00:03.000\nSpeaker 2\n"
    );
  });

  it("keeps unique RTTM speaker IDs, time in seconds and positive durations", () => {
    const turns = [
      { start: 0.5, end: 2, speaker: 1 },
      { start: 1.25, end: 3.75, speaker: 2 },
    ];
    expect(exportTurns(turns, () => "Lee\tK.", "rttm")).toBe(
      "SPEAKER recording 1 0.500000 1.500000 <NA> <NA> spk1_Lee_K. <NA> <NA>\n" +
        "SPEAKER recording 1 1.250000 2.500000 <NA> <NA> spk2_Lee_K. <NA> <NA>\n"
    );
  });

  it("quotes both CSV text columns, handles missing text and preserves Unicode", () => {
    const turns = [
      { start: 0.1, end: 1.5, speaker: 1, text: 'Yes, "please".' },
      { start: 1.5, end: 2, speaker: 2 },
    ];
    expect(exportTurns(turns, () => "Zoë, A.", "csv")).toBe(
      "speaker_id,speaker,start_seconds,end_seconds,text\r\n" +
        '1,"Zoë, A.",0.100000,1.500000,"Yes, ""please""."\r\n' +
        '2,"Zoë, A.",1.500000,2.000000,""\r\n'
    );
  });

  it.each(["=", "+", "-", "@", "＝", "＋", "－", "＠", "\u200B="])(
    "neutralizes spreadsheet formulas beginning with %s in either user-controlled field",
    (prefix) => {
      const field = prefix + "SUM(1,2)";
      const turns = [{ start: 0, end: 1, speaker: 1, text: "\t" + field }];
      const csv = exportTurns(turns, () => " \n" + field, "csv");
      expect(csv.split("\r\n")[1]).toBe(`1,"'${field}",0.000000,1.000000,"'${field}"`);
    }
  );

  it("returns only the format header for empty exports and rejects malformed times", () => {
    expect(exportTurns([], label, "vtt")).toBe("WEBVTT\n\n");
    expect(exportTurns([], label, "srt")).toBe("");
    expect(exportTurns([], label, "rttm")).toBe("");
    expect(exportTurns([], label, "csv")).toBe(
      "speaker_id,speaker,start_seconds,end_seconds,text\r\n"
    );
    expect(() => exportTurns([{ start: 0, end: NaN, speaker: 1 }], label, "srt")).toThrow(
      RangeError
    );
  });
});
