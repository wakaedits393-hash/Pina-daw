// audio/instruments.js — Sintetizador polifónico + percusión + cargador de soundfonts GM (Alpha 0.0.2)
const SOUNDFONT_BASE = 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/';
const NOTE_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

export const INSTRUMENT_CATALOG = [
  { key: 'acoustic_grand_piano', label: 'Piano Acústico' },
  { key: 'electric_piano_1', label: 'Piano Eléctrico (Rhodes)' },
  { key: 'acoustic_guitar_nylon', label: 'Guitarra Nylon' },
  { key: 'electric_bass_finger', label: 'Bajo Eléctrico' },
  { key: 'lead_synth', label: 'Lead Synth' },
  { key: 'string_ensemble_1', label: 'Cuerdas (Strings)' }
];

export class InstrumentLibrary {
  constructor(ctx) {
    this.ctx = ctx;
    this.cache = new Map();
    this.noiseBuffer = null;
  }

  midiToLabel(midi) {
    return `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
  }

  midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  getNoiseBuffer() {
    if (this.noiseBuffer) return this.noiseBuffer;
    const len = Math.floor((this.ctx.sampleRate || 48000) * 1.5);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate || 48000);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;
    return buf;
  }

  async loadSample(instrumentKey, midiNote = 60) {
    if (!instrumentKey || instrumentKey === 'synth_drum') return null;
    const key = `${instrumentKey}_${this.midiToLabel(midiNote)}`;
    if (this.cache.has(key)) return this.cache.get(key);

    const url = `${SOUNDFONT_BASE}${instrumentKey}-mp3/${this.midiToLabel(midiNote)}.mp3`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1600);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      const decoded = await this.ctx.decodeAudioData(buf);
      this.cache.set(key, decoded);
      return decoded;
    } catch {
      return null;
    }
  }

  triggerSynth(targetNode, instrumentKey, midiNote = 60, volume = 0.85, duration = 0.55) {
    const now = this.ctx.currentTime;
    const freq = this.midiToFreq(midiNote);
    const amp = Math.max(0.01, Math.min(1.5, volume));

    const outGain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    filter.Q.value = 3.0;

    if (instrumentKey === 'electric_bass_finger') {
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(190, now);
      filter.frequency.exponentialRampToValueAtTime(920, now + 0.03);
      filter.frequency.exponentialRampToValueAtTime(240, now + duration);

      const osc1 = this.ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.setValueAtTime(freq, now);
      const oscSub = this.ctx.createOscillator();
      oscSub.type = 'sine';
      oscSub.frequency.setValueAtTime(freq * 0.5, now);

      const g1 = this.ctx.createGain(); g1.gain.value = 0.34 * amp;
      const gSub = this.ctx.createGain(); gSub.gain.value = 0.42 * amp;

      outGain.gain.setValueAtTime(0.001, now);
      outGain.gain.linearRampToValueAtTime(0.85 * amp, now + 0.012);
      outGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      osc1.connect(g1); oscSub.connect(gSub);
      g1.connect(filter); gSub.connect(filter);
      filter.connect(outGain); outGain.connect(targetNode);
      osc1.start(now); oscSub.start(now);
      osc1.stop(now + duration + 0.05); oscSub.stop(now + duration + 0.05);
      return;
    }

    if (instrumentKey === 'string_ensemble_1') {
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1800, now);
      const osc1 = this.ctx.createOscillator(); osc1.type = 'sawtooth'; osc1.frequency.setValueAtTime(freq, now);
      const osc2 = this.ctx.createOscillator(); osc2.type = 'sawtooth'; osc2.frequency.setValueAtTime(freq * 1.005, now);
      const g1 = this.ctx.createGain(); g1.gain.value = 0.22 * amp;
      const g2 = this.ctx.createGain(); g2.gain.value = 0.22 * amp;

      outGain.gain.setValueAtTime(0.001, now);
      outGain.gain.linearRampToValueAtTime(0.75 * amp, now + 0.12);
      outGain.gain.exponentialRampToValueAtTime(0.001, now + Math.max(0.5, duration * 1.3));

      osc1.connect(g1); osc2.connect(g2);
      g1.connect(filter); g2.connect(filter);
      filter.connect(outGain); outGain.connect(targetNode);
      osc1.start(now); osc2.start(now);
      osc1.stop(now + duration + 0.25); osc2.stop(now + duration + 0.25);
      return;
    }

    if (instrumentKey === 'electric_piano_1') {
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2800, now);
      const osc1 = this.ctx.createOscillator(); osc1.type = 'sine'; osc1.frequency.setValueAtTime(freq, now);
      const osc2 = this.ctx.createOscillator(); osc2.type = 'triangle'; osc2.frequency.setValueAtTime(freq * 2, now);
      const g1 = this.ctx.createGain(); g1.gain.value = 0.55 * amp;
      const g2 = this.ctx.createGain(); g2.gain.value = 0.14 * amp;

      outGain.gain.setValueAtTime(0.001, now);
      outGain.gain.linearRampToValueAtTime(0.8 * amp, now + 0.01);
      outGain.gain.exponentialRampToValueAtTime(0.001, now + duration * 1.15);

      osc1.connect(g1); osc2.connect(g2);
      g1.connect(filter); g2.connect(filter);
      filter.connect(outGain); outGain.connect(targetNode);
      osc1.start(now); osc2.start(now);
      osc1.stop(now + duration + 0.12); osc2.stop(now + duration + 0.12);
      return;
    }

    if (instrumentKey === 'acoustic_guitar_nylon') {
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(freq * 6, now);
      filter.frequency.exponentialRampToValueAtTime(freq * 1.6, now + duration);

      const osc1 = this.ctx.createOscillator(); osc1.type = 'triangle'; osc1.frequency.setValueAtTime(freq, now);
      const osc2 = this.ctx.createOscillator(); osc2.type = 'sine'; osc2.frequency.setValueAtTime(freq * 2, now);
      const g1 = this.ctx.createGain(); g1.gain.value = 0.42 * amp;
      const g2 = this.ctx.createGain(); g2.gain.value = 0.14 * amp;

      outGain.gain.setValueAtTime(0.001, now);
      outGain.gain.linearRampToValueAtTime(0.75 * amp, now + 0.008);
      outGain.gain.exponentialRampToValueAtTime(0.001, now + Math.max(0.35, duration * 1.15));

      osc1.connect(g1); osc2.connect(g2);
      g1.connect(filter); g2.connect(filter);
      filter.connect(outGain); outGain.connect(targetNode);
      osc1.start(now); osc2.start(now);
      osc1.stop(now + duration + 0.15); osc2.stop(now + duration + 0.15);
      return;
    }

    if (instrumentKey === 'lead_synth') {
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2600, now);
      filter.frequency.exponentialRampToValueAtTime(750, now + duration);

      const osc1 = this.ctx.createOscillator(); osc1.type = 'sawtooth'; osc1.frequency.setValueAtTime(freq, now);
      const osc2 = this.ctx.createOscillator(); osc2.type = 'square'; osc2.frequency.setValueAtTime(freq * 1.006, now);
      const g1 = this.ctx.createGain(); g1.gain.value = 0.25 * amp;
      const g2 = this.ctx.createGain(); g2.gain.value = 0.16 * amp;

      outGain.gain.setValueAtTime(0.001, now);
      outGain.gain.linearRampToValueAtTime(0.7 * amp, now + 0.015);
      outGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      osc1.connect(g1); osc2.connect(g2);
      g1.connect(filter); g2.connect(filter);
      filter.connect(outGain); outGain.connect(targetNode);
      osc1.start(now); osc2.start(now);
      osc1.stop(now + duration + 0.05); osc2.stop(now + duration + 0.05);
      return;
    }

    // Piano acústico por defecto
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(4200, now);
    filter.frequency.exponentialRampToValueAtTime(680, now + duration);

    const osc1 = this.ctx.createOscillator(); osc1.type = 'triangle'; osc1.frequency.setValueAtTime(freq, now);
    const osc2 = this.ctx.createOscillator(); osc2.type = 'sine'; osc2.frequency.setValueAtTime(freq * 2, now);
    const g1 = this.ctx.createGain(); g1.gain.value = 0.45 * amp;
    const g2 = this.ctx.createGain(); g2.gain.value = 0.18 * amp;

    outGain.gain.setValueAtTime(0.001, now);
    outGain.gain.linearRampToValueAtTime(0.8 * amp, now + 0.01);
    outGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc1.connect(g1); osc2.connect(g2);
    g1.connect(filter); g2.connect(filter);
    filter.connect(outGain); outGain.connect(targetNode);
    osc1.start(now); osc2.start(now);
    osc1.stop(now + duration + 0.06); osc2.stop(now + duration + 0.06);
  }

  playNote(targetNode, instrumentKey, midiNote = 60, volume = 0.85, duration = 0.55) {
    const now = this.ctx.currentTime;
    const key = `${instrumentKey}_${this.midiToLabel(midiNote)}`;
    const cachedBuffer = this.cache.get(key);

    if (cachedBuffer) {
      const src = this.ctx.createBufferSource();
      const gain = this.ctx.createGain();
      src.buffer = cachedBuffer;
      gain.gain.setValueAtTime(0.75 * volume, now);
      gain.gain.exponentialRampToValueAtTime(0.002, now + Math.max(0.25, duration));
      src.connect(gain);
      gain.connect(targetNode);
      src.start(now);
      src.stop(now + Math.max(0.26, duration + 0.05));
      return;
    }

    this.triggerSynth(targetNode, instrumentKey, midiNote, volume, duration);
    this.loadSample(instrumentKey, midiNote);
  }

  playDrum(targetNode, type = 'kick', volume = 0.9) {
    const now = this.ctx.currentTime;
    if (type === 'kick') {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(155, now);
      osc.frequency.exponentialRampToValueAtTime(36, now + 0.16);
      gain.gain.setValueAtTime(0.85 * volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(gain); gain.connect(targetNode);
      osc.start(now); osc.stop(now + 0.24);
      return;
    }
    if (type === 'snare') {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer();
      const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 950;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.45 * volume, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      noise.connect(hp); hp.connect(nGain); nGain.connect(targetNode);
      noise.start(now); noise.stop(now + 0.15);

      const body = this.ctx.createOscillator(); body.type = 'triangle';
      body.frequency.setValueAtTime(195, now);
      body.frequency.exponentialRampToValueAtTime(90, now + 0.09);
      const bGain = this.ctx.createGain();
      bGain.gain.setValueAtTime(0.42 * volume, now);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      body.connect(bGain); bGain.connect(targetNode);
      body.start(now); body.stop(now + 0.11);
      return;
    }
    if (type === 'hat') {
      const noise = this.ctx.createBufferSource(); noise.buffer = this.getNoiseBuffer();
      const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 6200;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.24 * volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      noise.connect(hp); hp.connect(gain); gain.connect(targetNode);
      noise.start(now); noise.stop(now + 0.06);
      return;
    }
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 320;
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(65.4, now);
    osc.frequency.exponentialRampToValueAtTime(43.65, now + 0.28);
    gain.gain.setValueAtTime(0.65 * volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    osc.connect(filter); filter.connect(gain); gain.connect(targetNode);
    osc.start(now); osc.stop(now + 0.34);
  }
}
