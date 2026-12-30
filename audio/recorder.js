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

export class MicRecorder {
  constructor(options = {}) {
    this.audioContext = options.audioContext || null;
    this.stream = null;
    this.mediaRecorder = null;
    this.chunks = [];
    this.state = 'idle'; // 'idle' | 'recording' | 'paused'
    this.startedAt = 0;
    this.pausedAccumulated = 0;
    this.lastPauseAt = 0;
  }

  setAudioContext(ctx) {
    this.audioContext = ctx;
  }

  isSupported() {
    return Boolean(
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      typeof MediaRecorder !== 'undefined'
    );
  }

  async start(constraints = {}) {
    if (this.state === 'recording') return;

    if (!this.isSupported()) {
      throw new Error('Este navegador no soporta grabación de audio con micrófono.');
    }

    if (this.audioContext && this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
    }

    const audioConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      ...constraints
    };

    this.stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    this.chunks = [];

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
    this.state = 'recording';
    this.startedAt = performance.now();
    this.pausedAccumulated = 0;
    this.lastPauseAt = 0;
  }

  pause() {
    if (this.state !== 'recording' || !this.mediaRecorder) return;
    if (typeof this.mediaRecorder.pause === 'function') {
      this.mediaRecorder.pause();
      this.state = 'paused';
      this.lastPauseAt = performance.now();
    }
  }

  resume() {
    if (this.state !== 'paused' || !this.mediaRecorder) return;
    if (typeof this.mediaRecorder.resume === 'function') {
      this.mediaRecorder.resume();
      this.pausedAccumulated += performance.now() - this.lastPauseAt;
      this.state = 'recording';
    }
  }

  getElapsedMs() {
    if (this.state === 'idle') return 0;
    const now = this.state === 'paused' ? this.lastPauseAt : performance.now();
    return Math.max(0, Math.round(now - this.startedAt - this.pausedAccumulated));
  }

  stop() {
    return new Promise((resolve, reject) => {
      if (!this.mediaRecorder || this.state === 'idle') {
        this._cleanupStream();
        this.state = 'idle';
        resolve(null);
        return;
      }

      const recorder = this.mediaRecorder;
      const mimeType = recorder.mimeType || this.chunks[0]?.type || 'audio/webm';

      const onStop = async () => {
        recorder.removeEventListener('stop', onStop);
        recorder.removeEventListener('error', onError);

        const blob = new Blob(this.chunks, { type: mimeType });
        const url = URL.createObjectURL(blob);
        const durationMs = this.getElapsedMs();

        let audioBuffer = null;
        if (this.audioContext && blob.size > 0) {
          try {
            const arrayBuffer = await blob.arrayBuffer();
            audioBuffer = await this.audioContext.decodeAudioData(arrayBuffer.slice(0));
          } catch (_) {
            audioBuffer = null;
          }
        }

        this._cleanupStream();
        this.mediaRecorder = null;
        this.chunks = [];
        this.state = 'idle';

        resolve({
          blob,
          url,
          mimeType: blob.type || mimeType,
          durationMs,
          audioBuffer
        });
      };

      const onError = (event) => {
        recorder.removeEventListener('stop', onStop);
        recorder.removeEventListener('error', onError);
        this._cleanupStream();
        this.mediaRecorder = null;
        this.chunks = [];
        this.state = 'idle';
        reject(event.error || new Error('Error durante la grabación.'));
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

  cancel() {
    if (this.mediaRecorder && this.state !== 'idle') {
      try {
        this.mediaRecorder.stop();
      } catch (_) {}
    }
    this._cleanupStream();
    this.mediaRecorder = null;
    this.chunks = [];
    this.state = 'idle';
  }

  _cleanupStream() {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
  }
}
