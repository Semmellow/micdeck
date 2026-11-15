// RNNoise 0.2 (xiph) — @jitsi/rnnoise-wasm'ın senkron derlemesi; WASM ikilisi dosyaya gömülü.
import createRNNWasmModuleSync from './rnnoise-sync.js';

export function loadRnnoise() {
  return createRNNWasmModuleSync();
}
