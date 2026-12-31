// audio/recorder.js

function pickSupportedMimeType() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus'
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

export class AudioTrackRecorder {
  constructor(engine = null) {
    this.engine = engine;
    this.stream = null;
    this.mediaRecorder = null;
    this.chunks = [];
    this.trackId = null;
    this.recording = false;
  }

  async start(trackId) {
    if (this.recording) return;
    if (!navigator?.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new Error('Este navegador no soporta grabación de audio con micrófono.');
    }

    if (this.engine && typeof this.engine.init === 'function') {
      this.engine.init();
      if (this.engine.ctx && this.engine.ctx.state === 'suspended') {
        await this.engine.ctx.resume();
      }
    }

    this.trackId = trackId;
    this.chunks = [];
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });

    const mimeType = pickSupportedMimeType();
    this.mediaRecorder = mimeType
      ? new MediaRecorder(this.stream, { mimeType })
      : new MediaRecorder(this.stream);

    this.mediaRecorder.addEventListener('dataavailable', (event) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data);
      }
    });

    this.mediaRecorder.start(250);
    this.recording = true;
  }

  stop() {
    return new Promise((resolve, reject) => {
      if (!this.mediaRecorder || !this.recording) {
        this._cleanup();
        resolve(null);
        return;
      }

      const recorder = this.mediaRecorder;
      const trackId = this.trackId;
      const mimeType = recorder.mimeType || this.chunks[0]?.type || 'audio/webm';

      const onStop = async () => {
        recorder.removeEventListener('stop', onStop);
        recorder.removeEventListener('error', onError);

        const blob = new Blob(this.chunks, { type: mimeType });
        let buffer = null;

        if (blob.size > 0) {
          const arrayBuffer = await blob.arrayBuffer();
          const ctx = this.engine?.ctx || new (window.AudioContext || window.webkitAudioContext)();
          try {
            buffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
          } catch (_) {
            buffer = null;
          }
        }

        if (buffer && trackId && this.engine?.audioClips) {
          this.engine.audioClips.set(trackId, { buffer, offset: 0 });
        }

        this._cleanup();
        resolve({ trackId, blob, buffer });
      };

      const onError = (event) => {
        recorder.removeEventListener('stop', onStop);
        recorder.removeEventListener('error', onError);
        this._cleanup();
        reject(event.error || new Error('Error al detener la grabación.'));
      };

      recorder.addEventListener('stop', onStop);
      recorder.addEventListener('error', onError);

      try {
        recorder.stop();
      } catch (err) {
        onError({ error: err });
      }
    });
  }

  _cleanup() {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.mediaRecorder = null;
    this.chunks = [];
    this.trackId = null;
    this.recording = false;
  }
}
