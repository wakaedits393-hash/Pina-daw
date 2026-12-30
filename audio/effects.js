// audio/effects.js — Cadena de efectos Web Audio para PIÑA DAW (EQ, Distorsión, Amp, Compresor, Reverb)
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

    // 1. Limpieza / Highpass inicial
    this.denoiseFilter = ctx.createBiquadFilter();
    this.denoiseFilter.type = 'highpass';
    this.denoiseFilter.frequency.value = 120;

    // 2. EQ de 3 bandas
    this.eqLow = ctx.createBiquadFilter();
    this.eqLow.type = 'lowshelf';
    this.eqLow.frequency.value = 120;
    this.eqLow.gain.value = 0;

    this.eqMid = ctx.createBiquadFilter();
    this.eqMid.type = 'peaking';
    this.eqMid.frequency.value = 1000;
    this.eqMid.Q.value = 1.0;
    this.eqMid.gain.value = 0;

    this.eqHigh = ctx.createBiquadFilter();
    this.eqHigh.type = 'highshelf';
    this.eqHigh.frequency.value = 4200;
    this.eqHigh.gain.value = 0;

    // 3. Distorsión
    this.distortion = ctx.createWaveShaper();
    this.distortion.curve = null;
    this.distortion.oversample = '4x';

    // 4. Amplificador simulado (Preamp + EQ de tono + Gabinete)
    this.ampDry = ctx.createGain();
    this.ampWet = ctx.createGain();
    this.ampPreGain = ctx.createGain();
    this.ampDrive = ctx.createWaveShaper();
    this.ampDrive.oversample = '4x';
    this.ampBass = ctx.createBiquadFilter();
    this.ampBass.type = 'lowshelf';
    this.ampBass.frequency.value = 140;

    this.ampMid = ctx.createBiquadFilter();
    this.ampMid.type = 'peaking';
    this.ampMid.frequency.value = 750;
    this.ampMid.Q.value = 1.2;

    this.ampTreble = ctx.createBiquadFilter();
    this.ampTreble.type = 'highshelf';
    this.ampTreble.frequency.value = 3200;

    this.ampCab = ctx.createBiquadFilter();
    this.ampCab.type = 'lowpass';
    this.ampCab.frequency.value = 4800;
    this.ampCab.Q.value = 0.7;

    this.ampMerge = ctx.createGain();
    this.setAmp({ enabled: false, gain: 0.65, bass: 2, mid: 1, treble: 2, cabCutoff: 4800, mixPercent: 100 });

    // 5. Compresor
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -24;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.005;
    this.compressor.release.value = 0.15;

    // 6. Reverb
    this.convolver = ctx.createConvolver();
    this.convolver.buffer = createReverbImpulse(ctx, 2.0, 2.6);
    this.dryGain = ctx.createGain();
    this.wetGain = ctx.createGain();
    this.dryGain.gain.value = 1.0;
    this.wetGain.gain.value = 0.0;

    // Ruta principal: input -> denoise -> EQ -> distorsión -> amp -> compresor -> reverb -> output
    this.input.connect(this.denoiseFilter);
    this.denoiseFilter.connect(this.eqLow);
    this.eqLow.connect(this.eqMid);
    this.eqMid.connect(this.eqHigh);
    this.eqHigh.connect(this.distortion);

    this.distortion.connect(this.ampDry);
    this.distortion.connect(this.ampPreGain);
    this.ampPreGain.connect(this.ampDrive);
    this.ampDrive.connect(this.ampBass);
    this.ampBass.connect(this.ampMid);
    this.ampMid.connect(this.ampTreble);
    this.ampTreble.connect(this.ampCab);
    this.ampCab.connect(this.ampWet);

    this.ampDry.connect(this.ampMerge);
    this.ampWet.connect(this.ampMerge);

    this.ampMerge.connect(this.compressor);

    this.compressor.connect(this.dryGain);
    this.dryGain.connect(this.output);

    this.compressor.connect(this.convolver);
    this.convolver.connect(this.wetGain);
    this.wetGain.connect(this.output);
  }

  setDenoise(enabled, cutoffHz = 120) {
    this.denoiseFilter.frequency.value = enabled ? cutoffHz : 20;
  }

  setEq({ low = 0, mid = 0, high = 0 } = {}) {
    const t = this.ctx.currentTime;
    this.eqLow.gain.setTargetAtTime(low, t, 0.015);
    this.eqMid.gain.setTargetAtTime(mid, t, 0.015);
    this.eqHigh.gain.setTargetAtTime(high, t, 0.015);
  }

  setDistortion(enabled, drive = 35) {
    this.distortion.curve = enabled ? createDistortionCurve(drive) : null;
  }

  setAmp({
    enabled = true,
    gain = 0.65,
    bass = 2,
    mid = 1,
    treble = 2,
    cabCutoff = 4800,
    mixPercent = 100,
  } = {}) {
    const t = this.ctx.currentTime;
    const clampedGain = Math.max(0, Math.min(1, gain));
    this.ampDrive.curve = createDistortionCurve(15 + clampedGain * 75);
    this.ampPreGain.gain.setTargetAtTime(0.75 + clampedGain * 1.75, t, 0.015);
    this.ampBass.gain.setTargetAtTime(bass, t, 0.015);
    this.ampMid.gain.setTargetAtTime(mid, t, 0.015);
    this.ampTreble.gain.setTargetAtTime(treble, t, 0.015);
    this.ampCab.frequency.setTargetAtTime(cabCutoff, t, 0.015);

    const wet = enabled ? Math.max(0, Math.min(1, mixPercent / 100)) : 0;
    this.ampWet.gain.setTargetAtTime(wet, t, 0.015);
    this.ampDry.gain.setTargetAtTime(enabled ? 1 - wet * 0.5 : 1, t, 0.015);
  }

  setCompressor(enabled, threshold = -24, ratio = 4) {
    this.compressor.threshold.setTargetAtTime(enabled ? threshold : 0, this.ctx.currentTime, 0.015);
    this.compressor.ratio.setTargetAtTime(enabled ? ratio : 1, this.ctx.currentTime, 0.015);
  }

  setReverb(enabled, mixPercent = 35) {
    const wet = enabled ? Math.max(0, Math.min(1, mixPercent / 100)) : 0;
    this.wetGain.gain.setTargetAtTime(wet, this.ctx.currentTime, 0.015);
    this.dryGain.gain.setTargetAtTime(1 - wet * 0.4, this.ctx.currentTime, 0.015);
  }
}
