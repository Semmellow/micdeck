import { FILTER_TYPES, ADD_MENU_ORDER, EXTRA_TYPES, makeFilter, defaultParams, uniqueName, typeName, typeDesc, translateDefaultName, sameErrors } from './filters.js';
import { SIMPLE_DEFAULTS, buildSimpleChain, normalizeSimple, applyCalibrationSimple, sensToOpen, openToSens } from './simple.js';
import { parseObsCollection } from './obs-import.js';
import { buildObsCollection } from './obs-export.js';
import { t, L, setLang, getLang, detectLang, LANGS } from './i18n.js';
import { analyzeCalibration, applyCalibration } from './calibrate.js';
import { BUILTIN_PRESETS, exportPreset, parsePreset, cloneChain } from './presets.js';
import { findUpdate } from './update.js';
import { filterSections, biquadMagDb } from './worklet/dsp.js';

const $ = (id) => document.getElementById(id);
const bridge = window.micdeck || null; // Electron preload köprüsü (tarayıcıda yok)
const platform = bridge?.platform || (/Mac/i.test(navigator.userAgent) ? 'darwin' : /Win/i.test(navigator.userAgent) ? 'win32' : 'linux');
const CABLE_RE = /blackhole|vb-?audio|cable input|voicemeeter|loopback audio|soundflower|micdeck output/i;
const STORE_KEY = 'micdeck.state.v1';

const DEFAULT_CHAIN = () => [
  makeFilter('noise_suppress_filter_v2'),
  makeFilter('noise_gate_filter'),
  makeFilter('compressor_filter'),
];

const state = loadState();
state.presets ??= [];
state.hotkeys ??= { mute: 'CommandOrControl+Alt+M', bypass: 'CommandOrControl+Alt+B' };
state.autoUpdate ??= true;
// 1.3 öncesinden gelen kullanıcılar alıştıkları gelişmiş ekranda kalır; yeni kullanıcılar basit modla ve sihirbazla başlar
if (!state.mode) {
  // Mevcut kullanıcı: kendi zinciri var; Gelişmiş'e geçişte basit ayarlar bu zincirin üzerine YAZILMAMALI
  state.mode = 'advanced';
  state.advTouched = true;
}
state.wizardDone ??= true;
const THEMES = ['light', 'dark', 'system'];
// 1.3'teki koyu temalar (midnight/graphite/violet) Koyu'ya taşınır; yeni kullanıcı sistemi izler
if (!THEMES.includes(state.theme)) state.theme = state.theme ? 'dark' : 'system';
document.documentElement.dataset.platform = platform;
state.simple = normalizeSimple(state.simple);
let simpleChain = buildSimpleChain(state.simple, makeFilter);
const activeChain = () => (state.mode === 'simple' ? simpleChain : state.chain);
setLang(state.lang || detectLang());
const appInfo = bridge?.appInfo?.() || null; // { version, arch }
let ctx = null, node = null, stream = null, starting = null;
let anIn = null, anOut = null, specRaf = null;
let muted = false; // bilerek kaydedilmez: uygulama her açılışta mikrofon açık başlar
let calib = null;  // otomatik ayar sırasında toplanan ölçümler
let testRec = null, testPlayer = null;
const gr = {}, filterErrors = {};

// Electron'da ayarlar ana süreç üzerinden dosyaya yazılır; tarayıcıda localStorage kullanılır
function loadState() {
  try {
    const raw = bridge?.loadState ? bridge.loadState() ?? localStorage.getItem(STORE_KEY) : localStorage.getItem(STORE_KEY);
    const s = JSON.parse(raw);
    if (s && Array.isArray(s.chain)) return s;
  } catch {}
  return {
    chain: DEFAULT_CHAIN(), selectedId: null, bypass: false, inputId: '', outputId: null, monitorOn: false, monitorId: '',
    mode: 'simple', wizardDone: false, showSpectrum: false, simple: { ...SIMPLE_DEFAULTS }, advTouched: false,
  };
}
function save() {
  const json = JSON.stringify(state);
  if (bridge?.saveState) bridge.saveState(json);
  else try { localStorage.setItem(STORE_KEY, json); } catch {}
}

// ---------- Ses motoru ----------
async function start() {
  if (starting) return starting;
  starting = (async () => {
    stop();
    setStatus('app.starting', '', 'starting');
    ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    await ctx.audioWorklet.addModule(new URL('./worklet/processor.js', import.meta.url));
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1 }, sampleRate: 48000 };
    if (state.inputId) audio.deviceId = { exact: state.inputId };
    try { stream = await navigator.mediaDevices.getUserMedia({ audio }); }
    catch (e) {
      if (!state.inputId) throw e;
      state.inputId = ''; delete audio.deviceId;
      stream = await navigator.mediaDevices.getUserMedia({ audio });
    }
    lastSoundAt = 0; micSilent = false;
    stream.getAudioTracks()[0].onended = () => { toast(t('toast.micLost')); setTimeout(start, 1000); };

    node = new AudioWorkletNode(ctx, 'micdeck', {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
      channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers',
    });
    node.port.onmessage = onWorkletMessage;
    const src = ctx.createMediaStreamSource(stream);
    src.connect(node);
    // Spektrum için giriş ve çıkış çözümleyicileri (sesi değiştirmez)
    anIn = Object.assign(ctx.createAnalyser(), { fftSize: 4096, smoothingTimeConstant: 0.75 });
    anOut = Object.assign(ctx.createAnalyser(), { fftSize: 4096, smoothingTimeConstant: 0.75 });
    src.connect(anIn); node.connect(anOut);
    startSpectrum();
    node.connect(ctx.destination);

    const monDest = ctx.createMediaStreamDestination();
    node.connect(monDest);
    $('monitorEl').srcObject = monDest.stream;

    await refreshDevices();
    await applyOutput();
    await applyMonitor();
    sendChain(); sendBypass(); node.port.postMessage({ type: 'mute', value: muted });
    if (ctx.state !== 'running') await ctx.resume();
    setStatus('app.running', 'on', 'running');
  })();
  try { await starting; }
  catch (e) {
    setStatus('app.error', 'err', 'error', { msg: e.message || e.name }); console.error(e);
    stop(); setTimeout(() => { if (!ctx) start(); }, 3000);
  }
  finally { starting = null; }
}

function stop() {
  stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  node?.disconnect(); ctx?.close();
  ctx = node = stream = anIn = anOut = null;
}

async function applyOutput() {
  if (!ctx) return;
  try {
    // Çıkış yoksa işleme devam eder ama ses hoparlöre gitmez (geri besleme olmaz).
    await ctx.setSinkId(state.outputId ? state.outputId : { type: 'none' });
  } catch (e) { toast(t('toast.outErr', { msg: e.message }), true); }
}

async function applyMonitor() {
  const el = $('monitorEl');
  try { await el.setSinkId?.(state.monitorId || ''); } catch {}
  if (state.monitorOn && ctx) { el.muted = false; el.play().catch(() => {}); }
  else { el.muted = true; el.pause(); }
}

const sendChain = () => node?.port.postMessage({ type: 'chain', chain: activeChain() });
let holdBypass = false; // "Basılı tut: filtresiz dinle"
const sendBypass = () => node?.port.postMessage({ type: 'bypass', value: state.bypass || holdBypass });

function onWorkletMessage({ data: m }) {
  if (m.type === 'meter') {
    setMeter('in', m.in); setMeter('out', m.out);
    checkSilence(m.in);
    if (calib?.collect) { calib[calib.collect].push(m.in); $('calBar').style.width = dbPct(m.in) + '%'; }
    Object.assign(gr, m.gr);
    updateGateViz(m.in);
    for (const li of $('filterList').children) {
      if (li.classList.contains('off')) continue;
      const v = m.gr[li.dataset.id];
      // Sesi neredeyse tamamen kesiyorsa (kapalı kapı) sayı yerine anlaşılır bir etiket göster
      const el = li.querySelector('.gr');
      const silenced = v !== undefined && v <= -60;
      el.textContent = silenced ? t('list.silenced') : v !== undefined && v < -0.5 ? `${v.toFixed(1)} dB` : '';
      el.classList.toggle('silenced', silenced);
      el.title = silenced ? t('list.silencedTip') : el.textContent ? t('list.grTip') : '';
    }
  } else if (m.type === 'chainApplied') {
    if (m.errors.length) toast(t('toast.filterErr', { msg: m.errors[0].message }), true);
    // Her ayar değişikliğinde gelir; paneli koşulsuz yeniden çizmek sürüklenen kaydırıcıyı koparıyordu
    if (sameErrors(filterErrors, m.errors)) return;
    for (const k in filterErrors) delete filterErrors[k];
    for (const e of m.errors) filterErrors[e.id] = e.message;
    renderList(); renderProps();
  } else if (m.type === 'recorded') {
    onRecorded(m);
  } else if (m.type === 'ready' && !m.rnnoise) {
    toast(t('toast.rnnoiseErr', { msg: m.wasmError }), true);
  }
}

const dbPct = (db) => (Number.isFinite(db) ? Math.max(0, Math.min(1, (db + 60) / 60)) * 100 : 0);
function setMeter(which, db) {
  const pct = dbPct(db);
  const bar = $(which + 'Bar');
  bar.style.width = pct + '%';
  bar.style.setProperty('--w', bar.parentElement.clientWidth + 'px');
  $(which + 'Db').textContent = Number.isFinite(db) && db > -100 ? db.toFixed(0) : '-∞';
  if (which === 'in' && $('wizBar')) $('wizBar').style.width = pct + '%';
  const big = $(which === 'in' ? 'sioIn' : 'sioOut');
  big.style.width = pct + '%';
  big.style.setProperty('--w', big.parentElement.clientWidth + 'px');
}

// ---------- Aygıtlar ----------
let lastOuts = [], lastCables = [];
let defaultMicName = '';
// Sessiz mikrofon algılama: birkaç saniye hiç ses gelmezse kullanıcıya söyle
const SILENT_DB = -96, SILENT_MS = 4000;
let lastSoundAt = 0, micSilent = false;
function checkSilence(inDb) {
  const now = performance.now();
  if (inDb > SILENT_DB || !lastSoundAt) lastSoundAt = now;
  const silent = now - lastSoundAt > SILENT_MS;
  if (silent !== micSilent) { micSilent = silent; renderRoute(); }
}
const currentMicName = () => { const sel = $('inputSel'); return sel.options[sel.selectedIndex]?.text || t('dev.defaultMic'); };
async function refreshDevices() {
  const devs = await navigator.mediaDevices.enumerateDevices();
  const ins = devs.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
  const outs = devs.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
  const cables = outs.filter((d) => CABLE_RE.test(d.label));

  if (state.outputId === null && cables.length) state.outputId = cables[0].deviceId; // ilk açılışta otomatik seç
  if (state.outputId && !outs.some((d) => d.deviceId === state.outputId)) state.outputId = cables[0]?.deviceId || '';

  // "Varsayılan" seçeneği hangi aygıt olduğunu da söylesin
  const defIn = devs.find((d) => d.kind === 'audioinput' && d.deviceId === 'default');
  defaultMicName = (defIn?.label || '').replace(/^[^-–]+[-–]\s*/, '') || (state.inputId ? '' : stream?.getAudioTracks()[0]?.label || '');
  fill($('inputSel'), [['', defaultMicName ? t('dev.defaultMicNamed', { name: defaultMicName }) : t('dev.defaultMic')], ...ins.filter((d) => !CABLE_RE.test(d.label)).map((d) => [d.deviceId, d.label || t('dev.mic')])], state.inputId);
  fill($('outputSel'), [['', t('dev.noOutput')], ...outs.map((d) => [d.deviceId, (CABLE_RE.test(d.label) ? '★ ' : '') + (d.label || t('dev.device'))])], state.outputId || '');
  fill($('monitorSel'), [['', t('dev.defaultSpeaker')], ...outs.filter((d) => !CABLE_RE.test(d.label)).map((d) => [d.deviceId, d.label || t('dev.device')])], state.monitorId);

  lastOuts = outs; lastCables = cables;
  renderIo();
  renderRoute();
  if ($('wizDlg').open) renderWizard();
  save();
}

function fill(sel, opts, value) {
  sel.replaceChildren(...opts.map(([v, text]) => new Option(L(text), v, false, v === value)));
}

// ---------- Filtre listesi ----------
function selected() { return state.chain.find((f) => f.id === state.selectedId) || null; }

function renderList() {
  const ul = $('filterList');
  ul.replaceChildren(...state.chain.map((f) => {
    const li = document.createElement('li');
    li.dataset.id = f.id; li.dataset.type = f.type;
    li.className = [f.id === state.selectedId && 'sel', !f.enabled && 'off', filterErrors[f.id] && 'error'].filter(Boolean).join(' ');
    const name = document.createElement('span'); name.className = 'name'; name.textContent = f.name;
    const g = document.createElement('span'); g.className = 'gr';
    if (!f.enabled) g.textContent = t('list.off');
    li.append(typeIcon(f.type, 'sq'), name, g);
    li.onclick = () => { state.selectedId = f.id; save(); renderList(); renderProps(); };
    return li;
  }));
  $('emptyHint').hidden = state.chain.length > 0;
  renderCount();
}

// Zincirde kaç filtre açık: kenar çubuğu başlığı ve yönlendirme şeridindeki noktalar
function renderCount() {
  const chain = activeChain(), on = chain.filter((f) => f.enabled).length;
  $('chainCount').textContent = chain.length ? t('list.count', { on, total: chain.length }) : '';
  $('coreCount').textContent = t('route.count', { on, total: chain.length });
  $('coreDots').replaceChildren(...chain.slice(0, 12).map((f) => el('i', { className: f.enabled ? '' : 'o' })));
}

// Filtre türü simgesi: renkli kare içinde çizgi simge
const ICONS = {
  noise_suppress_filter_v2: ['#5e5ce6', '<path d="M3 12h3l2-6 4 12 2-6h7"/>'],
  noise_gate_filter: ['#ff9f0a', '<rect x="5" y="4" width="14" height="16" rx="2"/><path d="M12 4v16"/>'],
  expander_filter: ['#ff9f0a', '<path d="M4 12h4M16 12h4M9 8l3 4-3 4M15 8l-3 4 3 4"/>'],
  compressor_filter: ['#30b0c7', '<path d="M4 18l6-6 4 2 6-8"/>'],
  upward_compressor_filter: ['#30b0c7', '<path d="M4 16l6-2 4-6 6-2"/>'],
  limiter_filter: ['#bf5af2', '<path d="M4 6h16M4 18l5-7 4 4 7-9"/>'],
  basic_eq_filter: ['#34c759', '<path d="M6 4v16M12 4v16M18 4v16"/><circle cx="6" cy="14" r="1.6" fill="#fff"/><circle cx="12" cy="8" r="1.6" fill="#fff"/><circle cx="18" cy="12" r="1.6" fill="#fff"/>'],
  parametric_eq_filter: ['#34c759', '<path d="M3 15c3 0 4-8 7-8s3 10 6 10 3-5 5-5"/>'],
  gain_filter: ['#ff375f', '<path d="M12 5v14M5 12h14"/>'],
  invert_polarity_filter: ['#a2845e', '<path d="M3 12c2.5-7 5-7 7.5 0s5 7 7.5 0"/>'],
  highpass_filter: ['#0a84ff', '<path d="M3 19c4 0 5-13 9-13h9"/>'],
  deesser_filter: ['#ff6482', '<path d="M16 7c-1-1.5-2.5-2-4-2-2.5 0-4 1.3-4 3 0 4 8 2.5 8 7 0 1.8-1.7 3-4 3-1.7 0-3.2-.6-4-2"/>'],
  dereverb_filter: ['#64d2ff', '<path d="M4 12h2M8 8v8M12 5v14M16 9v6M20 11v2"/>'],
  voice_changer_filter: ['#ff2d55', '<circle cx="12" cy="12" r="8"/><path d="M9 10h.01M15 10h.01M8.5 14.5a5 5 0 0 0 7 0"/>'],
};
function typeIcon(type, cls) {
  const [color, d] = ICONS[type] || ['#8e8e93', '<circle cx="12" cy="12" r="6"/>'];
  const s = el('span', { className: cls, innerHTML: `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${d}</svg>` });
  s.style.background = cls === 'big' ? `linear-gradient(160deg, color-mix(in srgb, ${color} 70%, #fff), ${color})` : color;
  return s;
}

// Kaydırıcının dolu kısmı (CSS --p)
function paintRange(r) { r.style.setProperty('--p', ((r.value - r.min) / (r.max - r.min)) * 100 + '%'); }
const fmtDb = (v) => String(Math.round(v)).replace('-', '−');

// Kapı için hazır ayarlar (kapanma/açılma eşiği ve süreler)
const GATE_PRESETS = [
  ['quiet', { close_threshold: -45, open_threshold: -38, attack_time: 25, hold_time: 250, release_time: 200 }],
  ['keys', { close_threshold: -32, open_threshold: -26, attack_time: 10, hold_time: 150, release_time: 120 }],
  ['loud', { close_threshold: -26, open_threshold: -20, attack_time: 5, hold_time: 100, release_time: 80 }],
  ['podcast', { close_threshold: -50, open_threshold: -42, attack_time: 25, hold_time: 350, release_time: 300 }],
];
const GATE_MIN = -96;
const gatePct = (db) => Math.max(0, Math.min(100, ((db - GATE_MIN) / -GATE_MIN) * 100));

function updateGateViz(inDb) {
  const v = $('gateLevel'), f = selected();
  if (!v || !f) return;
  v.style.width = gatePct(Number.isFinite(inDb) ? inDb : GATE_MIN) + '%';
  const g = gr[f.id], closed = f.enabled && g !== undefined && g <= -60;
  const st = $('gateState');
  st.textContent = t(closed ? 'gate.closed' : 'gate.open');
  st.className = closed ? 'closed' : 'open';
}

function renderProps() {
  const p = $('props'), f = selected();
  if (!f) { p.innerHTML = `<div class="placeholder">${t('props.pick')}</div>`; return; }
  const spec = FILTER_TYPES[f.type], isGate = f.type === 'noise_gate_filter';

  const nameIn = el('input', { className: 'hero-name', value: f.name, title: typeName(f.type) });
  nameIn.onchange = () => { f.name = nameIn.value.trim() || typeName(f.type); commit(); };
  const hold = el('button', { className: 'hold', textContent: t('props.hold'), title: t('props.holdTip') });
  const setHold = (on) => { if (holdBypass === on) return; holdBypass = on; hold.classList.toggle('on', on); hold.textContent = t(on ? 'props.holding' : 'props.hold'); sendBypass(); };
  hold.onpointerdown = (e) => { hold.setPointerCapture(e.pointerId); setHold(true); };
  hold.onpointerup = hold.onpointercancel = hold.onlostpointercapture = () => setHold(false);
  const tog = el('button', { className: 'tog green' + (f.enabled ? '' : ' off'), title: t('props.enable') });
  tog.setAttribute('role', 'switch'); tog.setAttribute('aria-checked', String(f.enabled));
  tog.onclick = () => { f.enabled = !f.enabled; commit(); renderProps(); };
  const hero = el('div', { className: 'hero' }, typeIcon(f.type, 'big'),
    el('div', { className: 'hero-txt' }, nameIn, el('p', { textContent: typeDesc(f.type) })), hold, tog);

  const parts = [hero];
  let helpers = {};
  const zone = el('div', { className: 'z' });
  const drawZone = () => {
    const c = f.params.close_threshold, o = f.params.open_threshold;
    zone.style.left = gatePct(Math.min(c, o)) + '%';
    zone.style.width = Math.abs(gatePct(o) - gatePct(c)) + '%';
    helpers.close_threshold && (helpers.close_threshold.textContent = t('gate.closeHelp', { v: fmtDb(c) }));
    helpers.open_threshold && (helpers.open_threshold.textContent = t('gate.openHelp', { v: fmtDb(o) }));
  };
  if (isGate) {
    parts.push(el('div', { className: 'group viz' },
      el('div', { className: 'vt' }, el('span', { textContent: t('gate.viz') }), el('b', { id: 'gateState' })),
      el('div', { className: 'vbar' }, zone, el('div', { className: 'v', id: 'gateLevel' })),
      el('div', { className: 'ticks' }, ...['−96', '−72', '−48', '−24', '0 dB'].map((x) => el('span', { textContent: x })))));
  }

  const body = el('div', { className: 'props-body group' });
  if (!spec.params.length) body.append(el('p', { className: 'muted', textContent: t('props.none') }));
  for (const d of spec.params) {
    if (d.showIf && Object.entries(d.showIf).some(([k, v]) => f.params[k] !== v)) continue;
    const row = el('div', { className: 'row' });
    const label = el('label', {}, el('b', { textContent: L(d.label) }));
    if (isGate && helpers[d.key] === undefined && (d.key === 'close_threshold' || d.key === 'open_threshold')) label.append(helpers[d.key] = el('small'));
    row.append(label);
    if (d.kind === 'sel') {
      const s = document.createElement('select');
      fill(s, d.options, f.params[d.key]);
      s.onchange = () => {
        f.params[d.key] = s.value;
        if (d.key === 'presets') Object.assign(f.params, spec.presetDefaults[s.value]);
        commit(); renderProps();
      };
      row.append(s);
    } else {
      // Geniş frekans aralıklarında kaydırıcı logaritmik çalışır (0..1000 adım)
      const toR = (v) => (d.log ? Math.round(1000 * Math.log(v / d.min) / Math.log(d.max / d.min)) : v);
      const fromR = (x) => (d.log ? Math.round(d.min * Math.pow(d.max / d.min, x / 1000) / d.step) * d.step : x);
      const r = Object.assign(document.createElement('input'), d.log
        ? { type: 'range', min: 0, max: 1000, step: 1, value: toR(f.params[d.key]) }
        : { type: 'range', min: d.min, max: d.max, step: d.step, value: f.params[d.key] });
      const n = Object.assign(document.createElement('input'), { type: 'number', min: d.min, max: d.max, step: d.step, value: f.params[d.key] });
      const box = el('div', { className: 'num' }, n, el('span', { textContent: d.unit }));
      const set = (v) => {
        v = Math.min(d.max, Math.max(d.min, Number(v)));
        if (!Number.isFinite(v)) return;
        v = Math.round(v / d.step) * d.step; v = +v.toFixed(3);
        f.params[d.key] = v; r.value = toR(v); n.value = v; paintRange(r); commit(false);
        if (isGate) { drawZone(); markPreset(); }
      };
      r.oninput = () => set(fromR(Number(r.value)));
      n.onchange = () => set(n.value);
      paintRange(r);
      row.append(r, box);
    }
    body.append(row);
  }
  parts.push(body, el('div', { className: 'err-msg', textContent: filterErrors[f.id] || '' }));

  const foot = el('div', { className: 'props-foot' });
  const tiles = [];
  function markPreset() {
    for (const [b, vals] of tiles) b.classList.toggle('on', Object.entries(vals).every(([k, v]) => f.params[k] === v));
  }
  if (isGate) {
    for (const [id, vals] of GATE_PRESETS) {
      const b = el('button', { className: 'pt' }, el('b', { textContent: t('gp.' + id) }), el('small', { textContent: t(`gp.${id}Sub`) }));
      b.onclick = () => { Object.assign(f.params, vals); commit(); renderProps(); };
      tiles.push([b, vals]); foot.append(b);
    }
  }
  const reset = el('button', { className: 'btn ghost def', textContent: t('props.defaults') });
  reset.onclick = () => { f.params = defaultParams(f.type); commit(); renderProps(); };
  foot.append(reset);
  parts.push(foot);
  p.replaceChildren(...parts);
  if (isGate) { drawZone(); markPreset(); updateGateViz(-Infinity); }
}

function commit(rerender = true) {
  if (state.mode === 'advanced') state.advTouched = true;
  save(); sendChain();
  if (rerender) renderList();
}

function addFilter(type) {
  const f = makeFilter(type, uniqueName(state.chain, typeName(type)));
  state.chain.push(f); state.selectedId = f.id;
  commit(); renderProps();
}

function move(delta) {
  const i = state.chain.findIndex((f) => f.id === state.selectedId), j = i + delta;
  if (i < 0 || j < 0 || j >= state.chain.length) return;
  [state.chain[i], state.chain[j]] = [state.chain[j], state.chain[i]];
  commit();
}

// ---------- OBS içe aktarma ----------
async function openImport() {
  const list = $('importList'); list.replaceChildren();
  $('importInfo').textContent = t('imp.searching');
  $('importDlg').showModal();
  let collections = [];
  if (bridge?.obsCollections) {
    try { collections = await bridge.obsCollections(); } catch (e) { console.error(e); }
  }
  if (!collections.length) {
    $('importInfo').textContent = t(bridge ? 'imp.notFoundApp' : 'imp.notFoundWeb');
    return;
  }
  $('importInfo').textContent = t('imp.pick');
  for (const c of collections) showCollection(c.name, c.content);
}

function showCollection(name, content) {
  let sources;
  try { sources = parseObsCollection(content); } catch { toast(t('imp.readErr', { name }), true); return; }
  for (const s of sources) {
    const div = document.createElement('div'); div.className = 'src';
    const title = document.createElement('div'); title.className = 'title';
    const head = document.createElement('div');
    head.innerHTML = `<b></b>${s.isMic ? `<span class="tag">${t('imp.mic')}</span>` : ''}`;
    head.querySelector('b').textContent = s.source;
    const btns = document.createElement('div');
    const rep = Object.assign(document.createElement('button'), { className: 'btn small', textContent: t('imp.replace') });
    const add = Object.assign(document.createElement('button'), { className: 'btn small ghost', textContent: t('imp.append') });
    rep.onclick = () => doImport(s, true); add.onclick = () => doImport(s, false);
    btns.append(add, ' ', rep);
    title.append(head, btns);
    const sub = document.createElement('div'); sub.className = 'sub';
    sub.textContent = `${name} · ${s.filters.map((f) => f.name).join(', ')}` +
      (s.skipped.length ? ` · ${t('imp.unsupported', { list: s.skipped.join(', ') })}` : '') +
      (s.notes.length ? ` · ${s.notes.map((n) => t('imp.note.' + n)).join('; ')}` : '');
    div.append(title, sub);
    $('importList').append(div);
  }
}

function doImport(src, replace) {
  if (replace) state.chain = src.filters;
  else for (const f of src.filters) state.chain.push({ ...f, name: uniqueName(state.chain, f.name) });
  state.selectedId = src.filters[0]?.id ?? null;
  commit(); renderProps();
  $('importDlg').close();
  toast(t('imp.done', { n: src.filters.length, src: src.source }));
}

// ---------- Genel ----------
let lastStatus = ['app.starting', '', 'starting', null];
function setStatus(key, cls = '', engine = '', vars = null) {
  lastStatus = [key, cls, engine, vars];
  $('statusText').textContent = t(key, vars);
  $('statusDot').className = 'dot ' + cls;
  document.body.dataset.engine = engine; // testler dilden bağımsız durumu buradan okur
}

const CABLE_NAME = platform === 'win32' ? 'VB-Audio Virtual Cable' : platform === 'linux' ? 'pipewire-pulse (pactl)' : 'BlackHole 2ch';
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// Sanal kablonun "giriş" ucunun diğer uygulamalarda göründüğü mikrofon adı
function micNameFor(label) {
  if (/micdeck output/i.test(label)) return 'MicDeck Microphone';
  if (/cable input/i.test(label)) return label.replace(/cable input/i, 'CABLE Output');
  if (/voicemeeter input/i.test(label)) return label.replace(/input/i, 'Output');
  return label;
}

// Sesin nereye gittiğini düz bir cümleyle söyler
function renderRoute() {
  const out = lastOuts.find((d) => d.deviceId === state.outputId);
  const r = $('route'), a = $('routeAction');
  a.hidden = false;
  const micName = currentMicName();
  const micIsCable = CABLE_RE.test(state.inputId ? micName : defaultMicName);
  if (micSilent || micIsCable) {
    r.className = 'route warn';
    $('routeText').innerHTML = t(micIsCable ? 'route.silentCable' : 'route.silent', { name: esc(micIsCable && !state.inputId ? defaultMicName : micName) });
    a.textContent = t('route.pickMic');
    a.onclick = () => { if (state.mode === 'simple') { ioOpen = true; renderIo(); } $('inputSel').focus(); $('inputSel').showPicker?.(); };
    return;
  }
  if (out && CABLE_RE.test(out.label)) {
    r.className = 'route ok';
    $('routeText').innerHTML = t('route.ok', { out: esc(out.label), mic: esc(micNameFor(out.label)) });
    a.hidden = true;
  } else if (lastCables.length) {
    r.className = 'route warn';
    $('routeText').textContent = t('route.noOut');
    a.textContent = t('route.use', { cable: lastCables[0].label });
    a.onclick = () => { state.outputId = lastCables[0].deviceId; save(); applyOutput(); refreshDevices(); };
  } else {
    r.className = 'route warn';
    $('routeText').innerHTML = t('warn.cable', { name: `<b>${CABLE_NAME}</b>` });
    a.textContent = t('route.wizard');
    a.onclick = () => openWizard(1);
  }
}

// Tüm statik metinleri seçili dile göre yeniden yazar
function applyLang(lang) {
  setLang(lang);
  state.lang = getLang();
  document.documentElement.lang = state.lang;
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-html]')) el.innerHTML = t(el.dataset.i18nHtml);
  for (const el of document.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
  for (const el of document.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
  for (const b of $('addMenu').querySelectorAll('button')) menuLabel(b);
  for (const f of state.chain) f.name = translateDefaultName(f);
  simpleChain = buildSimpleChain(state.simple, makeFilter);
  fill($('langSel'), LANGS, state.lang);
  setStatus(...lastStatus);
  renderRoute(); renderSimple(); setMode(state.mode, false);
  if ($('wizDlg').open) renderWizard();
  setBypass(state.bypass);
  setMute(muted, false);
  renderPresetSel(); renderHotkeys();
  if (appInfo) $('versionText').textContent = t('set.version', { v: appInfo.version });
  if (pendingUpdate) showUpdate(pendingUpdate);
  if (!$('testRec').disabled) $('testRec').textContent = t('test.rec');
  renderList(); renderProps();
  if (ctx) refreshDevices();
  bridge?.reportLang?.(state.lang);
  save();
  $('themeSel').replaceChildren(...THEMES.map((x) => new Option(t('theme.' + x), x, false, x === state.theme)));
}

let toastTimer;
function toast(msg, bad = false) {
  const t = $('toast'); t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 4000);
}

function setBypass(v) {
  state.bypass = v; save(); sendBypass();
  const b = $('bypassBtn');
  b.setAttribute('aria-pressed', String(v));
  b.title = t(v ? 'top.bypassOff' : 'top.bypassOn');
  bridge?.reportBypass?.(v);
}

function menuLabel(b) {
  const n = document.createElement('span'); n.textContent = typeName(b.dataset.type);
  const d = document.createElement('small'); d.textContent = typeDesc(b.dataset.type);
  b.replaceChildren(n, d);
}

function wire() {
  $('inputSel').onchange = (e) => { state.inputId = e.target.value; save(); start(); };
  $('outputSel').onchange = (e) => { state.outputId = e.target.value; save(); applyOutput(); };
  $('monitorSel').onchange = (e) => { state.monitorId = e.target.value; save(); applyMonitor(); };
  $('monitorOn').checked = state.monitorOn;
  $('monitorOn').onchange = (e) => { state.monitorOn = e.target.checked; save(); applyMonitor(); };
  $('bypassBtn').onclick = () => setBypass(!state.bypass);

  const menu = $('addMenu');
  // İki sütun: OBS filtreleri | MicDeck'e özel filtreler (menü pencereye sığsın)
  const col = (key, types) => {
    const c = document.createElement('div'); c.className = 'menu-col';
    const h = document.createElement('div'); h.className = 'menu-h'; h.dataset.i18n = key;
    c.append(h, ...types.map((type) => {
      const b = document.createElement('button'); b.dataset.type = type; menuLabel(b);
      b.onclick = () => { menu.hidden = true; addFilter(type); };
      return b;
    }));
    return c;
  };
  menu.replaceChildren(
    col('menu.obs', ADD_MENU_ORDER.filter((x) => !EXTRA_TYPES.has(x))),
    col('menu.extra', ADD_MENU_ORDER.filter((x) => EXTRA_TYPES.has(x))),
  );
  $('addBtn').onclick = (e) => {
    e.stopPropagation(); menu.hidden = !menu.hidden;
    if (menu.hidden) return;
    const r = $('addBtn').getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - menu.offsetHeight - 8)) + 'px';
  };
  document.addEventListener('click', () => { menu.hidden = true; });
  $('removeBtn').onclick = () => {
    const i = state.chain.findIndex((f) => f.id === state.selectedId);
    if (i < 0) return;
    state.chain.splice(i, 1);
    state.selectedId = state.chain[Math.min(i, state.chain.length - 1)]?.id ?? null;
    commit(); renderProps();
  };
  $('upBtn').onclick = () => move(-1);
  $('downBtn').onclick = () => move(1);

  $('importBtn').onclick = openImport;
  $('importClose').onclick = () => $('importDlg').close();
  $('importFile').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    $('importInfo').textContent = t('imp.pick');
    showCollection(file.name.replace(/\.json$/, ''), await file.text());
    if (!$('importList').children.length) $('importInfo').textContent = t('imp.noAudio');
    e.target.value = '';
  };
  $('helpBtn').onclick = () => openWizard(0);
  $('langSel').onchange = (e) => applyLang(e.target.value);
  $('themeSel').onchange = (e) => { applyTheme(e.target.value); save(); };
  $('themeBtn').onclick = () => { applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); save(); };
  $('exportObsBtn').onclick = exportObs;

  // Aygıt değişince (takıp çıkarma, uyku, ses sistemi yeniden başlatma): motor çalışmıyorsa yeniden başlat
  let devTimer;
  navigator.mediaDevices.ondevicechange = () => {
    clearTimeout(devTimer);
    devTimer = setTimeout(() => {
      const live = ctx && stream?.getAudioTracks()[0]?.readyState === 'live';
      if (live) refreshDevices().then(applyOutput); else start();
    }, 500);
  };

  if (bridge) {
    $('autostartWrap').hidden = false;
    bridge.getAutostart().then((v) => { $('autostart').checked = v; });
    $('autostart').onchange = (e) => bridge.setAutostart(e.target.checked);
    bridge.onToggleBypass(() => setBypass(!state.bypass));
  }
}



// ---------- Tema ----------
let specColor = '#ff8a5c', specGrid = '#1c222b', specText = '#4b5566';
const DARK_MQ = matchMedia('(prefers-color-scheme: dark)');
DARK_MQ.addEventListener('change', () => { if (state.theme === 'system') applyTheme('system'); });
function applyTheme(name) {
  state.theme = THEMES.includes(name) ? name : 'system';
  bridge?.setTheme?.(state.theme); // macOS'ta kenar çubuğunun saydam zemini de aynı görünüme geçsin
  document.documentElement.dataset.theme = state.theme === 'system' ? (DARK_MQ.matches ? 'dark' : 'light') : state.theme;
  const cs = getComputedStyle(document.documentElement);
  specColor = cs.getPropertyValue('--acc').trim() || '#ff8a5c';
  specGrid = cs.getPropertyValue('--spec-grid').trim(); specText = cs.getPropertyValue('--spec-text').trim();
  $('themeSel').value = state.theme;
}

// ---------- Spektrum ----------
const RESP_TYPES = new Set(['highpass_filter', 'parametric_eq_filter']);
let specBufIn, specBufOut;

function startSpectrum() {
  $('specWrap').classList.toggle('collapsed', state.showSpectrum === false);
  $('specArrow').textContent = state.showSpectrum === false ? '▸' : '▾';
  if (state.showSpectrum !== false && state.mode !== 'simple' && !specRaf) specRaf = requestAnimationFrame(drawSpectrum);
}

function drawSpectrum() {
  specRaf = null;
  if (state.showSpectrum === false || !anIn || state.mode === 'simple') return; // basit modda çizilmez (CPU)
  const cv = $('spec'), dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const sr = ctx.sampleRate, fx = (f) => (Math.log(f / 20) / Math.log(1000)) * W;
  const dbY = (db) => H - Math.max(0, Math.min(1, (db + 100) / 90)) * H; // -100..-10 dBFS

  // ızgara
  g.font = '10px ui-monospace, Menlo, monospace'; g.fillStyle = specText; g.strokeStyle = specGrid; g.lineWidth = 1;
  for (const [f, l] of [[50, '50'], [100, '100'], [200, '200'], [500, '500'], [1000, '1k'], [2000, '2k'], [5000, '5k'], [10000, '10k']]) {
    const x = Math.round(fx(f)) + 0.5; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); g.fillText(l, x + 3, H - 4);
  }

  const curve = (an, buf, fill, stroke) => {
    an.getFloatFrequencyData(buf);
    const n = buf.length, binHz = sr / (2 * n);
    g.beginPath(); g.moveTo(0, H);
    for (let px = 0; px <= W; px += 2) {
      const f0 = 20 * Math.pow(1000, px / W), f1 = 20 * Math.pow(1000, (px + 2) / W);
      let m = -Infinity;
      for (let i = Math.max(1, Math.floor(f0 / binHz)); i <= Math.min(n - 1, Math.ceil(f1 / binHz)); i++) if (buf[i] > m) m = buf[i];
      g.lineTo(px, dbY(m));
    }
    if (fill) { g.lineTo(W, H); g.closePath(); g.fillStyle = fill; g.fill(); }
    else { g.strokeStyle = stroke; g.lineWidth = 1.5; g.stroke(); }
  };
  specBufIn ??= new Float32Array(anIn.frequencyBinCount);
  specBufOut ??= new Float32Array(anOut.frequencyBinCount);
  curve(anIn, specBufIn, 'rgba(107,114,128,.35)');
  curve(anOut, specBufOut, null, specColor);

  // seçili EQ/kesici filtrenin frekans yanıtı (orta çizgi 0 dB, ±18 dB)
  const f = selected();
  if (state.mode === 'advanced' && f && RESP_TYPES.has(f.type)) {
    const secs = filterSections(f.type, f.params, sr);
    g.setLineDash([4, 3]); g.strokeStyle = 'rgba(147,197,253,.5)'; g.beginPath();
    g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke(); g.setLineDash([]);
    g.strokeStyle = '#93c5fd'; g.lineWidth = 2; g.beginPath();
    for (let px = 0; px <= W; px += 2) {
      const fr = 20 * Math.pow(1000, px / W);
      const db = secs.reduce((a, c) => a + biquadMagDb(c, fr, sr), 0);
      const y = H / 2 - Math.max(-24, Math.min(24, db)) * (H / 2) / 24;
      if (px === 0) g.moveTo(px, y); else g.lineTo(px, y);
    }
    g.stroke();
  }
  specRaf = requestAnimationFrame(drawSpectrum);
}


// ---------- Basit / gelişmiş mod ----------
function setMode(m, user = true) {
  if (m === 'advanced' && state.mode !== 'advanced' && !state.advTouched) {
    // Gelişmiş ekrana ilk geçişte basit ayarların filtreleri olduğu gibi taşınır
    state.chain = buildSimpleChain(state.simple, makeFilter).map((f) => makeFilter(f.type, undefined, f.params));
    state.selectedId = state.chain[0]?.id ?? null;
  }
  state.mode = m;
  document.body.classList.toggle('mode-simple', m === 'simple');
  for (const b of $('modeSeg').children) b.classList.toggle('on', b.dataset.v === m);
  $('simplePanel').hidden = m !== 'simple';
  $('rack').hidden = m !== 'advanced';
  $('calibBtn').hidden = m === 'simple'; // basit modda büyük düğme panelin içinde
  // basit modda: teknik aygıt satırı yerine sade satır + büyük ses çubuğu (Değiştir ile açılır), spektrum gizli
  ioOpen = false;
  renderIo();
  startSpectrum();
  if (user) { save(); sendChain(); renderList(); renderProps(); }
}

let ioOpen = false;
function renderIo() {
  const simple = state.mode === 'simple';
  $('simpleIo').hidden = !simple;
  $('ioRow').hidden = simple && !ioOpen;
  $('specWrap').hidden = simple;
  $('sioChange').textContent = t(ioOpen ? 'sio.hide' : 'sio.change');
  const sel = $('inputSel');
  $('sioMic').textContent = sel.options[sel.selectedIndex]?.text || '—';
}

function renderSimple() {
  const s = state.simple;
  for (const seg of $('simplePanel').querySelectorAll('.seg[data-key]')) {
    for (const b of seg.children) b.classList.toggle('on', b.dataset.v === s[seg.dataset.key]);
  }
  $('sLevel').value = s.level;
  $('sLevelVal').textContent = (s.level > 0 ? '+' : '') + s.level + ' dB';
  $('sGate').checked = s.gate;
  $('sDereverb').checked = s.dereverb;
  $('sSensWrap').classList.toggle('off', !s.gate); // kapalıyken soluk kalır, kart düzeni zıplamaz
  $('sSens').value = openToSens(s.gateOpen);
  $('sSensVal').textContent = openToSens(s.gateOpen) + '%';
  paintRange($('sLevel')); paintRange($('sSens'));
}

function simpleChanged(next) {
  state.simple = normalizeSimple(next);
  simpleChain = buildSimpleChain(state.simple, makeFilter);
  save(); if (state.mode === 'simple') sendChain();
  renderSimple(); renderCount();
}

function wireSimple() {
  for (const b of $('modeSeg').children) b.onclick = () => setMode(b.dataset.v);
  for (const seg of $('simplePanel').querySelectorAll('.seg[data-key]')) {
    for (const b of seg.children) b.onclick = () => simpleChanged({ ...state.simple, [seg.dataset.key]: b.dataset.v });
  }
  $('sLevel').oninput = (e) => simpleChanged({ ...state.simple, level: Number(e.target.value) });
  $('sGate').onchange = (e) => simpleChanged({ ...state.simple, gate: e.target.checked });
  $('sDereverb').onchange = (e) => simpleChanged({ ...state.simple, dereverb: e.target.checked });
  $('sSens').oninput = (e) => simpleChanged({ ...state.simple, gateOpen: sensToOpen(Number(e.target.value)) });
  $('sCalib').onclick = openCalib;
  $('sioChange').onclick = () => { ioOpen = !ioOpen; renderIo(); };
  $('inputSel').addEventListener('change', renderIo);
}

// ---------- Kurulum sihirbazı ----------
const WIZ_STEPS = 4;
const DOWNLOAD = { darwin: 'https://existential.audio/blackhole/', win32: 'https://vb-audio.com/Cable/' };
let wizStep = 0, wizCalibDone = false, wizChecked = false;

function openWizard(step = 0) {
  wizStep = step; wizChecked = false;
  renderWizard();
  if (!$('wizDlg').open) $('wizDlg').showModal();
}
function finishWizard() { $('wizDlg').close(); }

function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}
const html = (tag, h, cls = '') => el(tag, { innerHTML: h, className: cls });
const openUrl = (u) => (bridge?.openExternal ? bridge.openExternal(u) : window.open(u, '_blank'));

function renderWizard() {
  const n = wizStep;
  $('wizTitle').textContent = t(`wiz.s${n + 1}.title`);
  $('wizDots').textContent = Array.from({ length: WIZ_STEPS }, (_, i) => (i === n ? '●' : '○')).join(' ');
  const body = [];
  if (n === 0) {
    const sel = el('select', { id: 'wizMic' });
    sel.append(...[...$('inputSel').options].map((o) => new Option(o.text, o.value, false, o.value === (state.inputId || ''))));
    sel.onchange = () => { state.inputId = sel.value; $('inputSel').value = sel.value; save(); start(); };
    body.push(html('p', t('wiz.s1.text')), sel,
      el('div', { className: 'meter big' }, el('div', { className: 'bar', id: 'wizBar' })),
      html('p', t('wiz.s1.silent'), 'muted small'));
  } else if (n === 1) {
    body.push(html('p', t('wiz.s2.why')));
    if (lastCables.length) {
      if (!lastOuts.some((d) => d.deviceId === state.outputId && CABLE_RE.test(d.label))) {
        state.outputId = lastCables[0].deviceId; save(); applyOutput(); renderRoute();
        $('outputSel').value = state.outputId;
      }
      const cur = lastOuts.find((d) => d.deviceId === state.outputId) || lastCables[0];
      body.push(html('p', t('wiz.s2.found', { name: esc(cur.label) }), 'ok-msg'));
    } else {
      body.push(html('p', t(platform === 'win32' ? 'wiz.s2.win' : platform === 'linux' ? 'wiz.s2.linux' : 'wiz.s2.mac')));
      const row = el('div', { className: 'wiz-row' });
      if (DOWNLOAD[platform]) row.append(el('button', { className: 'btn small primary', textContent: t('wiz.s2.download'), onclick: () => openUrl(DOWNLOAD[platform]) }));
      row.append(el('button', { className: 'btn small', id: 'wizRecheck', textContent: t('wiz.s2.recheck'), onclick: async () => { wizChecked = true; await refreshDevices(); renderWizard(); } }));
      body.push(row);
      if (wizChecked) body.push(html('p', t('wiz.s2.notYet'), 'err-msg'));
      body.push(html('p', t('wiz.s2.later'), 'muted small'));
    }
  } else if (n === 2) {
    body.push(html('p', t('wiz.s3.text')),
      el('div', { className: 'wiz-row' }, el('button', { className: 'btn primary', id: 'wizCalib', textContent: t('wiz.s3.go'), onclick: openCalib })));
    if (wizCalibDone) body.push(html('p', t('wiz.s3.done'), 'ok-msg'));
  } else {
    const steps = [...t(platform === 'win32' ? 'help.win' : platform === 'linux' ? 'help.linux' : 'help.mac'), t('help.last')];
    body.push(el('ol', {}, ...steps.map((x) => html('li', x))));
  }
  $('wizBody').replaceChildren(...body);
  $('wizBack').hidden = n === 0;
  $('wizSkip').hidden = n === WIZ_STEPS - 1;
  $('wizNext').textContent = t(n === WIZ_STEPS - 1 ? 'wiz.finish' : 'wiz.next');
}

function wireWizard() {
  $('wizNext').onclick = () => (wizStep < WIZ_STEPS - 1 ? openWizard(wizStep + 1) : finishWizard());
  $('wizBack').onclick = () => openWizard(Math.max(0, wizStep - 1));
  $('wizSkip').onclick = finishWizard;
  // Esc ile kapatma dahil: sihirbaz bir kez görüldüyse bir daha kendiliğinden açılmaz
  $('wizDlg').addEventListener('close', () => { state.wizardDone = true; save(); });
}

// ---------- Sessize alma ----------
function setMute(v, notify = true) {
  muted = !!v;
  node?.port.postMessage({ type: 'mute', value: muted });
  const b = $('muteBtn');
  b.setAttribute('aria-pressed', String(muted));
  b.querySelector('.tb-label').textContent = t(muted ? 'top.micOff' : 'top.micOn');
  document.body.classList.toggle('muted', muted);
  b.title = t('top.micTip');
  bridge?.reportMute?.(muted);
  if (notify) bridge?.notify?.(t(muted ? 'note.muted' : 'note.unmuted'));
}

// ---------- Otomatik ayarla ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function countdown(key, secs, collect) {
  calib.collect = collect;
  $('calBar').parentElement.hidden = false;
  for (let n = secs; n > 0 && calib; n--) { $('calStep').innerHTML = t(key, { n }); await sleep(1000); }
  if (calib) calib.collect = null;
}

function openCalib() {
  calib = null;
  $('calStep').innerHTML = t('cal.intro');
  $('calResult').replaceChildren();
  $('calBar').style.width = '0';
  $('calBar').parentElement.hidden = true;
  Object.assign($('calGo'), { textContent: t('cal.start'), disabled: false, onclick: runCalib });
  $('calibDlg').showModal();
}

async function runCalib() {
  $('calResult').replaceChildren();
  if (!node) { $('calResult').innerHTML = `<p class="err-msg">${t('cal.err.engine')}</p>`; return; }
  calib = { quiet: [], speech: [], collect: null };
  $('calGo').disabled = true;
  await countdown('cal.quiet', 3, 'quiet');
  if (calib) await countdown('cal.speak', 5, 'speech');
  if (!calib) return; // iptal edildi
  const r = analyzeCalibration(calib.quiet, calib.speech);
  calib = null;
  $('calBar').parentElement.hidden = true;
  $('calGo').disabled = false;
  if (!r.ok) {
    $('calStep').replaceChildren();
    $('calResult').innerHTML = `<p class="err-msg">${t('cal.err.' + r.reason)}</p>`;
    Object.assign($('calGo'), { textContent: t('cal.retry'), onclick: runCalib });
    return;
  }
  $('calStep').textContent = t('cal.done');
  const fmt = (v) => `${Math.round(v)} dB`;
  const rows = [
    [t('cal.noise'), fmt(r.noise)], [t('cal.speech'), fmt(r.speech)], [t('cal.gain'), `+${r.gainDb} dB`],
    [t('cal.gate'), `${r.open} / ${r.close} dB`], [t('cal.comp'), `${r.compThreshold} dB`],
  ];
  const table = document.createElement('table');
  for (const [k, v] of rows) { const tr = table.insertRow(); tr.insertCell().textContent = k; tr.insertCell().textContent = v; }
  $('calResult').replaceChildren(table);
  Object.assign($('calGo'), {
    textContent: t('cal.apply'),
    onclick: () => {
      if (state.mode === 'simple') simpleChanged(applyCalibrationSimple(state.simple, r));
      else {
        state.chain = applyCalibration(state.chain, r, { makeFilter, gainName: t('cal.gainName'), gateName: typeName('noise_gate_filter') });
        commit(); renderProps();
      }
      wizCalibDone = true;
      if ($('wizDlg').open) renderWizard();
      $('calibDlg').close();
      toast(t('cal.applied'));
    },
  });
}

// ---------- Önce / sonra ses testi ----------
let testTimer;
function openTest() {
  $('testInfo').textContent = t('test.info');
  $('testRec').textContent = t('test.rec');
  $('testDlg').showModal();
}

async function startTestRec() {
  if (!node) return;
  stopPlayback();
  testRec = null;
  $('testPlayRaw').disabled = $('testPlayOut').disabled = true;
  $('testLevels').textContent = '';
  node.port.postMessage({ type: 'record', seconds: 5 });
  const b = $('testRec');
  b.disabled = true; b.classList.add('rec');
  clearTimeout(testTimer);
  testTimer = setTimeout(() => { if (!testRec) resetRecButton(); }, 8000); // motor yeniden başlarsa takılı kalmasın
  for (let n = 5; n > 0 && b.disabled; n--) { b.textContent = t('test.recording', { n }); await sleep(1000); }
}

function resetRecButton() {
  const b = $('testRec');
  b.disabled = false; b.classList.remove('rec'); b.textContent = t('test.rec');
}

function onRecorded(m) {
  testRec = m;
  resetRecButton();
  $('testPlayRaw').disabled = $('testPlayOut').disabled = false;
  const peak = (a) => { let x = 0; for (let i = 0; i < a.length; i++) { const q = Math.abs(a[i]); if (q > x) x = q; } return x > 0 ? Math.round(20 * Math.log10(x)) : '-∞'; };
  $('testLevels').textContent = t('test.levels', { raw: peak(m.raw), out: peak(m.out) });
}

async function playTest(which) {
  if (!testRec) return;
  stopPlayback();
  const pctx = new AudioContext({ sampleRate: testRec.sampleRate });
  testPlayer = pctx;
  try { if (state.monitorId) await pctx.setSinkId(state.monitorId); } catch {}
  const data = testRec[which];
  const buf = pctx.createBuffer(1, data.length, testRec.sampleRate);
  buf.copyToChannel(data, 0);
  const src = pctx.createBufferSource();
  src.buffer = buf; src.connect(pctx.destination); src.start();
  src.onended = () => { if (testPlayer === pctx) stopPlayback(); };
  $('testStop').disabled = false;
}

function stopPlayback() {
  testPlayer?.close();
  testPlayer = null;
  $('testStop').disabled = true;
}

// ---------- Ön ayarlar ----------
function renderPresetSel() {
  const sel = $('presetSel');
  sel.replaceChildren(new Option(t('pre.placeholder'), ''));
  const g1 = document.createElement('optgroup'); g1.label = t('pre.builtin');
  for (const p of BUILTIN_PRESETS) g1.append(new Option(L(p.name), p.id));
  sel.append(g1);
  if (state.presets.length) {
    const g2 = document.createElement('optgroup'); g2.label = t('pre.mine');
    for (const p of state.presets) g2.append(new Option(p.name, p.id));
    sel.append(g2);
  }
  sel.value = '';
}

function loadPreset(id) {
  const b = BUILTIN_PRESETS.find((p) => p.id === id), u = state.presets.find((p) => p.id === id);
  if (!b && !u) return;
  state.chain = b ? b.chain() : cloneChain(u.chain);
  state.selectedId = state.chain[0]?.id ?? null;
  commit(); renderProps();
  $('presetSel').value = '';
  toast(t('pre.loaded', { name: b ? L(b.name) : u.name }));
}

function openPresets() {
  $('presetName').value = '';
  renderPresetList();
  $('presetDlg').showModal();
}

function renderPresetList() {
  const ul = $('presetList');
  if (!state.presets.length) { ul.innerHTML = `<li class="muted">${t('pre.empty')}</li>`; return; }
  ul.replaceChildren(...state.presets.map((p) => {
    const li = document.createElement('li');
    const name = document.createElement('span'); name.textContent = p.name;
    const load = Object.assign(document.createElement('button'), { className: 'btn small', textContent: t('pre.apply') });
    const del = Object.assign(document.createElement('button'), { className: 'btn small ghost', textContent: t('pre.delete') });
    load.onclick = () => { loadPreset(p.id); $('presetDlg').close(); };
    del.onclick = () => { state.presets = state.presets.filter((x) => x !== p); save(); renderPresetList(); renderPresetSel(); };
    li.append(name, load, del);
    return li;
  }));
}

function addPreset(name, chain) {
  const existing = state.presets.find((p) => p.name === name);
  if (existing) existing.chain = cloneChain(chain);
  else state.presets.push({ id: 'user:' + Date.now().toString(36), name, chain: cloneChain(chain) });
  save(); renderPresetSel(); renderPresetList();
}

function savePreset() {
  const name = $('presetName').value.trim();
  if (!name) { $('presetName').focus(); return; }
  addPreset(name, state.chain);
  $('presetName').value = '';
  toast(t('pre.saved', { name }));
}

function exportCurrent() {
  const name = $('presetName').value.trim() || 'MicDeck';
  const url = URL.createObjectURL(new Blob([exportPreset(name, state.chain)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `${name.replace(/[\\/:*?"<>|]/g, '_')}.micdeck.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// Etkin zinciri OBS'in içe aktarabileceği yeni bir sahne koleksiyonu olarak kaydet
function exportObs() {
  const { json, skipped } = buildObsCollection(activeChain(), { name: 'MicDeck', platform });
  if (JSON.parse(json).sources[0].filters.length === 0) { toast(t('exp.empty'), true); return; }
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: 'MicDeck.json' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast(t('exp.done') + (skipped.length ? ' ' + t('exp.skipped', { names: skipped.join(', ') }) : ''));
}

async function importPresetFile(file) {
  try {
    const p = parsePreset(await file.text());
    addPreset(p.name, p.chain);
    state.chain = cloneChain(p.chain);
    state.selectedId = state.chain[0]?.id ?? null;
    commit(); renderProps();
    toast(t('pre.loaded', { name: p.name }));
  } catch { toast(t('pre.bad'), true); }
}

// ---------- Kısayol tuşları ----------
const IS_MAC = platform === 'darwin';
const KEY_NAMES = {
  Space: 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Home: 'Home', End: 'End',
  PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[',
  BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\',
};

// Klavye olayını Electron hızlandırıcı biçimine çevirir (ör. "CommandOrControl+Alt+M"); geçersizse null
function accelFromEvent(e) {
  if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return null;
  const mods = [];
  if (IS_MAC ? e.metaKey : e.ctrlKey) mods.push('CommandOrControl');
  if (IS_MAC && e.ctrlKey) mods.push('Control');
  if (!IS_MAC && e.metaKey) mods.push('Super');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  const c = e.code;
  const key = /^Key[A-Z]$/.test(c) ? c.slice(3) : /^Digit\d$/.test(c) ? c.slice(5) : /^F\d{1,2}$/.test(c) ? c
    : /^Numpad\d$/.test(c) ? 'num' + c.slice(6) : KEY_NAMES[c];
  if (!key) return null;
  if (!mods.length && !/^F\d/.test(key)) return null; // tek tuşlu kısayol yalnızca F tuşlarında
  return [...mods, key].join('+');
}

function prettyAccel(a) {
  if (!a) return t('set.none');
  if (!IS_MAC) return a.replace('CommandOrControl', 'Ctrl').replace('Super', 'Win');
  return a.replace('CommandOrControl', '⌘').replace('Control', '⌃').replace('Alt', '⌥').replace('Shift', '⇧').split('+').join('');
}

function renderHotkeys() {
  $('hkMute').value = prettyAccel(state.hotkeys.mute);
  $('hkBypass').value = prettyAccel(state.hotkeys.bypass);
}

async function applyHotkeys() {
  if (!bridge?.setHotkeys) return;
  const res = await bridge.setHotkeys(state.hotkeys);
  const busy = Object.entries(res || {}).filter(([, ok]) => !ok).map(([k]) => prettyAccel(state.hotkeys[k]));
  $('hkError').textContent = busy.map((key) => t('set.hkBusy', { key })).join(' ');
}

function wireHotkeyInput(id, action) {
  const el = $(id);
  el.onfocus = () => { el.value = t('set.press'); bridge?.setHotkeys?.({}); }; // yakalarken mevcut kısayollar tetiklenmesin
  el.onblur = () => { renderHotkeys(); applyHotkeys(); };
  el.onkeydown = (e) => {
    e.preventDefault();
    if (e.key === 'Escape') { el.blur(); return; }
    const a = accelFromEvent(e);
    if (!a) return;
    state.hotkeys[action] = a;
    save(); el.blur();
  };
}

// ---------- Güncelleme ----------
let pendingUpdate = null;
async function checkUpdate(manual = false) {
  if (!appInfo) return;
  try {
    const r = await fetch('https://api.github.com/repos/Semmellow/micdeck/releases/latest', { headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) throw new Error(String(r.status));
    const u = findUpdate(await r.json(), appInfo.version, platform, appInfo.arch);
    if (u && (manual || state.dismissedUpdate !== u.version)) { pendingUpdate = u; showUpdate(u); }
    else if (manual) toast(t('upd.latest', { v: appInfo.version }));
  } catch { if (manual) toast(t('upd.failed'), true); }
}

function showUpdate(u) {
  $('updateText').textContent = t('upd.available', { v: u.version });
  $('updateBar').hidden = false;
}

function wireFeatures() {
  $('muteBtn').onclick = () => setMute(!muted, false);
  $('specToggle').onclick = () => { state.showSpectrum = state.showSpectrum === false; save(); startSpectrum(); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) startSpectrum(); });
  $('calibBtn').onclick = openCalib;
  $('calCancel').onclick = () => $('calibDlg').close();
  $('calibDlg').addEventListener('close', () => { calib = null; });
  $('testBtn').onclick = openTest;
  $('testRec').onclick = startTestRec;
  $('testPlayRaw').onclick = () => playTest('raw');
  $('testPlayOut').onclick = () => playTest('out');
  $('testStop').onclick = stopPlayback;
  $('testClose').onclick = () => $('testDlg').close();
  $('testDlg').addEventListener('close', stopPlayback);

  $('presetSel').onchange = (e) => loadPreset(e.target.value);
  $('presetBtn').onclick = openPresets;
  $('presetSave').onclick = savePreset;
  $('presetName').onkeydown = (e) => { if (e.key === 'Enter') savePreset(); };
  $('presetExport').onclick = exportCurrent;
  $('presetFile').onchange = (e) => { const f = e.target.files[0]; if (f) importPresetFile(f); e.target.value = ''; };
  $('presetClose').onclick = () => $('presetDlg').close();

  $('settingsBtn').onclick = () => { renderHotkeys(); $('settingsDlg').showModal(); };
  $('settingsClose').onclick = () => $('settingsDlg').close();
  wireHotkeyInput('hkMute', 'mute');
  wireHotkeyInput('hkBypass', 'bypass');
  for (const b of document.querySelectorAll('[data-clear]')) {
    b.onclick = () => { state.hotkeys[b.dataset.clear === 'hkMute' ? 'mute' : 'bypass'] = ''; save(); renderHotkeys(); applyHotkeys(); };
  }
  $('autoUpdate').checked = state.autoUpdate;
  $('autoUpdate').onchange = (e) => { state.autoUpdate = e.target.checked; save(); };
  $('checkNow').onclick = () => checkUpdate(true);
  $('updateGet').onclick = () => { if (pendingUpdate) (bridge?.openExternal ? bridge.openExternal(pendingUpdate.url) : window.open(pendingUpdate.url)); };
  $('updateLater').onclick = () => { state.dismissedUpdate = pendingUpdate?.version; save(); $('updateBar').hidden = true; };
  // Ayarlar yalnızca masaüstü uygulamasında anlamlı
  $('setDesktop').hidden = !bridge;

  if (bridge) {
    bridge.onHotkey?.((action) => {
      if (action === 'mute') setMute(!muted);
      else { setBypass(!state.bypass); bridge.notify?.(t(state.bypass ? 'note.bypassOn' : 'note.bypassOff')); }
    });
    bridge.onToggleMute?.(() => setMute(!muted, false));
    applyHotkeys();
    if (state.autoUpdate) setTimeout(() => checkUpdate(false), 5000);
    setInterval(() => { if (state.autoUpdate) checkUpdate(false); }, 12 * 3600 * 1000);
  }
}

document.addEventListener('input', (e) => { if (e.target.type === 'range') paintRange(e.target); });
wire();
wireFeatures();
wireSimple();
wireWizard();
if (!state.selectedId && state.chain[0]) state.selectedId = state.chain[0].id;
applyLang(state.lang || detectLang());
applyTheme(state.theme);
start();
if (!state.wizardDone) openWizard(0);
