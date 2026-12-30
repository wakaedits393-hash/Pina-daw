// audio/waveform_webgl.js — Renderizador de forma de onda por capas con WebGL + GLSL y fallback Canvas 2D
const VERTEX_SHADER = `
  attribute vec2 a_pos;
  attribute vec4 a_color;
  varying vec4 v_color;
  void main() {
    v_color = a_color;
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  precision mediump float;
  varying vec4 v_color;
  void main() {
    gl_FragColor = v_color;
  }
`;

export class WaveformRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl', { antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.ctx2d = this.gl ? null : canvas.getContext('2d');
    this.program = null;
    this.posBuffer = null;
    this.colorBuffer = null;

    if (this.gl) {
      this.initWebGL();
    }
  }

  compileShader(type, source) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  initWebGL() {
    const gl = this.gl;
    const vs = this.compileShader(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) {
      this.gl = null;
      this.ctx2d = this.canvas.getContext('2d');
      return;
    }

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      this.gl = null;
      this.ctx2d = this.canvas.getContext('2d');
      return;
    }

    this.program = prog;
    this.posBuffer = gl.createBuffer();
    this.colorBuffer = gl.createBuffer();
  }

  static computePeaksChunked(audioBuffer, numBuckets = 512) {
    const channelData = audioBuffer.getChannelData(0);
    const len = channelData.length;
    const peaks = new Float32Array(numBuckets * 2);
    if (len === 0) return peaks;

    const step = len / numBuckets;
    for (let b = 0; b < numBuckets; b++) {
      const start = Math.floor(b * step);
      const end = Math.min(len, Math.max(start + 1, Math.floor((b + 1) * step)));
      let minV = 1.0;
      let maxV = -1.0;
      for (let i = start; i < end; i++) {
        const v = channelData[i];
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
      peaks[b * 2] = minV;
      peaks[b * 2 + 1] = maxV;
    }
    return peaks;
  }

  render(peaks, rgba = [0.23, 0.51, 0.96, 0.92]) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, this.canvas.clientWidth || this.canvas.width || 300);
    const height = Math.max(1, this.canvas.clientHeight || this.canvas.height || 64);
    if (this.canvas.width !== Math.round(width * dpr) || this.canvas.height !== Math.round(height * dpr)) {
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
    }

    if (this.gl && this.program) {
      this.renderGL(peaks, rgba);
    } else if (this.ctx2d) {
      this.render2D(peaks, rgba);
    }
  }

  renderGL(peaks, [r, g, b, a]) {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const buckets = Math.floor((peaks?.length || 0) / 2);
    if (buckets < 1) return;

    const positions = new Float32Array(buckets * 12);
    const colors = new Float32Array(buckets * 24);

    let pIdx = 0;
    let cIdx = 0;
    for (let i = 0; i < buckets; i++) {
      const x0 = (i / buckets) * 2 - 1;
      const x1 = ((i + 1) / buckets) * 2 - 1;
      const yMin = Math.max(-1, Math.min(1, peaks[i * 2] * 0.92));
      const yMax = Math.max(-1, Math.min(1, peaks[i * 2 + 1] * 0.92));

      const tris = [
        x0, yMin, x1, yMin, x0, yMax,
        x0, yMax, x1, yMin, x1, yMax
      ];
      for (let t = 0; t < tris.length; t++) positions[pIdx++] = tris[t];

      for (let v = 0; v < 6; v++) {
        colors[cIdx++] = r;
        colors[cIdx++] = g;
        colors[cIdx++] = b;
        colors[cIdx++] = a;
      }
    }

    gl.useProgram(this.program);

    const aPos = gl.getAttribLocation(this.program, 'a_pos');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const aColor = gl.getAttribLocation(this.program, 'a_color');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, colors, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(aColor);
    gl.vertexAttribPointer(aColor, 4, gl.FLOAT, false, 0, 0);

    gl.drawArrays(gl.TRIANGLES, 0, buckets * 6);
  }

  render2D(peaks, [r, g, b, a]) {
    const ctx = this.ctx2d;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    const buckets = Math.floor((peaks?.length || 0) / 2);
    if (buckets < 1) return;

    ctx.fillStyle = `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;
    const mid = h / 2;
    const barW = Math.max(1, w / buckets);

    for (let i = 0; i < buckets; i++) {
      const minV = peaks[i * 2];
      const maxV = peaks[i * 2 + 1];
      const top = mid - maxV * (mid * 0.9);
      const bot = mid - minV * (mid * 0.9);
      ctx.fillRect(i * barW, top, Math.max(1, barW - 0.5), Math.max(1, bot - top));
    }
  }
}
