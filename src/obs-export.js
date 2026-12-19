// MicDeck zincirini OBS sahne koleksiyonu JSON'una çevirir (OBS: Sahne Koleksiyonu → İçe Aktar).
// Yeni koleksiyon tek bir mikrofon kaynağı ve onu içeren tek sahneden oluşur; OBS'in mevcut sahnelerine dokunulmaz.
import { FILTER_TYPES, EXTRA_TYPES } from './filters.js';

const MIC_KIND = { darwin: 'coreaudio_input_capture', win32: 'wasapi_input_capture', linux: 'pulse_input_capture' };
// OBS dosyaya "id" olarak sürümsüz adı, "versioned_id" olarak gerçek kimliği yazar
const UNVERSIONED = { noise_suppress_filter_v2: 'noise_suppress_filter' };

// Döner: { json, skipped: [OBS'te karşılığı olmayan filtre adları] }
export function buildObsCollection(chain, { name = 'MicDeck', platform = 'darwin', micName = 'MicDeck Mic' } = {}) {
  const filters = [], skipped = [];
  for (const f of chain) {
    const spec = FILTER_TYPES[f.type];
    if (!spec || EXTRA_TYPES.has(f.type)) { skipped.push(f.name); continue; }
    const settings = {};
    for (const d of spec.params) if (f.params[d.key] !== undefined) settings[d.key] = f.params[d.key];
    filters.push({ id: UNVERSIONED[f.type] || f.type, versioned_id: f.type, name: f.name, enabled: f.enabled !== false, settings });
  }
  const kind = MIC_KIND[platform] || MIC_KIND.linux;
  const mic = { id: kind, versioned_id: kind, name: micName, enabled: true, muted: false, volume: 1, mixers: 255, flags: 0, settings: { device_id: 'default' }, filters };
  const scene = { id: 'scene', versioned_id: 'scene', name, enabled: true, settings: { id_counter: 1, items: [{ name: micName, id: 1, visible: true, locked: false }] } };
  const data = {
    name, current_scene: name, current_program_scene: name, scene_order: [{ name }],
    sources: [mic, scene], groups: [], transitions: [], quick_transitions: [], saved_projectors: [],
  };
  return { json: JSON.stringify(data, null, 2), skipped };
}
