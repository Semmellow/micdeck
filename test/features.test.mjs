import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeCalibration, applyCalibration, percentile } from '../src/calibrate.js';
import { BUILTIN_PRESETS, exportPreset, parsePreset, cloneChain } from '../src/presets.js';
import { compareVersions, pickAsset, findUpdate } from '../src/update.js';
import { makeFilter, FILTER_TYPES, sameErrors } from '../src/filters.js';

const opts = { makeFilter, gainName: 'Gain (auto)', gateName: 'Noise Gate' };
const fill = (n, v, jitter = 2) => Array.from({ length: n }, (_, i) => v + ((i % 5) - 2) * jitter / 2);

test('percentile', () => {
  assert.equal(percentile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(percentile([-Infinity, -40, -30], 0.9), -30);
  assert.equal(percentile([], 0.5), -Infinity);
});

test('kalibrasyon: kısık mikrofon (konuşma -38, gürültü -52) -> kazanç ve uygun eşikler', () => {
  const r = analyzeCalibration(fill(90, -52), fill(90, -38));
  assert.equal(r.ok, true);
  assert.ok(r.gainDb >= 24 && r.gainDb <= 28, `gain ${r.gainDb}`); // -38'i -12'ye: 26 dB değil, en fazla 24
  assert.equal(r.gainDb, 24);
  const speechAfter = r.speech + r.gainDb, noiseAfter = r.noise + r.gainDb;
  assert.ok(r.close > noiseAfter && r.open > r.close && r.open < speechAfter - 4, JSON.stringify(r));
  assert.ok(r.compThreshold < speechAfter && r.compThreshold >= -40);
});

test('kalibrasyon: güçlü mikrofonda kazanç eklenmez', () => {
  const r = analyzeCalibration(fill(90, -60), fill(90, -8));
  assert.equal(r.ok, true);
  assert.equal(r.gainDb, 0);
  assert.ok(r.open > -60 && r.open < -20);
});

test('kalibrasyon: konuşma yok / fark çok az -> hata nedeni', () => {
  assert.equal(analyzeCalibration(fill(90, -60), fill(90, -95)).reason, 'noSpeech');
  assert.equal(analyzeCalibration(fill(90, -40), fill(90, -35)).reason, 'lowGap');
});

test('kalibrasyonu zincire uygula: kazanç başa eklenir, kapı ve sıkıştırıcı güncellenir, tekrar uygulamada çoğalmaz', () => {
  const chain = [makeFilter('noise_suppress_filter_v2'), makeFilter('noise_gate_filter'), makeFilter('compressor_filter')];
  const r = { gainDb: 12, close: -40, open: -34, compThreshold: -20 };
  const a = applyCalibration(chain, r, opts);
  assert.deepEqual(a.map((f) => f.type), ['gain_filter', 'noise_suppress_filter_v2', 'noise_gate_filter', 'compressor_filter']);
  assert.equal(a[0].params.db, 12);
  assert.equal(a[2].params.open_threshold, -34);
  assert.equal(a[3].params.threshold, -20);
  assert.equal(chain[1].params.open_threshold, -26, 'orijinal zincir değişmemeli');
  const b = applyCalibration(a, { ...r, gainDb: 6 }, opts);
  assert.equal(b.filter((f) => f.auto === 'gain').length, 1);
  assert.equal(b[0].params.db, 6);
  const c = applyCalibration(b, { ...r, gainDb: 0 }, opts);
  assert.equal(c.some((f) => f.auto === 'gain'), false, 'kazanç gerekmiyorsa otomatik kazanç kaldırılır');
});

test('kalibrasyon: kapı yoksa gürültü bastırmanın arkasına eklenir', () => {
  const chain = [makeFilter('noise_suppress_filter_v2'), makeFilter('limiter_filter')];
  const a = applyCalibration(chain, { gainDb: 0, close: -50, open: -44, compThreshold: -20 }, opts);
  assert.deepEqual(a.map((f) => f.type), ['noise_suppress_filter_v2', 'noise_gate_filter', 'limiter_filter']);
});

test('hazır ön ayarlar geçerli filtrelerden oluşur', () => {
  for (const p of BUILTIN_PRESETS) {
    const chain = p.chain();
    assert.ok(chain.length > 0 && chain.every((f) => FILTER_TYPES[f.type]), p.id);
    assert.ok(p.name.tr && p.name.en);
  }
});

test('ön ayar dışa/içe aktarma: gidiş-dönüş, yeni kimlikler, bilinmeyen tür atlanır', () => {
  const chain = BUILTIN_PRESETS[2].chain();
  const json = exportPreset('Benim podcast', chain);
  const back = parsePreset(json);
  assert.equal(back.name, 'Benim podcast');
  assert.deepEqual(back.chain.map((f) => [f.type, f.params]), chain.map((f) => [f.type, f.params]));
  assert.notEqual(back.chain[0].id, chain[0].id);
  const withBad = JSON.parse(json); withBad.chain.push({ type: 'vst_filter', params: {} });
  assert.equal(parsePreset(withBad).chain.length, chain.length);
  assert.throws(() => parsePreset('{"foo":1}'));
  assert.throws(() => parsePreset({ micdeck: 1, chain: [] }));
});

test('cloneChain yeni kimlik verir, otomatik kazanç işaretini korur', () => {
  const src = [{ ...makeFilter('gain_filter', 'G', { db: 5 }), auto: 'gain' }];
  const c = cloneChain(src);
  assert.notEqual(c[0].id, src[0].id);
  assert.equal(c[0].auto, 'gain');
  assert.equal(c[0].params.db, 5);
});

test('sürüm karşılaştırma ve indirme dosyası seçimi', () => {
  assert.equal(compareVersions('v1.10.0', '1.9.3'), 1);
  assert.equal(compareVersions('1.2.0', 'v1.2.0'), 0);
  assert.equal(compareVersions('1.1.9', '1.2.0'), -1);
  const assets = ['MicDeck-1.3.0-mac-arm64.dmg', 'MicDeck-1.3.0-mac-x64.dmg', 'MicDeck-Setup-1.3.0.exe']
    .map((name) => ({ name, browser_download_url: 'https://dl/' + name }));
  assert.equal(pickAsset(assets, 'darwin', 'arm64').name, 'MicDeck-1.3.0-mac-arm64.dmg');
  assert.equal(pickAsset(assets, 'darwin', 'x64').name, 'MicDeck-1.3.0-mac-x64.dmg');
  assert.equal(pickAsset(assets, 'win32', 'x64').name, 'MicDeck-Setup-1.3.0.exe');
  const rel = { tag_name: 'v1.3.0', html_url: 'https://gh/rel', assets };
  assert.deepEqual(findUpdate(rel, '1.2.0', 'win32', 'x64'), { version: '1.3.0', url: 'https://dl/MicDeck-Setup-1.3.0.exe', page: 'https://gh/rel' });
  assert.equal(findUpdate(rel, '1.3.0', 'win32', 'x64'), null);
  assert.equal(findUpdate({ ...rel, prerelease: true }, '1.2.0', 'win32', 'x64'), null);
  assert.equal(findUpdate(rel, '1.2.0', 'linux', 'x64').url, 'https://gh/rel');
});

test('sameErrors: yalnız hata kümesi değişince yeniden çizim gerekir', () => {
  assert.equal(sameErrors({}, []), true);
  assert.equal(sameErrors({ a: 'x' }, [{ id: 'a', message: 'x' }]), true);
  assert.equal(sameErrors({}, [{ id: 'a', message: 'x' }]), false); // yeni hata
  assert.equal(sameErrors({ a: 'x' }, []), false); // hata kalktı
  assert.equal(sameErrors({ a: 'x' }, [{ id: 'a', message: 'y' }]), false); // mesaj değişti
  assert.equal(sameErrors({ a: 'x' }, [{ id: 'b', message: 'x' }]), false); // başka filtre
});
