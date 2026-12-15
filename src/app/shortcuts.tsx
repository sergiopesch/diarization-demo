import { useEffect, useRef, useState } from "react";
import { Command, X } from "lucide-react";
import "./shortcuts.css";

const bindings = [
  ["Play or pause", "Space"],
  ["Skip 5 seconds", "←", "→"],
  ["Search transcript", "/"],
  ["Undo edit", "Ctrl / ⌘", "Z"],
  ["Redo edit", "Ctrl / ⌘", "Shift", "Z"],
  ["Show shortcuts", "?"],
  ["Close dialog", "Esc"],
];

export function Shortcuts({ disabled }: { disabled: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    if (disabled || !enabled) return;
    function shortcut(event: KeyboardEvent) {
      if (
        (event.key !== "?" && event.key !== "/") ||
        event.isComposing ||
        event.defaultPrevented ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        (event.target instanceof HTMLElement &&
          (event.target.isContentEditable ||
            event.target.closest("input, textarea, select, [role=textbox]"))) ||
        document.querySelector("dialog[open]")
      )
        return;

      if (event.key === "?") {
        event.preventDefault();
        dialog.current?.showModal();
        return;
      }

      // Reuse the transcript's search action. A second shortcut should focus
      // the existing query without toggling the search panel closed.
      const search = document.querySelector<HTMLInputElement>(".transcript input[type=search]");
      const trigger = document.querySelector<HTMLButtonElement>(".transcript .search-button");
      if (!trigger?.getClientRects().length || trigger.disabled) return;
      event.preventDefault();
      if (search) search.focus();
      else trigger.click();
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [disabled, enabled]);

  return (
    <>
      <button
        type="button"
        className="shortcut-trigger"
        title="Keyboard shortcuts"
        aria-label="Keyboard shortcuts"
        aria-keyshortcuts={enabled && !disabled ? "?" : undefined}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => dialog.current?.showModal()}
      >
        <Command size={17} />
        <span>Shortcuts</span>
      </button>
      <dialog ref={dialog} aria-labelledby="shortcut-title" className="shortcut-dialog">
        <button
          type="button"
          className="close"
          aria-label="Close"
          onClick={() => dialog.current?.close()}
        >
          <X size={22} />
        </button>
        <h2 id="shortcut-title">Keyboard shortcuts</h2>
        <dl>
          {bindings.map(([label, ...keys]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {keys.map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
        <label>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
          />
          Use / and ? as shortcuts
        </label>
      </dialog>
    </>
  );
}
