# Diarization Demo · Browser model evaluation

**pyannote segmentation 3.0 + WeSpeaker ResNet34-LM** estimates who spoke when. The browser runs both on CPU with ONNX Runtime Web, without an account, WebGPU, audio uploads or a model server. Optional Zipformer adds English words. Speaker numbers label voices within one recording and do not identify people.

## Compare Fast and Accurate

Select a sample and choose **Run analysis**. Leave speaker count on **Auto-detect**, disable English transcription and choose **Compare both modes**. **Run history** compares speaker counts, timing and errors against the reference. **Run details** separates inference stages. Times include loading, so repeat both modes after the browser has cached the weights.

- **Accurate** is the default. It compares multiple views of each voice, reusing an embedding only when two views of the same passage share at least 98% of the longer view’s frames.
- **Fast** keeps the same speech detection windows. For passages with about two seconds or more of usable speech, it also reuses the longer view’s embedding when at least 60% of the shorter view is shared. This saves work but can change speaker assignments.
- **One speaker** skips voice matching in either mode. It detects speech and silence, saving the 26.5 MB WeSpeaker download. A manual count of 2–8 sets a clustering target. It cannot recover undetected speech.

All measurements below used desktop Chromium, mono 16 kHz audio, one WebAssembly thread in a dedicated worker and automatic speaker counts. The clips informed development and tuning. Use independent recordings with human annotations to evaluate a new setting.

## What the scores mean

[Diarization error rate (DER)](../src/lib/browser/score.ts) divides missed speech, false alarms and time assigned to the wrong speaker by total reference speaker time. Lower is better. The scorer counts overlapping voices separately, includes all turn boundaries with no tolerance interval and matches speaker IDs one-to-one per recording. It scores original predictions before user edits. It does not measure transcript accuracy.

### Built-in samples

The initial playback uses a reviewed script with synthetic Kokoro voices. Running analysis processes the actual MP3. Reference timings come from pauses measured in Before sunrise and the source placements in the other two mixes. They include short pauses inside each line. The original column uses the preceding browser pipeline on those same references.

| Sample | Voices | Turns | Original DER | Fast DER | Accurate DER |
| --- | ---: | ---: | ---: | ---: | ---: |
| Before sunrise · interview | 3 | 7 | 3.03% | 1.08% | 1.08% |
| Wrong address · overlapping replies | 2 | 8 | 3.97% | 3.46% | 3.46% |
| Moon café · roundtable | 4 | 8 | 21.33% | 1.06% | 1.06% |

Both modes recovered all three speaker sequences. Splitting a reused speaker slot across near-silent pauses helped most on Moon café. On Before sunrise, the worker measured 10.93 s for Fast and 23.24 s for Accurate in one concurrent comparison. These are illustrative timings under variable CPU load. Fast was slower on some short clips. The clean, scripted samples make much easier tests than real meetings.

### External references

The original model comparison used three additional 30-second recordings with RTTM annotations from [pyannote.audio](https://github.com/pyannote/pyannote-audio/tree/8edacbbfe59c081a444ea86af2c3bf70ba4a8e1d). They were outside the initial tuning set and later informed the current engine. The underlying models’ training data may overlap with these sources.

| Recording | Voices expected → found | Missed (s) | False alarms (s) | Wrong speaker (s) | Fast DER | Accurate DER |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| sample · two speakers | 2 → 2 | 0.59 | 0.99 | 0.00 | 6.48% | 6.48% |
| tst00 · heavy overlap | 4 → 7 | 19.77 | 1.24 | 14.63 | 58.09% | 58.09% |
| tst01 · sparse speech | 4 → 3 | 2.27 | 0.33 | 0.00 | 42.56% | 42.56% |
| Total, 91.78 s of reference speech | | 22.62 | 2.56 | 14.63 | 43.37% | 43.37% |

Both modes produced the same error components on these recordings. The total uses unrounded speaker time. Preserving distinct short replies helped on tst01, though the system still missed one voice. On tst00 missed speech increased by about 0.07 s. Parts of that clip contain three or four simultaneous voices. The segmentation model can represent at most two at once.

## Original experiments

### Speaker count and speed

The first comparison kept segmentation and the agglomerative cosine threshold (0.40) fixed while changing the embedding model and its feature preprocessing. The expected counts for the WAVs come from filenames in the [sherpa-onnx release](https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-segmentation-models).

| Clip | Expected | CAM++ initial | WeSpeaker initial | WeSpeaker after tuning |
| --- | ---: | ---: | ---: | ---: |
| before-sunrise.mp3, 30.9 s | 3 | 2 | 3 | 3 |
| 1-two-speakers-en.wav, 16 s | 2 | 2 | 2 | 2 |
| 2-two-speakers-en.wav, 34 s | 2 | 4 | 4 | 2 |
| 3-two-speakers-en.wav, 54.8 s | 2 | 1 | 1 | 2 |
| 0-four-speakers-zh.wav, 56.9 s | 4 | 3 | 4 | 4 |

The first speaker-only runs took about 8 s (CAM++) and 20 s (WeSpeaker) on Before sunrise in this cloud container. Smaller INT8 segmentation also produced the same counts as FP32 with WeSpeaker on the sample and clips 1 and 0. It reduced the sample time only slightly (about 18 s) and put the first speech onset around 0.64 s instead of 0.32 s on clip 0. We kept FP32 given the small download difference and lack of reference timings for the external clips. Runtimes include setup and vary by device.

Both current modes reproduced the tuned counts on all five clips. Accurate retained the tuned label sequences. Fast returned nine turns on the Mandarin clip where Accurate returned ten. The WAVs lack reference timings in this comparison, so correct counts alone cannot establish accurate labels or boundaries.

### Original DER comparison

These results used the same initial tuned clustering settings for both embedding models. The seconds columns and detected speaker counts describe the original WeSpeaker pipeline. CAM++ performed better on the heavily overlapping clip and may benefit from separate calibration.

| Recording | Reference → detected voices | Missed (s) | False alarms (s) | Confused (s) | Original WeSpeaker DER | Original CAM++ DER |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Sample conversation](https://github.com/pyannote/pyannote-audio/tree/8edacbbfe59c081a444ea86af2c3bf70ba4a8e1d/src/pyannote/audio/sample) | 2 → 2 | 0.59 | 0.99 | 0.00 | 6.48% | 52.31% |
| [tst00, heavy overlap](https://github.com/pyannote/pyannote-audio/tree/8edacbbfe59c081a444ea86af2c3bf70ba4a8e1d/tests/data) | 4 → 7 | 19.70 | 1.24 | 14.63 | 57.98% | 51.76% |
| tst01, sparse speech | 4 → 1 | 2.27 | 0.76 | 0.79 | 62.74% | 62.74% |
| Total, 91.78 seconds of reference speech | | 22.55 | 3.00 | 15.42 | 44.64% | 52.63% |

## Evidence and alternatives

The research environment denied direct Hugging Face Hub requests (HTTP 403). The Hub links below identify model families. The accessible sources were the authors’ documentation and implementations, Hugging Face's Transformers.js source, ONNX metadata and licenses, and actual public [sherpa-onnx releases](https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-segmentation-models). The comparison covers the specific release files tested below. It cannot establish a universal winner.

| Candidate | Assessment for this site |
| --- | --- |
| [pyannote segmentation 3.0](https://huggingface.co/pyannote/segmentation-3.0) / [ONNX Community](https://huggingface.co/onnx-community/pyannote-segmentation-3.0) | [Hugging Face's JS implementation](https://github.com/huggingface/transformers.js/blob/main/packages/transformers/src/models/pyannote/modeling_pyannote.js) shows 7 frame classes. These represent silence, three local speakers and three overlapping pairs. Class numbers refer to the current window only. We use the MIT, 6 MB FP32 ONNX conversion from sherpa-onnx and decode pairs explicitly. |
| [WeSpeaker ResNet34-LM](https://huggingface.co/pyannote/wespeaker-voxceleb-resnet34-LM) | [WeSpeaker](https://github.com/wenet-e2e/wespeaker/blob/master/docs/pretrained.md) publishes ONNX checkpoints trained on VoxCeleb under CC BY 4.0. The 26.5 MB WeSpeaker export supplies 256-dimensional embeddings for cross-window matching. No pyannote wrapper is needed. |
| [CAM++](https://huggingface.co/moeru-ai/sherpaw-campplus-zh-en-advanced) | Tested the [3D-Speaker](https://github.com/modelscope/3D-Speaker) Chinese-English advanced ONNX export. Quicker on these clips, but the same cosine cutoff merged more speakers. It needs independent calibration. |
| [pyannote Community-1](https://huggingface.co/pyannote/speaker-diarization-community-1) | Useful offline reference. The [official workflow](https://github.com/pyannote/pyannote-audio#community-1-open-source-speaker-diarization) requires accepting terms and authenticating. The [JS port](https://github.com/briox/diarization-js) also needs exported PLDA parameters. Our clustering is different. Community-1 accuracy numbers do not apply. |
| [NVIDIA streaming Sortformer v2.1](https://huggingface.co/nvidia/diar_streaming_sortformer_4spk-v2.1) | Attractive for live meetings. [NVIDIA's documented pipeline](https://github.com/NVIDIA/NeMo/tree/main/examples/speaker_tasks/diarization) targets four simultaneous speaker channels and needs streaming state and matching preprocessing. This project prioritizes whole-recording assignment across more speakers. |
| [Rev Reverb V1](https://huggingface.co/Revai/reverb-diarization-v1) and [V2](https://huggingface.co/Revai/reverb-diarization-v2) | [Rev reports](https://github.com/revdotcom/reverb/tree/main/diarization) lower word diarization error on its evaluation. Both release archives include Rev's non-production license, which restricts hosted uses. Neither ships here. |
| [Zipformer CTC](https://huggingface.co/Zengwei/icefall-asr-librispeech-zipformer-transducer-ctc-2023-06-13) | Optional English recognition from the [sherpa-onnx INT8 export](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models), 70.2 MB. Its frame scores support greedy decoding with timestamps. Speed and size are useful here, but text can contain errors, especially on accented speech and proper nouns. |

## How the pipeline works

1. Web Audio decodes and downmixes the clip. The page transfers a copy of the samples to a dedicated [worker](../src/lib/browser/analysis.worker.ts). Cancel terminates the worker.
2. pyannote scans 10-second windows about 2.5 seconds apart. Both modes decode masks every 270 samples. A near-silent pause lasting at least 12 frames (about 0.2 s) can split a local speaker slot before voice matching.
3. WeSpeaker processes 80-bin log Mel features, preferring speech without overlap. Shared activity aligns windows. [Clustering](../src/lib/browser/turns.ts) compares normalized voices with a 0.50 cosine threshold in Auto-detect. Sustained simultaneous speech can block a merge. Short groups get a second comparison against voices with at least 2.5 seconds of evidence.
4. Frame votes reconstruct turns. Labels follow first appearance. Speaking shares divide each voice’s labeled duration by the total across all speakers, including both sides of overlaps.
5. Optional Zipformer decodes roughly 20-second chunks with two seconds of context on each side where available, favoring boundaries near pauses. Each word goes to at most one nearby turn. A single audio mix can lose overlapping words, and accents or proper nouns can cause transcription errors.

## Reproduce the measurements

Run `npm run test:e2e -- tests/e2e/studio.spec.ts tests/e2e/experiments.spec.ts` for the browser checks. The [model installer](../scripts/prepare-models.mjs) pins the release hashes. To compare external files, open each WAV, disable transcription and run both modes. Choose **Score against RTTM** with the corresponding reference for one recording and channel, up to eight reference speakers. For the multi-recording `debug.test.rttm`, keep only the rows for the selected clip.

Alternatively, export each result as JSON before editing. Run the [Node scorer](../scripts/score-diarization.mjs) from the project root with the downloaded reference files and the exported turns. It accepts the full multi-recording file with the recording ID provided separately.

```sh
node scripts/score-diarization.mjs sample.rttm sample sample.json
node scripts/score-diarization.mjs debug.test.rttm tst00 tst00.json
node scripts/score-diarization.mjs debug.test.rttm tst01 tst01.json
```
