import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  FlaskConical,
  Minus,
  Plus,
  Repeat1,
  Download,
  FileAudio2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  ScanLine,
  Volume2,
  VolumeX,
} from "lucide-react";
import { MAX_SECONDS, timestamp } from "@/lib/browser/audio";
import { examples, type Example } from "@/lib/browser/demo";
import { RATE, type Turn } from "@/lib/browser/turns";

import { Tracks, fullMix, type Monitor } from "./tracks";
import type { ChallengeSettings } from "@/lib/browser/challenge";
import "./tracks.css";

export type Clip = {
  url: string;
  title: string;
  samples: Float32Array;
  sample?: Example;
  offset?: number;
  mix?: { sample: Example; original: Float32Array; settings: ChallengeSettings };
  format: string;
};

type Props = {
  clip: Clip | null;
  turns: Turn[];
  time: number;
  setTime: (time: number, sync?: boolean) => void;
  onSeek: (time: number) => void;
  selected: number;
  jump: (index: number) => void;
  audioRef: React.RefObject<HTMLAudioElement>;
  busy: boolean;
  onAnalyze: () => void;
  names?: Record<number, string>;
  runId?: number;
  laboratory?: boolean;
  onLab?: () => void;
  looping?: boolean;
  onLoop?: () => void;
  choose: (example: Example) => void;
};

// Rounded media durations, including the brief silences after each final word.
const sampleLengths: Record<string, string> = {
  "before-sunrise": "0:31",
  "quick-exchange": "0:22",
  roundtable: "0:25",
};

export function Player({
  clip,
  turns,
  time,
  setTime,
  onSeek,
  selected,
  jump,
  audioRef,
  busy,
  onAnalyze,
  names,
  runId,
  laboratory,
  onLab,
  looping,
  onLoop,
  choose,
}: Props) {
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [volume, setVolume] = useState(1);
  const [error, setError] = useState(false);
  const previousVolume = useRef(1);
  const offset = clip?.offset ?? 0;
  const duration = (clip?.samples.length ?? 0) / RATE;
  const [zoom, setZoom] = useState(1);
  const [mix, updateMix] = useState<{ runId?: number; monitor: Monitor }>({ monitor: fullMix });
  const monitor =
    mix.runId !== runId ||
    !turns.length ||
    (mix.monitor.solo !== undefined && !turns.some((t) => t.speaker === mix.monitor.solo))
      ? fullMix
      : mix.monitor;
  const setMonitor = (monitor: Monitor) => updateMix({ monitor, runId });
  const solo = monitor.solo;
  const focus = solo !== undefined || monitor.muted.length > 0;
  const silent =
    focus &&
    (solo !== undefined
      ? !turns.some((t) => t.speaker === solo && time >= t.start && time < t.end)
      : turns.some((t) => monitor.muted.includes(t.speaker) && time >= t.start && time < t.end));
  useEffect(() => {
    if (audioRef.current) audioRef.current.muted = silent;
  }, [silent, audioRef]);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        !clip ||
        busy ||
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        document.querySelector("dialog[open]") ||
        (event.target instanceof HTMLElement &&
          event.target.closest(
            "input, button, select, textarea, a, summary, [role=button], [contenteditable]"
          ))
      )
        return;
      const audio = audioRef.current;
      if (!audio) return;
      if (event.code === "Space") {
        event.preventDefault();
        if (audio.paused) void audio.play().catch(() => setError(true));
        else audio.pause();
      } else if (["ArrowLeft", "ArrowRight"].includes(event.key)) {
        event.preventDefault();
        onSeek(
          Math.min(duration, Math.max(0, audio.currentTime + (event.key === "ArrowRight" ? 5 : -5)))
        );
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [audioRef, busy, clip, duration, onSeek]);

  function seek(to: number) {
    const next = Math.min(duration, Math.max(0, to));
    onSeek(next);
  }

  function changeVolume(value: number) {
    if (value) previousVolume.current = value;
    if (audioRef.current) audioRef.current.volume = value;
    setVolume(value);
  }

  function toggle() {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) void audio.play().catch(() => setError(true));
    else audio.pause();
  }

  return (
    <section className="player" aria-label="Audio player">
      <audio
        ref={audioRef}
        src={clip?.url}
        preload="metadata"
        onTimeUpdate={(e) => {
          if (!e.currentTarget.paused && document.hidden)
            setTime(Math.min(duration, e.currentTarget.currentTime));
          if (e.currentTarget.currentTime >= MAX_SECONDS) e.currentTarget.pause();
        }}
        onPlay={() => {
          setPlaying(true);
          setError(false);
        }}
        onPause={(event) => {
          setPlaying(false);
          setTime(Math.min(duration, event.currentTarget.currentTime));
        }}
        onEnded={() => {
          setPlaying(false);
          setTime(duration);
        }}
      />
      <div className="player-heading">
        {clip && !clip.sample ? (
          <div className="local-source">
            <FileAudio2 size={24} />
            <h2 title={clip.title}>{clip.title}</h2>
            <a
              className="audio-download"
              href={clip.url}
              aria-label="Download audio"
              title="Download audio"
              download={
                clip.format === "audio/wav"
                  ? clip.title.replace(/\.[a-z0-9]{2,5}$/i, "") + ".wav"
                  : clip.title.includes(".")
                    ? clip.title
                    : clip.title + "." + (clip.format.split("/")[1] || "webm")
              }
            >
              <Download size={19} />
            </a>
            <button
              className="switch-sample"
              disabled={busy}
              onClick={() => choose(clip.mix?.sample ?? examples[0])}
            >
              {clip.mix ? "Original" : "Try a sample"}
            </button>
          </div>
        ) : (
          <>
            <h2 className="sample-heading">Try a sample</h2>
            <div className="samples" role="group" aria-label="Sample recordings">
              {examples.map((item) => (
                <button
                  key={item.id}
                  aria-label={item.title}
                  aria-pressed={item.id === clip?.sample?.id}
                  disabled={busy}
                  title={item.description}
                  onClick={() => {
                    if (clip?.sample?.id !== item.id) choose(item);
                  }}
                >
                  <span className="sample-art" aria-hidden />
                  <span className="sample-info">
                    {item.title}
                    <small>
                      {item.description.split(" · ")[0]} · {sampleLengths[item.id]}
                    </small>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
        {onLab && (
          <button
            className="lab-toggle"
            aria-label="Experiment lab"
            aria-expanded={laboratory}
            title="Experiment lab"
            disabled={busy}
            onClick={onLab}
          >
            <FlaskConical size={21} />
            <span>Experiment lab</span>
          </button>
        )}
        <button className="action run" disabled={!clip || busy} onClick={onAnalyze}>
          <ScanLine size={19} /> Run analysis
        </button>
      </div>
      {offset > 0 && (
        <p className="source-offset">
          Excerpt from {offset.toFixed(2)} s · Playback and exports use source times
        </p>
      )}
      {!clip && busy && <div className="track-placeholder" aria-hidden />}
      {clip && (
        <Tracks
          samples={clip.samples}
          audioRef={audioRef}
          playing={playing}
          setTime={setTime}
          turns={turns}
          time={time}
          offset={offset}
          selected={selected}
          jump={jump}
          onSeek={onSeek}
          zoom={zoom}
          busy={busy}
          names={names}
          monitor={monitor}
          setMonitor={setMonitor}
        />
      )}
      <div className="transport">
        <div className="track-tools">
          <div className="clock">
            {timestamp(time + offset)} <span>/ {timestamp(Math.round(duration + offset))}</span>
          </div>
          <div className="zoom-controls">
            <button
              title="Zoom out"
              aria-label="Zoom out"
              disabled={busy || zoom === 1}
              onClick={() => setZoom(Math.max(1, zoom / 2))}
            >
              <Minus size={16} />
            </button>
            {zoom === 1 ? (
              <span className="zoom-value">1×</span>
            ) : (
              <button
                className="zoom-fit"
                title="Fit recording"
                aria-label="Fit recording"
                disabled={busy}
                onClick={() => setZoom(1)}
              >
                {zoom}×
              </button>
            )}
            <button
              title="Zoom in"
              aria-label="Zoom in"
              disabled={busy || duration / zoom <= 2}
              onClick={() => setZoom(zoom * 2)}
            >
              <Plus size={16} />
            </button>
          </div>
          {!!turns.length && (
            <button
              className="repeat-turn"
              title="Loop selected passage"
              aria-label="Loop selected passage"
              aria-pressed={!!looping}
              disabled={busy}
              onClick={onLoop}
            >
              <Repeat1 size={16} /> <span>Loop</span>
            </button>
          )}
        </div>
        <div className="controls">
          <button
            disabled={busy || !clip}
            aria-label="Back 10 seconds"
            onClick={() => seek(time - 10)}
          >
            <RotateCcw size={17} />
            <b>10s</b>
          </button>
          <button
            aria-label={playing ? "Pause" : "Play"}
            aria-keyshortcuts="Space"
            disabled={!clip || busy}
            className="play"
            onClick={toggle}
          >
            {playing ? (
              <Pause fill="currentColor" size={19} />
            ) : (
              <Play fill="currentColor" size={19} />
            )}
          </button>
          <button
            disabled={busy || !clip}
            aria-label="Forward 10 seconds"
            onClick={() => seek(time + 10)}
          >
            <b>10s</b>
            <RotateCw size={17} />
          </button>
        </div>
        <div className="volume">
          <label className="speed">
            <span>Speed</span>
            <select
              aria-label="Playback speed"
              value={speed}
              onChange={(event) => {
                if (audioRef.current) audioRef.current.playbackRate = +event.target.value;
                setSpeed(+event.target.value);
              }}
            >
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map((value) => (
                <option value={value} key={value}>
                  {value}×
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </label>
          <button
            aria-label={volume ? "Mute" : "Unmute"}
            onClick={() => changeVolume(volume ? 0 : previousVolume.current)}
          >
            {volume ? <Volume2 size={21} /> : <VolumeX size={21} />}
          </button>
          <input
            type="range"
            style={{ backgroundSize: volume * 100 + "% 100%" }}
            aria-label="Volume"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            onChange={(event) => changeVolume(+event.target.value)}
          />
          <span className="volume-level">{Math.round(volume * 100)}%</span>
        </div>
      </div>
      {error && <p role="alert">Playback failed. Try a different audio format.</p>}
    </section>
  );
}
