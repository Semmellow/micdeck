// Gerçek zamanlı ses iş parçacığında çalışan filtre zinciri.
import { createFilter, mulToDb } from './dsp.js';
import { loadRnnoise } from './rnnoise-loader.js';

let wasm = null, wasmError = null;
try { wasm = loadRnnoise(); } catch (e) { wasmError = String(e?.message || e); }

const METER_EVERY = 12; // ~32 ms @ 48 kHz

class MicdeckProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chain = [];
    this.bypass = false;
    this.mute = false;
    this.rec = null; // { raw, out, pos } — önce/sonra ses testi kaydı
    this.n = 0; this.inPk = 0; this.outPk = 0;
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'chain') this.setChain(m.chain);
      else if (m.type === 'bypass') this.bypass = !!m.value;
      else if (m.type === 'mute') this.mute = !!m.value;
      else if (m.type === 'record') {
        const n = Math.round(Math.min(Math.max(m.seconds || 5, 1), 15) * sampleRate);
        this.rec = { raw: new Float32Array(n), out: new Float32Array(n), pos: 0 };
      }
    };
    this.port.postMessage({ type: 'ready', rnnoise: !!wasm, wasmError });
  }

  setChain(list) {
    const old = new Map(this.chain.map((c) => [c.id, c]));
    const next = [], errors = [];
    for (const f of list) {
      let c = old.get(f.id);
      const method = f.params?.method;
      try {
        if (!c || c.type !== f.type || c.method !== method) {
          c?.inst.destroy?.();
          c = { id: f.id, type: f.type, method, inst: createFilter(f.type, sampleRate, f.params, wasm) };
        } else {
          c.inst.setParams(f.params);
        }
        old.delete(f.id);
        c.enabled = f.enabled;
        next.push(c);
      } catch (e) {
        errors.push({ id: f.id, message: String(e?.message || e) });
      }
    }
    for (const c of old.values()) c.inst.destroy?.();
    this.chain = next;
    this.port.postMessage({ type: 'chainApplied', errors });
  }

  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0], buf = out[0];
    if (inp && inp.length) buf.set(inp[0]); else buf.fill(0);
    const rec = this.rec;
    if (rec) rec.raw.set(buf.subarray(0, Math.min(buf.length, rec.raw.length - rec.pos)), rec.pos);

    let pk = 0;
    for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > pk) pk = a; }
    if (pk > this.inPk) this.inPk = pk;

    if (!this.bypass) for (const c of this.chain) if (c.enabled) c.inst.process(buf);

    pk = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = buf[i];
      if (!(v === v)) buf[i] = 0; // NaN koruması
      const a = Math.abs(buf[i]); if (a > pk) pk = a;
    }
    if (rec) {
      const k = Math.min(buf.length, rec.out.length - rec.pos);
      rec.out.set(buf.subarray(0, k), rec.pos);
      rec.pos += k;
      if (rec.pos >= rec.out.length) {
        this.port.postMessage({ type: 'recorded', raw: rec.raw, out: rec.out, sampleRate }, [rec.raw.buffer, rec.out.buffer]);
        this.rec = null;
      }
    }
    if (this.mute) { buf.fill(0); pk = 0; } // sessize alındı: hiçbir uygulamaya ses gitmez
    if (pk > this.outPk) this.outPk = pk;
    for (let ch = 1; ch < out.length; ch++) out[ch].set(buf);

    if (++this.n >= METER_EVERY) {
      const gr = {};
      for (const c of this.chain) if (c.enabled && !this.bypass) gr[c.id] = c.inst.gr;
      this.port.postMessage({ type: 'meter', in: mulToDb(this.inPk), out: mulToDb(this.outPk), gr });
      this.n = 0; this.inPk = 0; this.outPk = 0;
    }
    return true;
  }
}

registerProcessor('micdeck', MicdeckProcessor);
