import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildObsCollection } from '../src/obs-export.js';
import { parseObsCollection } from '../src/obs-import.js';
import { makeFilter } from '../src/filters.js';

const chain = [
  makeFilter('highpass_filter', 'Alçak kes'),
  makeFilter('noise_suppress_filter_v2', 'Gürültü', { method: 'rnnoise' }),
  makeFilter('noise_gate_filter', 'Kapı', { open_threshold: -30 }, false),
  makeFilter('compressor_filter', 'Sık', { ratio: 4 }),
  makeFilter('voice_changer_filter'),
];

test('OBS sahne koleksiyonu: mikrofon kaynağı + OBS filtreleri, MicDeck’e özgüler atlanır', () => {
  const { json, skipped } = buildObsCollection(chain, { name: 'MicDeck', platform: 'darwin' });
  assert.deepEqual(skipped, ['Alçak kes', chain[4].name]);
  const data = JSON.parse(json);
  assert.equal(data.name, 'MicDeck');
  const mic = data.sources.find((s) => s.id === 'coreaudio_input_capture');
  assert.equal(mic.settings.device_id, 'default');
  assert.deepEqual(mic.filters.map((f) => f.versioned_id), ['noise_suppress_filter_v2', 'noise_gate_filter', 'compressor_filter']);
  assert.equal(mic.filters[0].id, 'noise_suppress_filter');
  const scene = data.sources.find((s) => s.id === 'scene');
  assert.equal(scene.settings.items[0].name, mic.name);
});

test('dışa aktarılan koleksiyon içe aktarınca aynı zinciri verir', () => {
  const r = parseObsCollection(buildObsCollection(chain, { platform: 'win32' }).json);
  assert.equal(r.length, 1);
  assert.equal(r[0].isMic, true);
  assert.equal(r[0].kind, 'wasapi_input_capture');
  const strip = (f) => ({ type: f.type, name: f.name, enabled: f.enabled, params: f.params });
  assert.deepEqual(r[0].filters.map(strip), chain.slice(1, 4).map(strip));
});

test('Linux için pulse kaynağı', () => {
  const data = JSON.parse(buildObsCollection(chain, { platform: 'linux' }).json);
  assert.ok(data.sources.some((s) => s.id === 'pulse_input_capture'));
});
