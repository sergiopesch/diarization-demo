import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, AudioLines } from "lucide-react";
import { RATE, type Turn } from "@/lib/browser/turns";
import { timestamp, wavePeaks } from "@/lib/browser/audio";
import { speakerBands } from "@/lib/browser/demo";
import { color, SpeakerMark } from "./speaker-mark";

export type Monitor = { solo?: number; muted: number[] };
export const fullMix: Monitor = { muted: [] };

type Props = {
  audioRef: React.RefObject<HTMLAudioElement>;
  playing: boolean;
  setTime: (time: number, sync?: boolean) => void;
  samples: Float32Array;
  names?: Record<number, string>;
  time: number;
  offset: number;
  turns: Turn[];
  busy: boolean;
  selected: number;
  jump: (i: number) => void;
  onSeek: (time: number) => void;
  monitor: Monitor;
  setMonitor: (mix: Monitor) => void;
  zoom: number;
};

const pct = (fraction: number) => fraction * 100 + "%";
const axisTime = (time: number) => timestamp(time).replace(/^0/, "");

// A single SVG path per color keeps the number of DOM nodes independent of
// waveform resolution. Keep heights normalized to this view, including zoom.
function bar(i: number, peak: number) {
  const height = Math.max(2, peak - 4);
  return `M${i * 5 + 2.5} ${50 - height / 2}v${height}`;
}

export const Signal = memo(function Signal({
  samples,
  turns,
  from = 0,
  to = samples.length / RATE,
  count = 360,
}: {
  samples: Float32Array;
  turns: Turn[];
  from?: number;
  to?: number;
  count?: number;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [bars, setBars] = useState(count);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width)
        setBars(Math.min(count, Math.ceil(entry.contentRect.width / 3.5)));
    });
    observer.observe(svg.current!);
    return () => observer.disconnect();
  }, [count]);

  const shape = useMemo(() => {
    const peaks = wavePeaks(samples.subarray(Math.round(from * RATE), Math.round(to * RATE)), bars);
    const paths = new Map<string, string>();
    let index = 0;
    peaks.forEach((peak, i) => {
      const point = from + ((i + 0.5) / bars) * (to - from);
      while (index < turns.length && turns[index].end <= point) index++;
      const turn = turns[index];
      const ink = turn && turn.start <= point ? color(turn.speaker) : "#79819e";
      paths.set(ink, (paths.get(ink) ?? "") + bar(i, peak));
    });
    return Array.from(paths, ([ink, d]) => <path key={ink} d={d} stroke={ink} />);
  }, [samples, turns, from, to, bars]);
  return (
    <svg
      ref={svg}
      className="signal"
      viewBox={`0 0 ${bars * 5} 100`}
      preserveAspectRatio="none"
      aria-hidden
    >
      {shape}
    </svg>
  );
});

// Individual lanes show intervals of the same mono mix, including overlaps.
const TrackWave = memo(function TrackWave({
  samples,
  start,
  end,
  width,
}: {
  samples: Float32Array;
  start: number;
  end: number;
  width: number;
}) {
  const count = Math.max(2, Math.ceil(width * 340));
  const peaks = wavePeaks(
    samples.subarray(Math.round(start * RATE), Math.round(end * RATE)),
    count
  );
  return (
    <svg viewBox={`0 0 ${count * 5} 100`} preserveAspectRatio="none" aria-hidden>
      <path d={peaks.map((peak, i) => bar(i, peak)).join("")} stroke="currentColor" />
    </svg>
  );
});

function clock(s: number, step: number) {
  const tenth = Math.round(s * 10);
  return step < 1 ? axisTime(tenth / 10) + "." + (tenth % 10) : axisTime(s);
}

export function Tracks({
  playing,
  audioRef,
  setTime,
  samples,
  turns,
  names,
  time,
  offset,
  busy,
  selected,
  jump,
  onSeek,
  monitor,
  setMonitor,
  zoom,
}: Props) {
  const preview = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const duration = samples.length / RATE;
  const length = duration / zoom;
  const [position, setPosition] = useState({ zoom: 1, start: 0 });
  // Pin the zoom window until playback or a jump crosses its edge.
  let from = position.start;
  if (position.zoom !== zoom || time < from - 0.001 || time > from + length + 0.001) {
    from = Math.max(
      0,
      Math.min(duration - length, time - length * (zoom !== position.zoom ? 0.5 : 0.14))
    );
    setPosition({ zoom, start: from });
  }
  const to = Math.min(duration, from + length);
  const interval = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60].find((n) => length / n <= 16) ?? 60;
  const ticks = Array.from({ length: Math.floor(length / interval) + 1 }, (_, i) => i * interval);
  const all = useMemo(() => speakerBands(turns), [turns]);
  const ids = useMemo(
    () => Array.from(new Set(turns.map((t) => t.speaker))).sort((a, b) => a - b),
    [turns]
  );
  const tracks = useMemo(
    () =>
      all
        .map((t, i) => ({ ...t, i, first: Math.max(from, t.start), last: Math.min(to, t.end) }))
        .filter((t) => t.first < t.last),
    [all, from, to]
  );
  const { lanes, bySpeaker } = useMemo(() => {
    const bySpeaker = new Map<number, typeof tracks>();
    let lanes = 1;
    for (const track of tracks) {
      lanes = Math.max(lanes, track.lane + 1);
      if (!bySpeaker.has(track.speaker)) bySpeaker.set(track.speaker, []);
      bySpeaker.get(track.speaker)!.push(track);
    }
    return { lanes, bySpeaker };
  }, [tracks]);
  const name = (id: number) => names?.[id] || "Speaker " + id;
  const move = (n: number) => onSeek(Math.max(0, Math.min(n, duration)));
  const solo = monitor.solo;
  const muted = monitor.muted;
  const percent = pct((time - from) / length);
  const haveLanes = !!ids.length && !collapsed;
  const grid = useRef<HTMLDivElement>(null);
  const isolating = solo !== undefined || muted.length > 0;

  // Move only the cursors on animation frames. Still enforce passage stops
  // every frame, but refresh the transcript and inspectors at a lower rate.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !playing || !grid.current) return;
    const cursors = grid.current.querySelectorAll<HTMLElement>(".playhead, .lane-cursor");
    let frame: number;
    let last = -Infinity;
    const tick = (now: number) => {
      if (!audio.paused) {
        const at = Math.min(audio.currentTime, duration);
        const position = pct(Math.min(1, Math.max(0, (at - from) / length)));
        cursors.forEach((cursor) => {
          cursor.style.left = position;
        });
        const sync = now - last >= (isolating ? 30 : 100) || at > to;
        if (sync) last = now;
        setTime(at, sync);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [audioRef, playing, duration, from, to, length, setTime, haveLanes, ids, isolating]);
  return (
    <div ref={grid} className="multitrack" data-tracks={haveLanes}>
      <div className="overview-row">
        {!!ids.length && (
          <button
            className="track-switch"
            aria-label="Speaker tracks"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            <AudioLines size={24} />
            <span>
              {collapsed ? "Show tracks" : "Full mix"}
              {!collapsed && (
                <small>
                  {axisTime(from + offset)} – {axisTime(Math.round(to + offset))}
                </small>
              )}
            </span>
            {collapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </button>
        )}
        <div className="overview">
          <div
            className="timeline"
            onPointerMove={(event) => {
              const node = preview.current;
              if (!node || event.pointerType === "touch") return;
              const rect = event.currentTarget.getBoundingClientRect();
              const x = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
              node.style.left = Math.min(rect.width - 33, Math.max(33, x)) + "px";
              node.textContent = clock(offset + from + (x * length) / rect.width, 0.1);
              node.hidden = false;
            }}
            onPointerLeave={() => {
              if (preview.current) preview.current.hidden = true;
            }}
          >
            <div className="scrub-time" ref={preview} aria-hidden hidden />
            <Signal samples={samples} turns={turns} from={from} to={to} />
            <div
              className="bands"
              style={lanes > 1 ? { height: Math.min(6, lanes) * 13 } : undefined}
              role="group"
              aria-label="Waveform passages"
            >
              {tracks.map(({ speaker, start, end, lane, i, first, last }) => (
                <span
                  key={i}
                  role="button"
                  aria-label={`Play passage ${i + 1}, ${name(speaker)} at ${(start + offset).toFixed(2)} seconds`}
                  title={`${name(speaker)} · ${(start + offset).toFixed(2)} – ${(end + offset).toFixed(2)} s`}
                  aria-current={selected === i}
                  tabIndex={busy ? -1 : 0}
                  onClick={() => jump(i)}
                  onKeyDown={(e) => {
                    if ([" ", "Enter"].includes(e.key)) {
                      e.preventDefault();
                      jump(i);
                    }
                  }}
                  style={{
                    background: color(speaker),
                    left: pct((first - from) / length),
                    width: pct((last - first) / length),
                    top: pct(lane / lanes),
                    height: `calc(${100 / lanes}% - 1px)`,
                  }}
                />
              ))}
            </div>
            <div className="playhead" style={{ left: percent }} />
            <input
              type="range"
              min={from}
              max={to}
              step="0.01"
              value={time}
              aria-label="Seek audio"
              disabled={busy}
              onKeyDown={(e) => {
                if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
                  e.preventDefault();
                  move(time + (e.key === "ArrowLeft" ? -1 : 1) * (zoom > 1 ? 0.1 : 1));
                }
              }}
              aria-valuetext={timestamp(time + offset)}
              onChange={(e) => move(+e.target.value)}
            />
          </div>
          <div className="ruler" aria-hidden>
            {ticks.map((t, i) => (
              <span key={i} style={{ left: pct(t / length) }}>
                {clock(t + from + offset, interval)}
              </span>
            ))}
          </div>
        </div>
      </div>
      {haveLanes && (
        <div className="separate-tracks" role="group" aria-label="Speaker intervals">
          {ids.map((id) => {
            const off = solo !== undefined ? solo !== id : muted.includes(id);
            return (
              <div key={id} className="speaker-lane">
                <div className="lane-name">
                  <SpeakerMark id={id} size={16} />
                  <span data-short={"S" + id} title={name(id)}>
                    {name(id)}
                  </span>
                  <button
                    aria-label={"Solo " + name(id)}
                    title={"Only hear times when " + name(id) + " speaks"}
                    aria-pressed={solo === id}
                    disabled={busy}
                    onClick={() => setMonitor(solo === id ? fullMix : { solo: id, muted: [] })}
                  >
                    S
                  </button>
                  <button
                    aria-label={"Mute " + name(id)}
                    title={"Mute periods when " + name(id) + " speaks"}
                    aria-pressed={muted.includes(id)}
                    disabled={busy}
                    onClick={() =>
                      setMonitor({
                        muted: muted.includes(id) ? muted.filter((n) => n !== id) : [...muted, id],
                      })
                    }
                  >
                    M
                  </button>
                </div>
                <div
                  className="track-line"
                  style={{ backgroundSize: pct(interval / length) + " 100%" }}
                >
                  {bySpeaker.get(id)?.map(({ first, last, i, start, end }) => {
                    const width = (last - first) / length;
                    return (
                      <button
                        key={i}
                        disabled={busy}
                        aria-label={`Hear ${name(id)} from ${(start + offset).toFixed(2)} to ${(end + offset).toFixed(2)} seconds`}
                        aria-current={selected === i}
                        data-muted={off}
                        title={`${name(id)} · ${(start + offset).toFixed(2)} – ${(end + offset).toFixed(2)} s`}
                        style={{
                          left: pct((first - from) / length),
                          width: pct(width),
                          color: color(id),
                          backgroundColor: color(id) + "24",
                        }}
                        onClick={() => jump(i)}
                      >
                        <TrackWave samples={samples} start={first} end={last} width={width} />
                      </button>
                    );
                  })}
                  <div className="lane-cursor" aria-hidden style={{ left: percent }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
      {zoom > 1 && (
        <div className="timeline-pan">
          <span>{axisTime(offset)}</span>
          <input
            aria-label="Pan timeline"
            type="range"
            disabled={busy}
            min="0"
            max={duration - length}
            step=".01"
            value={from}
            onChange={(e) => {
              const start = +e.target.value;
              setPosition({ start, zoom });
              move(start + Math.min(length, Math.max(0, time - from)));
            }}
          />
          <span>{axisTime(duration + offset)}</span>
        </div>
      )}
      {(solo !== undefined || muted.length > 0) && (
        <div className="listening-note">
          <span>
            {solo !== undefined ? "Solo · " + name(solo) : "Muted · " + muted.map(name).join(", ")}.
            Controls affect the whole mix during these times, including overlaps.
          </span>
          <button onClick={() => setMonitor(fullMix)}>Reset mix</button>
        </div>
      )}
    </div>
  );
}
