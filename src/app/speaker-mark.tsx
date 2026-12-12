const palette = [
  "#b27aff",
  "#59e6c0",
  "#ffa348",
  "#61c9ff",
  "#f382b6",
  "#e0df5e",
  "#d7a98a",
  "#aeb9fc",
];
export const color = (id: number) => palette[(id - 1) % palette.length];

const shapes = [
  "M10 1a9 9 0 1 0 0 18 9 9 0 1 0 0-18",
  "M4 2h12q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V4q0-2 2-2",
  "M10 1 19 18H1Z",
  "M10 0 20 10 10 20 0 10Z",
  "M10 1 19 8 15 19H5L1 8Z",
  "M1 2h18L10 19Z",
  "M6 1h8v5h5v8h-5v5H6v-5H1V6h5Z",
  "M1 10 5 2h10l4 8-4 8H5Z",
];

export function SpeakerMark({ id, size = 15 }: { id: number; size?: number }) {
  return (
    <svg
      className="speaker-mark"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <path
        d={shapes[(id - 1) % shapes.length] ?? shapes[0]}
        fill={id ? color(id) : "#9ba3bd"}
        stroke="#15193d"
        strokeOpacity=".24"
        strokeWidth=".9"
        strokeLinejoin="round"
      />
    </svg>
  );
}
