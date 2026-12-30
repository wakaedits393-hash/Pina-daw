// audio/effects.js — Cadena de efectos Web Audio para PIÑA DAW (Alpha 0.0.2)
export function createReverbImpulse(ctx, seconds = 2.0, decay = 2.6) {
  const rate = ctx.sampleRate || 48000;
  const length = Math.max(1, Math.floor(rate * seconds));
  const impulse = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
    }
  }
  return impulse;
}

export function createDistortionCurve(amount = 35) {
  const k = typeof amount === 'number' ? amount : 35;
  const n = 44100;
  const curve = new Float32Array(n);
  const deg = Math.PI / 180;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

export class EffectsChain {
  constructor(ctx) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();

    this.denoiseFilter = ctx.createBiquadFilter();
    this.denoiseFilter.type = 'highpass';
    this.denoiseFilter.frequency.value = 120;

    this.distortion = ctx.createWaveShaper();
    this.distortion.curve = null;
    this.distortion.oversample = '4x';

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -24;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.005;
    this.compressor.release.value = 0.15;

    this.convolver = ctx.createConvolver();
    this.convolver.buffer = createReverbImpulse(ctx, 2.0, 2.6);
    this.dryGain = ctx.createGain();
    this.wetGain = ctx.createGain();
    this.dryGain.gain.value = 1.0;
    this.wetGain.gain.value = 0.0;

    this.input.connect(this.denoiseFilter);
    this.denoiseFilter.connect(this.distortion);
    this.distortion.connect(this.compressor);

    this.compressor.connect(this.dryGain);
    this.dryGain.connect(this.output);

    this.compressor.connect(this.convolver);
    this.convolver.connect(this.wetGain);
    this.wetGain.connect(this.output);
  }

  setDenoise(enabled, cutoffHz = 120) {
    this.denoiseFilter.frequency.value = enabled ? cutoffHz : 20;
  }

  setDistortion(enabled, drive = 35) {
    this.distortion.curve = enabled ? createDistortionCurve(drive) : null;
  }

  setCompressor(enabled, threshold = -24, ratio = 4) {
    this.compressor.threshold.value = enabled ? threshold : 0;
    this.compressor.ratio.value = enabled ? ratio : 1;
  }

  setReverb(enabled, mixPercent = 35) {
    const wet = enabled ? Math.max(0, Math.min(1, mixPercent / 100)) : 0;
    this.wetGain.gain.value = wet;
    this.dryGain.gain.value = 1 - wet * 0.4;
  }
}
