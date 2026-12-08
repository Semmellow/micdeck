// Linux sanal mikrofonu (PipeWire / PulseAudio, pactl ile).
// MicDeck çıkışı "MicDeck Output" adlı boş bir hoparlöre gider; diğer uygulamalar
// onun izleme kaynağını "MicDeck Microphone" olarak görür. Ek sürücü kurulumu gerekmez.
const { execFile, execFileSync } = require('node:child_process');

// AppImage kendi kütüphane yolunu ekler; sistemin pactl'ı bununla çalışmayabilir, temiz ortamda çalıştır
const env = { ...process.env };
delete env.LD_LIBRARY_PATH; delete env.LD_PRELOAD;
const pactl = (args) => new Promise((res) => execFile('pactl', args, { timeout: 5000, env }, (err, out, stderr) => {
  if (err) console.error('[micdeck] pactl', args.join(' '), '->', (stderr || err.message).toString().trim());
  res(err ? null : String(out));
}));

function create(run = pactl, runSync = (args) => execFileSync('pactl', args, { timeout: 3000, env })) {
  let modules = [];
  return {
    async ensure() {
      const sinks = await run(['list', 'short', 'sinks']);
      if (sinks === null) return false; // pactl yok
      const sources = (await run(['list', 'short', 'sources'])) || '';
      if (!/\bmicdeck_out\b/.test(sinks)) {
        const id = await run(['load-module', 'module-null-sink', 'sink_name=micdeck_out', "sink_properties=\"device.description='MicDeck Output'\"", 'rate=48000']);
        if (id) modules.push(id.trim());
      }
      if (!/\bmicdeck_mic\b/.test(sources)) {
        const id = await run(['load-module', 'module-remap-source', 'master=micdeck_out.monitor', 'source_name=micdeck_mic', "source_properties=\"device.description='MicDeck Microphone'\""]);
        if (id) modules.push(id.trim());
      }
      console.log('[micdeck] linux virtual mic modules loaded:', modules.join(',') || 'none');
      return true;
    },
    remove() {
      for (const id of modules.reverse()) { try { runSync(['unload-module', id]); } catch {} }
      modules = [];
    },
    get modules() { return [...modules]; },
  };
}

module.exports = { create, ...create() };
