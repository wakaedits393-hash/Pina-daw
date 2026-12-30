// audio/engine.js — Motor central Web Audio, grabación PCM de alta calidad y exportación WAV para PIÑA DAW
import { EffectsChain } from './effects.js';
import { InstrumentLibrary } from './instruments.js';

export class PinaAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.masterLimiter = null;
    this.instruments = null;
    this.tracks = new Map();
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive', sampleRate: 48000 });
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.92;

      this.masterLimiter = this.ctx.createDynamicsCompressor();
      this.masterLimiter.threshold.value = -2.5;
      this.masterLimiter.ratio.value = 10;

      this.masterGain.connect(this.masterLimiter);
      this.masterLimiter.connect(this.ctx.destination);

      this.instruments = new InstrumentLibrary(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }

  createTrackChannel(trackId, initialVolume = 0.85) {
    this.init();
    if (this.tracks.has(trackId)) return this.tracks.get(trackId);

    const fx = new EffectsChain(this.ctx);
    const pan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    const gain = this.ctx.createGain();
    gain.gain.value = initialVolume;

    if (pan) {
      fx.output.connect(pan);
      pan.connect(gain);
    } else {
      fx.output.connect(gain);
    }
    gain.connect(this.masterGain);

    const channel = { gain, pan, fx, muted: false, solo: false, volume: initialVolume };
    this.tracks.set(trackId, channel);
    return channel;
  }

  removeTrackChannel(trackId) {
    const ch = this.tracks.get(trackId);
    if (!ch) return;
    ch.gain.disconnect();
    ch.fx.output.disconnect();
    this.tracks.delete(trackId);
  }

  setTrackVolume(trackId, value) {
    const ch = this.tracks.get(trackId);
    if (!ch) return;
    ch.volume = value;
    this.updateRouting();
  }

  setTrackPan(trackId, value) {
    const ch = this.tracks.get(trackId);
    if (!ch || !ch.pan) return;
    ch.pan.pan.value = Math.max(-1, Math.min(1, value));
  }

  setTrackMute(trackId, muted) {
    const ch = this.tracks.get(trackId);
    if (!ch) return;
    ch.muted = muted;
    this.updateRouting();
  }

  setTrackSolo(trackId, solo) {
    const ch = this.tracks.get(trackId);
    if (!ch) return;
    ch.solo = solo;
    this.updateRouting();
  }

  updateRouting() {
    let anySolo = false;
    this.tracks.forEach((ch) => { if (ch.solo) anySolo = true; });
    this.tracks.forEach((ch) => {
      const audible = !ch.muted && (!anySolo || ch.solo);
      ch.gain.gain.value = audible ? ch.volume : 0;
    });
  }

  getTrackInput(trackId) {
    const ch = this.tracks.get(trackId) || this.createTrackChannel(trackId);
    return ch.fx.input;
  }

  // Convierte un Float32Array PCM en un Blob WAV de 16 bits sin compresión (alta fidelidad)
  pcmToWavBlob(samples, sampleRate = 48000) {
    const numSamples = samples.length;
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    const writeString = (offset, str) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeString(36, 'data');
    view.setUint32(40, numSamples * 2, true);

    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[i]));
      const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      view.setInt16(offset, int16, true);
      offset += 2;
    }

    return new Blob([buffer], { type: 'audio/wav' });
  }

  // Renderiza un patrón de secuenciador + notas de piano roll a WAV real
  async renderProjectWav({ bpm = 120, channels = [], notes = [], totalSteps = 16 }) {
    const sampleRate = 44100;
    const stepSec = 60 / bpm / 4;
    const durationSec = Math.max(2, totalSteps * stepSec + 0.5);
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const offline = new OfflineCtx(1, Math.ceil(sampleRate * durationSec), sampleRate);
    const offlineInst = new InstrumentLibrary(offline);

    for (let step = 0; step < totalSteps; step++) {
      const t = step * stepSec;
      channels.forEach((ch) => {
        if (!ch.steps[step]) return;
        const osc = offline.createOscillator();
        const gain = offline.createGain();
        if (ch.sound === 'kick') {
          osc.frequency.setValueAtTime(150, t);
          osc.frequency.exponentialRampToValueAtTime(36, t + 0.16);
          gain.gain.setValueAtTime(0.8, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
          osc.connect(gain);
          gain.connect(offline.destination);
          osc.start(t);
          osc.stop(t + 0.22);
        } else if (ch.sound === 'snare') {
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(210, t);
          gain.gain.setValueAtTime(0.4, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
          osc.connect(gain);
          gain.connect(offline.destination);
          osc.start(t);
          osc.stop(t + 0.14);
        } else if (ch.sound === 'hat') {
          osc.type = 'square';
          osc.frequency.setValueAtTime(6500, t);
          gain.gain.setValueAtTime(0.14, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
          osc.connect(gain);
          gain.connect(offline.destination);
          osc.start(t);
          osc.stop(t + 0.06);
        } else {
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(65.4, t);
          gain.gain.setValueAtTime(0.5, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
          osc.connect(gain);
          gain.connect(offline.destination);
          osc.start(t);
          osc.stop(t + 0.3);
        }
      });
    }

    notes.forEach((n) => {
      const t = (n.step || 0) * stepSec;
      const dur = Math.max(0.25, (n.len || 1) * stepSec);
      const osc = offline.createOscillator();
      const gain = offline.createGain();
      osc.type = n.instrument === 'electric_bass_finger' ? 'sawtooth' : 'triangle';
      const freq = offlineInst.midiToFreq(n.midi || 60);
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.55, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(gain);
      gain.connect(offline.destination);
      osc.start(t);
      osc.stop(t + dur + 0.04);
    });

    const rendered = await offline.startRendering();
    return this.pcmToWavBlob(rendered.getChannelData(0), sampleRate);
  }
}
