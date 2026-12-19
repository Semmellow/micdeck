import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseObsCollection } from '../src/obs-import.js';

const sample = {
  name: 'Sahnem',
  AuxAudioDevice1: {
    id: 'coreaudio_input_capture', name: 'Mikrofon/Yardımcı',
    filters: [
      { id: 'noise_suppress_filter_v2', name: 'Gürültü Bastırma', enabled: true, settings: {} },
      { id: 'noise_gate_filter', name: 'Kapı', enabled: false, settings: { open_threshold: -30.0, sidechain_source: 'none' } },
      { id: 'compressor_filter', name: 'Sıkıştırıcı', settings: { ratio: 4.0 } },
      { id: 'vst_filter', name: 'ReaEQ', settings: { plugin_path: '/x.vst' } },
      { id: 'expander_filter', name: 'Kapı2', settings: { presets: 'gate' } },
    ],
  },
  DesktopAudioDevice1: { id: 'coreaudio_output_capture', name: 'Masaüstü Ses' },
  sources: [
    { id: 'wasapi_input_capture', name: 'Mikrofon/Yardımcı', filters: [] },
    { id: 'browser_source', name: 'Tarayıcı', filters: [{ id: 'color_filter', name: 'Renk', settings: {} }] },
    { id: 'ffmpeg_source', name: 'Müzik', filters: [{ id: 'gain_filter', name: 'Kazanç', settings: { db: -6 } },
      { id: 'noise_suppress_filter_v2', name: 'NV', settings: { method: 'denoiser' } },
      { id: 'noise_suppress_filter', name: 'Eski', settings: { suppress_level: -20 } }] },
  ],
};

test('mikrofon filtreleri OBS varsayılanlarıyla içe aktarılır', () => {
  const r = parseObsCollection(JSON.stringify(sample));
  assert.equal(r.length, 2);
  const mic = r[0];
  assert.equal(mic.source, 'Mikrofon/Yardımcı');
  assert.equal(mic.isMic, true);
  assert.deepEqual(mic.filters.map((f) => f.type), ['noise_suppress_filter_v2', 'noise_gate_filter', 'compressor_filter', 'expander_filter']);
  assert.equal(mic.filters[0].params.method, 'rnnoise');
  const gate = mic.filters[1];
  assert.equal(gate.enabled, false);
  assert.deepEqual(gate.params, { close_threshold: -32, open_threshold: -30, attack_time: 25, hold_time: 200, release_time: 150 });
  assert.equal(mic.filters[2].params.ratio, 4);
  assert.equal(mic.filters[2].params.threshold, -18);
  assert.equal(mic.filters[3].params.ratio, 10); // kapı ön ayarının varsayılanı
  assert.equal(mic.filters[3].params.release_time, 125);
  assert.deepEqual(mic.skipped, ['ReaEQ']);
});

test('eski Speex ve NVIDIA bastırma dönüştürülür, video filtreli kaynak atlanır', () => {
  const r = parseObsCollection(sample);
  const music = r.find((s) => s.source === 'Müzik');
  assert.equal(music.isMic, false);
  assert.equal(music.filters[0].params.db, -6);
  assert.equal(music.filters[1].params.method, 'rnnoise');
  assert.equal(music.notes.length, 1);
  assert.deepEqual([music.filters[2].params.method, music.filters[2].params.suppress_level], ['speex', -20]);
  assert.equal(r.some((s) => s.source === 'Tarayıcı'), false);
});

test('OBS’in kaydettiği versioned_id dikkate alınır (v2 bastırma Speex sanılmaz)', () => {
  const r = parseObsCollection({ sources: [{ id: 'wasapi_input_capture', name: 'Mic', filters: [
    { id: 'noise_suppress_filter', versioned_id: 'noise_suppress_filter_v2', name: 'NS', settings: {} },
  ] }] });
  assert.equal(r[0].filters[0].params.method, 'rnnoise');
});
