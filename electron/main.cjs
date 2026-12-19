// MicDeck — Electron ana süreç: pencere, sistem tepsisi, arka planda çalışma, açılışta başlatma.
const { app, BrowserWindow, Tray, Menu, ipcMain, protocol, net, session, systemPreferences, powerSaveBlocker, nativeImage, shell, globalShortcut, Notification, nativeTheme } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';
const isLinux = process.platform === 'linux';
const { execFile } = require('node:child_process');
const SRC = path.join(__dirname, '..', 'src');
const ASSETS = path.join(__dirname, '..', 'assets');

let win = null, tray = null, quitting = false, bypass = false, muted = false;

if (!app.requestSingleInstanceLock()) { app.quit(); }
if (process.platform === 'win32') app.setAppUserModelId('com.micdeck.app'); // Windows bildirimleri için
app.on('second-instance', () => showWindow());

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

// ---------- Açılışta başlatma ----------
function loginOptions() {
  if (!isWin) return {};
  // portable .exe geçici klasörden çalışır; gerçek dosya yolu bu değişkende
  const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  const args = app.isPackaged ? ['--hidden'] : [app.getAppPath(), '--hidden'];
  return { path: exe, args };
}
// Linux: Electron açılış kaydını desteklemez; XDG autostart .desktop dosyası kullanılır
const linuxAutostartFile = () => path.join(app.getPath('appData'), 'autostart', 'micdeck.desktop');
function linuxExec() {
  const exe = process.env.APPIMAGE || process.execPath; // AppImage geçici klasörden çalışır
  return app.isPackaged ? `"${exe}" --hidden` : `"${exe}" "${app.getAppPath()}" --hidden`;
}
const getAutostart = () => (isLinux ? fs.existsSync(linuxAutostartFile()) : app.getLoginItemSettings(loginOptions()).openAtLogin);

// Kullanıcının tercihi ayrıca dosyada tutulur: uygulama güncellenip yeniden kurulunca
// macOS/Windows açılış kaydı kaybolabilir, açılışta tercih yeniden uygulanır.
const SETTINGS = () => path.join(app.getPath('userData'), 'settings.json');
function readSettings() { try { return JSON.parse(fs.readFileSync(SETTINGS(), 'utf8')); } catch { return {}; } }
function writeSettings(s) {
  fs.mkdirSync(path.dirname(SETTINGS()), { recursive: true });
  fs.writeFileSync(SETTINGS(), JSON.stringify(s));
}

function setAutostart(on) {
  if (isLinux) {
    const f = linuxAutostartFile();
    if (on) {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, `[Desktop Entry]\nType=Application\nName=MicDeck\nExec=${linuxExec()}\nIcon=micdeck\nX-GNOME-Autostart-enabled=true\nNoDisplay=false\n`);
    } else fs.rmSync(f, { force: true });
  } else app.setLoginItemSettings({ openAtLogin: !!on, openAsHidden: true, ...loginOptions() });
  writeSettings({ ...readSettings(), autostartInitialized: true, autostart: !!on });
  buildTrayMenu();
}
function startedAtLogin() {
  if (process.argv.includes('--hidden')) return true;
  if (isMac) { const s = app.getLoginItemSettings(); return !!(s.wasOpenedAtLogin || s.wasOpenedAsHidden); }
  return false;
}

// ---------- Linux sanal mikrofonu (PipeWire / PulseAudio) ----------
const linuxMic = require('./linux-audio.cjs');

// Uygulamanın eski adı MikFX'ti: ayarları ve filtre zincirini eski klasörden bir kez taşı
function migrateFromMikFX() {
  const dir = app.getPath('userData');
  const old = path.join(app.getPath('appData'), 'MikFX');
  const pairs = [['mikfx-state.json', 'micdeck-state.json'], ['settings.json', 'settings.json']];
  if (!fs.existsSync(old) || fs.existsSync(path.join(dir, 'micdeck-state.json'))) return;
  fs.mkdirSync(dir, { recursive: true });
  for (const [from, to] of pairs) {
    try { if (!fs.existsSync(path.join(dir, to))) fs.copyFileSync(path.join(old, from), path.join(dir, to)); } catch {}
  }
}

// İlk çalıştırmada açılışta başlatmayı etkinleştir (kullanıcı sonradan kapatabilir).
// Sonraki açılışlarda kayıtlı tercih sistemle uyuşmuyorsa (ör. güncelleme sonrası) yeniden uygula.
function firstRunSetup() {
  const s = readSettings();
  if (!s.autostartInitialized) return setAutostart(true);
  // 1.2.0 öncesi sürümler tercihi kaydetmiyordu: o durumda sistemdeki mevcut hali tercih say
  if (!('autostart' in s)) return writeSettings({ ...s, autostart: getAutostart() });
  if (getAutostart() !== s.autostart) setAutostart(s.autostart);
}

// ---------- OBS sahne koleksiyonları ----------
function obsScenesDir() {
  if (isMac) return path.join(app.getPath('home'), 'Library', 'Application Support', 'obs-studio', 'basic', 'scenes');
  if (isWin) return path.join(app.getPath('appData'), 'obs-studio', 'basic', 'scenes');
  return path.join(app.getPath('home'), '.config', 'obs-studio', 'basic', 'scenes');
}
function obsCollections() {
  const dir = obsScenesDir();
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.json')); } catch { return []; }
  return files
    .map((f) => { const p = path.join(dir, f); return { name: f.replace(/\.json$/i, ''), mtime: fs.statSync(p).mtimeMs, content: fs.readFileSync(p, 'utf8') }; })
    .sort((a, b) => b.mtime - a.mtime)
    .map(({ name, content }) => ({ name, content }));
}

// ---------- Pencere & tepsi ----------
function createWindow(show) {
  win = new BrowserWindow({
    width: 1040, height: 740, minWidth: 820, minHeight: 600, show: false,
    title: 'MicDeck', autoHideMenuBar: true,
    // macOS: gizli başlık çubuğu, trafik ışıkları kenar çubuğunda, yarı saydam kenar çubuğu. Windows/Linux: sistem çerçevesi
    ...(isMac
      ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 18, y: 16 }, vibrancy: 'sidebar', visualEffectState: 'followWindow', backgroundColor: '#00000000' }
      : { backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f1318' : '#f2f2f5' }),
    icon: path.join(ASSETS, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: false, // pencere gizliyken ses işleme yavaşlamasın
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.loadURL('app://micdeck/index.html');
  win.once('ready-to-show', () => { if (show) showWindow(); });
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault(); // kapatınca arka planda çalışmaya devam et
    win.hide();
    if (isMac) app.dock?.hide();
  });
  // Pencere başka bir yolla yok edilirse (ör. sayfa içinden window.close) ses işleme durmasın: gizli olarak yeniden oluştur
  win.on('closed', () => { win = null; if (!quitting) createWindow(false); });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

function showWindow() {
  if (!win) return;
  if (isMac) app.dock?.show();
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}

function trayIcon() {
  if (isMac) {
    const img = nativeImage.createFromPath(path.join(ASSETS, 'trayTemplate.png'));
    img.setTemplateImage(true);
    return img;
  }
  return nativeImage.createFromPath(path.join(ASSETS, 'tray.png'));
}

// Tepsi menüsü metinleri; dil arayüzden bildirilir, o zamana kadar sistem dili kullanılır
const TRAY = {
  tr: { show: 'MicDeck\'i göster', mute: 'Mikrofonu kapat', filters: 'Filtreler açık', autostart: 'Açılışta başlat', quit: 'Çıkış', on: 'MicDeck — filtreler açık', off: 'MicDeck — filtreler kapalı', muted: 'MicDeck — mikrofon kapalı' },
  en: { show: 'Show MicDeck', mute: 'Mute microphone', filters: 'Filters on', autostart: 'Start at login', quit: 'Quit', on: 'MicDeck — filters on', off: 'MicDeck — filters off', muted: 'MicDeck — microphone muted' },
};
let lang = 'en';

function buildTrayMenu() {
  if (!tray) return;
  const s = TRAY[lang] || TRAY.en;
  tray.setToolTip(muted ? s.muted : bypass ? s.off : s.on);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: s.show, click: showWindow },
    { label: s.mute, type: 'checkbox', checked: muted, click: () => win?.webContents.send('toggle-mute') },
    { label: s.filters, type: 'checkbox', checked: !bypass, click: () => win?.webContents.send('toggle-bypass') },
    { label: s.autostart, type: 'checkbox', checked: getAutostart(), click: (i) => setAutostart(i.checked) },
    { type: 'separator' },
    { label: s.quit, click: () => { quitting = true; app.quit(); } },
  ]));
}

// ---------- Başlangıç ----------
app.whenReady().then(async () => {
  if (isLinux) await linuxMic.ensure();
  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url);
    const file = path.normalize(path.join(SRC, decodeURIComponent(pathname)));
    if (!file.startsWith(SRC + path.sep)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });

  const allowed = new Set(['media', 'speaker-selection']);
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb, details) => {
    if (perm === 'media') return cb(!(details.mediaTypes || []).includes('video'));
    cb(allowed.has(perm));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => allowed.has(perm));

  if (isMac) {
    await systemPreferences.askForMediaAccess('microphone').catch(() => false);
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
  } else {
    Menu.setApplicationMenu(null);
  }

  powerSaveBlocker.start('prevent-app-suspension'); // macOS App Nap ses işlemeyi yavaşlatmasın

  ipcMain.handle('autostart:get', () => getAutostart());
  ipcMain.handle('autostart:set', (_e, on) => { setAutostart(on); return getAutostart(); });
  ipcMain.handle('obs:collections', () => obsCollections());
  ipcMain.on('bypass:state', (_e, v) => { bypass = !!v; buildTrayMenu(); });
  ipcMain.on('lang:set', (_e, l) => { if (TRAY[l]) { lang = l; buildTrayMenu(); } });
  ipcMain.on('mute:state', (_e, v) => { muted = !!v; buildTrayMenu(); });
  ipcMain.on('app:info', (e) => { e.returnValue = { version: app.getVersion(), arch: process.arch }; });

  // Genel kısayollar: uygulama arka plandayken de çalışır. Döner: { eylem: kaydedildi mi }
  ipcMain.handle('hotkeys:set', (_e, keys) => {
    globalShortcut.unregisterAll();
    const result = {};
    for (const [action, accel] of Object.entries(keys || {})) {
      if (!accel || !['mute', 'bypass'].includes(action)) continue;
      try { result[action] = globalShortcut.register(accel, () => win?.webContents.send('hotkey', action)); }
      catch { result[action] = false; }
    }
    return result;
  });

  // Kısayolla değişiklik yapılınca, pencere önde değilse sistem bildirimi göster
  ipcMain.on('theme:set', (_e, name) => {
    if (['light', 'dark', 'system'].includes(name)) nativeTheme.themeSource = name;
  });
  ipcMain.on('notify', (_e, text) => {
    if (win?.isVisible() && win.isFocused()) return;
    if (Notification.isSupported()) new Notification({ title: 'MicDeck', body: text, silent: true }).show();
  });

  // Yalnızca proje sayfası ve sürüm dosyaları dışarıda açılabilir
  ipcMain.on('open-external', (_e, url) => {
    // yalnızca bilinen adresler: güncellemeler ve sanal kablo indirme sayfaları
    if (/^https:\/\/(github\.com\/Semmellow\/micdeck\/|existential\.audio\/blackhole\/|vb-audio\.com\/Cable\/)/.test(url)) shell.openExternal(url);
  });
  lang = app.getLocale().toLowerCase().startsWith('tr') ? 'tr' : 'en';

  // Filtre zinciri ve aygıt seçimleri: her değişiklikte diske (atomik) yazılır, zorla kapatmada kaybolmaz
  const stateFile = path.join(app.getPath('userData'), 'micdeck-state.json');
  ipcMain.on('state:load', (e) => { try { e.returnValue = fs.readFileSync(stateFile, 'utf8'); } catch { e.returnValue = null; } });
  ipcMain.on('state:save', (_e, json) => {
    if (typeof json !== 'string' || json.length > 1e6) return;
    try { fs.writeFileSync(stateFile + '.tmp', json); fs.renameSync(stateFile + '.tmp', stateFile); } catch (err) { console.error(err); }
  });

  migrateFromMikFX();
  firstRunSetup();
  const hidden = startedAtLogin();
  if (hidden && isMac) app.dock?.hide();
  createWindow(!hidden);

  tray = new Tray(trayIcon());
  tray.on('click', () => { if (!isMac) showWindow(); });
  buildTrayMenu();
});

app.on('activate', () => showWindow()); // macOS: Dock simgesine tıklanınca
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => { globalShortcut.unregisterAll(); if (isLinux) linuxMic.remove(); });
app.on('window-all-closed', () => {}); // pencere kapansa da tepside çalışmaya devam
