import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_BYTES } from "./audio";
import { fetchMedia, parseLink } from "./links";

describe("browser media links", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("recognizes YouTube variants, never by substring", () => {
    for (const url of [
      "www.youtube.com/watch?v=abc1&list=abc2",
      "https://youtu.be/abc1?t=10",
      "https://m.youtube.com/shorts/abc1",
      "https://music.youtube.com/watch?v=abc1",
      "https://www.youtube-nocookie.com/embed/abc1",
    ])
      expect(parseLink(url)?.kind).toBe("youtube");
    expect(parseLink("https://youtube.com.example.org/player")?.kind).toBe("page");
  });

  it("allows only web addresses without embedded credentials", () => {
    for (const value of [
      "bad link",
      "blob:https://example.org/a",
      "javascript:alert(1)",
      "data:text/html,hi",
      "file:///abc.mp4",
      "https://user:secret@media.test/video",
      "ftp://media.test/track",
      "https://a.test\nhttps://b.test",
    ])
      expect(parseLink(value)).toBeUndefined();
    expect(parseLink("localhost:3000/file.MP4")?.kind).toBe("media");
  });

  it("reads only media fragment times, preserving the direct URL for signed requests", () => {
    expect(parseLink("example.org/a.WAV?start=99#t=00:01:04.5,120")?.start).toBe(64.5);
    expect(parseLink("example.org/get?id=abc#t=15")?.start).toBe(15);
    expect(parseLink("example.org/a.mp3#t=04:90")?.start).toBeUndefined();
    expect(parseLink("example.org/a.mp3#t=-3")?.start).toBeUndefined();
    expect(parseLink("https://youtu.be/abc1?t=15")?.start).toBeUndefined();
  });

  it("reads a direct file without sending credentials or retaining its URL in metadata", async () => {
    const response = new Response(new Uint8Array([1, 2, 3]), {
      headers: { "Content-Length": "3", "Content-Type": "application/octet-stream" },
    });
    const get = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", get);
    const progress = vi.fn();
    const source = parseLink("https://media.test/private-key.mp4?signed=query#t=12")!;
    const { file, title } = await fetchMedia(source, new AbortController().signal, progress);
    expect(file.type).toBe("video/mp4");
    expect(file.size).toBe(3);
    expect(title).toBe("Linked media.mp4");
    expect(get.mock.calls[0][0].href).toBe("https://media.test/private-key.mp4?signed=query");
    expect(get.mock.calls[0][1]).toMatchObject({
      credentials: "omit",
      referrerPolicy: "no-referrer",
      mode: "cors",
      cache: "no-store",
    });
    expect(progress).toHaveBeenCalledWith({ loaded: 3, total: 3 });
  });

  it("cancels responses that advertise or stream too much data", async () => {
    const block = new Uint8Array(1024 * 1024);
    for (const declared of [true, false]) {
      const cancel = vi.fn();
      const stream = new ReadableStream({
        pull(controller) {
          controller.enqueue(block);
        },
        cancel,
      });
      const headers = new Headers({ "Content-Type": "audio/wav" });
      if (declared) headers.set("Content-Length", String(MAX_BYTES + 1));
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(stream, { headers })));
      const progress = vi.fn();
      await expect(
        fetchMedia(parseLink("https://audio.test/chunk")!, new AbortController().signal, progress)
      ).rejects.toThrow(/100 MiB/);
      expect(cancel).toHaveBeenCalled();
      expect(progress).toHaveBeenCalledTimes(declared ? 0 : MAX_BYTES / block.length);
    }
  });

  it("keeps signed URLs out of browser failure messages and never fetches YouTube", async () => {
    const get = vi.fn().mockRejectedValue(new Error("https://media.test/a?private=token"));
    vi.stubGlobal("fetch", get);
    const signal = new AbortController().signal;
    await expect(fetchMedia(parseLink("https://youtu.be/a")!, signal, vi.fn())).rejects.toThrow(
      /Share/
    );
    expect(get).not.toHaveBeenCalled();
    await expect(
      fetchMedia(parseLink("https://media.test/a?private=token")!, signal, vi.fn())
    ).rejects.toThrow(/^The browser couldn’t read this link\.[^?=]+$/);
  });
});
