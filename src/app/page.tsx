"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CircleHelp, FileAudio2, Upload, X } from "lucide-react";
import type { AnalysisEvent, AnalysisRequest } from "@/lib/browser/analysis.worker";
import { decode, monoWav } from "@/lib/browser/audio";
import type { ChallengeSettings } from "@/lib/browser/challenge";
import { examples, type Example, type Mode, type Run } from "@/lib/browser/demo";
import type { Evidence } from "@/lib/browser/evidence";
import { passageAt, savedPrediction } from "@/lib/browser/passages";
import type { MatchingCache } from "@/lib/browser/regroup";
import { reviewEdit } from "@/lib/browser/review";
import { addPrediction, appendRun, createSession, type Session } from "@/lib/browser/session";
import { RATE } from "@/lib/browser/turns";
import { type Settings, defaults, Help, Options, Progress } from "./analysis-panel";
import { RecordingMarkers } from "./capture-monitor";
import { ExperimentLab, type LabTab } from "./experiment-lab";
import { Explorer } from "./explorer";
import { MediaLink } from "./media-link";
import { MediaReview, type MediaSource } from "./media-review";
import { Player, type Clip } from "./player";
import { Recorder } from "./recorder";
import { Results } from "./results";
import type { TestMix } from "./stress-test";
import { usePlayback } from "./use-playback";
import { Shortcuts } from "./shortcuts";
import "./studio.css";

export default function Studio() {
  const [clip, setClip] = useState<Clip | null>(null);
  const [session, setSession] = useState<Session>(() => createSession());
  const [message, setMessage] = useState("");
  const inspector = useRef<HTMLDivElement>(null);
  const focusOnOpen = useRef(false);
  const labFocus = useRef(false);
  const labPanel = useRef<HTMLElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [step, setStep] = useState(0);
  const [stressDraft, setStressDraft] = useState<ChallengeSettings>();
  const [lab, setLab] = useState<LabTab | null>(null);
  // Keep comparison data out of serializable results and release it with each session.
  const [matching] = useState(() => new WeakMap<Evidence, MatchingCache>());
  const [source, setSource] = useState<(MediaSource & { markers?: number[] }) | null>(null);
  const [markers, setMarkers] = useState<number[]>([]);
  const [recording, setRecording] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [job, setJob] = useState<{ stage: string; progress: number }>();
  const [settings, setSettings] = useState(defaults);
  const input = useRef<HTMLInputElement>(null);
  const help = useRef<HTMLDialogElement>(null);
  const options = useRef<HTMLDialogElement>(null);
  const worker = useRef<Worker | null>(null);
  const request = useRef<AbortController | null>(null);
  const saved = useRef(new Map<string, Session>());
  const busy = loading || recording || Boolean(job) || !!source;
  const current = session.runs[session.selected];
  const duration = (clip?.samples.length ?? 0) / RATE;
  const {
    audio,
    time,
    focus,
    setFocus,
    selected,
    display,
    playerControls,
    seek,
    seekPaused,
    play,
    jump,
    playMarker,
    resetPlayback,
    clearPassage,
  } = usePlayback(current, duration, busy, setMessage);

  const loadClip = useCallback(
    async (sample: Example) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setLoading(true);
      setMessage("");
      audio.current?.pause();
      try {
        const response = await fetch("/" + sample.id + ".mp3", { signal: controller.signal });
        if (!response.ok)
          throw Error("Couldn’t load the sample. Try again or choose your own audio.");
        const blob = await response.blob();
        const samples = await decode(blob);
        if (controller.signal.aborted) return;
        setMarkers([]);
        setLab(null);
        setStressDraft(undefined);
        setClip({
          samples,
          url: URL.createObjectURL(blob),
          sample,
          title: sample.title,
          format: blob.type.split(";")[0],
        });
        setSession(saved.current.get(sample.id) ?? createSession(sample.turns));
        resetPlayback();
        setExpanded(false);
        setSettings((previous) => ({ ...previous, speakers: 0 }));
      } catch (error) {
        if (!controller.signal.aborted)
          setMessage(error instanceof Error ? error.message : "Unable to load audio.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [audio, resetPlayback]
  );

  useEffect(() => {
    void loadClip(examples[0]);
    return () => {
      request.current?.abort();
      worker.current?.terminate();
    };
  }, [loadClip]);

  useEffect(
    () => () => {
      if (clip) URL.revokeObjectURL(clip.url);
    },
    [clip]
  );
  useEffect(() => {
    if (clip?.sample) saved.current.set(clip.sample.id, session);
  }, [clip, session]);

  function cancel() {
    worker.current?.terminate();
    worker.current = null;
    setJob(undefined);
  }

  function analyze(compare: boolean, mix?: TestMix) {
    if (!clip || busy || worker.current) return;
    const samples = mix?.samples ?? clip.samples;
    const config: Settings = mix ? { mode: "accurate", speakers: 0, transcript: false } : settings;
    const modes: Mode[] = compare ? ["fast", "accurate"] : [config.mode];
    options.current?.close();
    audio.current?.pause();
    setMessage("");
    const errors: string[] = [];
    function fail() {
      cancel();
      setMessage(
        "Couldn’t start local analysis. Check your connection and use a current browser with WebAssembly support."
      );
    }
    // A comparison sends Fast and Accurate results from the same worker.
    // Transfer the recording once, and keep Cancel active between modes.
    let index = 0;
    let start = performance.now();
    const prefix = () => (compare ? (index === 0 ? "Fast (1/2) · " : "Accurate (2/2) · ") : "");
    function report(stage: string, progress: number) {
      setJob({
        stage: prefix() + stage,
        progress: Math.floor((100 * index + progress) / modes.length),
      });
    }
    report("Starting analysis", 0);
    try {
      const instance = new Worker(new URL("../lib/browser/analysis.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.current = instance;
      instance.onerror = instance.onmessageerror = () => {
        if (instance === worker.current) fail();
      };
      instance.onmessage = ({ data }: MessageEvent<AnalysisEvent>) => {
        if (instance !== worker.current) return;
        if ("progress" in data) {
          report(data.stage, data.progress);
          return;
        }
        if ("error" in data) {
          cancel();
          setMessage(prefix() + data.error);
          return;
        }
        const finished = performance.now();
        const analysis = {
          ...config,
          mode: modes[index],
          elapsedMs: finished - start,
          timings: data.timings,
        };
        if (data.cache) matching.set(data.evidence, data.cache);
        if (mix) {
          setClip({
            samples,
            url: URL.createObjectURL(monoWav(samples)),
            title: "Test mix · " + mix.sample.title,
            format: "audio/wav",
            mix: { sample: mix.sample, original: mix.original, settings: mix.settings },
          });
        }
        setSession((previous) =>
          addPrediction(mix ? createSession(mix.turns) : previous, data, { analysis })
        );
        const detected = new Set(data.turns.map((t) => t.speaker)).size;
        if (data.warning) errors.push(prefix() + data.warning);
        if (config.speakers && detected !== config.speakers)
          errors.push(
            prefix() +
              "Detected " +
              detected +
              " speaker labels. There wasn’t enough separate speech for " +
              config.speakers +
              "."
          );
        resetPlayback();
        setExpanded(!mix);
        if (mix) labFocus.current = true;
        setLab(mix ? "compare" : null);
        setStep(0);
        if (++index < modes.length) {
          start = finished;
        } else {
          cancel();
          setMessage(errors.join(" "));
        }
      };
      const copy = samples.slice();
      instance.postMessage({ samples: copy, ...config, compare } satisfies AnalysisRequest, [
        copy.buffer,
      ]);
    } catch {
      fail();
    }
  }

  const select = useCallback(
    (selected: number) => {
      clearPassage();
      setSession((previous) => ({ ...previous, selected }));
    },
    [clearPassage]
  );
  const edit = useCallback((run: Run, action?: "undo" | "redo") => {
    setSession((previous) => ({
      ...previous,
      runs: previous.runs.map((item) =>
        item.id === run.id ? reviewEdit(item, run, action) : item
      ),
    }));
  }, []);
  const setReference = useCallback((reference: Session["reference"]) => {
    setSession((previous) => ({ ...previous, reference }));
  }, []);
  const collapse = useCallback(() => setExpanded(false), []);
  const explore = useCallback(
    async (next: number, at?: number, forLab?: LabTab) => {
      if (!clip || !current || busy) return;
      const { sample } = clip;
      let target = current;
      if ((sample || clip.mix) && !current.evidence) {
        target = [...session.runs].reverse().find((r) => !!r.evidence) ?? current;
        if (sample && !target.evidence) {
          request.current?.abort();
          const controller = new AbortController();
          request.current = controller;
          setLoading(true);
          audio.current?.pause();
          try {
            target = await savedPrediction(sample.id, controller.signal);
            if (controller.signal.aborted) return;
            setSession((previous) => appendRun(previous, target));
          } catch {
            if (!controller.signal.aborted)
              setMessage(
                "Couldn’t load the saved prediction. Choose Run analysis to create one here."
              );
            return;
          } finally {
            if (!controller.signal.aborted) setLoading(false);
          }
        } else select(session.runs.indexOf(target));
      }
      if (at !== undefined || target !== current) {
        audio.current?.pause();
        const position = at ?? audio.current?.currentTime ?? 0;
        const turn = target.original[passageAt(target.original, position)];
        seek(at ?? (turn && position < turn.start ? turn.start : position));
      }
      setLab(forLab ?? null);
      setStep(next);
      if (!forLab && !expanded) focusOnOpen.current = true;
      setExpanded(!forLab);
    },
    [audio, busy, current, clip, seek, select, session, expanded]
  );

  // Loading a saved prediction can span several paints. Move focus only
  // after React has committed the newly selected, visible step.
  useEffect(() => {
    if (!focusOnOpen.current || busy) return;
    focusOnOpen.current = false;
    const tab = inspector.current?.querySelector<HTMLButtonElement>(
      ".hood-tabs [aria-pressed=true]"
    );
    if (!tab) return;
    tab.focus({ preventScroll: true });
    inspector.current?.scrollIntoView({ block: "start" });
  }, [busy, current, expanded, focus, step]);

  useEffect(() => {
    if (!labFocus.current || busy) return;
    labFocus.current = false;
    const panel = labPanel.current;
    panel
      ?.querySelector<HTMLButtonElement>(".lab-tabs [aria-pressed=true]")
      ?.focus({ preventScroll: true });
    if (
      panel &&
      (panel.getBoundingClientRect().top < 0 ||
        panel.getBoundingClientRect().bottom > window.innerHeight)
    ) {
      panel.scrollIntoView({ block: "start" });
    }
  }, [lab, busy, current]);
  const explain = useCallback(
    async (index: number) => {
      if (!current) return;
      focusOnOpen.current = true;
      const original = current.order?.[index] ?? index;
      const passage = current.original[original];
      const at = (passage.start + passage.end) / 2;
      await explore(expanded && current.evidence ? step : 0, at);
      if (current.evidence) setFocus({ index: original, start: passage.start, end: passage.end });
    },
    [current, expanded, step, explore, setFocus]
  );
  function accept(file?: File) {
    if (file && !busy) {
      audio.current?.pause();
      setMessage("");
      setSource({ file, title: file.name });
    }
  }
  function record(on: boolean) {
    if (on) {
      audio.current?.pause();
      setMessage("");
    }
    setRecording(on);
  }
  return (
    <main
      className="studio"
      onDragOver={(event) => {
        event.preventDefault();
        if (!busy && event.dataTransfer.types.includes("Files")) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        )
          setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        accept(event.dataTransfer.files[0]);
      }}
    >
      <link rel="preload" href="/before-sunrise.mp3" as="fetch" crossOrigin="anonymous" />
      {dragging && (
        <div className="drop-hint">
          <Upload />
          Drop an audio or video file here
        </div>
      )}
      <header>
        <div className="wrap top">
          <div className="brand">
            <i aria-hidden>
              <b />
              <b />
              <b />
              <b />
              <b />
            </i>
            Diarization Demo
          </div>
          <div className="privacy">On-device</div>
          <button
            className="help"
            aria-label="How it works"
            onClick={() => help.current?.showModal()}
          >
            <CircleHelp size={19} />
            <span>How it works</span>
          </button>
          <Shortcuts disabled={recording} />
        </div>
      </header>
      <div className="wrap content">
        <div className="intro">
          <div>
            <h1>Speaker diarization</h1>
            <p>See who spoke when, right in your browser.</p>
          </div>
          <div className="import-tools">
            <div className="sources">
              <Recorder
                disabled={busy}
                onClip={(file, title, markers) =>
                  setSource({ file, title, recorded: true, markers })
                }
                onError={setMessage}
                onRecord={record}
              />
              <MediaLink
                disabled={busy}
                onRecord={record}
                onUpload={() => input.current?.click()}
                onImport={(file, title, recorded, initialTime) => {
                  audio.current?.pause();
                  setMessage("");
                  setSource({ file, title, recorded, review: true, initialTime });
                }}
              />
              <button
                className="action primary"
                aria-label="Upload audio or video"
                title="Upload audio or video · Choose up to 10 minutes"
                disabled={busy}
                onClick={() => input.current?.click()}
              >
                <Upload size={20} />
                <span>
                  Upload<span className="upload-kind"> audio or video</span>
                </span>
              </button>
              <input
                hidden
                type="file"
                aria-label="Audio file"
                ref={input}
                accept="audio/*,video/*,.webm,.mp4,.mov,.m4v,.mkv,.mp3,.wav,.m4a,.ogg,.flac"
                onChange={(e) => {
                  accept(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
          </div>
        </div>
        {source && (
          <MediaReview
            source={source}
            onCancel={() => setSource(null)}
            onError={(message) => {
              setSource(null);
              setMessage(message);
            }}
            onReady={({ file, title, samples, offset }) => {
              setSource(null);
              setMarkers((source.markers ?? []).filter((t) => t < samples.length / RATE));
              setLab(null);
              setStressDraft(undefined);
              resetPlayback();
              setExpanded(false);
              setClip({
                samples,
                url: URL.createObjectURL(file),
                title,
                format: file.type.split(";")[0],
                offset,
              });
              setSettings((previous) => ({ ...previous, speakers: 0 }));
              setSession(createSession());
              options.current?.showModal();
            }}
          />
        )}
        {message && (
          <div role="alert" className="alert">
            {message}
            <button aria-label="Dismiss" onClick={() => setMessage("")}>
              <X size={19} />
            </button>
          </div>
        )}
        <div id="recording-monitor" />
        <div hidden={recording}>
          <Player
            key={clip?.url}
            clip={clip}
            {...playerControls}
            turns={current?.turns ?? []}
            runId={current?.id}
            names={current?.names}
            laboratory={!!lab}
            onLab={
              current && clip
                ? () => {
                    if (lab) setLab(null);
                    else {
                      setExpanded(false);
                      setLab(clip.sample ? "stress" : clip.mix ? "compare" : "tune");
                      labFocus.current = true;
                    }
                  }
                : undefined
            }
            busy={busy}
            onAnalyze={() => {
              labPanel.current?.querySelector("audio")?.pause();
              options.current?.showModal();
            }}
            choose={(example) => void loadClip(example)}
          />
        </div>
        {!busy && <RecordingMarkers markers={markers} jump={playMarker} />}
        {job ? (
          <Progress {...job} cancel={cancel} />
        ) : loading ? (
          <p role="status" className="empty">
            Decoding audio…
          </p>
        ) : (
          !recording &&
          !current &&
          clip && (
            <p className="empty">
              <FileAudio2 />
              Select Run analysis to find speakers in this recording.
            </p>
          )
        )}
        <div className="analysis-content" hidden={busy}>
          {current && clip && (
            <>
              {lab && !busy && (
                <ExperimentLab
                  panel={labPanel}
                  draft={stressDraft}
                  updateDraft={setStressDraft}
                  key={clip.url}
                  tab={!current.evidence ? "stress" : lab}
                  change={(tab) => {
                    if (tab === (current.evidence ? lab : "stress")) return;
                    labFocus.current = true;
                    if (tab === "stress") setLab(tab);
                    else void explore(0, undefined, tab);
                  }}
                  clip={clip}
                  run={current}
                  runs={session.runs}
                  select={select}
                  reference={session.reference}
                  main={audio}
                  time={time}
                  play={play}
                  seek={seekPaused}
                  analyze={(mix) => analyze(false, mix)}
                  configure={() => options.current?.showModal()}
                  cache={current.evidence ? matching.get(current.evidence) : undefined}
                  keep={(result, tuning, cache) => {
                    matching.set(result.evidence, cache);
                    seek(time);
                    setSession((previous) => addPrediction(previous, result, { tuning }));
                    labFocus.current = true;
                    setLab("compare");
                  }}
                />
              )}
              <div className="inspection" ref={inspector}>
                <Explorer
                  key={clip.url}
                  clip={clip}
                  run={current}
                  runs={session.runs}
                  index={expanded ? selected : 0}
                  time={expanded ? time : 0}
                  play={play}
                  seek={seekPaused}
                  select={select}
                  edit={edit}
                  step={step}
                  expanded={expanded}
                  collapse={collapse}
                  explore={explore}
                />
              </div>
              <Results
                key={clip.url + "-" + current.id}
                run={current}
                runs={session.runs}
                testSettings={clip.mix?.settings}
                reference={session.reference}
                duration={duration}
                samples={clip.samples}
                offset={clip.offset ?? 0}
                selected={display}
                jump={jump}
                explain={explain}
                select={select}
                setReference={setReference}
                edit={edit}
              />
            </>
          )}
        </div>
      </div>
      <Options
        dialog={options}
        title={clip?.title}
        settings={settings}
        onChange={setSettings}
        onStart={analyze}
      />
      <Help dialog={help} />
    </main>
  );
}
