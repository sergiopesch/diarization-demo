import type { Turn } from "./turns";

// Original scripted conversations synthesized with Kokoro-82M. Times are
// source-clip placements in the final mix, including pauses within each line.
// “Wrong address” uses af_bella and am_puck. “Moon café” uses bf_emma,
// am_fenrir, af_heart and bm_george, in order of first appearance.
export const extraExamples: {
  id: string;
  title: string;
  description: string;
  turns: Turn[];
}[] = [
  {
    id: "quick-exchange",
    title: "Wrong address",
    description: "2 voices · Overlap",
    turns: [
      {
        speaker: 1,
        start: 0.23,
        end: 3.433,
        text: "Hey, how far away are you? The movie’s about to start.",
      },
      {
        speaker: 2,
        start: 3.614,
        end: 7.024,
        text: "I’m right outside your house. I can see you waving through the window.",
      },
      {
        speaker: 1,
        start: 6.574,
        end: 9.246,
        text: "I’m sitting on the floor. I’m nowhere near the window.",
      },
      {
        speaker: 2,
        start: 9.436,
        end: 12.873,
        text: "Well, somebody’s waving at me. Red sweater, round glasses...",
      },
      {
        speaker: 1,
        start: 12.233,
        end: 14.448,
        text: "Wait a second. Which street are you on?",
      },
      {
        speaker: 2,
        start: 14.588,
        end: 17.094,
        text: "Maple Street, number twelve, just like you said.",
      },
      {
        speaker: 1,
        start: 16.684,
        end: 19.122,
        text: "Maple Avenue! You’re at my dad’s house.",
      },
      {
        speaker: 2,
        start: 19.552,
        end: 21.452,
        text: "Oh. So do you want me to bring him, too?",
      },
    ],
  },
  {
    id: "roundtable",
    title: "Moon café",
    description: "4 voices · Roundtable",
    turns: [
      {
        speaker: 1,
        start: 0.24,
        end: 3.781,
        text: "We’re opening a café on the moon. What’s the first thing on the menu?",
      },
      {
        speaker: 2,
        start: 4.111,
        end: 7.662,
        text: "A very tall stack of pancakes. We’ve got gravity on our side.",
      },
      {
        speaker: 3,
        start: 7.802,
        end: 10.211,
        text: "Hang on. Where does the syrup go when you pour it?",
      },
      {
        speaker: 4,
        start: 10.471,
        end: 14.537,
        text: "Same place as always. It just takes a little longer to get there.",
      },
      {
        speaker: 3,
        start: 14.807,
        end: 16.968,
        text: "Plenty of time to get your camera out, then.",
      },
      {
        speaker: 1,
        start: 17.278,
        end: 18.884,
        text: "And what do we call this place?",
      },
      {
        speaker: 4,
        start: 19.124,
        end: 21.524,
        text: "The Half Moon sounds good to me.",
      },
      {
        speaker: 2,
        start: 21.794,
        end: 24.798,
        text: "We’re selling pancakes. It’s got to be the Flying Saucer!",
      },
    ],
  },
];
