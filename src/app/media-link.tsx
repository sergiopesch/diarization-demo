import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Download, Link2, MonitorSpeaker, Upload, X } from "lucide-react";
import { fetchMedia, ImportFailure, parseLink, type Transfer } from "@/lib/browser/links";
import { Recorder } from "./recorder";
import "./media-link.css";

type Props = {
  disabled: boolean;
  onImport: (file: Blob, title: string, recorded: boolean, start?: number) => void;
  onRecord: (recording: boolean) => void;
  onUpload: () => void;
};

function amount(bytes: number) {
  return bytes < 1024 * 1024
    ? Math.ceil(bytes / 1024) + " KiB"
    : (bytes / (1024 * 1024)).toFixed(1) + " MiB";
}

export function MediaLink({ disabled, onImport, onRecord, onUpload }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const [address, setAddress] = useState("");
  const [opened, setOpened] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");
  const [transfer, setTransfer] = useState<Transfer>();
  const source = parseLink(address);
  const youtube = source?.kind === "youtube";
  const direct = source?.kind === "media";
  const busy = recording || Boolean(transfer);
  const shareFirst = canShare && (!direct || Boolean(error));

  useEffect(() => () => request.current?.abort(), []);

  function change(value: string) {
    setAddress(value);
    setOpened(false);
    setError("");
  }

  function abort() {
    request.current?.abort();
    request.current = null;
    setTransfer(undefined);
  }

  function close() {
    abort();
    if (recording) {
      setRecording(false);
      onRecord(false);
    }
    change("");
    dialog.current?.close();
  }

  async function download() {
    if (!source || youtube || busy || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setTransfer({ loaded: 0 });
    let timer: number | undefined;
    function refreshTimeout() {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (request.current !== controller) return;
        abort();
        setError("No data arrived for 45 seconds. Try again or share the playing tab.");
      }, 45000);
    }
    refreshTimeout();
    try {
      const { file, title } = await fetchMedia(source, controller.signal, (progress) => {
        if (controller.signal.aborted) return;
        refreshTimeout();
        setTransfer(progress);
      });
      if (controller.signal.aborted) return;
      close();
      onImport(file, title, false, source.start);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(
        err instanceof ImportFailure ? err.message : "Couldn’t read this link. Try another source."
      );
      abort();
    } finally {
      window.clearTimeout(timer);
    }
  }

  return (
    <>
      <button
        className="action paste-link"
        disabled={disabled}
        onClick={() => {
          setCanShare(
            Boolean(navigator.mediaDevices?.getDisplayMedia) && typeof MediaRecorder !== "undefined"
          );
          dialog.current?.showModal();
          input.current?.focus();
        }}
      >
        <Link2 size={20} />
        Paste a link
      </button>
      <dialog
        className="media-link"
        ref={dialog}
        aria-labelledby="media-link-title"
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onDragOver={(event) => {
          event.stopPropagation();
          if (event.dataTransfer.types.includes("Files")) event.preventDefault();
        }}
        onDrop={(event) => {
          event.stopPropagation();
          if (event.dataTransfer.files.length) event.preventDefault();
        }}
      >
        <button
          className="close"
          aria-label={recording ? "Close and discard recording" : "Close"}
          onClick={close}
        >
          <X size={22} />
        </button>
        <h2 id="media-link-title">Paste a link</h2>
        <p>
          Use media you have permission to record. Up to 10 minutes per clip and 100 MiB per direct
          link.
        </p>
        <label htmlFor="media-address">Audio or video link</label>
        <div className="address-field">
          <Link2 size={18} />
          <input
            ref={input}
            id="media-address"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            readOnly={busy}
            placeholder="https://…"
            value={address}
            onChange={(event) => change(event.target.value)}
            aria-invalid={Boolean(address.trim() && !source)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && direct && !opened) {
                event.preventDefault();
                void download();
              }
            }}
          />
          {address && !busy && (
            <button
              aria-label="Clear link"
              onClick={() => {
                change("");
                input.current?.focus();
              }}
            >
              <X size={17} />
            </button>
          )}
        </div>

        {!source ? (
          address.trim() ? (
            <p className="link-error" role="alert">
              Enter an HTTP or HTTPS link without a username or password.
            </p>
          ) : (
            <div className="link-routes">
              <div>
                <Download size={18} />
                <div>
                  <strong>Direct audio or video</strong>Read the file from the site and preview it
                  here.
                </div>
              </div>
              <div>
                <MonitorSpeaker size={18} />
                <div>
                  <strong>YouTube and other players</strong>Share audio from a browser tab during
                  playback.
                </div>
              </div>
            </div>
          )
        ) : (
          <>
            <div className="link-source">
              <strong>{youtube ? "YouTube" : direct ? "Direct media" : "Web link"}</strong>
              <span>{source.url.host}</span>
            </div>
            {error && (
              <p className="link-error" role="alert">
                {error}
              </p>
            )}
            {transfer ? (
              <div className="transfer">
                <div role="status">
                  Importing media{" "}
                  <span>
                    {amount(transfer.loaded)}
                    {transfer.total ? " of " + amount(transfer.total) : ""}
                  </span>
                </div>
                <progress
                  aria-label="Import progress"
                  value={transfer.total ? transfer.loaded : undefined}
                  max={transfer.total}
                />
                <button className="action" onClick={abort}>
                  Cancel import
                </button>
              </div>
            ) : (
              <>
                {!youtube && !opened && !shareFirst && (
                  <>
                    <p>
                      Import directly from this site, then preview the audio and choose an excerpt.
                    </p>
                    <button className="action primary" onClick={download}>
                      <Download size={18} />
                      Import media
                    </button>
                  </>
                )}
                {canShare ? (
                  <>
                    {(shareFirst || opened) && (
                      <div className="share-guide">
                        <strong>Recording takes place in real time.</strong> Some sites block audio
                        capture.
                        <ol>
                          <li>Open the player and cue the start.</li>
                          <li>
                            Return here, choose that tab and enable <b>Share tab audio</b>.
                          </li>
                          <li>
                            Play the excerpt. Check the input meter here, then stop to review.
                          </li>
                        </ol>
                      </div>
                    )}
                    {opened && (
                      <Recorder
                        tabOnly
                        disabled={disabled}
                        onRecord={(active) => {
                          if (active) setError("");
                          setRecording(active);
                          onRecord(active);
                        }}
                        onError={setError}
                        onClip={(blob, title) => {
                          if (!dialog.current?.open) return;
                          close();
                          onImport(blob, youtube ? "YouTube recording" : title, true);
                        }}
                      />
                    )}
                    {!recording && (
                      <a
                        className={shareFirst && !opened ? "action primary" : "link alternative"}
                        href={source.url.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        referrerPolicy="no-referrer"
                        onClick={() => {
                          setOpened(true);
                          setError("");
                        }}
                      >
                        {opened ? "Reopen the player" : "Open and share tab audio"}
                        <ArrowUpRight size={17} />
                      </a>
                    )}
                  </>
                ) : (
                  <p className="sharing-unavailable">
                    Tab sharing isn’t available in this browser. Use desktop Chrome over HTTPS or
                    upload a file you have permission to use.
                  </p>
                )}
                {!youtube && shareFirst && !opened && (
                  <button className="link alternative" onClick={download}>
                    {error ? "Retry import" : "Import media"}
                  </button>
                )}
              </>
            )}
          </>
        )}
        {!busy && (
          <div className="link-footer">
            <button
              className="link"
              onClick={() => {
                close();
                onUpload();
              }}
            >
              <Upload size={16} />
              Upload a file instead
            </button>
          </div>
        )}
      </dialog>
    </>
  );
}
