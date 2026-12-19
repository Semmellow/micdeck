// OBS ses filtrelerinin katalogu: OBS kimlikleri, ayar anahtarları, aralıklar ve varsayılanlar.
// Ayar anahtarları OBS'in sahne koleksiyonu JSON'undakilerle birebir aynıdır. Adlar: {tr, en} (en = OBS'teki ad).
import { L } from './i18n.js';

const tx = (tr, en) => ({ tr, en });
const num = (key, label, min, max, step, def, unit = '') => ({ key, label, kind: 'num', min, max, step, def, unit });
const sel = (key, label, options, def) => ({ key, label, kind: 'sel', options, def });

export const FILTER_TYPES = {
  noise_suppress_filter_v2: {
    desc: tx('Klavye, fan, klima gibi sürekli arka plan seslerini siler.', 'Removes steady background noise like keyboards, fans and AC.'),
    name: tx('Gürültü Bastırma', 'Noise Suppression'),
    params: [
      sel('method', tx('Yöntem', 'Method'), [
        ['rnnoise', tx('RNNoise (iyi kalite, daha fazla CPU)', 'RNNoise (good quality, more CPU usage)')],
        ['speex', tx('Speex benzeri (düşük CPU, düşük kalite)', 'Speex-like (low CPU usage, lower quality)')],
      ], 'rnnoise'),
      { ...num('suppress_level', tx('Bastırma Seviyesi', 'Suppression Level'), -60, 0, 1, -30, 'dB'), showIf: { method: 'speex' } },
      { ...num('intensity', tx('Bastırma Şiddeti', 'Intensity'), 0, 100, 1, 100, '%'), showIf: { method: 'rnnoise' } },
    ],
  },
  noise_gate_filter: {
    desc: tx('Konuşmadığında mikrofonu kapatır; sessizlikteki fısıltıyı keser.', "Mutes the mic when you're not talking, cutting the hiss between words."),
    name: tx('Gürültü Kapısı', 'Noise Gate'),
    params: [
      num('close_threshold', tx('Kapanma Eşiği', 'Close Threshold'), -96, 0, 1, -32, 'dB'),
      num('open_threshold', tx('Açılma Eşiği', 'Open Threshold'), -96, 0, 1, -26, 'dB'),
      num('attack_time', tx('Saldırı Süresi', 'Attack Time'), 0, 10000, 1, 25, 'ms'),
      num('hold_time', tx('Bekleme Süresi', 'Hold Time'), 0, 10000, 1, 200, 'ms'),
      num('release_time', tx('Bırakma Süresi', 'Release Time'), 0, 10000, 1, 150, 'ms'),
    ],
  },
  compressor_filter: {
    desc: tx('Yüksek sesleri bastırıp sesini dengeler; bağırınca patlamaz.', "Evens out your volume so loud moments don't blast."),
    name: tx('Sıkıştırıcı', 'Compressor'),
    params: [
      num('ratio', tx('Oran', 'Ratio'), 1, 32, 0.5, 10, ':1'),
      num('threshold', tx('Eşik', 'Threshold'), -60, 0, 1, -18, 'dB'),
      num('attack_time', tx('Saldırı', 'Attack'), 1, 500, 1, 6, 'ms'),
      num('release_time', tx('Bırakma', 'Release'), 1, 1000, 1, 60, 'ms'),
      num('output_gain', tx('Çıkış Kazancı', 'Output Gain'), -32, 32, 1, 0, 'dB'),
    ],
  },
  limiter_filter: {
    desc: tx('Sesin belirlenen seviyeyi asla aşmamasını sağlar.', 'Makes sure your audio never goes above a set level.'),
    name: tx('Sınırlayıcı', 'Limiter'),
    params: [
      num('threshold', tx('Eşik', 'Threshold'), -60, 0, 1, -6, 'dB'),
      num('release_time', tx('Bırakma', 'Release'), 1, 1000, 1, 60, 'ms'),
    ],
  },
  expander_filter: {
    desc: tx('Kısık sesleri daha da kısar; kapıdan daha yumuşak çalışır.', 'Makes quiet sounds quieter; a gentler alternative to the gate.'),
    name: tx('Genişletici', 'Expander'),
    params: [
      sel('presets', tx('Ön Ayarlar', 'Presets'), [['expander', tx('Genişletici', 'Expander')], ['gate', tx('Kapı', 'Gate')]], 'expander'),
      num('ratio', tx('Oran', 'Ratio'), 1, 20, 0.1, 2, ':1'),
      num('threshold', tx('Eşik', 'Threshold'), -60, 0, 0.1, -40, 'dB'),
      num('attack_time', tx('Saldırı', 'Attack'), 1, 100, 1, 10, 'ms'),
      num('release_time', tx('Bırakma', 'Release'), 1, 1000, 1, 50, 'ms'),
      num('output_gain', tx('Çıkış Kazancı', 'Output Gain'), -32, 32, 0.1, 0, 'dB'),
      num('knee_width', tx('Diz Genişliği', 'Knee Width'), 0, 20, 1, 10, 'dB'),
      sel('detector', tx('Algılama', 'Detection'), [['RMS', 'RMS'], ['peak', tx('Tepe', 'Peak')]], 'RMS'),
    ],
    // OBS'te ön ayar değişince oran ve bırakma varsayılanları değişir
    presetDefaults: { expander: { ratio: 2, release_time: 50 }, gate: { ratio: 10, release_time: 125 } },
  },
  upward_compressor_filter: {
    desc: tx('Kısık sesleri yükseltir; fısıltılar daha duyulur olur.', 'Lifts quiet sounds so soft speech is easier to hear.'),
    name: tx('Yukarı Doğru Sıkıştırıcı', 'Upward Compressor'),
    params: [
      num('ratio', tx('Oran', 'Ratio'), 0, 1, 0.01, 0.5, ':1'),
      num('threshold', tx('Eşik', 'Threshold'), -60, 0, 0.1, -20, 'dB'),
      num('attack_time', tx('Saldırı', 'Attack'), 1, 100, 1, 10, 'ms'),
      num('release_time', tx('Bırakma', 'Release'), 1, 1000, 1, 50, 'ms'),
      num('output_gain', tx('Çıkış Kazancı', 'Output Gain'), -32, 32, 0.1, 0, 'dB'),
      num('knee_width', tx('Diz Genişliği', 'Knee Width'), 0, 20, 1, 10, 'dB'),
    ],
  },
  basic_eq_filter: {
    desc: tx('Bas, orta ve tizi ayrı ayrı ayarlar.', 'Adjusts bass, mids and treble separately.'),
    name: tx('3 Bantlı Ekolayzır', '3-Band Equalizer'),
    params: [
      num('low', tx('Düşük', 'Low'), -20, 20, 0.1, 0, 'dB'),
      num('mid', tx('Orta', 'Mid'), -20, 20, 0.1, 0, 'dB'),
      num('high', tx('Yüksek', 'High'), -20, 20, 0.1, 0, 'dB'),
    ],
  },
  gain_filter: {
    desc: tx('Mikrofonun ses seviyesini yükseltir ya da düşürür.', 'Makes your microphone louder or quieter.'),
    name: tx('Kazanç', 'Gain'),
    params: [num('db', tx('Kazanç', 'Gain'), -30, 30, 0.1, 0, 'dB')],
  },
  invert_polarity_filter: {
    desc: tx('Ses dalgasını ters çevirir; nadiren gerekir.', 'Flips the waveform; rarely needed.'),
    name: tx('Polariteyi Ters Çevir', 'Invert Polarity'),
    params: [],
  },

  // --- MicDeck'e özel filtreler (OBS'te yok) ---
  highpass_filter: {
    desc: tx('Uğultuyu, masa darbelerini ve rüzgâr gürültüsünü keser.', 'Cuts rumble, desk thumps and wind noise.'),
    name: tx('Alçak Frekans Kesici', 'High-Pass Filter'),
    params: [
      { ...num('cutoff', tx('Kesim Frekansı', 'Cutoff'), 20, 400, 1, 80, 'Hz'), log: true },
      sel('slope', tx('Eğim', 'Slope'), [['12', '12 dB/oct'], ['24', '24 dB/oct']], '24'),
    ],
  },
  deesser_filter: {
    desc: tx('Sert "s" ve "ş" seslerini yumuşatır.', 'Softens harsh "s" and "sh" sounds.'),
    name: tx('Sibilans Giderici', 'De-esser'),
    params: [
      { ...num('frequency', tx('Frekans', 'Frequency'), 3000, 10000, 100, 6000, 'Hz'), log: true },
      num('threshold', tx('Eşik', 'Threshold'), -60, 0, 1, -30, 'dB'),
      num('reduction', tx('En Fazla Kısma', 'Max Reduction'), 0, 20, 1, 8, 'dB'),
    ],
  },
  dereverb_filter: {
    desc: tx('Oda yankısını azaltır; boş ya da sert duvarlı odada sesin daha yakından gelir.', 'Reduces room echo, so you sound closer in an empty or hard-walled room.'),
    name: tx('Yankı Giderici', 'De-reverb'),
    params: [
      num('amount', tx('Şiddet', 'Amount'), 0, 100, 1, 60, '%'),
      num('room', tx('Yankı Süresi', 'Reverb Time'), 0.2, 2, 0.1, 0.6, 's'),
    ],
  },
  voice_changer_filter: {
    desc: tx('Sesini kalınlaştırır ya da inceltir; robot ve telsiz efektleri ekler.', 'Makes your voice deeper or higher, and adds robot and radio effects.'),
    name: tx('Ses Değiştirici', 'Voice Changer'),
    params: [
      num('pitch', tx('Perde (yarım ton)', 'Pitch (semitones)'), -12, 12, 1, 0, ''),
      sel('effect', tx('Efekt', 'Effect'), [['none', tx('Yok', 'None')], ['robot', tx('Robot', 'Robot')], ['radio', tx('Telsiz', 'Radio')]], 'none'),
    ],
  },
  parametric_eq_filter: {
    desc: tx('Sesin tonunu frekans frekans ince ayarlar.', 'Fine-tunes the tone of your voice band by band.'),
    name: tx('Parametrik Ekolayzır', 'Parametric Equalizer'),
    params: [
      { ...num('ls_freq', tx('Alt Raf Frekansı', 'Low Shelf Freq'), 20, 500, 1, 120, 'Hz'), log: true },
      num('ls_gain', tx('Alt Raf Kazancı', 'Low Shelf Gain'), -15, 15, 0.5, 0, 'dB'),
      { ...num('p1_freq', tx('Bant 1 Frekansı', 'Band 1 Freq'), 50, 5000, 1, 400, 'Hz'), log: true },
      num('p1_gain', tx('Bant 1 Kazancı', 'Band 1 Gain'), -15, 15, 0.5, 0, 'dB'),
      num('p1_q', tx('Bant 1 Genişliği (Q)', 'Band 1 Q'), 0.2, 10, 0.1, 1, ''),
      { ...num('p2_freq', tx('Bant 2 Frekansı', 'Band 2 Freq'), 200, 12000, 10, 2500, 'Hz'), log: true },
      num('p2_gain', tx('Bant 2 Kazancı', 'Band 2 Gain'), -15, 15, 0.5, 0, 'dB'),
      num('p2_q', tx('Bant 2 Genişliği (Q)', 'Band 2 Q'), 0.2, 10, 0.1, 1, ''),
      { ...num('hs_freq', tx('Üst Raf Frekansı', 'High Shelf Freq'), 2000, 16000, 10, 8000, 'Hz'), log: true },
      num('hs_gain', tx('Üst Raf Kazancı', 'High Shelf Gain'), -15, 15, 0.5, 0, 'dB'),
    ],
  },
};

// OBS'teki "+" menüsünün sırası
export const ADD_MENU_ORDER = [
  'compressor_filter', 'expander_filter', 'gain_filter', 'invert_polarity_filter', 'limiter_filter',
  'noise_gate_filter', 'noise_suppress_filter_v2', 'basic_eq_filter', 'upward_compressor_filter',
  // MicDeck'e özel
  'highpass_filter', 'deesser_filter', 'parametric_eq_filter', 'dereverb_filter', 'voice_changer_filter',
];
export const EXTRA_TYPES = new Set(['highpass_filter', 'deesser_filter', 'parametric_eq_filter', 'dereverb_filter', 'voice_changer_filter']);

export const typeName = (type) => L(FILTER_TYPES[type].name);

export function defaultParams(type, overrides = {}) {
  const p = {};
  for (const d of FILTER_TYPES[type].params) p[d.key] = d.def;
  const preset = overrides.presets ?? p.presets;
  Object.assign(p, FILTER_TYPES[type].presetDefaults?.[preset]);
  return { ...p, ...overrides };
}

let counter = 0;
export const newId = () => `f${Date.now().toString(36)}${(counter++).toString(36)}`;

export const typeDesc = (type) => L(FILTER_TYPES[type]?.desc || '');

export function makeFilter(type, name, overrides = {}, enabled = true) {
  return { id: newId(), type, name: name || typeName(type), enabled, params: defaultParams(type, overrides) };
}

// Zincirde aynı isim varsa OBS gibi "Ad 2", "Ad 3"...
export function uniqueName(chain, base) {
  const names = new Set(chain.map((f) => f.name));
  if (!names.has(base)) return base;
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
}

// Dil değişince: varsayılan adı değiştirilmemiş filtreleri yeni dile çevir ("Gürültü Kapısı 2" -> "Noise Gate 2")
export function translateDefaultName(f) {
  const names = Object.values(FILTER_TYPES[f.type].name);
  const m = /^(.*?)( \d+)?$/.exec(f.name);
  return m && names.includes(m[1]) ? typeName(f.type) + (m[2] || '') : f.name;
}

// Worklet'in bildirdiği hatalar öncekiyle aynı mı? Aynıysa paneli yeniden çizme (sürüklenen kaydırıcı kopmasın)
export function sameErrors(prev, errors) {
  return Object.keys(prev).length === errors.length && errors.every((e) => prev[e.id] === e.message);
}
