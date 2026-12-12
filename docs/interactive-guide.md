# Exploring Diarization Demo

## Start with a question

**Why did this passage get this speaker label?** Click the layers beside a turn or choose a step in **Under the hood**. The active passage is outlined beneath the waveform. The same row is highlighted in the results. With simultaneous speech, each stacked band can be selected separately. Between turns, the selector stays with the nearer passage while the detector shows the current frame.

**Reference** is the reviewed script and timing of a synthetic conversation. **Saved prediction** opens an earlier Accurate run on that exact MP3, with automatic speaker counts and transcription off. **Run analysis** measures a new prediction locally. The run selector switches between results for this recording. Edits belong to a single run. When a correction changes timing, speaker or order, the explanation still follows the original turn. Numbers and shapes label groups of sounds within this recording. They cannot identify people.

| Step | Try it | What the view measures |
| --- | --- | --- |
| Detect speech | Drag the playhead. Use the arrows to switch windows and open **Window details**. | The top waveform shows the surrounding audio. The lower lanes expand the active window. Each frame has zero, one or two active slots after quiet-frame filtering. The local slot numbers start over in each window. Totals exclude unmeasured edges. |
| Compare voices | Choose a point. Replay the excerpt or listen to one of the highlighted portions. | WeSpeaker converts the selected audio into a list of 256 numbers. The map uses principal component analysis of the normalized vectors. Two dimensions only approximate the original distances. Multiple points can represent the same passage. |
| Group passages | Play A and B. Step through the comparisons and expand **Decision details**. | The app first links shared speech in different windows. Automatic clustering compares weighted group averages by cosine similarity. By default it needs a score above 0.50 and rejects sustained simultaneous activity. A later pass checks brief groups. A chosen count of 2–8 replaces the cutoff and overlap constraint with a merge target. Similarity is not a probability. |
| Assign labels | Watch the votes change during playback. Select a first appearance, then rename or tag a speaker. | At least half of the covering windows must support a group. A new turn needs 0.18 seconds of speech. The worker joins same-group pauses of at most 0.45 seconds, so votes can drop during a retained turn. Groups are numbered in first-appearance order. |

Selecting **1** speaker keeps speech detection and combines speech under one number. The map and grouping steps explain why no embeddings or comparisons were created. Turning off the English transcript leaves all speaker evidence available.

The worker records frame masks, contributing intervals, projected points and a compact history of actual decisions. This includes each join, the closest eligible alternative for surviving groups at the stopping point, representative overlap refusals and short-group decisions. It avoids retaining every pair of rejected groups. The [worker](../src/lib/browser/analysis.worker.ts), [decision logic](../src/lib/browser/turns.ts) and [evidence queries](../src/lib/browser/evidence.ts) share the same frame grid. The UI never infers a grouping decision from screen distance.

## Two guided experiments

1. **Moon café**. Choose **Compare the opening line**. Play the reference opening and “And what do we call this place?” The saved run joins them at similarity 0.681, above 0.50. At 17.32 seconds, three votes support Speaker 1 with two required. Use **Earlier match** and **Return to passage** to alternate. Change the name and tags, then revisit the comparison. The score stays the same.
2. **Wrong address**. Choose **Inspect the interruption**. Both the reference and saved prediction have two voices throughout 6.60–7.00 seconds. At 7.03 seconds, the reference has dropped to one while this prediction still has two. Try a fresh run with one speaker. The guided view measures missed overlap independently for each run.

Use Tab to reach the controls. Left and right move between steps. On the map, arrows or Home and End move focus and Enter plays the point. The numbered menu reaches coincident points. Sliders work with arrow keys. Outside controls, Space toggles playback and left or right skips five seconds. Reduced motion disables transitions and vote animations.

## Experiment lab

Start on **Before sunrise**. Click the flask in the player to reopen the lab at any time after loading a sample or analyzing personal media. The stress controls are available only for sample recordings where the original script and timing are known.

### Can the model count correctly and still get the speakers wrong?

Switch between **A Original** and **B Test mix**. Drag across a waveform to start at a particular word. Sync playback aligns the same line when overlap changes its start time. Noise adds a reproducible background murmur and occasional clinks. The slider shows signal-to-noise ratio measured during annotated speech. Move it right to increase background noise. Room echo adds short reflections. Overlap shifts the handoffs, shortening the recording and moving the reference annotations with each line. Very short replies cap the amount of overlap. **Wrong address** already has overlapping speech, so its timing stays fixed.

Choose **Analyze test mix**. The worker runs Accurate with automatic grouping and transcription off. After success, **Compare** shows the clean sample’s saved score alongside the new score. **Original** takes you back to the clean audio and its previous work. Export a test mix or its results before switching recordings or making a new mix. The comparison report includes the settings used for the analyzed mix.

In Chromium on Linux we measured the following on **Before sunrise**, using the same Accurate settings for each run. Each mix starts with the clean sample.

| Audio | Speaker count | Diarization error rate |
| --- | ---: | ---: |
| Clean | 3 | 1.08% |
| Room echo | 3 | 1.58% |
| Noise at 12 dB SNR | 3 | 3.37% |
| 300 ms of overlap | 3 | 8.36% |
| 12 dB SNR, echo and 300 ms of overlap | 3 | 8.79% |

All five runs found three speakers. In the last run, 974 ms of missed speech, 545 ms of extra speech and 911 ms attributed to the wrong speaker contributed to the error across 27.65 speaker-seconds. A 12 dB noise-only test yielded 5.26% on **Wrong address** and 27.21% on **Moon café**. These scripted examples illustrate failure modes. The [external recordings](browser-diarization.md) give a better sense of performance on real conversations.

### How sensitive is a speaker label to the matching rule?

1. On the clean sample, open **Tune groups**. Inspect the chart from 0.20 to 0.90 in 0.05 steps. For longer clips, start the sweep manually. Arrow keys move between bars, and Enter applies one to the preview. The slider allows finer adjustments.
2. Try 0.35, 0.50 and 0.85 on **Before sunrise**. The saved comparisons produced two, three and four speakers respectively. A stricter match can split a returning voice into multiple labels. Similarities and the recording’s acoustics vary, so a cutoff that works here may fail elsewhere.
3. Try a fixed speaker count. It replaces the automatic merge cutoff, and the target can differ from the final count when short groups lose the window vote. A target of one combines detected speech into one timeline.
4. Choose **Keep as new run**. Look under **Group passages** to trace the new decisions. Regrouping reuses detection masks and voice comparisons. If transcription ran, it reassigns the existing words from their original timings. It does not recognize the words again. A fresh one-speaker analysis skips embeddings and needs a new multi-speaker run to enable tuning.

![The chart shows three speakers from 0.40 through 0.80. A cutoff of 0.85 splits Speaker 1 and brings the error rate to 20.79 percent.](assets/regrouping.png)

### Where did the model make a mistake?

The **Compare** view pairs voices by maximizing total shared speaking time over the whole clip. It counts simultaneous speakers separately and includes boundary errors. **How speakers align** shows the assignment. Select missed speech, false alarms or wrong speaker to see only those differences. Zoom in to inspect small gaps, then play with context. Select a second prediction as the baseline to measure disagreement. Without a reference, neither prediction is assumed correct. Scores always use untouched timings and labels.

On the 12 dB test mix with echo and 300 ms overlap, click **Wrong speaker** and **Play with context**. Listen to the question “What did you hear when you played it back?” At 12.325–13.236 seconds, only the interviewer speaks. The model continues the previous speaker’s label through the question.

![The purple reference shows Speaker 1 asking the question. The orange prediction incorrectly assigns that interval to Speaker 3.](assets/speaker-errors.png)

The main player shows speaker intervals over the original audio. Zoom around the playhead, pan, click a passage and enable repeat to hear it again. **S** keeps only the selected speaker’s time ranges. **M** silences those ranges. Both affect the entire mix, including any other voices present in those ranges. **Reset mix** restores normal listening.

### Review and recording

- **Record** shows the latest 12 seconds of input activity, warns about quiet or near-clipping levels, and lets you mark timestamps for later playback. The activity threshold is −45 dBFS. Music and noise can trigger it. Direct microphone and tab recording support markers, while the compact link dialog shows the level meter. Markers stay in memory.
- **Merge speakers** shows which turns will change, keeps the destination name and combines both sets of tags. Search highlights matches and the tag filters narrow the result list. Every run has its own history of up to 50 edits. Use Ctrl or ⌘ with Z to undo, and add Shift to redo. Export before closing the tab.

## Media, offsets and privacy

- A direct import sends a GET request to the supplied media address. The host sees that request. The app omits cookies and referrer, streams up to 100 MiB, and offers cancellation. A direct media fragment such as `#t=7` preselects a local start time. An extensionless web link also offers **Import media**.
- Player pages open only on request. For YouTube watch, Shorts and share URLs, choose **Open and share tab audio**. Return to the demo, select **Share tab audio**, pick the playing tab with audio enabled and play the excerpt. The live level meter helps detect a muted source. Stop and review before analysis. A site, browser or OS can deny access. Use an authorized local file if sharing is unavailable.
- Browser decoding and MediaRecorder support vary. A video needs a readable sound track. Local files above 100 MiB or recordings over ten minutes require readable duration metadata and real-time excerpt capture. Real-time capture can drift slightly with browser scheduling and codec padding. A direct file over 100 MiB must be shortened first or played in a shareable tab.
- The player, editor and exports preserve known source times. A manual tab recording has its own zero because the original playback clock is unknown. For a file excerpt, import RTTM annotations for that interval in the original time coordinates.
- Inference, embeddings, media previews, comparisons and edits stay in the tab. No URL proxy or external inference service participates. The original address and embedding data are excluded from results. JSON exports include user tags and known nonzero source offsets. Choosing a download saves a local copy. Export work before replacing a file or closing the tab.

## Reproduce the examples

Run `npm ci` and `npm run models`. With Playwright Chromium installed, run `node scripts/generate-guides.mjs`. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` for a system Chromium. The script runs the actual analysis worker against the three bundled public MP3s using local assets in an isolated browser. It writes the original turns, compact evidence and separate within-sample cosine similarities to `public/guides`. The lab reconstructs a local coordinate system for each sample from those similarities. Newly analyzed files reuse their actual vectors in tab memory. The guide files exclude recordings, full embedding vectors and device timings. The static build ships these files. Private runs are never written there.

## Verification

The following checks used Chromium 156 on Linux. Narrow-screen checks used emulated viewports and touch settings. Physical phones and native microphone hardware were outside this test.

| Source | Method | Result |
| --- | --- | --- |
| Public MP3, MP4 and WebM | Live requests to [MDN learning-area media](https://github.com/mdn/learning-area/tree/main/html/multimedia-and-embedding/video-and-audio-content) via raw.githubusercontent.com | Imported viper.mp3, rabbit320.mp4 and rabbit320.webm. Verified local playback, excerpt start at 1.25 seconds and acceptance through analysis options. Also tested MP4 at 375 px. |
| Public WAV | Live [pyannote sample](https://raw.githubusercontent.com/pyannote/pyannote-audio/8edacbbfe59c081a444ea86af2c3bf70ba4a8e1d/src/pyannote/audio/sample/sample.wav) | HTTP 200 with CORS. In the extracted standalone ZIP, reviewed 7–20 seconds and ran Fast locally. Two speakers, nine voice points and five exported turns. The JSON preserved the seven-second source offset. The only external media request was the GET to the supplied address. |
| Blocked and missing media | Real unreadable GitHub page link and HTTP 404, plus simulated 403, slow and oversized responses | Recovery actions remained available. The previous recording survived errors and cancellation. |
| YouTube and another player | Real links opened from the demo. The Cloud network blocked YouTube and the media host on a GitHub page with embedded players. | The GitHub page loaded. End-to-end playback and capture from those sites remain unverified. Automated tests simulated popup destinations and shared audio, including cancellation, unavailable sharing and track release. |
| Local player tab | Genuine Chromium tab capture in an isolated browser with automated tab selection and a local test page playing the bundled MP3 | Used the browser’s display capture, level monitoring and MediaRecorder. Stopping the stream opened a playable review and the selection reached analysis options. No live third-party site was involved. |
| Files and excerpts | Real Web Audio decoding, generated WebM with sound, silent track and no track, local HTTP server and file drop | Valid clips reached review. Silent and missing-track videos preserved the previous analysis. A 620-second local WebM yielded a four-second excerpt starting at 602 seconds at mobile width. |
| Stress test | Real audio processing and fresh ONNX inference in the extracted app | The combined test reproduced 8.79% DER. Only local static assets were requested. Checked aligned playback, adjusted timing, original restoration and JSON scores. |
| Tune groups | Real saved comparisons and actual multi-speaker inference on a local upload | Checked 15 cutoffs, automatic and fixed grouping, keyboard controls, preservation of recognized words and no additional model requests. The long-recording cancellation test simulates a longer duration and delays the first worker message. |
| Playback and editing | Real playback and file exports in Chromium | Verified solo, mute, zoom, panning, passage loops, speaker merges, undo, redo, tag filters, and search. Input diagnostics and markers used simulated audio streams. |
| Speaker explanations | Real worker runs and saved model evidence | Verified playback alignment, keyboard access, reduced motion, overlap boundaries, turn corrections, unchanged scores after labels and tags, and no external audio submissions. |

The extracted ZIP passed all 50 browser-only Playwright checks. The suite covers the lab, speaker tracks, reference scores, transcription, review, exports, simulated capture, guided examples, links, recovery and file drop. The archive contains the model assets, audio and saved guides and excludes the API and provider routes. A fresh Wrong address run on a 375 px viewport showed 400 ms of missed overlap with one speaker, then full coverage of the 6.60–7.00 s interval when two speakers were requested.

Run `npm run verify` for lint, unit tests, type checks, the production build and browser tests. The automated cases use local media and controlled network fixtures so they can run without the public test sites. See [model evaluation](browser-diarization.md) for accuracy limits.
