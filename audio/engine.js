// audio/engine.js — Motor central de pistas, master y enrutamiento para PIÑA DAW
import { EffectsChain } from './effects.js';
import { InstrumentLibrary } from './instruments.js';

export class PinaAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.masterLimiter = null;
    this.instruments = null;
    this.tracks = new Map(); // id -> { gain, pan, fx, muted, solo, volume }
  }

  init() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.9;

      this.masterLimiter = this.ctx.createDynamicsCompressor();
      this.masterLimiter.threshold.value = -3;
      this.masterLimiter.ratio.value = 12;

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
}
