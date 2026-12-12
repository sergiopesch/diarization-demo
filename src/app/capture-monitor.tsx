import { Bookmark, Mic, MonitorSpeaker, Play, Square } from "lucide-react";
import { MAX_SECONDS, timestamp } from "@/lib/browser/audio";
import {
  ACTIVE_DB,
  FLOOR_DB,
  WARNING_DB,
  WINDOW_SECONDS,
  activityPercent,
  meterPercent,
  type Frame,
  type Levels,
} from "@/lib/browser/levels";

export type CaptureStatus = {
  system: boolean;
  elapsed: number;
  muted: boolean;
  quiet: boolean;
  levels?: Levels;
  history: Frame[];
  markers: number[];
};

function diagnosis({ levels, system, muted, quiet }: CaptureStatus) {
  if (!levels) return { label: "Level meter unavailable. Recording continues." };
  if (muted)
    return {
      label: "Input muted",
      advice: system ? "Check your tab audio sharing settings." : "Unmute your microphone.",
    };
  if (quiet)
    return {
      label: "No sound",
      advice: system
        ? "Play the shared tab and check its volume."
        : "Check microphone access and volume.",
    };
  if (levels.peak >= WARNING_DB)
    return {
      label: "Near clipping",
      advice: system ? "Lower the player volume." : "Lower the input gain or move back.",
    };
  return { label: levels.rms < ACTIVE_DB ? "Quiet input" : "Sound detected" };
}

function markerTime(seconds: number) {
  return timestamp(seconds) + "." + (Math.floor(seconds * 10) % 10);
}

function levelText(value: number) {
  return (value === FLOOR_DB ? "≤" : "") + Math.round(value) + " dBFS";
}

const WIDTH = 1440;
const tickLabels = [12, 9, 6, 3, 0];

// Each stroke is the peak of a short buffer, scaled by its square root to
// keep softer sounds visible. Measured timestamps preserve background gaps.
function Trace({ status }: { status: CaptureStatus }) {
  const { history, markers, elapsed } = status;
  const paths = { quiet: "", active: "", loud: "" };
  const x = (time: number) => Math.round(WIDTH * (1 - (elapsed - time) / WINDOW_SECONDS));
  for (const frame of history) {
    const height = Math.max(1, Math.round(47 * 10 ** (frame.peak / 40)));
    const kind = frame.peak >= WARNING_DB ? "loud" : frame.rms >= ACTIVE_DB ? "active" : "quiet";
    paths[kind] += "M" + x(frame.time) + " " + (50 - height) + "v" + height * 2;
  }
  return (
    <div className="capture-chart" aria-hidden="true">
      <svg preserveAspectRatio="none" viewBox="0 0 1440 100">
        <path className="capture-grid" d="M0 50H1440 M360 0V100 M720 0V100 M1080 0V100" />
        <g strokeWidth="4" strokeLinecap="round">
          <path d={paths.quiet} stroke="#8892b8" />
          <path d={paths.active} stroke="#b99bff" />
          <path d={paths.loud} stroke="#ffb276" />
        </g>
      </svg>
      {markers.map(
        (time, index) =>
          elapsed - time < WINDOW_SECONDS && (
            <span
              className="capture-pin"
              key={time}
              style={{ left: (100 * x(time)) / WIDTH + "%" }}
            >
              <b>{index + 1}</b>
            </span>
          )
      )}
      <div className="capture-ticks">
        {tickLabels.map((age) => (
          <span key={age}>{age ? "−" + age + " s" : "Now"}</span>
        ))}
      </div>
    </div>
  );
}

function Signal({ levels }: { levels: Levels }) {
  return (
    <div className="capture-signal">
      <div>
        <span>
          RMS <b>{levelText(levels.rms)}</b>
        </span>
        <span>
          Peak <b>{levelText(levels.peak)}</b>
        </span>
      </div>
      <div className="capture-gauge" aria-hidden="true">
        <i style={{ width: meterPercent(levels.rms) + "%" }} />
        <b style={{ left: meterPercent(levels.peak) + "%" }} />
      </div>
    </div>
  );
}

type MonitorProps = {
  status?: CaptureStatus;
  compact?: boolean;
  mark: () => void;
  stop: () => void;
};

export function CaptureMonitor({ status, compact, mark, stop }: MonitorProps) {
  if (!status)
    return (
      <div className="capture-request" role="status">
        Allow audio capture in your browser, or cancel the request.
      </div>
    );
  const { history, levels, markers, elapsed, system } = status;
  const { label, advice } = diagnosis(status);
  const activity = activityPercent(history);
  const latest = markers.at(-1);
  return (
    <section
      className={compact ? "live-capture compact" : "live-capture"}
      aria-label="Live recording"
    >
      <div className="capture-heading">
        <div>
          {system ? <MonitorSpeaker size={22} /> : <Mic size={22} />}
          {system ? "Shared tab" : "Microphone"}
        </div>
        <div className="capture-clock" role="timer" aria-label="Recording time">
          <span aria-hidden="true" /> {timestamp(elapsed)} <small>/ {timestamp(MAX_SECONDS)}</small>
        </div>
      </div>
      {levels && <Trace status={status} />}
      <div className="capture-summary">
        {levels && <Signal levels={levels} />}
        <div className="capture-feedback">
          <div className="capture-diagnosis" data-warning={!!advice}>
            {label}
          </div>
          {levels && activity !== undefined && (
            <div className="capture-activity">
              <span>Active {activity}%</span>
              <span>Quiet {100 - activity}%</span>
            </div>
          )}
        </div>
      </div>
      <div className="capture-note">
        {levels && (
          <>
            Activity counts any sound above {ACTIVE_DB} dBFS in the last {WINDOW_SECONDS}{" "}
            seconds.{" "}
          </>
        )}
        {advice ??
          (compact
            ? "Play the shared tab, then stop to review."
            : "Speaker analysis starts only when you run it.")}
      </div>
      {!compact && (
        <div className="capture-actions">
          <button onClick={mark}>
            <Bookmark size={17} /> Add marker
          </button>
          <span role="status">
            {latest === undefined
              ? "Mark a moment to replay later."
              : "Marker " + markers.length + " at " + markerTime(latest)}
          </span>
          <button className="capture-finish" onClick={stop}>
            <Square size={13} fill="currentColor" />
            Stop and review
          </button>
        </div>
      )}
    </section>
  );
}

export function RecordingMarkers({
  markers,
  jump,
}: {
  markers: number[];
  jump: (time: number) => void;
}) {
  if (!markers.length) return null;
  return (
    <nav className="recording-markers" aria-label="Recording markers">
      <span>
        <Bookmark size={17} />
        Markers
      </span>
      <div>
        {markers.map((time, index) => (
          <button
            key={time}
            onClick={() => jump(time)}
            aria-label={"Play marker " + (index + 1) + " at " + markerTime(time)}
          >
            <Play size={12} fill="currentColor" />
            {index + 1} · {markerTime(time)}
          </button>
        ))}
      </div>
    </nav>
  );
}
