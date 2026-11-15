// Basit mod: 4 anlaşılır ayardan (gürültü temizleme, ses seviyesi, sustur, ses tonu) filtre zinciri üretir.
// Kimlikler sabittir; böylece bir ayar değişince ses motoru filtreleri (ör. RNNoise) sıfırlamadan günceller.

export const SIMPLE_DEFAULTS = Object.freeze({
  noise: 'strong',   // off | light | strong
  level: 0,          // dB, -12..+24
  gate: true,        // konuşmuyorken sustur
  gateOpen: -40,     // açılma eşiği (dB); kapanma = açılma - 6
  tone: 'natural',   // warm | natural | clear
  dereverb: false,   // oda yankısını azalt
  effect: 'none',    // none | deep | high | robot | radio
  compThreshold: -18,
});

export const LEVEL_RANGE = [-12, 24];
export const GATE_RANGE = [-70, -20];

// Hassasiyet kaydırıcısı (0..100) <-> açılma eşiği: hassasiyet arttıkça eşik düşer
export const sensToOpen = (s) => Math.round(GATE_RANGE[1] - (s / 100) * (GATE_RANGE[1] - GATE_RANGE[0]));
export const openToSens = (o) => Math.round(((GATE_RANGE[1] - o) / (GATE_RANGE[1] - GATE_RANGE[0])) * 100);

const EFFECTS = {
  none: null,
  deep: { pitch: -4, effect: 'none' },
  high: { pitch: 5, effect: 'none' },
  robot: { pitch: -2, effect: 'robot' },
  radio: { pitch: 0, effect: 'radio' },
};

const TONES = {
  warm: { ls_freq: 150, ls_gain: 3, p1_freq: 3000, p1_gain: -1.5, p1_q: 1, hs_freq: 8000, hs_gain: -2 },
  clear: { ls_freq: 120, ls_gain: -2, p1_freq: 300, p1_gain: -1.5, p1_q: 1, p2_freq: 3500, p2_gain: 3, p2_q: 0.8, hs_freq: 9000, hs_gain: 2 },
};

export function normalizeSimple(s) {
  const d = { ...SIMPLE_DEFAULTS, ...(s || {}) };
  if (!['off', 'light', 'strong'].includes(d.noise)) d.noise = SIMPLE_DEFAULTS.noise;
  if (!['warm', 'natural', 'clear'].includes(d.tone)) d.tone = SIMPLE_DEFAULTS.tone;
  if (!EFFECTS[d.effect]) d.effect = 'none';
  d.dereverb = !!d.dereverb;
  d.level = Math.min(LEVEL_RANGE[1], Math.max(LEVEL_RANGE[0], Number(d.level) || 0));
  d.gateOpen = Math.min(GATE_RANGE[1], Math.max(GATE_RANGE[0], Number(d.gateOpen) || SIMPLE_DEFAULTS.gateOpen));
  d.gate = !!d.gate;
  return d;
}

export function buildSimpleChain(settings, makeFilter) {
  const s = normalizeSimple(settings);
  const f = (id, type, params) => ({ ...makeFilter(type, undefined, params), id });
  const chain = [];
  if (s.level) chain.push(f('simple-gain', 'gain_filter', { db: s.level }));
  chain.push(f('simple-hpf', 'highpass_filter', { cutoff: 80, slope: '24' }));
  if (s.noise !== 'off') chain.push(f('simple-ns', 'noise_suppress_filter_v2', { method: 'rnnoise', intensity: s.noise === 'light' ? 70 : 100 }));
  if (s.dereverb) chain.push(f('simple-drv', 'dereverb_filter', { amount: 60, room: 0.6 }));
  if (s.gate) chain.push(f('simple-gate', 'noise_gate_filter', { open_threshold: s.gateOpen, close_threshold: s.gateOpen - 6 }));
  if (TONES[s.tone]) chain.push(f('simple-eq', 'parametric_eq_filter', TONES[s.tone]));
  if (s.tone === 'clear') chain.push(f('simple-ds', 'deesser_filter', { frequency: 6500, threshold: -30, reduction: 6 }));
  if (EFFECTS[s.effect]) chain.push(f('simple-vc', 'voice_changer_filter', EFFECTS[s.effect]));
  chain.push(f('simple-comp', 'compressor_filter', { ratio: 4, threshold: s.compThreshold, attack_time: 6, release_time: 60 }));
  chain.push(f('simple-lim', 'limiter_filter', { threshold: -1, release_time: 60 }));
  return chain;
}

// "Otomatik ayarla" sonucunu basit ayarlara işler
export function applyCalibrationSimple(settings, r) {
  return normalizeSimple({ ...settings, level: r.gainDb, gateOpen: r.open, compThreshold: r.compThreshold });
}
