// audio/instruments.js — Librería de instrumentos y samples para PIÑA DAW
const SOUNDFONT_BASE = 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/';
const NOTE_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

export class InstrumentLibrary {
  constructor(ctx) {
    this.ctx = ctx;
    this.cache = new Map();
  }

  midiToLabel(midi) {
    return `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
  }

  midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  async loadSample(instrumentKey, midiNote = 60) {
    const key = `${instrumentKey}_${this.midiToLabel(midiNote)}`;
    if (this.cache.has(key)) return this.cache.get(key);

    const url = `${SOUNDFONT_BASE}${instrumentKey}-mp3/${this.midiToLabel(midiNote)}.mp3`;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      const decoded = await this.ctx.decodeAudioData(buf);
      this.cache.set(key, decoded);
      return decoded;
    } catch {
      return null;
    }
  }

  // Reproduce un sample real o usa síntesis Web Audio como respaldo inmediato
  async playNote(targetNode, instrumentKey, midiNote = 60, volume = 0.8) {
    const now = this.ctx.currentTime;
    const buffer = await this.loadSample(instrumentKey, midiNote);

    if (buffer) {
      const src = this.ctx.createBufferSource();
      const gain = this.ctx.createGain();
      src.buffer = buffer;
      gain.gain.value = 0.7 * volume;
      src.connect(gain);
      gain.connect(targetNode);
      src.start(now);
      return;
    }

    // Respaldo sintético
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = instrumentKey.includes('bass')
      ? 'sawtooth'
      : instrumentKey.includes('guitar')
      ? 'triangle'
      : 'sine';
    osc.frequency.setValueAtTime(this.midiToFreq(midiNote), now);
    gain.gain.setValueAtTime(0.28 * volume, now);
    gain.gain.exponentialRampToValueAtTime(0.004, now + 0.45);
    osc.connect(gain);
    gain.connect(targetNode);
    osc.start(now);
    osc.stop(now + 0.46);
  }

  playDrum(targetNode, type = 'kick', volume = 0.85) {
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    if (type === 'kick') {
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.14);
      gain.gain.setValueAtTime(0.65 * volume, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.16);
    } else if (type === 'snare') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, now);
      gain.gain.setValueAtTime(0.3 * volume, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.11);
    } else if (type === 'hat') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(800, now);
      gain.gain.setValueAtTime(0.08 * volume, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.04);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(65.4, now);
      gain.gain.setValueAtTime(0.22 * volume, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.22);
    }

    osc.connect(gain);
    gain.connect(targetNode);
    osc.start(now);
    osc.stop(now + 0.25);
  }
}
