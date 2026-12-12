# Diarization Demo follow-up

Give users two ways to explore a recording. Let them paste a link to audio or video from YouTube or another site. Then let them click any passage and see how the app decided who was speaking. Keep the analysis on the device and make both features work in the standalone web app.

## 1. Analyze audio from a link or video

Add **Paste a link** alongside **Upload audio or video** and **Record**. Accept ordinary web links, including YouTube watch, Shorts and share links. Show the source and the next action before starting.

| What the user provides | What the app should do |
| --- | --- |
| A direct audio or video URL that the browser can read | Fetch the media with progress and cancellation, decode the audio locally, and preview it before analysis. |
| A YouTube link or another page with a player | Offer **Open and share tab audio**. Open the link on a user click, guide the user to choose the playing tab and enable audio sharing, show a live level meter, then let them stop and review the recording. Explain that this takes the duration of playback. |
| A local audio or video file | Support selection and drag and drop. Extract the audio track from supported videos and use the same analysis flow. |
| A blocked link, missing audio track, unsupported format or unavailable tab sharing | Explain the specific limitation where known. Offer another viable route, such as uploading a file the user has permission to use. |

Reuse the existing [recorder](../src/app/recorder.tsx) and [audio decoder](../src/lib/browser/audio.ts). Show duration and size limits before importing. For long videos, let users select or capture an excerpt. Keep the selected time offset when known. Handle failures without losing the current analysis.

Respect site access controls and browser permissions. Some sites allow playback but prevent direct reading or capture. Never promise universal downloading. Avoid sending private links to third-party services or including access tokens in logs or exports. Stop all shared tracks on stop, cancel or failure.

## 2. Show how the app assigns speaker labels

Build an interactive **Under the hood** view synchronized with playback. Start with one question, **Why did this passage get this speaker label?** Clicking a waveform segment, transcript turn or point on the voice map should select the same passage everywhere. Let users replay it alongside an earlier match and step through the decision.

| Step | What users see and learn |
| --- | --- |
| Detect speech | A moving window over the waveform with separate lanes for silence, speech and overlapping voices. Explain why a voice number within one window can change in the next. |
| Compare voices | Highlight the portions used to compute a voice embedding. Explain that it is a list of numbers representing how a voice sounds. Show a 2D map of the actual embeddings with playable points. Explain that the map approximates distances. |
| Group passages | Step through the real comparisons. Show which passages were joined, which stayed separate, and why. Show the relevant similarity score, rule or overlap constraint. Explain how a manually chosen speaker count changes the decision. |
| Assign labels | Animate how votes across windows produce final turns. Show how the first appearance of each group determines its speaker number and how a returning voice keeps its label. Let users rename a speaker or add tags across all their turns. |

Use the selected run’s actual evidence from the [analysis worker](../src/lib/browser/analysis.worker.ts) and [grouping logic](../src/lib/browser/turns.ts). Record a compact decision history during analysis. Keep reference labels, predictions and user edits visibly distinct. Explain skipped steps, such as voice matching in one-speaker mode. Never convert similarity into a confidence percentage or imply the app knows a person’s identity.

Use consistent speaker colors, text labels and shapes. Include keyboard controls, reduced motion, readable mobile layouts and a plain-language summary for each chart. Let curious users expand the numbers and algorithm details.

## Guided examples and checks

- **Moon café** — Compare the opening line with “And what do we call this place?” around 17.3 seconds. Let users listen to both and see whether the model grouped them together and why.
- **Wrong address** — Scrub across 6.6–7.0 seconds. Show the interruption in the reference alongside what the model actually detected. Explain any missed overlap.
- Verify direct audio and video links, a YouTube link, another player page, a blocked URL, cancelled sharing, silent video and a local video. Check desktop and mobile recovery paths. Report which tests used real browsers and sites and which used simulations.
- Confirm that each highlighted passage matches playback, the explanation agrees with the original run, and renaming or tagging never changes the model scores. Verify that the visualizations also work with transcription turned off and that media and embeddings remain on-device.
