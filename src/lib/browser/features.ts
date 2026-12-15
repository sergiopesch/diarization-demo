import FFT from "fft.js";

// Kaldi log Mel features at 16 kHz. WeSpeaker expects mean-centred bins
// on int16 scale. Zipformer uses normalized PCM and a Povey window.
const fft = new FFT(512);
const mel = (hz: number) => 1127 * Math.log1p(hz / 700);
const makeFilters = (maxHz: number) => {
  const step = (mel(maxHz) - mel(20)) / 81;
  // Each FFT bin contributes only to its two neighboring Mel filters.
  // Each filter in turn covers one contiguous range of FFT bins.
  const filters = Array.from({ length: 80 }, () => ({ start: 0, gains: [] as number[] }));
  for (let k = 1; k < 256; k++) {
    const position = (mel((k * 16000) / 512) - mel(20)) / step;
    for (let bin = Math.floor(position) - 1; bin <= Math.floor(position); bin++) {
      const filter = filters[bin];
      const gain = 1 - Math.abs(position - bin - 1);
      if (!filter || gain <= 0) continue;
      if (!filter.gains.length) filter.start = k;
      filter.gains.push(gain);
    }
  }
  return filters;
};

const speakerFilters = makeFilters(8000);
const asrFilters = makeFilters(7600);
const analysisWindow = (speaker: boolean) =>
  Float32Array.from({ length: 400 }, (_, i) => {
    const cos = Math.cos((2 * Math.PI * i) / 399);
    return speaker ? 0.54 - 0.46 * cos : (0.5 - 0.5 * cos) ** 0.85;
  });
const hamming = analysisWindow(true);
const povey = analysisWindow(false);

export function features(samples: Float32Array, speaker: boolean) {
  const filters = speaker ? speakerFilters : asrFilters;
  const window = speaker ? hamming : povey;
  const scale = speaker ? 32768 : 1;
  const frames = Math.floor(samples.length / 160);
  const data = new Float32Array(frames * 80);
  const mean = new Float64Array(80);
  const block = new Float64Array(512);
  const spectrum = new Float64Array(1024);
  const power = new Float64Array(256);
  for (let t = 0; t < frames; t++) {
    let dc = 0;
    const from = t * 160 - 120;
    // Reflect samples only where the analysis window crosses an edge.
    if (from >= 0 && from + 400 <= samples.length) {
      for (let i = 0; i < 400; i++) {
        block[i] = samples[from + i] * scale;
        dc += block[i];
      }
    } else {
      for (let i = 0; i < 400; i++) {
        const index = from + i;
        const j =
          index < 0 ? -index - 1 : index >= samples.length ? 2 * samples.length - index - 1 : index;
        block[i] = samples[j] * scale;
        dc += block[i];
      }
    }
    dc /= 400;
    for (let i = 399; i >= 0; i--) {
      block[i] = (block[i] - dc - 0.97 * (block[Math.max(0, i - 1)] - dc)) * window[i];
    }
    fft.realTransform(spectrum, block);
    for (let k = 0; k < power.length; k++) {
      power[k] = spectrum[2 * k] ** 2 + spectrum[2 * k + 1] ** 2;
    }
    for (let b = 0; b < 80; b++) {
      const { gains, start } = filters[b];
      let energy = 0;
      for (let i = 0; i < gains.length; i++) energy += power[start + i] * gains[i];
      const value = Math.log(Math.max(1.1920929e-7, energy));
      data[t * 80 + b] = value;
      if (speaker) mean[b] += value;
    }
  }
  if (speaker) {
    for (let b = 0; b < 80; b++) mean[b] /= frames;
    for (let i = 0; i < data.length; i++) data[i] -= mean[i % 80];
  }
  return data;
}
