import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSimpleChain, normalizeSimple, sensToOpen, openToSens, applyCalibrationSimple, SIMPLE_DEFAULTS } from '../src/simple.js';
import { makeFilter } from '../src/filters.js';
import { createFilter } from '../src/worklet/dsp.js';

const types = (c) => c.map((f) => f.type);

test('basit mod: varsayılan zincir ve sıra', () => {
  const c = buildSimpleChain(SIMPLE_DEFAULTS, makeFilter);
  assert.deepEqual(types(c), ['highpass_filter', 'noise_suppress_filter_v2', 'noise_gate_filter', 'compressor_filter', 'limiter_filter']);
  const gate = c.find((f) => f.type === 'noise_gate_filter').params;
  assert.equal(gate.close_threshold, gate.open_threshold - 6);
  // her filtre ses motorunda gerçekten oluşturulabilmeli (RNNoise hariç: wasm gerektirir)
  for (const f of c) if (f.type !== 'noise_suppress_filter_v2') createFilter(f.type, 48000, f.params);
});

test('basit mod: ayarlar zinciri değiştirir, kimlikler sabit kalır', () => {
  const a = buildSimpleChain({ noise: 'light', level: 6, gate: false, tone: 'clear' }, makeFilter);
  assert.deepEqual(types(a), ['gain_filter', 'highpass_filter', 'noise_suppress_filter_v2', 'parametric_eq_filter', 'deesser_filter', 'compressor_filter', 'limiter_filter']);
  assert.equal(a[0].params.db, 6);
  assert.equal(a.find((f) => f.type === 'noise_suppress_filter_v2').params.intensity, 70);
  const b = buildSimpleChain({ noise: 'off', tone: 'warm' }, makeFilter);
  assert.ok(!types(b).includes('noise_suppress_filter_v2'));
  assert.ok(!types(b).includes('deesser_filter'));
  assert.equal(b.find((f) => f.type === 'parametric_eq_filter').params.ls_gain, 3);
  assert.deepEqual(buildSimpleChain({}, makeFilter).map((f) => f.id), buildSimpleChain({}, makeFilter).map((f) => f.id));
});

test('basit mod: geçersiz değerler düzeltilir; hassasiyet dönüşümü', () => {
  const s = normalizeSimple({ noise: 'max', tone: 'x', level: 99, gateOpen: -200 });
  assert.equal(s.noise, 'strong'); assert.equal(s.tone, 'natural'); assert.equal(s.level, 24); assert.equal(s.gateOpen, -70);
  assert.equal(sensToOpen(0), -20); assert.equal(sensToOpen(100), -70);
  for (const o of [-20, -40, -55, -70]) assert.equal(sensToOpen(openToSens(o)), o);
});

test('basit mod: otomatik ayar sonucu işlenir', () => {
  const s = applyCalibrationSimple(SIMPLE_DEFAULTS, { gainDb: 9, open: -44, close: -50, compThreshold: -20 });
  assert.equal(s.level, 9); assert.equal(s.gateOpen, -44); assert.equal(s.compThreshold, -20); assert.equal(s.noise, 'strong');
});

test('basit mod: yankı azaltma ve ses efekti', () => {
  const c = buildSimpleChain({ dereverb: true, effect: 'robot' }, makeFilter);
  assert.deepEqual(types(c), ['highpass_filter', 'noise_suppress_filter_v2', 'dereverb_filter', 'noise_gate_filter', 'voice_changer_filter', 'compressor_filter', 'limiter_filter']);
  assert.equal(c.find((f) => f.type === 'voice_changer_filter').params.effect, 'robot');
  assert.equal(buildSimpleChain({ effect: 'deep' }, makeFilter).find((f) => f.type === 'voice_changer_filter').params.pitch, -4);
  assert.equal(normalizeSimple({ effect: 'alien' }).effect, 'none');
  for (const f of c) if (f.type !== 'noise_suppress_filter_v2') createFilter(f.type, 48000, f.params);
});
