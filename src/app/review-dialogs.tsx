import { useEffect, useRef, useState } from "react";
import { ArrowDownUp, ArrowRight, ChevronDown, GitMerge, Plus, X } from "lucide-react";
import type { Run } from "@/lib/browser/demo";
import type { Turn } from "@/lib/browser/turns";
import { availableSpeaker, mergeSpeakers } from "@/lib/browser/review";
import { SpeakerMark } from "./speaker-mark";

export function EditTurn({
  turn,
  close,
  save,
  speakers,
  label,
  duration,
  offset,
}: {
  turn: Turn;
  close: () => void;
  save: (turn: Turn) => void;
  speakers: number[];
  label: (id: number) => string;
  duration: number;
  offset: number;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const nextSpeaker = availableSpeaker(speakers);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby="edit-heading" onClose={close}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const start =
            Number(data.get("start")) === +(turn.start + offset).toFixed(4)
              ? turn.start
              : Number(data.get("start")) - offset;
          const end =
            Number(data.get("end")) === +(turn.end + offset).toFixed(4)
              ? turn.end
              : Number(data.get("end")) - offset;
          const speaker = Number(data.get("speaker"));
          const text = String(data.get("text")).trim();
          if (!(start >= 0 && end > start && start < duration && end <= duration + 0.001)) {
            setError("End time must follow start time and fit within the recording.");
            return;
          }
          save({ speaker, start, end: Math.min(end, duration), text });
          dialog.current?.close();
        }}
      >
        <button
          type="button"
          aria-label="Close"
          className="close"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <h2 id="edit-heading">Edit turn</h2>
        <label className="setting">
          Speaker
          <select name="speaker" defaultValue={turn.speaker}>
            {speakers.map((id) => (
              <option key={id} value={id}>
                {label(id)}
              </option>
            ))}
            {nextSpeaker && <option value={nextSpeaker}>New speaker</option>}
          </select>
        </label>
        <div className="turn-times">
          <label>
            Start (seconds)
            <input
              type="number"
              step="any"
              defaultValue={+(turn.start + offset).toFixed(4)}
              name="start"
              required
              min={offset}
            />
          </label>
          <label>
            End (seconds)
            <input
              type="number"
              step="any"
              defaultValue={+(turn.end + offset).toFixed(4)}
              name="end"
              required
              min={offset}
            />
          </label>
        </div>
        <label>
          Transcript
          <textarea name="text" defaultValue={turn.text} rows={3} maxLength={12000} />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="action primary" type="submit">
          Save changes
        </button>
      </form>
    </dialog>
  );
}

export function MergeSpeakers({
  run,
  speakers,
  initial,
  save,
  close,
}: {
  run: Run;
  speakers: number[];
  initial: number;
  save: (run: Run) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState(initial);
  const [target, setTarget] = useState(speakers.find((id) => id !== initial)!);
  const count = (id: number) => run.turns.filter((t) => t.speaker === id).length;
  const moving = count(source);
  const kept = count(target);
  const name = (id: number) => run.names[id] || "Speaker " + id;
  const swap = () => {
    setSource(target);
    setTarget(source);
  };
  function choice(which: "source" | "target") {
    const value = which === "source" ? source : target;
    return (
      <label>
        {which === "source" ? "Move turns from" : "Keep as"}
        <span className="merge-select">
          <SpeakerMark id={value} size={18} />
          <select
            value={value}
            aria-label={which === "source" ? "Source speaker" : "Target speaker"}
            onChange={(event) => {
              const id = +event.target.value;
              if (id === (which === "source" ? target : source)) swap();
              else if (which === "source") setSource(id);
              else setTarget(id);
            }}
          >
            {speakers.map((id) => (
              <option key={id} value={id}>
                {run.names[id] ? name(id) + " · Speaker " + id : name(id)}
              </option>
            ))}
          </select>
          <ChevronDown size={17} />
        </span>
      </label>
    );
  }
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby="merge-heading" className="merge-speakers" onClose={close}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save(mergeSpeakers(run, source, target));
          dialog.current?.close();
        }}
      >
        <button
          className="close"
          type="button"
          aria-label="Close"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <h2 id="merge-heading">Merge speakers</h2>
        <p>Use this when two labels belong to the same voice.</p>
        {choice("source")}
        <button
          type="button"
          className="swap-speakers"
          aria-label="Swap speakers"
          title="Swap speakers"
          onClick={swap}
        >
          <ArrowDownUp size={17} />
        </button>
        {choice("target")}
        <div className="merge-preview" role="status">
          <div className="merge-count" aria-hidden>
            <SpeakerMark id={source} /> {moving} <Plus size={14} />
            <SpeakerMark id={target} /> {kept} <ArrowRight size={17} />
            <SpeakerMark id={target} /> {moving + kept}
          </div>
          <strong>
            {moving} {moving === 1 ? "turn" : "turns"} from {name(source)} will move to{" "}
            {name(target)}.
          </strong>
          <span>We keep all timings and combine both speakers’ tags. You can undo this edit.</span>
        </div>
        <button className="action primary" type="submit">
          <GitMerge size={18} /> Merge speakers
        </button>
      </form>
    </dialog>
  );
}

export function SpeakerEditor({
  id,
  run,
  edit,
  close,
}: {
  id: number;
  run: Run;
  edit: (run: Run) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby="speaker-edit-label" onClose={close}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const names = { ...run.names },
            tags = { ...run.tags };
          const value = String(form.get("name")).trim();
          if (!value || value === "Speaker " + id) delete names[id];
          else names[id] = value;
          const values = Array.from(
            new Set(
              String(form.get("tags"))
                .split(",")
                .map((x) => x.trim())
                .filter(Boolean)
            )
          );
          if (values.length) tags[id] = values;
          else delete tags[id];
          edit({ ...run, names, tags });
          dialog.current?.close();
        }}
      >
        <button
          type="button"
          aria-label="Close"
          className="close"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <h2 id="speaker-edit-label">Edit Speaker {id}</h2>
        <p>
          Apply your own labels across every turn by this speaker in this run. The model results
          stay unchanged.
        </p>
        <label>
          Display name
          <input
            name="name"
            placeholder={"Speaker " + id}
            maxLength={40}
            defaultValue={run.names[id]}
          />
        </label>
        <label>
          Tags, separated by commas
          <input
            name="tags"
            maxLength={Math.max(128, run.tags?.[id]?.join(", ").length ?? 0)}
            defaultValue={run.tags?.[id]?.join(", ")}
            placeholder="Host, opening remarks"
          />
        </label>
        <button className="action primary">Apply to all turns</button>
      </form>
    </dialog>
  );
}
