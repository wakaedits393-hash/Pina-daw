// audio/recorder.js — Grabación de audio real desde micrófono (MediaRecorder + Web Audio) para PIÑA DAW
export class AudioTrackRecorder {
  constructor(audioEngine) {
    this.engine = audioEngine;
    this.mediaRecorder = null;
    this.stream = null;
    this.chunks = [];
    this.startTimeMs = 0;
    this.recording = false;
  }

  async start() {
    if (this.recording) return null;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Este navegador o contexto no permite acceso al micrófono (requiere HTTPS o localhost).');
    }

    this.engine.init();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      }
    });

    this.chunks = [];
    const preferredTypes = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/ogg;codecs=opus',
      'audio/mp4'
    ];
    const mimeType = preferredTypes.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) || '';

    this.mediaRecorder = mimeType
      ? new MediaRecorder(this.stream, { mimeType })
      : new MediaRecorder(this.stream);

    this.mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data);
      }
    };

    this.startTimeMs = performance.now();
    this.recording = true;
    this.mediaRecorder.start(250);
    return true;
  }

  async stop() {
    if (!this.recording || !this.mediaRecorder) return null;

    const recorder = this.mediaRecorder;
    const elapsedSec = Math.max(0.5, (performance.now() - this.startTimeMs) / 1000);

    const blob = await new Promise((resolve) => {
      recorder.onstop = () => {
        const type = recorder.mimeType || 'audio/webm';
        resolve(new Blob(this.chunks, { type }));
      };
      recorder.stop();
    });

    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }

    this.recording = false;
    this.mediaRecorder = null;
    this.chunks = [];

    let durationSec = elapsedSec;
    let decodedBuffer = null;
    try {
      this.engine.init();
      const arrBuf = await blob.arrayBuffer();
      const decoded = await this.engine.ctx.decodeAudioData(arrBuf);
      if (decoded && decoded.duration > 0) {
        durationSec = decoded.duration;
        decodedBuffer = decoded;
      }
    } catch {
      // Si el contenedor no decodifica en este navegador, conservamos elapsedSec
    }

    return { blob, durationSec, decodedBuffer };
  }
}
