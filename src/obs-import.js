// OBS sahne koleksiyonu JSON'undan (obs-studio/basic/scenes/*.json) ses filtrelerini okur.
// OBS ayar dosyasına yalnızca varsayılandan farklı değerleri yazar; eksikler OBS varsayılanlarıyla doldurulur.
import { FILTER_TYPES, makeFilter } from './filters.js';

const MIC_KINDS = new Set(['coreaudio_input_capture', 'wasapi_input_capture', 'pulse_input_capture', 'alsa_input_capture', 'jack_input_client']);
const GLOBAL_AUDIO_KEYS = ['AuxAudioDevice1', 'AuxAudioDevice2', 'AuxAudioDevice3', 'AuxAudioDevice4', 'DesktopAudioDevice1', 'DesktopAudioDevice2'];

function convertFilter(f) {
  let type = f.versioned_id || f.id, settings = { ...(f.settings || {}) }, note = null;
  if (type === 'noise_suppress_filter') { type = 'noise_suppress_filter_v2'; settings.method = 'speex'; }
  if (type === 'noise_suppress_filter_v2' && settings.method === 'denoiser') {
    settings.method = 'rnnoise'; note = 'nvidia'; // arayüzde çevrilir: imp.note.nvidia
  }
  const spec = FILTER_TYPES[type];
  if (!spec) return { skipped: f.name || f.id };
  const known = {};
  for (const d of spec.params) if (settings[d.key] !== undefined) known[d.key] = settings[d.key];
  return { filter: makeFilter(type, f.name, known, f.enabled !== false), note };
}

// Döner: [{ source, kind, isMic, filters: [zincir öğesi], skipped: [ad], notes: [kod] }]
export function parseObsCollection(data) {
  if (typeof data === 'string') data = JSON.parse(data);
  const list = [];
  for (const k of GLOBAL_AUDIO_KEYS) if (data[k] && typeof data[k] === 'object') list.push(data[k]);
  if (Array.isArray(data.sources)) list.push(...data.sources);

  const seen = new Set(), out = [];
  for (const src of list) {
    if (!src || !Array.isArray(src.filters) || !src.filters.length || seen.has(src.name)) continue;
    seen.add(src.name);
    const filters = [], skipped = [], notes = [];
    for (const f of src.filters) {
      const r = convertFilter(f);
      if (r.filter) filters.push(r.filter); else skipped.push(r.skipped);
      if (r.note) notes.push(r.note);
    }
    if (!filters.length) continue;
    out.push({ source: src.name, kind: src.id, isMic: MIC_KINDS.has(src.id), filters, skipped, notes });
  }
  return out.sort((a, b) => b.isMic - a.isMic);
}
