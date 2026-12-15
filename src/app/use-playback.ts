import { useCallback, useRef, useState } from "react";
import type { Run } from "@/lib/browser/demo";
import { passageAt } from "@/lib/browser/passages";

export function usePlayback(
  current: Run | undefined,
  duration: number,
  busy: boolean,
  onError: (message: string) => void
) {
  const audio = useRef<HTMLAudioElement>(null);
  const [time, setTime] = useState(0);
  const [focus, setFocus] = useState<{ index: number; start: number; end: number }>();
  const limit = useRef<number>();
  const loopStart = useRef(0);
  const [looping, setLooping] = useState(false);

  const clearPassage = useCallback(() => {
    setLooping(false);
    limit.current = undefined;
    setFocus(undefined);
  }, []);
  const resetPlayback = useCallback(() => {
    clearPassage();
    setTime(0);
    if (audio.current) audio.current.currentTime = 0;
  }, [clearPassage]);
  const resume = useCallback(() => {
    void audio.current?.play().catch((error) => {
      if (error.name === "AbortError") return;
      clearPassage();
      onError("Playback unavailable for this audio format.");
    });
  }, [clearPassage, onError]);

  // The explanation follows the original prediction. The player and transcript
  // follow the visible row, which may move when someone edits its timing.
  const row = current ? passageAt(current.turns, time) : -1;
  const selected =
    focus && time >= focus.start - 0.001 && time < focus.end
      ? focus.index
      : (current?.order?.[row] ?? row);
  const display = current?.order?.indexOf(selected) ?? selected;
  const updateTime = useCallback(
    (to: number, sync = true) => {
      if (limit.current !== undefined && to >= limit.current) {
        if (looping && audio.current) {
          const track = audio.current;
          track.currentTime = loopStart.current;
          setTime(loopStart.current);
          if (track.paused) void track.play().catch(() => setLooping(false));
          return;
        }
        const last = Math.max(0, limit.current - 0.002);
        setLooping(false);
        limit.current = undefined;
        if (audio.current) {
          audio.current.pause();
          audio.current.currentTime = last;
        }
        setTime(last);
      } else if (sync) setTime(to);
    },
    [looping]
  );
  const seek = useCallback(
    (to: number) => {
      to = Math.max(0, Math.min(to, duration));
      clearPassage();
      if (audio.current) audio.current.currentTime = to;
      setTime(to);
    },
    [duration, clearPassage]
  );
  const play = useCallback(
    (index: number, from?: number, to?: number) => {
      if (busy || !current || !audio.current) return;
      const start = from ?? current.original[index]?.start;
      const end = to ?? current.original[index]?.end;
      if (start === undefined || end === undefined) return;
      loopStart.current = start;
      limit.current = Math.min(end, duration);
      setFocus(index >= 0 ? { index, start, end } : undefined);
      audio.current.currentTime = start;
      setTime(start);
      resume();
    },
    [busy, current, duration, resume]
  );
  const jump = useCallback(
    (index: number) => {
      if (!current) return;
      const turn = current.turns[index];
      play(current.order?.[index] ?? index, turn.start, turn.end);
    },
    [current, play]
  );

  const seekPaused = useCallback(
    (to: number) => {
      audio.current?.pause();
      seek(to);
    },
    [seek]
  );
  function playMarker(to: number) {
    seek(to);
    resume();
  }
  function toggleLoop() {
    if (!looping && display >= 0) jump(display);
    setLooping(!looping);
  }
  return {
    audio,
    time,
    focus,
    setFocus,
    selected,
    display,
    playerControls: {
      audioRef: audio,
      time,
      setTime: updateTime,
      onSeek: seek,
      jump,
      selected: display,
      looping,
      onLoop: toggleLoop,
    },
    seek,
    seekPaused,
    play,
    jump,
    playMarker,
    resetPlayback,
    clearPassage,
  };
}
