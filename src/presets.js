// Ön ayarlar: hazır filtre zincirleri + kullanıcının kaydettikleri. Dışa/içe aktarma dosya biçimi: { micdeck: 1, name, chain }.
import { FILTER_TYPES, makeFilter } from './filters.js';

const f = (type, params) => makeFilter(type, undefined, params);

export const BUILTIN_PRESETS = [
  {
    id: 'builtin:chat', name: { tr: 'Discord / Sohbet', en: 'Discord / Chat' },
    chain: () => [
      f('noise_suppress_filter_v2'), f('noise_gate_filter'),
      f('compressor_filter', { ratio: 4, threshold: -20, attack_time: 6, release_time: 60, output_gain: 4 }),
      f('limiter_filter', { threshold: -1 }),
    ],
  },
  {
    id: 'builtin:stream', name: { tr: 'Yayın / Kayıt', en: 'Streaming / Recording' },
    chain: () => [
      f('noise_suppress_filter_v2'), f('noise_gate_filter'),
      f('basic_eq_filter', { low: -2, mid: 0, high: 2 }),
      f('compressor_filter', { ratio: 6, threshold: -22, attack_time: 6, release_time: 80, output_gain: 6 }),
      f('limiter_filter', { threshold: -1 }),
    ],
  },
  {
    id: 'builtin:podcast', name: { tr: 'Podcast', en: 'Podcast' },
    chain: () => [
      f('noise_suppress_filter_v2'), f('expander_filter', { presets: 'gate', threshold: -45 }),
      f('basic_eq_filter', { low: 2, mid: -1, high: 2 }),
      f('compressor_filter', { ratio: 3, threshold: -24, attack_time: 10, release_time: 120, output_gain: 6 }),
      f('limiter_filter', { threshold: -1 }),
    ],
  },
  {
    id: 'builtin:ns', name: { tr: 'Sadece gürültü bastırma', en: 'Noise suppression only' },
    chain: () => [f('noise_suppress_filter_v2')],
  },
];

export function exportPreset(name, chain) {
  return JSON.stringify({
    micdeck: 1, name,
    chain: chain.map(({ type, name: n, enabled, params }) => ({ type, name: n, enabled, params })),
  }, null, 2);
}

// Geçersiz dosyada hata fırlatır. Bilinmeyen filtre türleri atlanır, ayarlar varsayılanlarla tamamlanır.
export function parsePreset(text) {
  const d = typeof text === 'string' ? JSON.parse(text) : text;
  if (!d || (d.micdeck !== 1 && d.mikfx !== 1) || !Array.isArray(d.chain)) throw new Error('not a MicDeck preset'); // mikfx: eski ad
  const chain = d.chain
    .filter((x) => x && FILTER_TYPES[x.type])
    .map((x) => {
      const known = {};
      for (const p of FILTER_TYPES[x.type].params) if (x.params?.[p.key] !== undefined) known[p.key] = x.params[p.key];
      return makeFilter(x.type, typeof x.name === 'string' ? x.name.slice(0, 60) : undefined, known, x.enabled !== false);
    });
  if (!chain.length) throw new Error('empty preset');
  return { name: String(d.name || 'Preset').slice(0, 60), chain };
}

// Kayıtlı bir zinciri yeni kimliklerle kopyalar (ön ayar uygularken/kaydederken ortak nesne paylaşılmasın)
export const cloneChain = (chain) => chain.map((x) => ({ ...makeFilter(x.type, x.name, x.params, x.enabled), ...(x.auto ? { auto: x.auto } : {}) }));
