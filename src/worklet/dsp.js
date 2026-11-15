// OBS Studio ses filtrelerinin (plugins/obs-filters) mono, örnek-bazlı JS karşılıkları.
// Her sınıf: constructor(sampleRate), setParams(params), process(Float32Array) -> yerinde işler.
// `gr` alanı (dB) arayüzde kazanç azaltma göstergesi için kullanılır.

const dbToMul = (db) => (Number.isFinite(db) ? Math.pow(10, db / 20) : 0);
const mulToDb = (m) => (m > 0 ? 20 * Math.log10(m) : -Infinity);
// OBS: gain_coefficient(sample_rate, time) = exp(-1 / (sample_rate * time))
const gainCoef = (sr, sec) => Math.exp(-1 / (sr * sec));

export class Gain {
  constructor() { this.mul = 1; this.gr = 0; }
  setParams(p) { this.mul = dbToMul(p.db ?? 0); }
  process(b) { const m = this.mul; for (let i = 0; i < b.length; i++) b[i] *= m; }
}

export class InvertPolarity {
  constructor() { this.gr = 0; }
  setParams() {}
  process(b) { for (let i = 0; i < b.length; i++) b[i] = -b[i]; }
}

// noise-gate-filter.c
export class NoiseGate {
  constructor(sr) {
    this.sr = sr; this.isOpen = false; this.attenuation = 0; this.level = 0; this.heldTime = 0; this.gr = 0;
  }
  setParams(p) {
    const sr = this.sr;
    this.openThreshold = dbToMul(p.open_threshold ?? -26);
    this.closeThreshold = dbToMul(p.close_threshold ?? -32);
    this.attackRate = 1 / (Math.max(p.attack_time ?? 25, 0.001) / 1000 * sr);
    this.releaseRate = 1 / (Math.max(p.release_time ?? 150, 0.001) / 1000 * sr);
    const thresholdDiff = this.openThreshold - this.closeThreshold;
    this.decayRate = thresholdDiff / ((1 / 75) * sr);
    this.holdTime = (p.hold_time ?? 200) / 1000;
    this.sampleRateI = 1 / sr;
  }
  process(b) {
    for (let i = 0; i < b.length; i++) {
      const cur = Math.abs(b[i]);
      if (cur > this.openThreshold && !this.isOpen) this.isOpen = true;
      if (this.level < this.closeThreshold && this.isOpen) { this.heldTime = 0; this.isOpen = false; }
      this.level = Math.max(this.level, cur) - this.decayRate;
      if (this.isOpen) {
        this.attenuation = Math.min(1, this.attenuation + this.attackRate);
      } else {
        this.heldTime += this.sampleRateI;
        if (this.heldTime > this.holdTime) this.attenuation = Math.max(0, this.attenuation - this.releaseRate);
      }
      b[i] *= this.attenuation;
    }
    this.gr = mulToDb(this.attenuation);
  }
}

// compressor-filter.c (limiter-filter.c aynı çekirdeği slope=1, attack=1ms ile kullanır)
export class Compressor {
  constructor(sr) { this.sr = sr; this.envelope = 0; this.gr = 0; }
  setParams(p) {
    const ratio = p.ratio ?? 10;
    this.threshold = p.threshold ?? -18;
    this.slope = 1 - 1 / ratio;
    this.attackGain = gainCoef(this.sr, (p.attack_time ?? 6) / 1000);
    this.releaseGain = gainCoef(this.sr, (p.release_time ?? 60) / 1000);
    this.outputGain = dbToMul(p.output_gain ?? 0);
  }
  process(b) {
    let env = this.envelope, minGain = 1;
    for (let i = 0; i < b.length; i++) {
      const x = Math.abs(b[i]);
      env = env < x ? x + this.attackGain * (env - x) : x + this.releaseGain * (env - x);
      const g = dbToMul(Math.min(0, this.slope * (this.threshold - mulToDb(env))));
      if (g < minGain) minGain = g;
      b[i] *= g * this.outputGain;
    }
    this.envelope = env;
    this.gr = mulToDb(minGain);
  }
}

export class Limiter extends Compressor {
  setParams(p) {
    this.threshold = p.threshold ?? -6;
    this.slope = 1;
    this.attackGain = gainCoef(this.sr, 0.001);
    this.releaseGain = gainCoef(this.sr, (p.release_time ?? 60) / 1000);
    this.outputGain = 1;
  }
}

// expander-filter.c (expander + upward compressor). Algılayıcı + yumuşak diz + kazanç yumuşatma.
export class Expander {
  constructor(sr, upward = false) {
    this.sr = sr; this.upward = upward; this.runave = 0; this.gainDb = 0; this.gr = 0;
    this.rmsCoef = Math.pow(2, -100 / sr);
  }
  setParams(p) {
    const preset = p.presets ?? 'expander';
    const ratio = p.ratio ?? (this.upward ? 0.5 : preset === 'gate' ? 10 : 2);
    this.threshold = p.threshold ?? (this.upward ? -20 : -40);
    this.slope = 1 - ratio; // expander: negatif (bastırır), upward: pozitif (yükseltir)
    this.knee = Math.max(0, p.knee_width ?? 10);
    this.attackGain = gainCoef(this.sr, (p.attack_time ?? 10) / 1000);
    const defRelease = !this.upward && preset === 'gate' ? 125 : 50;
    this.releaseGain = gainCoef(this.sr, (p.release_time ?? defRelease) / 1000);
    this.outputGain = dbToMul(p.output_gain ?? 0);
    this.isRms = (p.detector ?? 'RMS') !== 'peak';
  }
  _target(envDb) {
    const diff = this.threshold - envDb; // >0: eşiğin altında
    const k = this.knee;
    let g;
    if (k > 0 && Math.abs(diff) < k / 2) g = this.slope * (diff + k / 2) ** 2 / (2 * k);
    else g = diff > 0 ? this.slope * diff : 0;
    if (this.upward) return envDb > -60 ? Math.max(0, g) : 0; // sessizliği yükseltme
    return Math.max(g, -60);
  }
  process(b) {
    const c = this.rmsCoef;
    let ra = this.runave, gdb = this.gainDb, minG = 0;
    for (let i = 0; i < b.length; i++) {
      const x = b[i];
      let env;
      if (this.isRms) { ra = c * ra + (1 - c) * x * x; env = Math.sqrt(Math.max(ra, 0)); }
      else { const a = Math.abs(x); ra = a > ra ? a : c * ra; env = ra; }
      const target = this._target(mulToDb(env));
      const coef = target > gdb ? this.attackGain : this.releaseGain;
      gdb = coef * gdb + (1 - coef) * target;
      if (gdb < minG) minG = gdb;
      b[i] = x * dbToMul(gdb) * this.outputGain;
    }
    this.runave = ra; this.gainDb = gdb;
    this.gr = this.upward ? gdb : minG;
  }
}

// eq-filter.c — 3 bantlı EQ (800 Hz / 5 kHz)
const VSA = 1 / 4294967295;
export class ThreeBandEq {
  constructor(sr) {
    this.lf = 2 * Math.sin(Math.PI * 800 / sr);
    this.hf = 2 * Math.sin(Math.PI * 5000 / sr);
    this.s = new Float64Array(11); // f1p0..3, f2p0..3, sdm1..3
    this.gr = 0;
  }
  setParams(p) { this.lg = dbToMul(p.low ?? 0); this.mg = dbToMul(p.mid ?? 0); this.hg = dbToMul(p.high ?? 0); }
  process(b) {
    const s = this.s, lf = this.lf, hf = this.hf;
    for (let i = 0; i < b.length; i++) {
      const x = b[i];
      s[0] += lf * (x - s[0]) + VSA; s[1] += lf * (s[0] - s[1]); s[2] += lf * (s[1] - s[2]); s[3] += lf * (s[2] - s[3]);
      const l = s[3];
      s[4] += hf * (x - s[4]) + VSA; s[5] += hf * (s[4] - s[5]); s[6] += hf * (s[5] - s[6]); s[7] += hf * (s[6] - s[7]);
      const h = s[10] - s[7];
      const m = s[10] - (h + l);
      s[10] = s[9]; s[9] = s[8]; s[8] = x;
      b[i] = l * this.lg + m * this.mg + h * this.hg;
    }
  }
}

// Sabit boyutlu çerçevelerle çalışan işlemciler için FIFO (128'lik bloklar -> N'lik çerçeve).
// Gecikme: frameSize örnek.
class FrameFifo {
  constructor(frameSize, processFrame) {
    this.n = frameSize; this.fn = processFrame;
    this.inBuf = new Float32Array(frameSize); this.inLen = 0;
    this.outBuf = new Float32Array(frameSize * 2); this.outLen = frameSize; // başlangıçta N sıfır
  }
  process(b) {
    for (let i = 0; i < b.length; i++) {
      this.inBuf[this.inLen++] = b[i];
      if (this.inLen === this.n) {
        this.outBuf.set(this.fn(this.inBuf), this.outLen); this.outLen += this.n; this.inLen = 0;
      }
    }
    b.set(this.outBuf.subarray(0, b.length));
    this.outBuf.copyWithin(0, b.length, this.outLen); this.outLen -= b.length;
  }
}

// RNNoise (OBS'in varsayılan gürültü bastırma yöntemi). 48 kHz, 480 örneklik çerçeve.
export class RNNoise {
  constructor(sr, wasm) {
    if (!wasm) throw new Error('RNNoise module failed to load');
    if (sr !== 48000) throw new Error('RNNoise requires 48 kHz');
    this.w = wasm; this.gr = 0; this.vad = 0;
    this.state = wasm._rnnoise_create(0);
    this.ptr = wasm._malloc(480 * 4);
    this.out = new Float32Array(480);
    this.fifo = new FrameFifo(480, (frame) => this._frame(frame));
  }
  setParams() {}
  _frame(frame) {
    const heap = this.w.HEAPF32, o = this.ptr >> 2;
    for (let i = 0; i < 480; i++) heap[o + i] = frame[i] * 32768;
    this.vad = this.w._rnnoise_process_frame(this.state, this.ptr, this.ptr);
    const h = this.w.HEAPF32; // bellek büyüdüyse görünüm yenilenir
    for (let i = 0; i < 480; i++) this.out[i] = h[o + i] / 32768;
    return this.out;
  }
  process(b) { this.fifo.process(b); }
  destroy() { this.w._rnnoise_destroy(this.state); this.w._free(this.ptr); }
}

// Speex benzeri spektral gürültü bastırıcı (düşük CPU). suppress_level = en fazla bastırma (dB).
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, c = a + len / 2;
        const tr = re[c] * cr - im[c] * ci, ti = re[c] * ci + im[c] * cr;
        re[c] = re[a] - tr; im[c] = im[a] - ti; re[a] += tr; im[a] += ti;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

export class SpectralNS {
  constructor(sr) {
    const N = 512, H = 256;
    this.N = N; this.H = H; this.gr = 0;
    this.win = new Float32Array(N).map((_, i) => Math.sqrt(0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)));
    this.hist = new Float32Array(N);
    this.ola = new Float32Array(N);
    this.re = new Float64Array(N); this.im = new Float64Array(N);
    const B = N / 2 + 1;
    this.P = new Float64Array(B); this.noise = new Float64Array(B).fill(1e-9);
    this.G = new Float64Array(B).fill(1); this.prevPost = new Float64Array(B).fill(1);
    this.frames = 0;
    this.noiseRise = Math.pow(10, 3 / 10 * (H / sr)); // gürültü tahmini ~3 dB/sn yükselebilir
    this.fifo = new FrameFifo(H, (hop) => this._hop(hop));
    this.out = new Float32Array(H);
  }
  setParams(p) { this.floor = dbToMul(p.suppress_level ?? -30); }
  _hop(hop) {
    const { N, H, re, im, win, P, noise, G, prevPost } = this;
    this.hist.copyWithin(0, H); this.hist.set(hop, N - H);
    for (let i = 0; i < N; i++) { re[i] = this.hist[i] * win[i]; im[i] = 0; }
    fft(re, im);
    const B = N / 2 + 1, first = this.frames < 10;
    let sumG = 0;
    for (let k = 0; k < B; k++) {
      const pw = re[k] * re[k] + im[k] * im[k];
      P[k] = first ? pw : 0.7 * P[k] + 0.3 * pw;
      if (first) noise[k] = this.frames === 0 ? pw : 0.8 * noise[k] + 0.2 * pw;
      else noise[k] = P[k] < noise[k] ? 0.9 * noise[k] + 0.1 * P[k] : noise[k] * this.noiseRise;
      const post = pw / (noise[k] + 1e-12);
      const prio = 0.98 * G[k] * G[k] * prevPost[k] + 0.02 * Math.max(post - 1, 0);
      let g = prio / (1 + prio);
      g = Math.max(g, this.floor);
      G[k] = g; prevPost[k] = post; sumG += g;
      re[k] *= g; im[k] *= g;
      if (k > 0 && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; }
    }
    this.frames++;
    // ters FFT: konjuge al, ileri FFT, konjuge, 1/N
    for (let i = 0; i < N; i++) im[i] = -im[i];
    fft(re, im);
    for (let i = 0; i < N; i++) this.ola[i] += (re[i] / N) * win[i];
    this.out.set(this.ola.subarray(0, H));
    this.ola.copyWithin(0, H); this.ola.fill(0, N - H);
    this.gr = mulToDb(sumG / B);
    return this.out;
  }
  process(b) { this.fifo.process(b); }
}

export function createFilter(type, sr, params, wasm) {
  let f;
  switch (type) {
    case 'gain_filter': f = new Gain(sr); break;
    case 'invert_polarity_filter': f = new InvertPolarity(sr); break;
    case 'noise_gate_filter': f = new NoiseGate(sr); break;
    case 'compressor_filter': f = new Compressor(sr); break;
    case 'limiter_filter': f = new Limiter(sr); break;
    case 'expander_filter': f = new Expander(sr, false); break;
    case 'upward_compressor_filter': f = new Expander(sr, true); break;
    case 'basic_eq_filter': f = new ThreeBandEq(sr); break;
    case 'noise_suppress_filter_v2':
      f = params.method === 'speex' ? new SpectralNS(sr) : new RNNoise(sr, wasm); break;
    default: throw new Error('Unknown filter: ' + type);
  }
  f.setParams(params);
  return f;
}

export { dbToMul, mulToDb };
