import { timestamp } from "@/lib/browser/audio";

export function clock(seconds: number) {
  const ticks = Math.round(seconds * 100);
  return timestamp(ticks / 100) + "." + String(ticks % 100).padStart(2, "0");
}
