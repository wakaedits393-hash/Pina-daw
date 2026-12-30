// audio/engine.js — Motor Web Audio, stems de audio reales, escucha individual/conjunta y exportación (Alpha 0.0.3)
import { EffectsChain } from './effects.js';
import { InstrumentLibrary } from './instruments.js';

export class PinaAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.masterLimiter = null;
    this.instruments = null;
    this.tracks = new Map();
    this.audioClips = new Map(); // trackId -> { audioBuffer, offsetSec }
    this.activeSources = [];
    this.dspModule = null;
    this.dspReady = false;
    this._dspInitPromise = null;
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
    if (this.ctx.state === 'suspended') this.ctx.resume();
    if (!this.dspModule && !this._dspInitPromise) {
      this.initDspWasm('./');
    }
    return this.ctx;
  }

  async initDspWasm(basePath = './') {
    if (this.dspModule) return this.dspModule;
    if (this._dspInitPromise) return this._dspInitPromise;

    if (typeof window.createPinaDsp !== 'function') {
      this.dspReady = false;
      return null;
    }

    this._dspInitPromise = (async () => {
      try {
        this.dspModule = await window.createPinaDsp({
          locateFile: (path) => `${basePath}${path}`,
        });
        this.dspReady = Boolean(this.dspModule);
        return this.dspModule;
      } catch (err) {
        this.dspReady = false;
        this.dspModule = null;
        console.warn('PIÑA DAW: fallo al inicializar pina_dsp.wasm, usando flujo Web Audio:', err);
        return null;
      } finally {
        this._dspInitPromise = null;
      }
    })();

    return this._dspInitPromise;
  }

  processMonoToStereoWasm(inputChannel, gain = 1.0, pan = 0.0) {
    if (
      !this.dspReady ||
      !this.dspModule ||
      !(inputChannel instanceof Float32Array) ||
      inputChannel.length === 0
    ) {
      return null;
    }

    const numFrames = inputChannel.length;
    const ptrIn = this.dspModule._malloc(numFrames * 4);
    const ptrOut = this.dspModule._malloc(numFrames * 2 * 4);

    try {
      this.dspModule.HEAPF32.set(inputChannel, ptrIn >> 2);
      if (typeof this.dspModule._pina_mezclar_mono_a_estereo === 'function') {
        this.dspModule._pina_mezclar_mono_a_estereo(ptrIn, numFrames, gain, pan, ptrOut);
      }
      const view = this.dspModule.HEAPF32.subarray(ptrOut >> 2, (ptrOut >> 2) + numFrames * 2);
      return new Float32Array(view);
    } finally {
      this.dspModule._free(ptrIn);
      this.dspModule._free(ptrOut);
    }
  }

  setAudioClip(trackId, audioBuffer, offsetSec = 0) {
    this.init();
    if (!audioBuffer) return;
    this.createTrackChannel(trackId);
    this.audioClips.set(trackId, { audioBuffer, offsetSec });
  }

  removeAudioClip(trackId) {
    this.audioClips.delete(trackId);
  }

  stopAudioClips() {
    this.activeSources.forEach((src) => {
      try { src.stop(); } catch {}
      try { src.disconnect(); } catch {}
    });
    this.activeSources = [];
  }

  // Reproduce una o varias pistas de audio reales al mismo tiempo desde una posición en segundos
  playAudioClips({ fromSec = 0, onlyTrackIds = null } = {}) {
    this.init();
    this.stopAudioClips();
    const now = this.ctx.currentTime;

    this.audioClips.forEach((clip, trackId) => {
      if (Array.isArray(onlyTrackIds) && !onlyTrackIds.includes(trackId)) return;
      const ch = this.tracks.get(trackId);
      if (!ch || ch.gain.gain.value <= 0.0001) return;

      const clipStart = clip.offsetSec || 0;
      const clipDur = clip.audioBuffer.duration;
      const clipEnd = clipStart + clipDur;
      if (fromSec >= clipEnd) return;

      const src = this.ctx.createBufferSource();
      src.buffer = clip.audioBuffer;
      src.connect(ch.fx.input);

      if (fromSec <= clipStart) {
        const delay = clipStart - fromSec;
        src.start(now + delay, 0);
      } else {
        const intoClip = fromSec - clipStart;
        src.start(now, intoClip, Math.max(0.01, clipDur - intoClip));
      }

      src.onended = () => {
        this.activeSources = this.activeSources.filter((s) => s !== src);
      };
      this.activeSources.push(src);
    });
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
    this.audioClips.delete(trackId);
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

  applyMasteringBuffer(samples, { normalize = true, gainDb = 0 } = {}) {
    const out = new Float32Array(samples.length);
    const linGain = Math.pow(10, gainDb / 20);
    let maxPeak = 0;

    for (let i = 0; i < samples.length; i++) {
      const v = samples[i] * linGain;
      out[i] = v;
      if (Math.abs(v) > maxPeak) maxPeak = Math.abs(v);
    }

    if (normalize && maxPeak > 0.001) {
      const target = 0.96;
      const scale = target / maxPeak;
      for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, out[i] * scale));
    } else {
      for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, out[i]));
    }
    return out;
  }

  pcmToWavBlob(samples, sampleRate = 48000, bitDepth = 16) {
    const bytesPerSample = bitDepth === 24 ? 3 : 2;
    const numSamples = samples.length;
    const buffer = new ArrayBuffer(44 + numSamples * bytesPerSample);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * bytesPerSample, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * bytesPerSample, true);
    view.setUint16(32, bytesPerSample, true);
    view.setUint16(34, bitDepth, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples * bytesPerSample, true);

    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      if (bitDepth === 24) {
        const val = s < 0 ? Math.round(s * 0x800000) : Math.round(s * 0x7fffff);
        view.setUint8(offset, val & 0xff);
        view.setUint8(offset + 1, (val >> 8) & 0xff);
        view.setUint8(offset + 2, (val >> 16) & 0xff);
        offset += 3;
      } else {
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        offset += 2;
      }
    }
    return new Blob([buffer], { type: 'audio/wav' });
  }

  async renderProjectMaster({ bpm = 120, channels = [], notes = [], totalSteps = 16, mastering = {} }) {
    const sampleRate = mastering.sampleRate || 44100;
    const stepSec = 60 / bpm / 4;
    const clipMaxSec = Array.from(this.audioClips.values()).reduce(
      (acc, c) => Math.max(acc, (c.offsetSec || 0) + (c.audioBuffer?.duration || 0)),
      0
    );
    const durationSec = Math.max(2, totalSteps * stepSec + 0.5, clipMaxSec + 0.25);
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const offline = new OfflineCtx(1, Math.ceil(sampleRate * durationSec), sampleRate);
    const offlineInst = new InstrumentLibrary(offline);

    const masterBus = offline.createGain();
    const hpFilter = offline.createBiquadFilter();
    hpFilter.type = 'highpass';
    hpFilter.frequency.value = mastering.lowCut ? 80 : 20;

    const limiter = offline.createDynamicsCompressor();
    limiter.threshold.value = mastering.limiter ? -3.0 : 0;
    limiter.ratio.value = mastering.limiter ? 8 : 1;

    masterBus.connect(hpFilter);
    hpFilter.connect(limiter);
    limiter.connect(offline.destination);

    // Mezcla stems de audio reales en el render offline
    this.audioClips.forEach((clip, trackId) => {
      const ch = this.tracks.get(trackId);
      const gainVal = ch ? ch.gain.gain.value : 0.9;
      if (gainVal <= 0.0001) return;
      const src = offline.createBufferSource();
      src.buffer = clip.audioBuffer;
      const g = offline.createGain();
      g.gain.value = gainVal;
      src.connect(g);
      g.connect(masterBus);
      src.start(clip.offsetSec || 0);
    });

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
          osc.connect(gain); gain.connect(masterBus);
          osc.start(t); osc.stop(t + 0.22);
        } else if (ch.sound === 'snare') {
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(210, t);
          gain.gain.setValueAtTime(0.4, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
          osc.connect(gain); gain.connect(masterBus);
          osc.start(t); osc.stop(t + 0.14);
        } else if (ch.sound === 'hat') {
          osc.type = 'square';
          osc.frequency.setValueAtTime(6500, t);
          gain.gain.setValueAtTime(0.14, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
          osc.connect(gain); gain.connect(masterBus);
          osc.start(t); osc.stop(t + 0.06);
        } else {
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(65.4, t);
          gain.gain.setValueAtTime(0.5, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
          osc.connect(gain); gain.connect(masterBus);
          osc.start(t); osc.stop(t + 0.3);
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
      osc.connect(gain); gain.connect(masterBus);
      osc.start(t); osc.stop(t + dur + 0.04);
    });

    const rendered = await offline.startRendering();
    const mastered = this.applyMasteringBuffer(rendered.getChannelData(0), {
      normalize: mastering.normalize !== false,
      gainDb: Number(mastering.gainDb || 0)
    });

    const format = mastering.format || 'wav16';
    if (format === 'wav24') return { blob: this.pcmToWavBlob(mastered, sampleRate, 24), ext: 'wav' };
    return { blob: this.pcmToWavBlob(mastered, sampleRate, 16), ext: 'wav' };
  }
}
```[cite: 2]

### Pasos para probar y subir a GitHub desde la Chromebook

<Steps>
  <Step subtitle="2 min" title="Guardar audio/engine.js y probar en localhost">
    Guarda este `audio/engine.js`, abre la app en `http://localhost:8080` con pocas pestañas, entra a un proyecto para disparar `engine.init()` y revisa en consola si `dspReady` se vuelve `true`.
    *Verification:* No hay errores de sintaxis ni fallos de red al cargar `audio/pina_dsp.js` o `audio/pina_dsp.wasm`[cite: 2].
  </Step>
  <Step subtitle="2 min" title="Subir el cambio al repositorio en GitHub">
    Desde la terminal en la carpeta del proyecto, haz `commit` y `push` de `audio/engine.js` para dejar todo respaldado en GitHub antes de pasar al celular.
    ```bash
    git add audio/engine.js && git commit -m "Conectar createPinaDsp en PinaAudioEngine" && git push
    ```
    *Verification:* `git push` termina sin errores y el cambio queda visible en tu rama de GitHub.
  </Step>
</Steps>

<ElicitationsGroup message="¿Qué te salió al probar audio/engine.js?">
  <Elicitation label="dspReady quedó en true" query="dspReady ya me quedó en true al abrir un proyecto. ¿Qué reviso o qué sigue desde el cel?"/>
  <Elicitation label="Error al inicializar WASM" query="Al llamar a initDspWasm me marcó error o dspReady quedó en false. ¿Qué reviso?"/>
  <Elicitation label="Ya hice push a GitHub" query="Ya subí audio/engine.js a GitHub. ¿Cómo continuamos la fase alpha desde el celular?"/>
</ElicitationsGroup>
