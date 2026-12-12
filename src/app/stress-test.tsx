import { useEffect, useMemo, useRef, useState } from "react";
import {
  AudioLines,
  AudioWaveform,
  CircleHelp,
  Combine,
  Pause,
  Play,
  Radio,
  RotateCcw,
} from "lucide-react";
import { monoWav, timestamp } from "@/lib/browser/audio";
import {
  applyChallenge,
  canOverlap,
  challengeDefaults,
  type ChallengeSettings,
} from "@/lib/browser/challenge";
import type { MixRequest, MixResult } from "@/lib/browser/challenge.worker";
import type { Example } from "@/lib/browser/demo";
import { RATE, type Turn } from "@/lib/browser/turns";
import { Signal } from "./tracks";

export type TestMix = {
  settings: ChallengeSettings;
  sample: Example;
  original: Float32Array;
  samples: Float32Array;
  turns: Turn[];
};
type Sound = { samples: Float32Array; turns: Turn[] };
type Side = 0 | 1;

// Align the same spoken line when a test moves individual handoffs.
function aligned(second: number, source: Sound, target: Sound) {
  let index = source.turns.length - 1;
  while (index > 0 && second < source.turns[index].start) index--;
  return Math.min(
    target.samples.length / RATE,
    Math.max(0, target.turns[index].start + second - source.turns[index].start)
  );
}

function Listening({
  clean,
  mix,
  main,
}: {
  clean: Sound;
  mix: Sound;
  main: React.RefObject<HTMLAudioElement>;
}) {
  const player = useRef<HTMLAudioElement>(null);
  const [side, setSide] = useState<Side>(0);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [sync, setSync] = useState(true);
  const [error, setError] = useState(false);
  const urls = useRef<string[]>([]);
  const lastMix = useRef(mix);
  const sounds = [clean, mix];
  const current = sounds[side];
  useEffect(() => {
    const preview = player.current!;
    const audio = main.current;
    const pause = () => preview.pause();
    audio?.addEventListener("play", pause);
    const url = URL.createObjectURL(monoWav(clean.samples));
    urls.current[0] = url;
    return () => {
      audio?.removeEventListener("play", pause);
      preview.pause();
      preview.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [clean, main]);
  useEffect(() => {
    const preview = player.current!;
    const previous = lastMix.current;
    const url = URL.createObjectURL(monoWav(mix.samples));
    if (preview.src && preview.src === urls.current[1]) {
      const resume = !preview.paused;
      const next = aligned(preview.currentTime, previous, mix);
      preview.src = url;
      preview.currentTime = next;
      if (resume)
        void preview.play().catch((e) => {
          if (e.name !== "AbortError") setError(true);
        });
    }
    lastMix.current = mix;
    urls.current[1] = url;
    return () => URL.revokeObjectURL(url);
  }, [mix]);

  function listen(next: Side, at?: number) {
    const preview = player.current!;
    if (at === undefined && playing && next === side) {
      preview.pause();
      return;
    }
    main.current?.pause();
    const target = sounds[next];
    const clock = preview.paused ? time : preview.currentTime;
    let position = at ?? (side === next ? clock : sync ? aligned(clock, current, target) : 0);
    if (position >= target.samples.length / RATE - 0.03) position = 0;
    if (preview.src !== urls.current[next]) preview.src = urls.current[next];
    preview.currentTime = position;
    setSide(next);
    setTime(position);
    setError(false);
    void preview.play().catch((e) => {
      if (e.name !== "AbortError") setError(true);
    });
  }

  return (
    <div className="listening-card lab-card">
      <h3>Test preview</h3>
      <p>Listen for blurred words, missing pauses and voices talking over each other.</p>
      <audio
        ref={player}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onEnded={() => {
          setPlaying(false);
          setTime(0);
        }}
      />
      <div className="ab-waves">
        {([0, 1] as const).map((i) => {
          const track = sounds[i];
          const duration = track.samples.length / RATE;
          const label = i ? "Test mix" : "Original";
          const at = side === i ? time : sync ? aligned(time, current, track) : 0;
          return (
            <div className="ab-wave" key={i}>
              <b>{label}</b>
              <div className="ab-signal">
                <Signal turns={track.turns} samples={track.samples} count={142} />
                {at > 0 && <span style={{ left: Math.min(100, (100 * at) / duration) + "%" }} />}
                <input
                  type="range"
                  aria-label={"Preview " + label.toLowerCase() + " from"}
                  min="0"
                  step=".01"
                  max={duration}
                  value={at}
                  onChange={(e) => listen(i, +e.target.value)}
                />
              </div>
              <span>{timestamp(Math.round(duration))}</span>
            </div>
          );
        })}
      </div>
      <div className="ab-controls">
        {([0, 1] as const).map((i) => (
          <button
            className="ab-play"
            key={i}
            aria-pressed={playing && side === i}
            onClick={() => listen(i)}
          >
            {playing && side === i ? (
              <Pause size={13} fill="currentColor" />
            ) : (
              <Play size={13} fill="currentColor" />
            )}
            <b>{i ? "B" : "A"}</b> {i ? "Test mix" : "Original"}
          </button>
        ))}
        <label className="lab-check">
          <input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} />
          <span />
          Sync playback
        </label>
      </div>
      {error && <p role="alert">The preview could not play. Try another browser.</p>}
    </div>
  );
}

export function StressTest({
  sample,
  original,
  draft = challengeDefaults,
  main,
  analyze,
  updateDraft,
}: {
  sample: Example;
  original: Float32Array;
  draft?: ChallengeSettings;
  main: React.RefObject<HTMLAudioElement>;
  updateDraft: (draft: ChallengeSettings) => void;
  analyze: (mix: TestMix) => void;
}) {
  const [help, setHelp] = useState(false);
  const [mix, setMix] = useState<Sound & { settings: ChallengeSettings }>();
  const clean = useMemo(() => ({ samples: original, turns: sample.turns }), [sample, original]);
  const pending = mix?.settings !== draft;
  const hasMix = !!mix;
  const worker = useRef<Worker>();
  const sequence = useRef(0);
  useEffect(() => {
    try {
      const instance = new Worker(new URL("../lib/browser/challenge.worker.ts", import.meta.url), {
        type: "module",
      });
      instance.postMessage(clean satisfies MixRequest);
      worker.current = instance;
      return () => {
        instance.terminate();
        worker.current = undefined;
      };
    } catch {
      // Fall back to the same calculation on the main thread if workers are blocked.
    }
  }, [clean]);
  useEffect(() => {
    if (!pending) return;
    let active = true;
    const id = ++sequence.current;
    const instance = worker.current;
    const fallback = () => {
      if (!active) return;
      instance?.terminate();
      worker.current = undefined;
      setMix({ ...applyChallenge(original, sample.turns, draft), settings: draft });
    };
    if (instance) instance.onerror = instance.onmessageerror = fallback;
    const timer = setTimeout(
      () => {
        if (!instance) return fallback();

        instance.onmessage = ({ data }: MessageEvent<MixResult>) => {
          if (active && data.sequence === id) setMix({ ...data, settings: draft });
        };
        instance.postMessage({ settings: draft, sequence: id } satisfies MixRequest);
      },
      hasMix ? 120 : 0
    );
    return () => {
      clearTimeout(timer);
      active = false;
    };
  }, [original, sample, draft, hasMix, pending]);
  const overlap = canOverlap(sample.turns);
  const { room, snrDb, overlapMs } = draft;
  const nothing = snrDb === null && !room && !overlapMs;
  const update = (values: Partial<ChallengeSettings>) => {
    updateDraft({ ...draft, ...values });
  };
  return (
    <div className="stress-layout">
      {mix ? (
        <Listening clean={clean} mix={mix} main={main} />
      ) : (
        <div className="listening-card lab-card" role="status">
          Preparing test preview…
        </div>
      )}
      <div className="lab-card stress-controls">
        <label className="lab-slider">
          <AudioWaveform size={18} />
          <span>Background noise</span>
          <input
            type="range"
            min={0}
            max={31}
            value={snrDb === null ? 0 : 31 - snrDb}
            style={
              {
                "--progress": (snrDb === null ? 0 : (100 * (31 - snrDb)) / 31) + "%",
              } as React.CSSProperties
            }
            aria-label="Background noise"
            aria-valuetext={snrDb === null ? "Off" : snrDb + " dB signal to noise ratio"}
            onChange={(e) =>
              update({ snrDb: +e.target.value ? 31 - Number(e.target.value) : null })
            }
          />
          <b>{snrDb === null ? "Off" : snrDb + " dB"}</b>
        </label>
        <label className="lab-slider">
          <Combine size={18} />
          <span>Speech overlap</span>
          <input
            type="range"
            min={0}
            max={600}
            step={50}
            disabled={!overlap}
            value={overlapMs}
            style={{ "--progress": overlapMs / 6 + "%" } as React.CSSProperties}
            aria-label="Speech overlap"
            onChange={(e) => update({ overlapMs: +e.target.value })}
          />
          <b>{overlap ? overlapMs + " ms" : "Built in"}</b>
        </label>
        <div className="echo-line">
          <label className="lab-check">
            <Radio size={18} />
            Room echo
            <input
              type="checkbox"
              checked={room}
              onChange={(e) => update({ room: e.target.checked })}
            />
            <span />
          </label>
          <button
            className="quiet"
            title="Reset test settings"
            aria-label="Reset test settings"
            onClick={() => update(challengeDefaults)}
          >
            <RotateCcw size={16} />
            Reset
          </button>
          <button
            className="quiet"
            aria-expanded={help}
            aria-label="About test settings"
            onClick={() => setHelp(!help)}
          >
            <CircleHelp size={18} />
          </button>
        </div>
        {help && (
          <p className="lab-note">
            Move right for more background noise. A lower signal-to-noise ratio means a harder test.
            Echo adds short reflections.{" "}
            {overlap
              ? "Overlap moves adjacent lines closer and shifts their reference times."
              : "This sample already has simultaneous voices. Their timing stays fixed."}{" "}
            The original stays intact.
          </p>
        )}
        <div className="stress-submit">
          <small>
            {nothing
              ? "Change a setting to create a test mix."
              : "Accurate · Speakers only · ~48 MB on first run"}
          </small>
          <button
            className="lab-primary"
            disabled={pending || nothing}
            onClick={() =>
              mix &&
              analyze({
                samples: mix.samples,
                turns: mix.turns,
                settings: mix.settings,
                sample,
                original,
              })
            }
          >
            <AudioLines size={18} />
            Analyze test mix
          </button>
        </div>
      </div>
    </div>
  );
}
