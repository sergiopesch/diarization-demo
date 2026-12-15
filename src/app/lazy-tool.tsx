import dynamic from "next/dynamic";
import type { ComponentType } from "react";

// A failed chunk request should leave the recording and any unsaved edits intact.
function Unavailable() {
  return (
    <p className="alert" role="alert">
      This tool couldn’t load. Export your edits before reloading the page.
    </p>
  );
}

export function lazyTool<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  return dynamic<Props>(() => load().catch(() => Unavailable), {
    loading: () => (
      <p className="empty" role="status">
        Loading tool…
      </p>
    ),
  });
}
