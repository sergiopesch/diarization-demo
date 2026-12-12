import FFT from "fft.js";

// Kaldi log Mel features at 16 kHz. WeSpeaker expects mean-centred bins
// on int16 scale. Zipformer uses normalized PCM and a Povey window.
const fft = new FFT(512);
const mel = (hz: number) => 1127 * Math.log1p(hz / 700);
const makeFilters = (maxHz: number) => {
  const step = (mel(maxHz) - mel(20)) / 81;
  return Array.from({ length: 80 }, (_, bin) => {
    const taps: [number, number][] = [];
    for (let k = 1; k < 256; k++) {
      const gain = 1 - Math.abs((mel((k * 16000) / 512) - mel(20)) / step - bin - 1);
      if (gain > 0) taps.push([k, gain]);
    }
    return taps;
  });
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
  const frames = Math.floor(samples.length / 160);
  const data = new Float32Array(frames * 80);
  const mean = new Float64Array(80);
  const block = new Float64Array(512);
  const spectrum = new Float64Array(1024);
  const power = new Float64Array(256);
  for (let t = 0; t < frames; t++) {
    let dc = 0;
    for (let i = 0; i < 400; i++) {
      const index = t * 160 + i - 120;
      const j =
        index < 0 ? -index - 1 : index >= samples.length ? 2 * samples.length - index - 1 : index;
      block[i] = samples[j] * (speaker ? 32768 : 1);
      dc += block[i];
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
      let energy = 0;
      for (const [k, gain] of filters[b]) energy += power[k] * gain;
      const value = Math.log(Math.max(1.1920929e-7, energy));
      data[t * 80 + b] = value;
      mean[b] += value;
    }
  }
  if (speaker) {
    for (let i = 0; i < data.length; i++) data[i] -= mean[i % 80] / frames;
  }
  return data;
}
