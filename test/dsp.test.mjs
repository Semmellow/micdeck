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
