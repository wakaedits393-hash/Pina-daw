// audio/engine.js

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function encodeWavBlob(audioBuffer, bitDepth = 16) {
  const numChannels = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const numFrames = audioBuffer.length;
  const bytesPerSample = bitDepth === 24 ? 3 : 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bytesPerSample * 8, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let pos = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const s = Math.max(-1, Math.min(1, audioBuffer.getChannelData(ch)[i]));
      if (bitDepth === 24) {
        const val = Math.round(s < 0 ? s * 0x800000 : s * 0x7fffff);
        view.setUint8(pos, val & 0xff);
        view.setUint8(pos + 1, (val >> 8) & 0xff);
        view.setUint8(pos + 2, (val >> 16) & 0xff);
        pos += 3;
      } else {
        const val = Math.round(s < 0 ? s * 0x8000 : s * 0x7fff);
        view.setInt16(pos, val, true);
        pos += 2;
      }
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export class PinaAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.tracks = new Map();
    this.audioClips = new Map();
    this.activeSources = new Set();
    this.instruments = {
      midiToLabel(midi) {
        const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
        const oct = Math.floor(midi / 12) - 1;
        return `${names[midi % 12]}${oct}`;
      }
    };
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.9;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  createTrackChannel(trackId, volume = 0.9) {
    this.init();
    const gain = this.ctx.createGain();
    gain.gain.value = typeof volume === 'number' ? volume : 0.9;
    gain.connect(this.masterGain);
    this.tracks.set(trackId, {
      gain,
      volume: typeof volume === 'number' ? volume : 0.9,
      muted: false,
      solo: false
    });
  }

  removeTrackChannel(trackId) {
    const ch = this.tracks.get(trackId);
    if (ch?.gain) {
      try { ch.gain.disconnect(); } catch {}
    }
    this.tracks.delete(trackId);
    this.audioClips.delete(trackId);
  }

  _refreshTrackGains() {
    const anySolo = Array.from(this.tracks.values()).some((t) => t.solo);
    for (const ch of this.tracks.values()) {
      const audible = !ch.muted && (!anySolo || ch.solo);
      ch.gain.gain.value = audible ? ch.volume : 0;
    }
  }

  setTrackVolume(trackId, vol) {
    const ch = this.tracks.get(trackId);
    if (!ch) return;
    ch.volume = Number(vol) || 0;
    this._refreshTrackGains();
  }

  setTrackMute(trackId, muted) {
    const ch = this.tracks.get(trackId);
    if (!ch) return;
    ch.muted = Boolean(muted);
    this._refreshTrackGains();
  }

  setTrackSolo(trackId, solo) {
    const ch = this.tracks.get(trackId);
    if (!ch) return;
    ch.solo = Boolean(solo);
    this._refreshTrackGains();
  }

  playMidiNote(trackId, midi, duration = 0.25) {
    this.init();
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(midiToFreq(midi), now);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.18, now + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    const dest = this.tracks.get(trackId)?.gain || this.masterGain;
    osc.connect(env);
    env.connect(dest);
    this.activeSources.add(osc);
    osc.onended = () => this.activeSources.delete(osc);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playDrumSound(sound) {
    this.init();
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    if (sound === 'kick' || sound === '808') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(sound === '808' ? 95 : 130, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.18);
      gain.gain.setValueAtTime(0.35, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    } else if (sound === 'snare') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(210, now);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    } else {
      osc.type = 'square';
      osc.frequency.setValueAtTime(5200, now);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    }
    osc.connect(gain);
    gain.connect(this.masterGain);
    this.activeSources.add(osc);
    osc.onended = () => this.activeSources.delete(osc);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  playAll(offsetSec = 0) {
    this.init();
    this.stopAll();
    this._refreshTrackGains();
    const anySolo = Array.from(this.tracks.values()).some((t) => t.solo);

    for (const [trackId, clip] of this.audioClips.entries()) {
      if (!clip?.buffer) continue;
      const ch = this.tracks.get(trackId);
      if (ch && (ch.muted || (anySolo && !ch.solo))) continue;
      if (offsetSec >= clip.buffer.duration) continue;

      const src = this.ctx.createBufferSource();
      src.buffer = clip.buffer;
      src.connect(ch?.gain || this.masterGain);
      this.activeSources.add(src);
      src.onended = () => this.activeSources.delete(src);
      src.start(0, Math.max(0, offsetSec));
    }
  }

  stopAll() {
    for (const node of this.activeSources) {
      try { if (typeof node.stop === 'function') node.stop(); } catch {}
    }
    this.activeSources.clear();
  }

  async exportWav(opts = {}) {
    this.init();
    const sampleRate = Number(opts.sampleRate) || 48000;
    const bitDepth = opts.bitDepth === 24 ? 24 : 16;
    const gainLinear = Math.pow(10, (Number(opts.gainDb) || 0) / 20);

    let maxSec = 4;
    for (const clip of this.audioClips.values()) {
      if (clip?.buffer?.duration) maxSec = Math.max(maxSec, clip.buffer.duration);
    }

    const offline = new OfflineAudioContext(2, Math.max(1, Math.ceil(maxSec * sampleRate)), sampleRate);
    const master = offline.createGain();
    master.gain.value = gainLinear;
    master.connect(offline.destination);

    const anySolo = Array.from(this.tracks.values()).some((t) => t.solo);
    for (const [trackId, clip] of this.audioClips.entries()) {
      if (!clip?.buffer) continue;
      const ch = this.tracks.get(trackId);
      if (ch && (ch.muted || (anySolo && !ch.solo))) continue;

      const src = offline.createBufferSource();
      src.buffer = clip.buffer;
      const g = offline.createGain();
      g.gain.value = ch ? ch.volume : 1;
      src.connect(g);
      g.connect(master);
      src.start(0);
    }

    const rendered = await offline.startRendering();
    return encodeWavBlob(rendered, bitDepth);
  }
}
