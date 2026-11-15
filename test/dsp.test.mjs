import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFilter, mulToDb } from '../src/worklet/dsp.js';
import { loadRnnoise } from '../src/worklet/rnnoise-loader.js';

const SR = 48000;
const sine = (n, amp, f = 440) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin(2 * Math.PI * f * i / SR));
let seed = 1;
const rand = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32) * 2 - 1;
const noise = (n, amp) => Float32Array.from({ length: n }, () => amp * rand());

// 128'lik bloklarla işle (gerçek AudioWorklet gibi)
function run(f, sig) {
  const out = new Float32Array(sig.length);
  for (let i = 0; i < sig.length; i += 128) {
    const b = sig.slice(i, i + 128); f.process(b); out.set(b, i);
  }
  return out;
}
const peakDb = (a, from = 0) => { let m = 0; for (let i = from; i < a.length; i++) m = Math.max(m, Math.abs(a[i])); return mulToDb(m); };
const rmsDb = (a, from = 0, to = a.length) => { let s = 0; for (let i = from; i < to; i++) s += a[i] * a[i]; return 10 * Math.log10(s / (to - from) + 1e-20); };

test('gain +6 dB ~ 2x', () => {
  const out = run(createFilter('gain_filter', SR, { db: 6 }), sine(1280, 0.25));
  assert.ok(Math.abs(peakDb(out) - (mulToDb(0.25) + 6)) < 0.1);
});

test('polarite ters çevirme', () => {
  const s = sine(256, 0.5), out = run(createFilter('invert_polarity_filter', SR, {}), s);
  assert.equal(out[10], -s[10]);
});

test('3 bant EQ 0 dB iken girişi 3 örnek gecikmeli geçirir', () => {
  const s = noise(1024, 0.5), out = run(createFilter('basic_eq_filter', SR, { low: 0, mid: 0, high: 0 }), s);
  for (let i = 100; i < 1024; i++) assert.ok(Math.abs(out[i] - s[i - 3]) < 1e-4);
});

test('3 bant EQ: her bant kendi frekansını kısar (OBS eq-filter.c karakteri)', () => {
  const drop = (band, f) => peakDb(run(createFilter('basic_eq_filter', SR, { [band]: -20 }), sine(SR, 0.5, f)), SR / 2) - mulToDb(0.5);
  assert.ok(drop('low', 50) < -10);
  assert.ok(drop('mid', 1000) < -12);
  assert.ok(drop('high', 10000) < -12);
  assert.ok(Math.abs(drop('low', 10000)) < 0.5);
});

test('gürültü kapısı: eşik altı kapanır, konuşma açar', () => {
  const g = createFilter('noise_gate_filter', SR, { open_threshold: -26, close_threshold: -32, attack_time: 25, hold_time: 200, release_time: 150 });
  const quiet = run(g, noise(SR, 0.005)); // ~-46 dB
  assert.ok(peakDb(quiet, SR / 2) < -90);
  const loud = run(g, sine(SR / 2, 0.5));
  assert.ok(Math.abs(peakDb(loud, SR / 4) - mulToDb(0.5)) < 0.1);
  const after = run(g, noise(SR, 0.005));
  // seviye yavaşça düşer (OBS decay), sonra hold 200 ms + release 150 ms
  assert.ok(peakDb(after.subarray(0, SR / 10)) > -50);
  assert.ok(peakDb(after.subarray(Math.round(0.8 * SR))) < -90);
});

test('kompresör: 0 dBFS, eşik -18, oran 10 -> ~ -16.2 dB', () => {
  const out = run(createFilter('compressor_filter', SR, { ratio: 10, threshold: -18, attack_time: 6, release_time: 60 }), sine(SR, 1));
  const p = peakDb(out, SR / 2);
  assert.ok(p > -18 && p < -14.5, `peak ${p}`);
});

test('limiter: tepe eşik civarında kalır', () => {
  const out = run(createFilter('limiter_filter', SR, { threshold: -6, release_time: 60 }), sine(SR, 1));
  assert.ok(peakDb(out, SR / 2) < -5.5);
});

test('expander: eşiğin 20 dB altındaki sinyal ~20 dB daha kısılır (oran 2)', () => {
  const amp = Math.pow(10, -60 / 20) * Math.SQRT2; // RMS ~ -60 dB
  const out = run(createFilter('expander_filter', SR, { ratio: 2, threshold: -40, knee_width: 0 }), sine(SR, amp));
  const drop = rmsDb(sine(SR, amp), SR / 2) - rmsDb(out, SR / 2);
  assert.ok(drop > 17 && drop < 23, `drop ${drop}`);
});

test('upward compressor: eşik altını yükseltir, sessizliği yükseltmez', () => {
  const amp = Math.pow(10, -40 / 20) * Math.SQRT2;
  const up = createFilter('upward_compressor_filter', SR, { ratio: 0.5, threshold: -20, knee_width: 0 });
  const gain = rmsDb(run(up, sine(SR, amp)), SR / 2) - rmsDb(sine(SR, amp), SR / 2);
  assert.ok(gain > 8 && gain < 12, `gain ${gain}`);
  const silent = run(createFilter('upward_compressor_filter', SR, {}), new Float32Array(SR));
  assert.equal(peakDb(silent), -Infinity);
});

test('Speex benzeri NS: sabit gürültüyü bastırır, sesi korur', () => {
  const ns = createFilter('noise_suppress_filter_v2', SR, { method: 'speex', suppress_level: -30 });
  const n = noise(SR * 2, 0.05), out = run(ns, n);
  assert.ok(rmsDb(n, SR) - rmsDb(out, SR) > 15);
  const tone = sine(SR / 2, 0.5), mix = tone.map((v, i) => v + n[i]);
  const outTone = run(ns, mix);
  assert.ok(rmsDb(outTone, SR / 4) > rmsDb(tone, SR / 4) - 3);
});

test('RNNoise: beyaz gürültüyü güçlü bastırır', async () => {
  const wasm = await loadRnnoise();
  const rn = createFilter('noise_suppress_filter_v2', SR, { method: 'rnnoise' }, wasm);
  const n = noise(SR * 2, 0.05), out = run(rn, n);
  assert.ok(rmsDb(n, SR) - rmsDb(out, SR) > 10, `rnnoise drop ${rmsDb(n, SR) - rmsDb(out, SR)}`);
});

// --- MicDeck'e özel filtreler ---
import { biquadMagDb, filterSections } from '../src/worklet/dsp.js';

test('alçak frekans kesici: 24 dB/oct, 80 Hz — 30 Hz kısılır, 1 kHz geçer', () => {
  const gain = (f) => peakDb(run(createFilter('highpass_filter', SR, { cutoff: 80, slope: '24' }), sine(SR, 0.5, f)), SR / 2) - mulToDb(0.5);
  assert.ok(gain(30) < -15, `30 Hz ${gain(30)}`);
  assert.ok(Math.abs(gain(1000)) < 0.5, `1 kHz ${gain(1000)}`);
  const g12 = peakDb(run(createFilter('highpass_filter', SR, { cutoff: 80, slope: '12' }), sine(SR, 0.5, 30)), SR / 2) - mulToDb(0.5);
  assert.ok(g12 > gain(30) + 5, '12 dB/oct daha yumuşak kesmeli');
});

test('parametrik EQ: düzken sesi değiştirmez, +6 dB tepe 1 kHz\'i ~6 dB yükseltir', () => {
  const flat = sine(4800, 0.3, 700), out = run(createFilter('parametric_eq_filter', SR, {}), flat.slice());
  for (let i = 0; i < flat.length; i++) assert.equal(out[i], flat[i]);
  const g = peakDb(run(createFilter('parametric_eq_filter', SR, { p1_freq: 1000, p1_gain: 6, p1_q: 1 }), sine(SR, 0.2, 1000)), SR / 2) - mulToDb(0.2);
  assert.ok(Math.abs(g - 6) < 0.3, `gain ${g}`);
  const secs = filterSections('parametric_eq_filter', { hs_freq: 8000, hs_gain: -6 }, SR);
  const hs = secs.reduce((a, c) => a + biquadMagDb(c, 16000, SR), 0);
  assert.ok(Math.abs(hs + 6) < 0.6, `yanıt eğrisi 16 kHz ${hs}`);
});

test('sibilans giderici: yüksek "s" tonunu kısar, kalın sesi bırakır, sessizken şeffaf', () => {
  const de = () => createFilter('deesser_filter', SR, { frequency: 6000, threshold: -30, reduction: 8 });
  const hi = peakDb(run(de(), sine(SR, 0.5, 8000)), SR / 2) - mulToDb(0.5);
  const lo = peakDb(run(de(), sine(SR, 0.5, 300)), SR / 2) - mulToDb(0.5);
  assert.ok(hi < -4 && hi > -9, `8 kHz ${hi}`);
  assert.ok(Math.abs(lo) < 0.5, `300 Hz ${lo}`);
  const quiet = sine(SR / 2, 0.005, 8000), q = run(de(), quiet.slice());
  assert.ok(Math.abs(peakDb(q, SR / 4) - peakDb(quiet, SR / 4)) < 0.3, 'eşik altında dokunmamalı');
});

test('RNNoise şiddeti %0: ses 480 örnek gecikmeyle aynen geçer', async () => {
  const wasm = await loadRnnoise();
  const s = noise(SR / 2, 0.1), out = run(createFilter('noise_suppress_filter_v2', SR, { method: 'rnnoise', intensity: 0 }, wasm), s.slice());
  for (let i = 1000; i < s.length; i += 37) assert.ok(Math.abs(out[i] - s[i - 480]) < 1e-6);
  const half = run(createFilter('noise_suppress_filter_v2', SR, { method: 'rnnoise', intensity: 50 }, wasm), s.slice());
  const full = run(createFilter('noise_suppress_filter_v2', SR, { method: 'rnnoise', intensity: 100 }, wasm), s.slice());
  assert.ok(rmsDb(half, SR / 4) > rmsDb(full, SR / 4) + 3, '%50 şiddet daha az bastırmalı');
});

// --- yankı giderici ve ses değiştirici ---
const goertzel = (a, f, from = 0) => {
  const w = 2 * Math.PI * f / SR, c = 2 * Math.cos(w); let s1 = 0, s2 = 0;
  for (let i = from; i < a.length; i++) { const s0 = a[i] + c * s1 - s2; s2 = s1; s1 = s0; }
  return s1 * s1 + s2 * s2 - c * s1 * s2;
};

test('yankı giderici: konuşmayı korur, geç yankı kuyruğunu bastırır', () => {
  // 4 döngü: 150 ms "konuşma" (gürültü) + 850 ms sönen yankı kuyruğu (T60 = 0.8 s, -6 dB'den başlar)
  const cyc = SR, n = cyc * 4, x = new Float32Array(n);
  for (let c = 0; c < 4; c++) for (let i = 0; i < cyc; i++) {
    const t = i / SR, j = c * cyc + i;
    x[j] = t < 0.15 ? 0.3 * rand() : 0.15 * Math.exp(-6.9 * (t - 0.15) / 0.8) * rand();
  }
  const y = run(createFilter('dereverb_filter', SR, { amount: 80, room: 0.8 }), x.slice());
  const lat = 256; // STFT gecikmesi
  const c0 = 3 * cyc; // son döngü
  const speech = (a, o) => rmsDb(a, c0 + o + 0.03 * SR, c0 + o + 0.14 * SR);
  const tail = (a, o) => rmsDb(a, c0 + o + 0.3 * SR, c0 + o + 0.6 * SR);
  const dS = speech(y, lat) - speech(x, 0), dT = tail(y, lat) - tail(x, 0);
  assert.ok(dS > -3, `konuşma ${dS.toFixed(1)} dB`);
  assert.ok(dT < -6, `kuyruk ${dT.toFixed(1)} dB`);
  const off = sine(4800, 0.3, 500);
  const same = run(createFilter('dereverb_filter', SR, { amount: 0 }), off.slice());
  for (let i = 0; i < off.length; i++) assert.equal(same[i], off[i]);
});

test('ses değiştirici: perde kaydırma ve efektler', () => {
  const vc = (params, sig) => run(createFilter('voice_changer_filter', SR, params), sig);
  const s300 = sine(SR, 0.4, 300);
  const up = vc({ pitch: 12 }, s300.slice()), down = vc({ pitch: -12 }, s300.slice());
  const from = SR / 5;
  assert.ok(goertzel(up, 600, from) > 20 * goertzel(up, 300, from), '+12 yarım ton -> 600 Hz');
  assert.ok(goertzel(down, 150, from) > 20 * goertzel(down, 300, from), '-12 yarım ton -> 150 Hz');
  assert.ok(Math.abs(rmsDb(up, from) - rmsDb(s300, from)) < 3, 'seviye korunur');
  const same = vc({ pitch: 0, effect: 'none' }, s300.slice());
  for (let i = 0; i < s300.length; i += 97) assert.equal(same[i], s300[i]);
  const radioLo = vc({ effect: 'radio' }, sine(SR / 2, 0.3, 100));
  assert.ok(rmsDb(radioLo, SR / 8) < rmsDb(sine(SR / 2, 0.3, 100), SR / 8) - 15, 'telsiz kalın sesi keser');
  const robot = vc({ effect: 'robot' }, sine(SR / 2, 0.3, 300));
  assert.ok(goertzel(robot, 245, SR / 8) > goertzel(robot, 300, SR / 8), 'robot: halka modülasyonu yan bantları');
  for (const v of robot) assert.ok(Number.isFinite(v) && Math.abs(v) < 2);
});
