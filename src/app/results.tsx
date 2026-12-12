import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  Tags,
  ArrowDownUp,
  ArrowRight,
  GitMerge,
  Plus,
  Redo2,
  RotateCcw,
  Layers3,
  Check,
  ChevronDown,
  Copy,
  Download,
  Pencil,
  Search,
  Undo2,
  X,
} from "lucide-react";
import { exportText, speakerStats, speakerWav, timestamp } from "@/lib/browser/audio";
import type { Turn } from "@/lib/browser/turns";
import { createDownload, runName, type Run } from "@/lib/browser/demo";
import { exportTurns, type TurnFormat } from "@/lib/browser/export";
import { correctTurn, edited, withSourceTime } from "@/lib/browser/passages";
import { color, SpeakerMark } from "./speaker-mark";
import { History } from "./history";
import { availableSpeaker, canReview, mergeSpeakers } from "@/lib/browser/review";
import "./review.css";

type Props = React.ComponentProps<typeof History> & {
  samples: Float32Array;
  selected: number;
  jump: (index: number) => void;
  explain: (index: number) => void;
  edit: (run: Run, action?: "undo" | "redo") => void;
};

function EditTurn({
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

function MergeSpeakers({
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

// Leave the browser's undo stack alone while typing or using another tool.
function EditHistory({ run, edit, reset }: Pick<Props, "edit" | "run"> & { reset: () => void }) {
  const controls = useRef<HTMLDivElement>(null);
  const undo = canReview(run, "undo");
  const redo = canReview(run, "redo");
  useEffect(() => {
    if (!undo && !redo) return;
    function shortcut(event: KeyboardEvent) {
      const action = event.shiftKey ? "redo" : "undo";
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== "z" ||
        !canReview(run, action) ||
        !controls.current?.getClientRects().length ||
        document.querySelector("dialog[open]")
      )
        return;
      const target = event.target;
      if (
        !(target instanceof HTMLElement) ||
        target.closest("input, textarea, select, [contenteditable]") ||
        (target !== document.body && !target.closest(".speakers, .transcript, .label-action"))
      )
        return;
      event.preventDefault();
      edit(run, action);
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [run, edit, undo, redo]);
  if (!undo && !redo) return null;
  return (
    <div ref={controls} className="review-tools" role="group" aria-label="Edit history">
      <button
        disabled={!undo}
        title="Undo edit (Ctrl or ⌘ Z)"
        aria-keyshortcuts="Control+Z Meta+Z"
        onClick={() => edit(run, "undo")}
      >
        <Undo2 size={16} /> Undo
      </button>
      <button
        disabled={!redo}
        title="Redo edit (Ctrl or ⌘ Shift Z)"
        aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z"
        onClick={() => edit(run, "redo")}
      >
        <Redo2 size={16} /> Redo
      </button>
      {edited(run) && (
        <button className="reset-edits" onClick={reset}>
          <RotateCcw size={14} /> Reset edits
        </button>
      )}
    </div>
  );
}

function matchText(text: string, query: string) {
  if (!query) return text;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text
    .split(new RegExp("(" + escaped + ")", "gi"))
    .map((piece, i) => (i % 2 ? <mark key={i}>{piece}</mark> : piece));
}

const Rows = memo(function Rows({
  turns,
  names,
  indices,
  query,
  selected,
  tags,
  offset,
  jump,
  explain,
  correct,
}: {
  turns: Turn[];
  names: Run["names"];
  indices: number[];
  query: string;
  selected: number;
  tags: Run["tags"];
  offset: number;
  jump: (index: number) => void;
  explain: (index: number) => void;
  correct: (i: number) => void;
}) {
  const rows = indices.map((index) => {
    const turn = turns[index];
    const speaker = names[turn.speaker] || "Speaker " + turn.speaker;
    return (
      <div className="turn-row" key={index}>
        <button className="turn" aria-current={selected === index} onClick={() => jump(index)}>
          <SpeakerMark id={turn.speaker} size={14} />
          <strong>{matchText(speaker, query)}</strong>
          <time
            title={
              (turn.start + offset).toFixed(2) + " – " + (turn.end + offset).toFixed(2) + " seconds"
            }
          >
            {timestamp(turn.start + offset)}
            {!turn.text && " – " + timestamp(turn.end + offset)}
          </time>
          {tags?.[turn.speaker]?.length ? (
            <span className="turn-tags">
              {tags[turn.speaker].map((tag) => (
                <span key={tag}>{matchText(tag, query)}</span>
              ))}
            </span>
          ) : null}
          {turn.text && <span className="words">{matchText(turn.text, query)}</span>}
        </button>
        <div className="turn-tools">
          <button
            className="edit-turn"
            aria-label={"Explain passage " + (index + 1)}
            title="Under the hood"
            onClick={() => explain(index)}
          >
            <Layers3 size={17} />
          </button>
          <button
            aria-label={"Edit turn " + (index + 1)}
            className="edit-turn"
            title="Edit turn"
            onClick={() => correct(index)}
          >
            <Pencil size={16} />
          </button>
        </div>
      </div>
    );
  });
  return (
    <div className="turns">{rows.length ? rows : <p className="empty">No matching turns.</p>}</div>
  );
});

export function Results({ selected, jump, explain, edit, samples, ...history }: Props) {
  const { run, offset } = history;
  const [tagging, setTagging] = useState<number>();
  const { turns, names } = run;
  const [editing, setEditing] = useState<number>();
  const [correcting, setCorrecting] = useState<number>();
  const [filter, setActive] = useState<number>();
  const [merging, setMerging] = useState(false);
  const [tag, setTag] = useState("");
  const [copied, setCopied] = useState("");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(false);
  const copyTimer = useRef<number>();
  const label = (id: number) => names[id] || "Speaker " + id;
  const stats = useMemo(() => speakerStats(turns), [turns]);
  const active = stats.some((s) => s.id === filter) ? filter : undefined;
  const tags = useMemo(() => Array.from(new Set(Object.values(run.tags ?? {}).flat())), [run.tags]);
  const selectedTag = tags.includes(tag) ? tag : "";
  const term = query.trim().toLowerCase();
  const matches = useMemo(
    () =>
      turns.reduce<number[]>((list, turn, index) => {
        if (active && turn.speaker !== active) return list;
        const speakerTags = run.tags?.[turn.speaker] ?? [];
        if (selectedTag && !speakerTags.includes(selectedTag)) return list;
        const name = names[turn.speaker] || "Speaker " + turn.speaker;
        if (
          !term ||
          [name, turn.text ?? "", ...speakerTags].some((text) => text.toLowerCase().includes(term))
        )
          list.push(index);
        return list;
      }, []),
    [turns, names, run.tags, active, term, selectedTag]
  );
  function clearSearch() {
    setSearch(false);
    setTag("");
    setQuery("");
  }
  const hasText = turns.some((turn) => turn.text);
  const changed = edited(run);
  const absolute = useMemo(() => withSourceTime(turns, offset), [turns, offset]);
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(exportText(absolute, label));
      setCopied("Copied all turns");
    } catch {
      setCopied("Clipboard unavailable. Use Export instead.");
    }
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(""), 2400);
  }
  function download(format: TurnFormat | "txt" | "json") {
    const file =
      format === "json"
        ? JSON.stringify(
            absolute.map((t) => ({
              ...t,
              name: label(t.speaker),
              tags: run.tags?.[t.speaker],
              sourceOffset: offset || undefined,
            })),
            null,
            2
          )
        : format === "txt"
          ? exportText(absolute, label)
          : exportTurns(absolute, label, format);
    createDownload("speaker-turns." + format, file);
  }
  return (
    <div className="results">
      <div className="sidebar">
        <section className="sheet speakers">
          <h2>
            Speakers <span>{stats.length}</span>
          </h2>
          <div className="share" aria-hidden>
            {stats.map(({ id, share }) => (
              <span
                key={id}
                style={{ width: share + "%", background: id === 1 ? "#9653ff" : color(id) }}
              />
            ))}
          </div>
          {stats.map(({ id, percent, seconds }) => (
            <div key={id} className="voice">
              <button
                className="voice-icon"
                aria-label={active === id ? "Show all speakers" : "Filter by " + label(id)}
                aria-pressed={active === id}
                title={active === id ? "Show all speakers" : "Filter by " + label(id)}
                style={{ background: color(id) + "32", color: color(id) }}
                onClick={() => setActive(active === id ? undefined : id)}
              >
                <SpeakerMark id={id} size={20} />
              </button>
              {editing === id ? (
                <input
                  autoFocus
                  aria-label={"Name for speaker " + id}
                  maxLength={40}
                  defaultValue={label(id)}
                  onFocus={(e) => e.target.select()}
                  onBlur={(e) => {
                    const next = { ...names };
                    const value = e.target.value.trim();
                    if (!value || value === "Speaker " + id) delete next[id];
                    else next[id] = value;
                    edit({ ...run, names: next });
                    setEditing(undefined);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") e.currentTarget.value = label(id);
                    if (["Enter", "Escape"].includes(e.key)) e.currentTarget.blur();
                  }}
                />
              ) : (
                <button
                  className="rename"
                  aria-label={"Rename " + label(id)}
                  title={"Rename " + label(id)}
                  onClick={() => setEditing(id)}
                >
                  <span>{label(id)}</span>
                  <Pencil size={15} />
                </button>
              )}
              <button
                className="tag-button"
                title={"Edit tags for " + label(id)}
                aria-label={"Tag " + label(id)}
                onClick={() => setTagging(id)}
              >
                <Tags size={16} />
              </button>
              <time title={seconds.toFixed(2) + " seconds"}>{timestamp(Math.round(seconds))}</time>
              <span>{percent}%</span>
            </div>
          ))}
          <div className="counts">
            <span>
              {active ? turns.filter((t) => t.speaker === active).length + " of " : ""}
              {turns.length} {turns.length === 1 ? "turn" : "turns"}
            </span>
            {active && (
              <button className="link" onClick={() => setActive(undefined)}>
                Show all
              </button>
            )}
            {stats.length > 1 && (
              <button className="merge-action" onClick={() => setMerging(true)}>
                <GitMerge size={15} /> Merge speakers
              </button>
            )}
          </div>
          {active && (
            <div className="voice-clip">
              <button
                className="link"
                onClick={() =>
                  createDownload(
                    "speaker-" + active + "-turns.wav",
                    speakerWav(samples, turns, active)
                  )
                }
              >
                <Download size={16} />
                Download these turns (.wav)
              </button>
              <p>Includes any other voices speaking at the same time.</p>
            </div>
          )}
        </section>
        <History {...history} />
      </div>
      <section className="sheet transcript">
        <div className="sheet-head">
          <h2>{hasText ? "Transcript" : "Speaker turns"}</h2>
          <span className="result-source">
            {changed ? "Edited" : run.id === 0 ? "Reference" : runName(run)}
          </span>
          <button
            className="search-button"
            aria-label="Search turns"
            aria-expanded={search}
            onClick={() => {
              if (search) clearSearch();
              else setSearch(true);
            }}
          >
            <Search size={21} />
          </button>
          <button className="copy" title="Copy all turns" onClick={copy} aria-label="Copy turns">
            {copied === "Copied all turns" ? <Check /> : <Copy />}
          </button>
          <label className="action export" title="Export all turns">
            <Download size={17} />
            <span>Export</span>
            <ChevronDown size={15} />
            <select
              aria-label="Export format"
              value=""
              onChange={(e) => download(e.target.value as TurnFormat | "txt" | "json")}
            >
              <option value="" disabled>
                Export
              </option>
              <option value="txt">Text (.txt)</option>
              <option value="json">Timestamps (.json)</option>
              <option value="srt">SubRip (.srt)</option>
              <option value="vtt">WebVTT (.vtt)</option>
              <option value="csv">Spreadsheet (.csv)</option>
              <option value="rttm">Diarization (.rttm)</option>
            </select>
          </label>
        </div>
        <EditHistory
          run={run}
          edit={edit}
          reset={() => {
            setActive(undefined);
            clearSearch();
            edit({ ...run, turns: run.original, names: {}, tags: undefined, order: undefined });
          }}
        />
        {search && (
          <>
            <div className="turn-search">
              <Search size={17} />
              <input
                type="search"
                autoFocus
                aria-label="Search transcript"
                maxLength={256}
                placeholder="Find a word, speaker or tag"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") clearSearch();
                }}
              />
              <button aria-label="Close search" onClick={clearSearch}>
                <X size={17} />
              </button>
            </div>
            {tags.length > 0 && (
              <div className="tag-filters" role="group" aria-label="Filter by tag">
                <Tags size={16} />
                {tags.map((item) => (
                  <button
                    key={item}
                    aria-pressed={item === selectedTag}
                    onClick={() => setTag(item === selectedTag ? "" : item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {(active || search) && (
          <div className="review-filter">
            {active && (
              <button
                className="review-filter-chip"
                aria-label="Remove speaker filter"
                onClick={() => setActive(undefined)}
              >
                <SpeakerMark id={active} size={14} />
                <span>{label(active)}</span>
                <X size={14} />
              </button>
            )}
            <span role="status">
              {matches.length} matching {matches.length === 1 ? "turn" : "turns"}
            </span>
            {(active || selectedTag || term) && (
              <button
                className="link"
                onClick={() => {
                  setActive(undefined);
                  setTag("");
                  setQuery("");
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        )}
        {copied && (
          <span className="notice" role="status">
            {copied}
          </span>
        )}
        <Rows
          turns={turns}
          names={names}
          indices={matches}
          query={term}
          selected={selected}
          tags={run.tags}
          offset={offset}
          jump={jump}
          explain={explain}
          correct={setCorrecting}
        />
        {changed ? (
          <p className="reviewed">
            Your edits to {run.evidence ? runName(run) : "the sample reference"}. Original{" "}
            {run.evidence ? "decisions and scores" : "reference timings"} stay unchanged.
          </p>
        ) : (
          !run.evidence && (
            <p className="reviewed">
              Synthetic conversation with reviewed captions. Run analysis to see the model’s output.
            </p>
          )
        )}
      </section>
      {merging && (
        <MergeSpeakers
          run={run}
          speakers={stats.map((s) => s.id)}
          initial={active ?? stats[0].id}
          save={(next) => {
            setActive(undefined);
            clearSearch();
            edit(next);
          }}
          close={() => setMerging(false)}
        />
      )}
      {tagging !== undefined && (
        <SpeakerEditor id={tagging} run={run} edit={edit} close={() => setTagging(undefined)} />
      )}
      {correcting !== undefined && (
        <EditTurn
          turn={turns[correcting]}
          close={() => setCorrecting(undefined)}
          speakers={stats.map((s) => s.id)}
          label={label}
          duration={history.duration}
          offset={offset}
          save={(turn) => {
            setActive(undefined);
            edit(correctTurn(run, correcting, turn));
          }}
        />
      )}
    </div>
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
          Tags, ArrowDownUp, ArrowRight, GitMerge, Plus, Redo2, RotateCcw, separated by commas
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
