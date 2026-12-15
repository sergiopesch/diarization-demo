import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  Tags,
  GitMerge,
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
import { lazyTool } from "./lazy-tool";
import { canReview } from "@/lib/browser/review";
import "./review.css";
import "./results.css";

const History = memo(lazyTool(() => import("./history").then((m) => m.History)));
const EditTurn = lazyTool(() => import("./review-dialogs").then((m) => m.EditTurn));
const MergeSpeakers = lazyTool(() => import("./review-dialogs").then((m) => m.MergeSpeakers));
export const SpeakerEditor = lazyTool(() =>
  import("./review-dialogs").then((m) => m.SpeakerEditor)
);

type Props = React.ComponentProps<typeof History> & {
  samples: Float32Array;
  selected: number;
  jump: (index: number) => void;
  explain: (index: number) => void;
  edit: (run: Run, action?: "undo" | "redo") => void;
};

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

type RowControls = Pick<Props, "offset" | "jump" | "explain"> & {
  correct: (index: number) => void;
};

function matchText(text: string, query?: RegExp) {
  if (!query) return text;
  return text.split(query).map((piece, i) => (i % 2 ? <mark key={i}>{piece}</mark> : piece));
}

// During playback only the previous and current turn need to repaint.
const TurnRow = memo(function TurnRow({
  turn,
  speaker,
  index,
  query,
  selected,
  tags,
  offset,
  jump,
  explain,
  correct,
}: RowControls & {
  turn: Turn;
  speaker: string;
  index: number;
  query?: RegExp;
  selected: boolean;
  tags?: string[];
}) {
  return (
    <div className="turn-row">
      <button className="turn" aria-current={selected} onClick={() => jump(index)}>
        <span aria-hidden className="turn-number">
          {index + 1}
        </span>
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
        {tags?.length ? (
          <span className="turn-tags">
            {tags.map((tag) => (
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

const Rows = memo(function Rows({
  turns,
  names,
  indices,
  query,
  selected,
  tags,
  ...controls
}: RowControls & {
  turns: Turn[];
  names: Run["names"];
  indices: number[];
  query: string;
  selected: number;
  tags: Run["tags"];
}) {
  const pattern = useMemo(() => {
    if (!query) return;
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp("(" + escaped + ")", "gi");
  }, [query]);
  const list = useRef<HTMLDivElement>(null);
  // Follow the selected passage within the transcript, never scroll the whole page.
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>('.turn[aria-current="true"]');
    if (!box || !row || box.scrollHeight <= box.clientHeight) return;
    const bounds = box.getBoundingClientRect();
    const active = row.getBoundingClientRect();
    if (active.bottom > bounds.bottom || active.top < bounds.top) {
      box.scrollTop += active.top - bounds.top - (box.clientHeight - active.height) / 2;
    }
  }, [selected]);
  return (
    <div className="turns" ref={list}>
      {indices.length ? (
        indices.map((index) => {
          const turn = turns[index];
          return (
            <TurnRow
              key={index}
              index={index}
              turn={turn}
              speaker={names[turn.speaker] || "Speaker " + turn.speaker}
              query={pattern}
              selected={selected === index}
              tags={tags?.[turn.speaker]}
              {...controls}
            />
          );
        })
      ) : (
        <p className="empty">No matching turns.</p>
      )}
    </div>
  );
});

export const Results = memo(function Results({
  selected,
  jump,
  explain,
  edit,
  samples,
  ...history
}: Props) {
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
          {stats.map(({ id, percent, seconds, share }) => (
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
              <div className="speaking-time" aria-hidden>
                <div style={{ width: share + "%", background: color(id) }} />
              </div>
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
        {history.runs.length === 1 && !run.analysis ? (
          <section className="sheet history">
            <div className="history-title">
              <h2>Run history</h2>
            </div>
            <p>
              Choose <strong>Run analysis</strong> to compare Fast and Accurate against the sample
              timings.
            </p>
          </section>
        ) : (
          <History {...history} />
        )}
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
            <Search size={17} />
            <span>{search ? "Close search" : "Search turns"}</span>
          </button>
          <button className="copy" title="Copy all turns" onClick={copy} aria-label="Copy turns">
            {copied === "Copied all turns" ? <Check /> : <Copy />}
            <span>{copied === "Copied all turns" ? "Copied" : "Copy"}</span>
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
});
