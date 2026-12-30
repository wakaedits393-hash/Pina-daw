// audio/engine.js

function midiToFreq(midiNote) {
  return 440 * Math.pow(2, (midiNote - 69) / 12);
}

function encodeWav(audioBuffer) {
  const numChannels = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const numFrames = audioBuffer.length;
  const bytesPerSample = 2; // PCM 16-bit
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true);  // AudioFormat 1 = PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bytesPerSample * 8, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = audioBuffer.getChannelData(ch)[i];
      const clamped = Math.max(-1, Math.min(1, sample));
      const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export class AudioEngine {
  constructor(options = {}) {
    this.ctx = null;
    this.masterGain = null;
    this.activeSources = new Set();
    this.masterVolume = typeof options.masterVolume === 'number' ? options.masterVolume : 0.85;
  }

  async ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        throw new Error('Este navegador no soporta Web Audio API.');
      }
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    return this.ctx;
  }

  setMasterVolume(value) {
    this.masterVolume = Math.max(0, Math.min(1, Number(value) || 0));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.015);
    }
  }

  async decodeUrl(url) {
    const ctx = await this.ensureContext();
    const res = await fetch(url);
    const arrayBuffer = await res.arrayBuffer();
    return ctx.decodeAudioData(arrayBuffer);
  }

  async playBuffer(audioBuffer, options = {}) {
    if (!audioBuffer) return null;
    const ctx = await this.ensureContext();

    const offset = options.offset || 0;
    const duration = options.duration;
    const gainValue = typeof options.gain === 'number' ? options.gain : 1;

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;

    const trackGain = ctx.createGain();
    trackGain.gain.value = Math.max(0, gainValue);

    source.connect(trackGain);
    trackGain.connect(this.masterGain);

    this.activeSources.add(source);
    source.addEventListener('ended', () => {
      this.activeSources.delete(source);
      if (typeof options.onEnded === 'function') {
        options.onEnded();
      }
    });

    if (typeof duration === 'number') {
      source.start(0, offset, duration);
    } else {
      source.start(0, offset);
    }

    return source;
  }

  async playNote(midiNote, options = {}) {
    const ctx = await this.ensureContext();
    const now = ctx.currentTime;
    const duration = options.duration || 0.35;
    const velocity = typeof options.velocity === 'number' ? options.velocity : 0.8;
    const type = options.type || 'triangle';

    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(midiToFreq(midiNote), now);

    const peak = Math.max(0.001, Math.min(1, velocity * 0.4));
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(peak, now + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(env);
    env.connect(this.masterGain);

    this.activeSources.add(osc);
    osc.addEventListener('ended', () => {
      this.activeSources.delete(osc);
    });

    osc.start(now);
    osc.stop(now + duration + 0.02);

    return osc;
  }

  stopAll() {
    for (const node of this.activeSources) {
      try {
        if (typeof node.stop === 'function') {
          node.stop();
        }
      } catch (_) {}
    }
    this.activeSources.clear();
  }

  async renderClipsToWav(clips = [], totalDurationSec = 5) {
    const ctx = await this.ensureContext();
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.max(1, Math.ceil(totalDurationSec * sampleRate));
    const offline = new OfflineAudioContext(2, length, sampleRate);

    const offlineMaster = offline.createGain();
    offlineMaster.gain.value = this.masterVolume;
    offlineMaster.connect(offline.destination);

    for (const clip of clips) {
      if (!clip || !clip.audioBuffer) continue;
      const src = offline.createBufferSource();
      src.buffer = clip.audioBuffer;

      const clipGain = offline.createGain();
      clipGain.gain.value = typeof clip.gain === 'number' ? clip.gain : 1;

      src.connect(clipGain);
      clipGain.connect(offlineMaster);

      const startAt = Math.max(0, clip.startAt || 0);
      const offset = Math.max(0, clip.offset || 0);
      if (typeof clip.duration === 'number' && clip.duration > 0) {
        src.start(startAt, offset, clip.duration);
      } else {
        src.start(startAt, offset);
      }
    }

    const renderedBuffer = await offline.startRendering();
    return encodeWav(renderedBuffer);
  }
}
