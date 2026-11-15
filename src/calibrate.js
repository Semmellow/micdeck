// "Otomatik ayarla": sessizlik ve konuşma ölçümlerinden kazanç, gürültü kapısı ve sıkıştırıcı ayarlarını hesaplar.
// Girdiler: ~32 ms'lik pencerelerin tepe seviyeleri (dBFS), filtrelerden ÖNCE ölçülmüş.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function percentile(values, p) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return -Infinity;
  return v[Math.min(v.length - 1, Math.max(0, Math.round(p * (v.length - 1))))];
}

export const TARGET_PEAK = -12; // konuşma tepeleri bu seviyeye getirilir (dBFS)

// Döner: { ok: true, noise, speech, gainDb, close, open, compThreshold } ya da { ok: false, reason }
export function analyzeCalibration(noiseDb, speechDb) {
  const noise = Math.max(percentile(noiseDb, 0.9), -90); // sessizlikteki tipik tepe
  const speech = percentile(speechDb, 0.9);               // konuşmanın güçlü tepeleri
  if (!Number.isFinite(speech) || speech < -70) return { ok: false, reason: 'noSpeech', noise, speech };
  const gap = speech - noise;
  if (gap < 10) return { ok: false, reason: 'lowGap', noise, speech };
  const gainDb = Math.round(clamp(TARGET_PEAK - speech, 0, 24));
  const n = noise + gainDb;
  const open = Math.round(n + gap * 0.5);
  return {
    ok: true, noise, speech, gainDb,
    close: Math.min(Math.round(n + gap * 0.35), open - 3), // kapı titremesin: en az 3 dB fark
    open,
    compThreshold: Math.round(clamp(speech + gainDb - 8, -40, -6)),
  };
}

// Sonucu zincire uygular (yeni dizi döner). Otomatik kazanç filtresi `auto: 'gain'` ile işaretlenir ve zincirin başına konur.
export function applyCalibration(chain, r, { makeFilter, gainName, gateName }) {
  const out = chain.map((f) => ({ ...f, params: { ...f.params } }));
  const gi = out.findIndex((f) => f.auto === 'gain');
  if (r.gainDb >= 1) {
    if (gi >= 0) out[gi].params.db = r.gainDb;
    else out.unshift({ ...makeFilter('gain_filter', gainName, { db: r.gainDb }), auto: 'gain' });
  } else if (gi >= 0) out.splice(gi, 1);

  const gates = out.filter((f) => f.type === 'noise_gate_filter');
  if (gates.length) for (const g of gates) Object.assign(g.params, { close_threshold: r.close, open_threshold: r.open });
  else {
    // kapı yoksa gürültü bastırmanın (ya da kazancın) hemen arkasına ekle
    let at = out.map((f) => f.type).lastIndexOf('noise_suppress_filter_v2');
    if (at < 0) at = out.findIndex((f) => f.auto === 'gain');
    out.splice(at + 1, 0, makeFilter('noise_gate_filter', gateName, { close_threshold: r.close, open_threshold: r.open }));
  }
  const comp = out.find((f) => f.type === 'compressor_filter');
  if (comp) comp.params.threshold = r.compThreshold;
  return out;
}
