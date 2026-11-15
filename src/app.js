import { FILTER_TYPES, ADD_MENU_ORDER, makeFilter, defaultParams, uniqueName, typeName, translateDefaultName } from './filters.js';
import { parseObsCollection } from './obs-import.js';
import { t, L, setLang, getLang, detectLang, LANGS } from './i18n.js';

const $ = (id) => document.getElementById(id);
const bridge = window.mikfx || null; // Electron preload köprüsü (tarayıcıda yok)
const platform = bridge?.platform || (/Mac/i.test(navigator.userAgent) ? 'darwin' : /Win/i.test(navigator.userAgent) ? 'win32' : 'linux');
const CABLE_RE = /blackhole|vb-?audio|cable input|voicemeeter|loopback audio|soundflower/i;
const STORE_KEY = 'mikfx.state.v1';

const DEFAULT_CHAIN = () => [
  makeFilter('noise_suppress_filter_v2'),
  makeFilter('noise_gate_filter'),
  makeFilter('compressor_filter'),
];

const state = loadState();
setLang(state.lang || detectLang());
let ctx = null, node = null, stream = null, starting = null;
const gr = {}, filterErrors = {};

// Electron'da ayarlar ana süreç üzerinden dosyaya yazılır; tarayıcıda localStorage kullanılır
function loadState() {
  try {
    const raw = bridge?.loadState ? bridge.loadState() ?? localStorage.getItem(STORE_KEY) : localStorage.getItem(STORE_KEY);
    const s = JSON.parse(raw);
    if (s && Array.isArray(s.chain)) return s;
  } catch {}
  return { chain: DEFAULT_CHAIN(), selectedId: null, bypass: false, inputId: '', outputId: null, monitorOn: false, monitorId: '' };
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
    stream.getAudioTracks()[0].onended = () => { toast(t('toast.micLost')); setTimeout(start, 1000); };

    node = new AudioWorkletNode(ctx, 'mikfx', {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
      channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers',
    });
    node.port.onmessage = onWorkletMessage;
    ctx.createMediaStreamSource(stream).connect(node);
    node.connect(ctx.destination);

    const monDest = ctx.createMediaStreamDestination();
    node.connect(monDest);
    $('monitorEl').srcObject = monDest.stream;

    await refreshDevices();
    await applyOutput();
    await applyMonitor();
    sendChain(); sendBypass();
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
  ctx = node = stream = null;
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

const sendChain = () => node?.port.postMessage({ type: 'chain', chain: state.chain });
const sendBypass = () => node?.port.postMessage({ type: 'bypass', value: state.bypass });

function onWorkletMessage({ data: m }) {
  if (m.type === 'meter') {
    setMeter('in', m.in); setMeter('out', m.out);
    Object.assign(gr, m.gr);
    for (const li of $('filterList').children) {
      const v = m.gr[li.dataset.id];
      li.querySelector('.gr').textContent = v !== undefined && v < -0.5 ? `${Math.max(v, -99).toFixed(1)} dB` : '';
    }
  } else if (m.type === 'chainApplied') {
    for (const k in filterErrors) delete filterErrors[k];
    for (const e of m.errors) filterErrors[e.id] = e.message;
    if (m.errors.length) toast(t('toast.filterErr', { msg: m.errors[0].message }), true);
    renderList(); renderProps();
  } else if (m.type === 'ready' && !m.rnnoise) {
    toast(t('toast.rnnoiseErr', { msg: m.wasmError }), true);
  }
}

function setMeter(which, db) {
  const pct = Number.isFinite(db) ? Math.max(0, Math.min(1, (db + 60) / 60)) * 100 : 0;
  const bar = $(which + 'Bar');
  bar.style.width = pct + '%';
  bar.style.setProperty('--w', bar.parentElement.clientWidth + 'px');
  $(which + 'Db').textContent = Number.isFinite(db) ? db.toFixed(0) : '-∞';
}

// ---------- Aygıtlar ----------
async function refreshDevices() {
  const devs = await navigator.mediaDevices.enumerateDevices();
  const ins = devs.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
  const outs = devs.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
  const cables = outs.filter((d) => CABLE_RE.test(d.label));

  if (state.outputId === null && cables.length) state.outputId = cables[0].deviceId; // ilk açılışta otomatik seç
  if (state.outputId && !outs.some((d) => d.deviceId === state.outputId)) state.outputId = cables[0]?.deviceId || '';

  fill($('inputSel'), [['', t('dev.defaultMic')], ...ins.filter((d) => !CABLE_RE.test(d.label)).map((d) => [d.deviceId, d.label || t('dev.mic')])], state.inputId);
  fill($('outputSel'), [['', t('dev.noOutput')], ...outs.map((d) => [d.deviceId, (CABLE_RE.test(d.label) ? '★ ' : '') + (d.label || t('dev.device'))])], state.outputId || '');
  fill($('monitorSel'), [['', t('dev.defaultSpeaker')], ...outs.filter((d) => !CABLE_RE.test(d.label)).map((d) => [d.deviceId, d.label || t('dev.device')])], state.monitorId);

  $('cableWarn').hidden = cables.length > 0;
  renderCableText();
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
    const eye = document.createElement('input');
    eye.type = 'checkbox'; eye.className = 'eye'; eye.checked = f.enabled; eye.title = t('list.toggle');
    eye.onclick = (e) => { e.stopPropagation(); f.enabled = eye.checked; commit(); };
    const name = document.createElement('span'); name.className = 'name'; name.textContent = f.name;
    const g = document.createElement('span'); g.className = 'gr';
    li.append(eye, name, g);
    li.onclick = () => { state.selectedId = f.id; save(); renderList(); renderProps(); };
    return li;
  }));
  $('emptyHint').hidden = state.chain.length > 0;
}

function renderProps() {
  const p = $('props'), f = selected();
  if (!f) { p.innerHTML = `<div class="placeholder">${t('props.pick')}</div>`; return; }
  const spec = FILTER_TYPES[f.type];
  const head = document.createElement('div'); head.className = 'props-head';
  const nameIn = document.createElement('input'); nameIn.value = f.name;
  nameIn.onchange = () => { f.name = nameIn.value.trim() || typeName(f.type); commit(); };
  const type = document.createElement('span'); type.className = 'type'; type.textContent = typeName(f.type);
  head.append(nameIn, type);

  const body = document.createElement('div'); body.className = 'props-body';
  if (!spec.params.length) body.innerHTML = `<p class="muted">${t('props.none')}</p>`;
  for (const d of spec.params) {
    if (d.showIf && Object.entries(d.showIf).some(([k, v]) => f.params[k] !== v)) continue;
    const row = document.createElement('div'); row.className = 'row';
    const label = document.createElement('label'); label.textContent = L(d.label);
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
      const r = Object.assign(document.createElement('input'), { type: 'range', min: d.min, max: d.max, step: d.step, value: f.params[d.key] });
      const box = document.createElement('div'); box.className = 'num';
      const n = Object.assign(document.createElement('input'), { type: 'number', min: d.min, max: d.max, step: d.step, value: f.params[d.key] });
      const u = document.createElement('span'); u.textContent = d.unit;
      box.append(n, u);
      const set = (v) => {
        v = Math.min(d.max, Math.max(d.min, Number(v)));
        if (!Number.isFinite(v)) return;
        f.params[d.key] = v; r.value = v; n.value = v; commit(false);
      };
      r.oninput = () => set(r.value);
      n.onchange = () => set(n.value);
      row.append(r, box);
    }
    body.append(row);
  }
  const err = document.createElement('div'); err.className = 'err-msg'; err.textContent = filterErrors[f.id] || '';
  const foot = document.createElement('div'); foot.className = 'props-foot';
  const reset = document.createElement('button'); reset.className = 'btn small'; reset.textContent = t('props.defaults');
  reset.onclick = () => { f.params = defaultParams(f.type); commit(); renderProps(); };
  foot.append(document.createElement('span'), reset);
  p.replaceChildren(head, body, err, foot);
}

function commit(rerender = true) {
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

// ---------- Yardım ----------
function openHelp() {
  const steps = [...t(platform === 'win32' ? 'help.win' : 'help.mac'), t('help.last')];
  $('helpSteps').innerHTML = steps.map((x) => `<li>${x}</li>`).join('');
  $('helpDlg').showModal();
}

// ---------- Genel ----------
let lastStatus = ['app.starting', '', 'starting', null];
function setStatus(key, cls = '', engine = '', vars = null) {
  lastStatus = [key, cls, engine, vars];
  $('statusText').textContent = t(key, vars);
  $('statusDot').className = 'dot ' + cls;
  document.body.dataset.engine = engine; // testler dilden bağımsız durumu buradan okur
}

function renderCableText() {
  $('cableText').innerHTML = t('warn.cable', { name: `<b>${platform === 'win32' ? 'VB-Audio Virtual Cable' : 'BlackHole 2ch'}</b>` });
}

// Tüm statik metinleri seçili dile göre yeniden yazar
function applyLang(lang) {
  setLang(lang);
  state.lang = getLang();
  document.documentElement.lang = state.lang;
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-html]')) el.innerHTML = t(el.dataset.i18nHtml);
  for (const el of document.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
  for (const b of $('addMenu').children) b.textContent = typeName(b.dataset.type);
  for (const f of state.chain) f.name = translateDefaultName(f);
  fill($('langSel'), LANGS, state.lang);
  setStatus(...lastStatus);
  renderCableText();
  setBypass(state.bypass);
  renderList(); renderProps();
  if (ctx) refreshDevices();
  bridge?.reportLang?.(state.lang);
  save();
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
  b.textContent = t(v ? 'top.bypassOff' : 'top.bypassOn');
  bridge?.reportBypass?.(v);
}

function wire() {
  $('inputSel').onchange = (e) => { state.inputId = e.target.value; save(); start(); };
  $('outputSel').onchange = (e) => { state.outputId = e.target.value; save(); applyOutput(); };
  $('monitorSel').onchange = (e) => { state.monitorId = e.target.value; save(); applyMonitor(); };
  $('monitorOn').checked = state.monitorOn;
  $('monitorOn').onchange = (e) => { state.monitorOn = e.target.checked; save(); applyMonitor(); };
  $('bypassBtn').onclick = () => setBypass(!state.bypass);

  const menu = $('addMenu');
  menu.replaceChildren(...ADD_MENU_ORDER.map((type) => {
    const b = document.createElement('button'); b.dataset.type = type;
    b.onclick = () => { menu.hidden = true; addFilter(type); };
    return b;
  }));
  $('addBtn').onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; };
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
  $('helpBtn').onclick = openHelp; $('cableHelp').onclick = openHelp;
  $('helpClose').onclick = () => $('helpDlg').close();
  $('langSel').onchange = (e) => applyLang(e.target.value);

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

wire();
if (!state.selectedId && state.chain[0]) state.selectedId = state.chain[0].id;
applyLang(state.lang || detectLang());
start();
