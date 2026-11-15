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
  setParams(p) { this.mix = Math.min(1, Math.max(0, (p.intensity ?? 100) / 100)); }
  _frame(frame) {
    const heap = this.w.HEAPF32, o = this.ptr >> 2;
    for (let i = 0; i < 480; i++) heap[o + i] = frame[i] * 32768;
    this.vad = this.w._rnnoise_process_frame(this.state, this.ptr, this.ptr);
    const h = this.w.HEAPF32; // bellek büyüdüyse görünüm yenilenir
    for (let i = 0; i < 480; i++) this.out[i] = h[o + i] / 32768;
    return this.out;
  }
  process(b) {
    if (this.mix >= 1) { this.fifo.process(b); return; }
    // Şiddet < %100: işlenmiş sesi, aynı 480 örnek geciktirilmiş kuru sesle karıştır
    if (!this.dry) { this.dry = new Float32Array(480); this.di = 0; this.tmp = new Float32Array(128); }
    if (this.tmp.length < b.length) this.tmp = new Float32Array(b.length);
    const k = this.mix, dry = this.dry, t = this.tmp;
    for (let i = 0; i < b.length; i++) { t[i] = dry[this.di]; dry[this.di] = b[i]; this.di = (this.di + 1) % 480; }
    this.fifo.process(b);
    for (let i = 0; i < b.length; i++) b[i] = k * b[i] + (1 - k) * t[i];
  }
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


// ---------- Biquad (RBJ Audio EQ Cookbook) ----------
export function biquadCoefs(type, sr, f, gainDb = 0, q = Math.SQRT1_2) {
  const w = 2 * Math.PI * Math.min(Math.max(f, 10), sr * 0.49) / sr;
  const cw = Math.cos(w), sw = Math.sin(w), alpha = sw / (2 * q), A = Math.pow(10, gainDb / 40);
  let b0, b1, b2, a0, a1, a2;
  switch (type) {
    case 'highpass': b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; break;
    case 'lowpass': b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; break;
    case 'peaking': b0 = 1 + alpha * A; b1 = -2 * cw; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cw; a2 = 1 - alpha / A; break;
    case 'lowshelf': {
      const s2 = 2 * Math.sqrt(A) * alpha;
      b0 = A * ((A + 1) - (A - 1) * cw + s2); b1 = 2 * A * ((A - 1) - (A + 1) * cw); b2 = A * ((A + 1) - (A - 1) * cw - s2);
      a0 = (A + 1) + (A - 1) * cw + s2; a1 = -2 * ((A - 1) + (A + 1) * cw); a2 = (A + 1) + (A - 1) * cw - s2; break;
    }
    case 'highshelf': {
      const s2 = 2 * Math.sqrt(A) * alpha;
      b0 = A * ((A + 1) + (A - 1) * cw + s2); b1 = -2 * A * ((A - 1) + (A + 1) * cw); b2 = A * ((A + 1) + (A - 1) * cw - s2);
      a0 = (A + 1) - (A - 1) * cw + s2; a1 = 2 * ((A - 1) - (A + 1) * cw); a2 = (A + 1) - (A - 1) * cw - s2; break;
    }
    default: throw new Error('biquad type ' + type);
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

// Verilen frekanstaki kazanç (dB) — arayüzdeki yanıt eğrisi için
export function biquadMagDb(c, f, sr) {
  const w = 2 * Math.PI * f / sr, cr = Math.cos(w), ci = -Math.sin(w), c2r = Math.cos(2 * w), c2i = -Math.sin(2 * w);
  const nr = c.b0 + c.b1 * cr + c.b2 * c2r, ni = c.b1 * ci + c.b2 * c2i;
  const dr = 1 + c.a1 * cr + c.a2 * c2r, di = c.a1 * ci + c.a2 * c2i;
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di) + 1e-30);
}

class Biquad {
  constructor(c) { this.z1 = 0; this.z2 = 0; this.set(c); }
  set(c) { this.b0 = c.b0; this.b1 = c.b1; this.b2 = c.b2; this.a1 = c.a1; this.a2 = c.a2; }
  run(b) {
    let z1 = this.z1, z2 = this.z2;
    const { b0, b1, b2, a1, a2 } = this;
    for (let i = 0; i < b.length; i++) {
      const x = b[i], y = b0 * x + z1;
      z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y; b[i] = y;
    }
    this.z1 = z1; this.z2 = z2;
  }
}

// Bir filtrenin biquad bölümleri (DSP ve yanıt eğrisi aynı katsayıları kullanır)
export function filterSections(type, p, sr) {
  if (type === 'highpass_filter') {
    const f = p.cutoff ?? 80;
    return Number(p.slope ?? 24) === 24
      ? [biquadCoefs('highpass', sr, f, 0, 0.5412), biquadCoefs('highpass', sr, f, 0, 1.3066)] // 4. derece Butterworth
      : [biquadCoefs('highpass', sr, f)];
  }
  if (type === 'parametric_eq_filter') {
    return [
      biquadCoefs('lowshelf', sr, p.ls_freq ?? 120, p.ls_gain ?? 0, 0.7071),
      biquadCoefs('peaking', sr, p.p1_freq ?? 400, p.p1_gain ?? 0, p.p1_q ?? 1),
      biquadCoefs('peaking', sr, p.p2_freq ?? 2500, p.p2_gain ?? 0, p.p2_q ?? 1),
      biquadCoefs('highshelf', sr, p.hs_freq ?? 8000, p.hs_gain ?? 0, 0.7071),
    ];
  }
  return [];
}

// Alçak frekans kesici (high-pass): uğultu, masa titreşimi, rüzgâr gürültüsü
export class HighPass {
  constructor(sr) { this.sr = sr; this.secs = []; this.gr = 0; }
  setParams(p) {
    const cs = filterSections('highpass_filter', p, this.sr);
    if (cs.length !== this.secs.length) this.secs = cs.map((c) => new Biquad(c));
    else cs.forEach((c, i) => this.secs[i].set(c));
  }
  process(b) { for (const s of this.secs) s.run(b); }
}

// Parametrik EQ: alt raf + 2 tepe + üst raf
export class ParametricEq {
  constructor(sr) { this.sr = sr; this.secs = null; this.gr = 0; }
  setParams(p) {
    const cs = filterSections('parametric_eq_filter', p, this.sr);
    if (!this.secs) this.secs = cs.map((c) => new Biquad(c)); else cs.forEach((c, i) => this.secs[i].set(c));
    this.flat = [p.ls_gain, p.p1_gain, p.p2_gain, p.hs_gain].every((g) => !g);
  }
  process(b) { if (!this.flat) for (const s of this.secs) s.run(b); }
}

// Sibilans giderici (de-esser): üst bant (frekansın üstü) çok yükselince yalnızca o bandı kısar.
// Bölme tamamlayıcıdır (alt + üst = giriş), kısma yokken ses aynen geçer.
export class DeEsser {
  constructor(sr) {
    this.sr = sr; this.env = 0; this.gdb = 0; this.gr = 0; this.lp = null; this.tmp = new Float32Array(128);
    this.atk = gainCoef(sr, 0.001); this.rel = gainCoef(sr, 0.06);
  }
  setParams(p) {
    const c = biquadCoefs('lowpass', this.sr, p.frequency ?? 6000);
    if (!this.lp) this.lp = new Biquad(c); else this.lp.set(c);
    this.threshold = p.threshold ?? -30;
    this.maxRed = Math.abs(p.reduction ?? 8);
  }
  process(b) {
    if (this.tmp.length < b.length) this.tmp = new Float32Array(b.length);
    const lo = this.tmp; lo.set(b.subarray(0, b.length)); this.lp.run(lo.subarray(0, b.length));
    let env = this.env, g = this.gdb, minG = 0;
    for (let i = 0; i < b.length; i++) {
      const hi = b[i] - lo[i], a = Math.abs(hi);
      env = a > env ? a + this.atk * (env - a) : a + this.rel * (env - a);
      const over = mulToDb(env) - this.threshold;
      const target = over > 0 ? -Math.min(this.maxRed, over * 0.75) : 0; // ~4:1
      g = target < g ? target : g + (target - g) * 0.002; // hızlı in, yavaş çık
      if (g < minG) minG = g;
      b[i] = lo[i] + hi * dbToMul(g);
    }
    this.env = env; this.gdb = g; this.gr = minG;
  }
}


// ---------- Yankı giderici (geç yankı bastırma, Lebart/Habets modeli) ----------
// Geç yankının gücü, ~50 ms önceki spektrumun oda yankı süresine (T60) göre sönümlenmiş hâli olarak tahmin edilir
// ve spektral çıkarma ile bastırılır. Doğrudan ses (konuşmanın kendisi) korunur.
export class Dereverb {
  constructor(sr) {
    const N = 512, H = 256;
    this.sr = sr; this.N = N; this.H = H; this.gr = 0;
    this.win = new Float32Array(N).map((_, i) => Math.sqrt(0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)));
    this.hist = new Float32Array(N); this.ola = new Float32Array(N);
    this.re = new Float64Array(N); this.im = new Float64Array(N);
    const B = N / 2 + 1;
    this.B = B;
    this.P = new Float64Array(B); this.G = new Float64Array(B).fill(1);
    this.Nd = Math.max(1, Math.round(0.05 * sr / H)); // ~50 ms: erken yansımalar dokunulmaz
    this.ring = Array.from({ length: this.Nd }, () => new Float64Array(B)); this.ri = 0;
    this.fifo = new FrameFifo(H, (hop) => this._hop(hop));
    this.out = new Float32Array(H);
  }
  setParams(p) {
    const amount = Math.min(1, Math.max(0, (p.amount ?? 60) / 100));
    const t60 = Math.min(3, Math.max(0.1, p.room ?? 0.6));
    const delta = 3 * Math.log(10) / t60;
    this.decay = Math.exp(-2 * delta * this.Nd * this.H / this.sr); // Nd adım sonraki güç oranı
    this.beta = 1.5 * amount;                                       // aşırı çıkarma
    this.floor2 = Math.pow(dbToMul(-3 - 17 * amount), 2);          // en fazla bastırma (güç)
    this.amount = amount;
  }
  _hop(hop) {
    const { N, H, B, re, im, win, P, G } = this;
    this.hist.copyWithin(0, H); this.hist.set(hop, N - H);
    for (let i = 0; i < N; i++) { re[i] = this.hist[i] * win[i]; im[i] = 0; }
    fft(re, im);
    const old = this.ring[this.ri];
    let sumG = 0;
    for (let k = 0; k < B; k++) {
      const pw = re[k] * re[k] + im[k] * im[k];
      P[k] = 0.5 * P[k] + 0.5 * pw;
      const late = this.decay * old[k];
      let g2 = 1 - this.beta * late / (P[k] + 1e-12);
      if (g2 < this.floor2) g2 = this.floor2;
      const g = Math.sqrt(g2);
      G[k] = g < G[k] ? g : 0.6 * G[k] + 0.4 * g; // hızlı in, yumuşak çık (müzikal gürültüyü azaltır)
      sumG += G[k];
      re[k] *= G[k]; im[k] *= G[k];
      if (k > 0 && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; }
    }
    old.set(P); this.ri = (this.ri + 1) % this.Nd;
    for (let i = 0; i < N; i++) im[i] = -im[i];
    fft(re, im);
    for (let i = 0; i < N; i++) this.ola[i] += (re[i] / N) * win[i];
    this.out.set(this.ola.subarray(0, H));
    this.ola.copyWithin(0, H); this.ola.fill(0, N - H);
    this.gr = mulToDb(sumG / B);
    return this.out;
  }
  process(b) { if (this.amount > 0) this.fifo.process(b); }
}

// ---------- Ses değiştirici: perde kaydırma + efektler ----------
// Perde: iki okuma kafalı gecikme hattı (çapraz geçişli), düşük gecikme (~20 ms).
// Robot: halka modülasyonu + kısa metalik yankı. Telsiz: 400–3000 Hz bant + hafif doyum.
export class VoiceChanger {
  constructor(sr) {
    this.sr = sr; this.gr = 0;
    this.W = Math.round(0.04 * sr);          // 40 ms pencere
    this.buf = new Float32Array(this.W * 2); this.w = 0;
    this.d = 0;                              // 1. kafanın gecikmesi (örnek)
    this.ph = 0;                             // robot osilatör fazı
    this.comb = new Float32Array(Math.round(0.011 * sr)); this.ci = 0;
    this.hp = new Biquad(biquadCoefs('highpass', sr, 400, 0, 0.9));
    this.lp = new Biquad(biquadCoefs('lowpass', sr, 3000, 0, 0.9));
  }
  setParams(p) {
    this.semis = Math.max(-12, Math.min(12, Number(p.pitch) || 0));
    this.ratio = Math.pow(2, this.semis / 12);
    this.effect = p.effect || 'none';
  }
  _pitch(b) {
    const { buf, W } = this, L = buf.length, r = this.ratio;
    let w = this.w, d = this.d;
    const read = (delay) => {
      let pos = w - delay; if (pos < 0) pos += L;
      const i = Math.floor(pos), f = pos - i, j = i + 1 === L ? 0 : i + 1;
      return buf[i] + f * (buf[j] - buf[i]);
    };
    for (let n = 0; n < b.length; n++) {
      buf[w] = b[n];
      const d2 = (d + W / 2) % W;
      const g1 = Math.sin(Math.PI * d / W), g2 = Math.sin(Math.PI * d2 / W);
      b[n] = read(d + 1) * g1 * g1 + read(d2 + 1) * g2 * g2;
      d += 1 - r; if (d < 0) d += W; else if (d >= W) d -= W;
      w = w + 1 === L ? 0 : w + 1;
    }
    this.w = w; this.d = d;
  }
  process(b) {
    if (this.semis !== 0) this._pitch(b);
    if (this.effect === 'robot') {
      const inc = 2 * Math.PI * 55 / this.sr, c = this.comb, cl = c.length;
      for (let n = 0; n < b.length; n++) {
        const x = b[n] * Math.sin(this.ph); this.ph += inc; if (this.ph > 2 * Math.PI) this.ph -= 2 * Math.PI;
        const y = x + 0.55 * c[this.ci]; c[this.ci] = y; this.ci = this.ci + 1 === cl ? 0 : this.ci + 1;
        b[n] = 0.9 * y;
      }
    } else if (this.effect === 'radio') {
      this.hp.run(b); this.lp.run(b);
      const k = 3, norm = 1 / Math.tanh(k);
      for (let n = 0; n < b.length; n++) b[n] = 1.4 * Math.tanh(k * b[n]) * norm * 0.5;
    }
  }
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
    case 'highpass_filter': f = new HighPass(sr); break;
    case 'parametric_eq_filter': f = new ParametricEq(sr); break;
    case 'deesser_filter': f = new DeEsser(sr); break;
    case 'dereverb_filter': f = new Dereverb(sr); break;
    case 'voice_changer_filter': f = new VoiceChanger(sr); break;
    case 'noise_suppress_filter_v2':
      f = params.method === 'speex' ? new SpectralNS(sr) : new RNNoise(sr, wasm); break;
    default: throw new Error('Unknown filter: ' + type);
  }
  f.setParams(params);
  return f;
}

export { dbToMul, mulToDb };
