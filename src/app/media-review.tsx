import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Pause, Play, Scissors, X } from "lucide-react";
import { MAX_SECONDS, monoWav, timestamp, wavePeaks } from "@/lib/browser/audio";
import {
  captureExcerpt,
  excerpt,
  inspect,
  selectionProblem,
  type MediaSource,
  type PreparedMedia,
  type Preview,
} from "@/lib/browser/media";
import "./media-review.css";

export type { MediaSource, PreparedMedia };

type Props = {
  source: MediaSource;
  onCancel: () => void;
  onError: (message: string) => void;
  onReady: (clip: PreparedMedia) => void;
};

const message = (error: unknown) =>
  error instanceof Error ? error.message : "Couldn’t read the audio. Try a different file.";

export function MediaReview({ source, onReady, onCancel, onError }: Props) {
  const [preview, setPreview] = useState<Preview>();
  const callbacks = useRef({ onError, onReady });
  useEffect(() => {
    callbacks.current = { onError, onReady };
  }, [onError, onReady]);

  useEffect(() => {
    const controller = new AbortController();
    const url = URL.createObjectURL(source.file);
    let audioUrl: string | undefined;
    async function begin() {
      try {
        const media = await inspect(source, url, controller.signal);
        if (controller.signal.aborted) return;
        if (!source.review && !media.video && media.samples && !source.initialTime) {
          callbacks.current.onReady({
            file: source.file,
            samples: media.samples,
            title: source.title,
            offset: source.offset ?? 0,
          });
          return;
        }
        // Decoded PCM is seekable even for recorded WebM with unknown duration.
        if (media.samples && !media.video) {
          audioUrl = URL.createObjectURL(monoWav(media.samples));
          media.url = audioUrl;
        }
        setPreview(media);
      } catch (error) {
        if (!controller.signal.aborted) callbacks.current.onError(message(error));
      }
    }
    void begin();
    return () => {
      controller.abort();
      URL.revokeObjectURL(url);
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [source]);

  if (!preview)
    return (
      <div className="media-opening" role="status">
        Checking audio on this device…
        <button className="link" onClick={onCancel}>
          Cancel import
        </button>
      </div>
    );
  return <ReviewControls media={preview} source={source} onReady={onReady} onCancel={onCancel} />;
}

const round = (time: number) => Math.round(1000 * time) / 1000;

function ReviewControls({
  source,
  media,
  onReady,
  onCancel,
}: Omit<Props, "onError"> & { media: Preview }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLMediaElement | null>(null);
  const cursor = useRef<HTMLSpanElement>(null);
  const controller = useRef<AbortController | null>(null);
  const duration = round(media.duration);
  const initial = source.initialTime ?? 0;
  const outside = initial < 0 || initial > duration - 0.5;
  const [from, setFrom] = useState(String(outside ? 0 : round(initial)));
  const [to, setTo] = useState(String(Math.min(duration, round(Number(from) + MAX_SECONDS))));
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState<number>();
  const [error, setError] = useState("");
  const capturing = elapsed !== undefined;
  const peaks = useMemo(
    () => (media.samples ? wavePeaks(media.samples, 118) : []),
    [media.samples]
  );
  const start = from === "" ? NaN : Number(from);
  const end = to === "" ? NaN : Number(to);
  const issue = selectionProblem(start, end, duration);
  const first = Math.max(0, Math.min(duration, start || 0));
  const last = Math.max(first, Math.min(duration, end || 0));

  useEffect(() => {
    const node = dialog.current!;
    const element = player.current!;
    node.showModal();
    return () => {
      controller.current?.abort();
      element.pause();
      node.close();
    };
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      const node = player.current;
      if (node && (issue || node.currentTime >= end)) node.pause();
    }, 40);
    return () => window.clearInterval(timer);
  }, [end, issue, playing]);

  function change(which: "start" | "end", value: string) {
    player.current?.pause();
    setError("");
    if (which === "start") setFrom(value);
    else setTo(value);
  }

  function drag(which: "start" | "end", value: number) {
    // Keep the handles ordered, even on very short clips or at either edge.
    const time =
      which === "start"
        ? Math.max(0, Math.min(value, last - 0.5))
        : Math.min(duration, Math.max(value, first + 0.5));
    change(which, String(round(time)));
    if (player.current) player.current.currentTime = time;
  }

  function toggle() {
    const node = player.current!;
    if (!node.paused) return node.pause();
    setError("");
    node.currentTime = start;
    void node.play().catch(() => {
      if (node.error) setError("Preview unavailable. Try a different format or share tab audio.");
    });
  }

  async function confirm() {
    if (issue || capturing) return;
    player.current?.pause();
    setError("");
    const request = new AbortController();
    controller.current = request;
    try {
      if (media.samples) {
        onReady(excerpt(source, media.samples, start, end));
      } else {
        setElapsed(0);
        const samples = await captureExcerpt(media.url, start, end, request.signal, setElapsed);
        if (request.signal.aborted) return;
        onReady({
          title: source.title,
          samples,
          file: monoWav(samples),
          offset: (source.offset ?? 0) + start,
        });
      }
    } catch (err) {
      if (!request.signal.aborted) {
        setError(message(err));
        setElapsed(undefined);
      }
    }
  }

  const common = {
    src: media.url,
    controls: true,
    preload: "metadata",
    onPause: () => setPlaying(false),
    onPlay: () => setPlaying(true),
    onTimeUpdate: () => {
      if (cursor.current && player.current)
        cursor.current.style.left =
          Math.min(100, (player.current.currentTime / duration) * 100) + "%";
    },
    onLoadedMetadata: () => {
      if (player.current && start > 0 && !issue) player.current.currentTime = start;
    },
    ref: (node: HTMLMediaElement | null) => {
      player.current = node;
    },
  };
  return (
    <dialog
      ref={dialog}
      className="media-review"
      aria-labelledby="review-title"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <button className="close" onClick={onCancel} aria-label="Cancel import">
        <X />
      </button>
      <h2 id="review-title">Review audio</h2>
      <p className="media-name">{source.title}</p>
      <div hidden={capturing}>
        {media.video ? (
          <video {...common} playsInline aria-label="Video preview" />
        ) : (
          <audio {...common} aria-label="Audio preview" />
        )}
        <div className="media-stats">
          <strong>Choose a passage</strong>
          <span>{timestamp(duration)} total</span>
        </div>
        <div className="media-range">
          <div className="media-peaks" aria-hidden>
            {peaks.map((peak, i) => (
              <span key={i} style={{ height: Math.max(6, peak) + "%" }} />
            ))}
          </div>
          <div
            className="media-tint"
            style={{
              left: (first / duration) * 100 + "%",
              right: (1 - last / duration) * 100 + "%",
            }}
          />
          <span className="media-cursor" ref={cursor} aria-hidden />
          {(["start", "end"] as const).map((which) => (
            <input
              key={which}
              type="range"
              aria-label={"Adjust " + which}
              min={0}
              max={duration}
              step={0.01}
              value={which === "start" ? first : last}
              aria-valuetext={(which === "start" ? first : last) + " seconds"}
              onChange={(e) => drag(which, e.target.valueAsNumber)}
            />
          ))}
        </div>
        <div className="media-fields">
          {(["start", "end"] as const).map((which) => (
            <div key={which}>
              <label>
                {which === "start" ? "Start" : "End"} (seconds)
                <input
                  type="number"
                  min={0}
                  max={duration}
                  step="any"
                  inputMode="decimal"
                  value={which === "start" ? from : to}
                  onChange={(e) => change(which, e.target.value)}
                />
              </label>
              <button
                className="link"
                aria-label={"Set " + which + " to current playback time"}
                onClick={() => change(which, String(round(player.current!.currentTime)))}
              >
                Set {which} here
              </button>
            </div>
          ))}
        </div>
        <div className="media-stats">
          <button className="action media-play" disabled={!!issue} onClick={toggle}>
            {playing ? <Pause size={16} /> : <Play size={16} />}
            {playing ? "Pause preview" : "Play selection"}
          </button>
          {!issue && <span>{round(end - start)} s selected</span>}
        </div>
        {outside && (
          <p>The link’s start time falls outside this recording. Choose another start.</p>
        )}
        {!media.samples && (
          <p>
            This file needs real-time capture. Select up to 10 minutes and keep this tab open while
            the passage plays.
          </p>
        )}
        {(issue || error) && (
          <p className="media-warning" role="alert">
            {issue || error}
          </p>
        )}
        <button className="action primary" disabled={!!issue} onClick={confirm}>
          {media.samples ? <Check size={19} /> : <Scissors size={19} />}
          {media.samples ? "Use selection" : "Capture selection"}
        </button>
      </div>
      {capturing && (
        <div>
          <p>Capturing the selected audio at playback speed. Keep this tab open.</p>
          <progress aria-label="Capture progress" max={end - start} value={elapsed} />
          <div role="status">
            Captured {timestamp(elapsed)} of {timestamp(end - start)}
          </div>
          <button className="action" onClick={onCancel}>
            Cancel capture
          </button>
        </div>
      )}
    </dialog>
  );
}
