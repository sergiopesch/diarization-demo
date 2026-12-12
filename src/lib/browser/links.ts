import { isYouTubeUrl } from "../media-url";
import { MAX_BYTES } from "./audio";

const types = new Map(
  Object.entries({
    mp3: "audio/mpeg",
    wav: "audio/wav",
    aac: "audio/aac",
    ogg: "audio/ogg",
    oga: "audio/ogg",
    opus: "audio/ogg",
    flac: "audio/flac",
    m4a: "audio/mp4",
    m4b: "audio/mp4",
    weba: "audio/webm",
    mp4: "video/mp4",
    m4v: "video/mp4",
    webm: "video/webm",
    ogv: "video/ogg",
    mov: "video/quicktime",
    mkv: "video/x-matroska",
    avi: "video/x-msvideo",
    mpg: "video/mpeg",
    mpeg: "video/mpeg",
  })
);

export type MediaLinkSource = {
  url: URL;
  kind: "youtube" | "media" | "page";
  extension?: string;
  start?: number;
};

export type Transfer = { loaded: number; total?: number };

// A Media Fragments start position is a hint for a local excerpt. A player URL
// never establishes the actual playback position of a manually captured tab.
function fragmentStart(url: URL) {
  const position = new URLSearchParams(url.hash.slice(1))
    .get("t")
    ?.split(",")[0]
    .replace(/^npt:/, "");
  if (!position || !/^(?:(?:\d+:)?[0-5]?\d:[0-5]\d|\d+)(?:\.\d+)?$/.test(position))
    return undefined;
  const seconds = position.split(":").reduce((time, value) => time * 60 + Number(value), 0);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

export function parseLink(value: string): MediaLinkSource | undefined {
  const input = value.trim();
  if (!input || /[\\\r\n\t]/.test(input)) return undefined;
  // Permit pasted hostnames without guessing a scheme for a malformed URL.
  const bare = /^(?:localhost|(?:[^\s:/?#@.]+\.)+[^\s:/?#@.]+)(?::\d+)?(?:[/?#]|$)/i.test(input);
  if (!bare && !/^https?:\/\/[^/]/i.test(input)) return undefined;
  let url: URL;
  try {
    url = new URL(bare ? (/^localhost[:/]/i.test(input) ? "http://" : "https://") + input : input);
  } catch {
    return undefined;
  }
  if (url.username || url.password || !url.hostname) return undefined;
  if (isYouTubeUrl(url.href) || /(^|\.)youtube(?:-nocookie)?\.com\.?$/.test(url.hostname))
    return { url, kind: "youtube" };
  const extension = url.pathname.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
  return extension && types.has(extension)
    ? { url, kind: "media", extension, start: fragmentStart(url) }
    : { url, kind: "page", start: fragmentStart(url) };
}

export class ImportFailure extends Error {}

const tooLarge = "This file exceeds 100 MiB. Share a shorter excerpt or upload a smaller file.";
const unavailable =
  "The browser couldn’t read this link. Check the address and connection. The site may block direct access.";

function httpError(status: number) {
  if (status === 401 || status === 403)
    return "This site restricts direct access. Try sharing the playing tab if allowed.";
  if (status === 404 || status === 410)
    return "Media not found. Check the address or get a new link.";
  if (status === 413) return tooLarge;
  return "The site couldn’t provide the media (HTTP " + status + "). Try again later.";
}

function mediaInfo(contentType: string | null, extension?: string) {
  const mime = contentType?.split(";")[0].toLowerCase().trim();
  if (mime === "text/html" || mime === "application/xhtml+xml")
    throw new ImportFailure(
      "This link opens a web page. Share the playing tab to capture its audio."
    );
  const binary = !mime || mime === "application/octet-stream" || mime === "binary/octet-stream";
  if (!binary && !/^(audio|video)\/|^application\/(ogg|mp4)$/.test(mime))
    throw new ImportFailure("This link didn’t return a supported audio or video file.");
  const type = binary ? types.get(extension ?? "") || "application/octet-stream" : mime;
  const suffix =
    extension && types.get(extension) === type
      ? extension
      : (Array.from(types).find(([, candidate]) => candidate === type)?.[0] ?? extension);
  // Paths, server-suggested filenames and query strings can contain credentials.
  return { type, title: "Linked media" + (suffix ? "." + suffix : "") };
}

// Only the pasted address is contacted, on explicit request. Never forward
// cookies, the demo's address or the source URL to a proxy or lookup service.
export async function fetchMedia(
  source: MediaLinkSource,
  signal: AbortSignal,
  progress: (transfer: Transfer) => void
) {
  if (source.kind === "youtube") throw new ImportFailure("Share the playing YouTube tab instead.");
  const url = new URL(source.url);
  url.hash = "";
  const response = await fetch(url, {
    signal,
    mode: "cors",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
  }).catch(() => {
    throw new ImportFailure(unavailable);
  });
  const reader = response.body?.getReader();
  try {
    if (!response.ok) throw new ImportFailure(httpError(response.status));
    const size = Number(response.headers.get("content-length"));
    if (size > MAX_BYTES) throw new ImportFailure(tooLarge);
    const { type, title } = mediaInfo(response.headers.get("content-type"), source.extension);
    const total = size > 0 ? size : undefined;
    const parts: BlobPart[] = [];
    let loaded = 0;
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        loaded += value.byteLength;
        if (loaded > MAX_BYTES) throw new ImportFailure(tooLarge);
        parts.push(value);
        progress({ loaded, total });
      }
    }
    if (!loaded) throw new ImportFailure("This link returned an empty file.");
    return { file: new Blob(parts, { type }), title };
  } catch (error) {
    // Stop oversized or incompatible responses immediately, including streams
    // which do not advertise a Content-Length.
    void reader?.cancel().catch(() => {});
    if (error instanceof ImportFailure) throw error;
    throw new ImportFailure("The transfer was interrupted. Check your connection and try again.");
  } finally {
    reader?.releaseLock();
  }
}
