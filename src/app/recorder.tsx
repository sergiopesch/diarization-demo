import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Mic, MonitorSpeaker, Square, X } from "lucide-react";
import { MAX_BYTES, MAX_SECONDS, timestamp } from "@/lib/browser/audio";
import {
  SAMPLE_MS,
  appendFrame,
  measure,
  meterLevels,
  meterPercent,
  type Frame,
} from "@/lib/browser/levels";
import { CaptureMonitor, type CaptureStatus } from "./capture-monitor";
import "./recorder.css";

type Props = {
  disabled: boolean;
  tabOnly?: boolean;
  onRecord: (value: boolean) => void;
  onClip: (clip: Blob, title: string, markers: number[]) => void;
  onError: (message: string) => void;
};

function recordingError(error: unknown, system: boolean) {
  if (error instanceof DOMException) {
    switch (error.name) {
      case "NotAllowedError":
      case "SecurityError":
        return system
          ? "Sharing cancelled or blocked. Choose a tab and enable audio sharing."
          : "Microphone blocked. Allow microphone access in your browser and try again.";
      case "NotFoundError":
        return system
          ? "No shareable audio source found."
          : "No microphone found. Connect one and try again.";
      case "NotReadableError":
        return "Audio source unavailable. Check whether another app is using it.";
      default:
        return "Couldn’t capture audio. Check your browser permissions and try again.";
    }
  }
  return error instanceof Error ? error.message : "Couldn’t start recording.";
}

// Monitor the input without connecting it to the speakers. A suspended or
// unavailable Web Audio context must not prevent MediaRecorder from working.
function monitor(stream: MediaStream, signal: AbortSignal) {
  try {
    const context = new AudioContext();
    signal.addEventListener("abort", () => void context.close().catch(() => {}));
    const analyser = context.createAnalyser();
    const windowSamples = (context.sampleRate * SAMPLE_MS) / 1000;
    analyser.fftSize = 2 ** Math.floor(Math.log2(windowSamples));
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    if (context.state === "suspended") void context.resume().catch(() => {});
    let failed = false;
    return () => {
      if (failed || context.state !== "running") return undefined;
      try {
        analyser.getFloatTimeDomainData(samples);
        return measure(samples);
      } catch {
        failed = true;
        return undefined;
      }
    };
  } catch {
    return undefined;
  }
}

export function Recorder({ disabled, onRecord, onClip, onError, tabOnly }: Props) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<CaptureStatus>();
  const holder = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const session = useRef<AbortController | null>(null);
  const stopCapture = useRef<() => void>();
  const markCapture = useRef<() => void>();
  const choicesId = useId();

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (!holder.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  useEffect(() => () => session.current?.abort(), []);

  function endSession() {
    session.current?.abort();
    session.current = null;
    stopCapture.current = undefined;
    markCapture.current = undefined;
    setPending(false);
    setStatus(undefined);
    onRecord(false);
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) trigger.current?.focus();
    });
  }

  async function record(system: boolean) {
    if (session.current || disabled) return;
    setOpen(false);
    setPending(true);
    onRecord(true);
    const controller = new AbortController();
    const { signal } = controller;
    session.current = controller;
    window.addEventListener("pagehide", endSession, { signal });
    function fail(message: string) {
      if (signal.aborted) return;
      endSession();
      onError(message);
    }
    try {
      if (!navigator.mediaDevices || typeof MediaRecorder === "undefined") {
        throw Error("Recording needs a supported browser and a secure connection.");
      }
      if (system && !navigator.mediaDevices.getDisplayMedia)
        throw Error("This browser cannot share tab audio. Try desktop Chrome.");
      const stream = system
        ? await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true })
        : await navigator.mediaDevices.getUserMedia({ audio: true });
      const release = () => stream.getTracks().forEach((track) => track.stop());
      // The browser's permission prompt can outlive a cancelled attempt.
      if (signal.aborted) {
        release();
        return;
      }
      signal.addEventListener("abort", release);
      const tracks = stream.getAudioTracks().filter((track) => track.readyState === "live");
      if (!tracks.length)
        throw Error(
          system ? "Choose a tab and enable audio sharing." : "No active microphone found."
        );

      const audio = new MediaStream(tracks);
      const capture = new MediaRecorder(audio);
      const parts: Blob[] = [];
      let markers: number[] = [];
      let bytes = 0;
      const stop = () => {
        if (capture.state !== "inactive") capture.stop();
      };
      stopCapture.current = stop;
      for (const track of stream.getTracks()) track.addEventListener("ended", stop, { signal });
      signal.addEventListener("abort", stop);
      capture.addEventListener(
        "dataavailable",
        ({ data }) => {
          bytes += data.size;
          if (bytes > MAX_BYTES) fail("Recording exceeds 100 MB. Try a shorter clip.");
          else if (data.size) parts.push(data);
        },
        { signal }
      );
      capture.addEventListener(
        "error",
        () => fail("Recording stopped unexpectedly. Please try again."),
        { signal }
      );
      capture.addEventListener(
        "stop",
        () => {
          if (!bytes) return fail("No audio captured. Record at least half a second of speech.");
          const blob = new Blob(parts, { type: capture.mimeType || parts[0].type });
          endSession();
          onClip(blob, system ? "Tab recording" : "Microphone recording", markers);
        },
        { signal }
      );

      capture.start(1000);
      const start = performance.now();
      const readLevel = monitor(audio, signal);
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
      let lastRender = -Infinity;
      let lastSignal = start;
      let lastRead = start;
      let history: Frame[] = [];
      markCapture.current = () => {
        if (capture.state !== "recording") return;
        const time = Math.floor((performance.now() - start) / 100) / 10;
        if (time >= MAX_SECONDS || time === markers.at(-1)) return;
        markers = [...markers, time];
        setStatus((previous) => previous && { ...previous, markers });
      };
      setPending(false);
      const sample = () => {
        const now = performance.now();
        const elapsed = (now - start) / 1000;
        if (elapsed >= MAX_SECONDS) return stop();
        const muted = tracks.every((track) => track.muted || !track.enabled);
        const levels = readLevel?.();
        // A backgrounded tab can skip samples. Only flag continuous silence.
        if (!levels || meterPercent(levels.rms) > 0 || now - lastRead > 500) lastSignal = now;
        lastRead = now;
        history = appendFrame(history, elapsed, levels);
        if (reducedMotion.matches && now - lastRender < 500) return;
        lastRender = now;
        setStatus({
          system,
          elapsed,
          levels: levels && meterLevels(history),
          muted,
          quiet: muted || now - lastSignal > 3000,
          history,
          markers,
        });
      };
      sample();
      const timer = window.setInterval(sample, SAMPLE_MS);
      signal.addEventListener("abort", () => window.clearInterval(timer));
    } catch (err) {
      fail(recordingError(err, system));
    }
  }

  const host = (pending || status) && !tabOnly && document.getElementById("recording-monitor");
  const level = status?.levels && meterPercent(status.levels.rms);
  const panel = (pending || status) && (
    <CaptureMonitor
      status={status}
      compact={tabOnly}
      mark={() => markCapture.current?.()}
      stop={() => stopCapture.current?.()}
    />
  );
  return (
    <div
      ref={holder}
      className="record"
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
          setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          if (pending) endSession();
          if (open) {
            setOpen(false);
            trigger.current?.focus();
          }
        }
      }}
    >
      {pending ? (
        <button
          key="pending"
          autoFocus
          className="action"
          onClick={endSession}
          aria-label="Cancel recording request"
        >
          <X size={18} /> Cancel
        </button>
      ) : status ? (
        <div className="capture-controls">
          <div className="capture-status">
            <button autoFocus className="action stop" onClick={() => stopCapture.current?.()}>
              <Square size={13} fill="currentColor" /> Stop {timestamp(status.elapsed)}
            </button>
            {level !== undefined && !status.quiet && (
              <div
                className="capture-level"
                role="meter"
                aria-label="Input level"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={level}
              >
                <span style={{ width: level + "%" }} />
              </div>
            )}
            {status.quiet && (
              <span className="capture-silent" role="status">
                No input
              </span>
            )}
          </div>
          <button
            className="capture-discard"
            title="Discard recording"
            aria-label="Discard recording"
            onClick={endSession}
          >
            <X size={18} />
          </button>
        </div>
      ) : tabOnly ? (
        <button
          ref={trigger}
          className="action primary"
          disabled={disabled}
          onClick={() => record(true)}
        >
          <MonitorSpeaker size={19} /> Share tab audio
        </button>
      ) : (
        <button
          ref={trigger}
          className="action"
          aria-expanded={open}
          aria-controls={open ? choicesId : undefined}
          disabled={disabled}
          onClick={() => setOpen(!open)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setOpen(true);
            }
          }}
        >
          <Mic size={20} /> Record <ChevronDown size={16} />
        </button>
      )}
      {host ? createPortal(panel, host) : tabOnly && panel}
      {open && (
        <div
          id={choicesId}
          className="choices"
          role="group"
          aria-label="Recording source"
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const buttons = event.currentTarget.querySelectorAll("button");
              buttons[document.activeElement === buttons[0] ? 1 : 0].focus();
            }
          }}
        >
          <button autoFocus disabled={disabled} onClick={() => record(false)}>
            <Mic size={18} /> Microphone
          </button>
          <button disabled={disabled} onClick={() => record(true)}>
            <MonitorSpeaker size={18} /> Tab or system audio
          </button>
        </div>
      )}
    </div>
  );
}
