// Windows duman testi (GitHub Actions windows-latest üzerinde çalışır).
// Kurulu MicDeck.exe'yi sahte mikrofonla başlatır, Chrome DevTools Protocol ile bağlanır ve kontrol eder.
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const out = path.resolve('smoke-out');
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, info: String(info) }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${info}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- sahte mikrofon: 6 sn, gürültü + her 2 sn'de 1 sn ton
function writeWav(file) {
  const sr = 48000, n = sr * 6, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  let seed = 1;
  for (let i = 0; i < n; i++) {
    seed = (seed * 1103515245 + 12345) >>> 0;
    const t = i / sr, noise = 0.03 * ((seed / 2 ** 32) * 2 - 1);
    const tone = (t % 2) < 1 ? 0.4 * Math.sin(2 * Math.PI * 220 * t) : 0;
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, noise + tone)) * 32767), 44 + i * 2);
  }
  fs.writeFileSync(file, buf);
}
const wav = path.join(out, 'fake-mic.wav');
writeWav(wav);

const exe = [
  path.join(process.env.LOCALAPPDATA, 'Programs', 'micdeck', 'MicDeck.exe'),
  path.join(process.env.LOCALAPPDATA, 'Programs', 'MicDeck', 'MicDeck.exe'),
  'C:\\Program Files\\MicDeck\\MicDeck.exe',
].find((p) => fs.existsSync(p));
check('Kurulum: MicDeck.exe bulundu', exe, exe);
if (!exe) finish();

const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
  `--use-file-for-fake-audio-capture=${wav}`, '--remote-debugging-port=9222'];

async function launch(extra = []) {
  const p = spawn(exe, [...args, ...extra], { stdio: 'ignore', detached: true });
  for (let i = 0; i < 60; i++) {
    try { const b = await chromium.connectOverCDP('http://127.0.0.1:9222'); return { p, b }; } catch { await sleep(1000); }
  }
  throw new Error('CDP bağlantısı kurulamadı');
}
async function appPage(b) {
  for (let i = 0; i < 30; i++) {
    for (const c of b.contexts()) for (const pg of c.pages()) if (pg.url().startsWith('app://')) return pg;
    await sleep(500);
  }
  throw new Error('app:// sayfası yok');
}
// Görünür üst düzey pencere sayısı (gizli pencerelerde MainWindowHandle = 0)
function visibleWindows() {
  try {
    return +execSync('powershell -NoProfile -Command "@(Get-Process MicDeck -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }).Count"', { encoding: 'utf8' }).trim();
  } catch { return -1; }
}
function closeWindowNative() {
  const ps = [
    'Add-Type -Name W -Namespace U -MemberDefinition \'[DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l);\';',
    'Get-Process MicDeck | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { [U.W]::PostMessage($_.MainWindowHandle, 0x0010, [System.IntPtr]::Zero, [System.IntPtr]::Zero) | Out-Null }',
  ].join(' ');
  execSync(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"')}"`, { stdio: 'inherit' });
}
function killAll() { try { execSync('taskkill /IM MicDeck.exe /F /T', { stdio: 'ignore' }); } catch {} }

async function sample(page, ms) {
  const s = [], end = Date.now() + ms;
  while (Date.now() < end) {
    s.push(await page.evaluate(() => [document.getElementById('inDb').textContent, document.getElementById('outDb').textContent]));
    await sleep(40);
  }
  const v = s.map(([a, b]) => [a === '-∞' ? -120 : +a, b === '-∞' ? -120 : +b]);
  const quiet = v.filter(([i]) => i < -25), loud = v.filter(([i]) => i > -12);
  const avg = (a, k) => (a.length ? a.reduce((x, r) => x + r[k], 0) / a.length : NaN);
  return { qIn: avg(quiet, 0), qOut: avg(quiet, 1), lIn: avg(loud, 0), lOut: avg(loud, 1), nq: quiet.length, nl: loud.length };
}

let proc, browser;
try {
  ({ p: proc, b: browser } = await launch());
  const page = await appPage(browser);
  const setLang = async (pg, l) => { await pg.evaluate(() => document.getElementById('settingsDlg').showModal()); await pg.selectOption('#langSel', l); await pg.evaluate(() => document.getElementById('settingsDlg').close()); };
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.waitForFunction(() => document.body.dataset.engine !== 'starting', null, { timeout: 30000 });
  const status = await page.textContent('#statusText');
  check('Ses motoru çalışıyor', (await page.getAttribute('body', 'data-engine')) === 'running', status);
  check('Arayüz dili (sistem: ' + (await page.evaluate(() => navigator.language)) + ')', ['tr', 'en'].includes(await page.getAttribute('html', 'lang')), await page.getAttribute('html', 'lang'));
  check('Platform köprüsü (preload)', await page.evaluate(() => window.micdeck?.platform), await page.evaluate(() => window.micdeck?.platform));
  await page.screenshot({ path: path.join(out, '1-baslangic.png') });
  check('Normal başlatmada pencere görünür', visibleWindows() >= 1, visibleWindows());
  // yeni kurulum: kurulum sihirbazı ve basit mod
  check('İlk açılışta kurulum sihirbazı', await page.$eval('#wizDlg', (d) => d.open));
  await page.click('#wizNext');
  const wiz2 = await page.textContent('#wizBody');
  await page.screenshot({ path: path.join(out, '1b-sihirbaz-kablo.png') });
  check('Sihirbaz: kablo adımı', /VB-Audio|CABLE/i.test(wiz2), wiz2.slice(0, 120));
  await page.click('#wizSkip');
  check('Basit mod görünür', await page.isVisible('#simplePanel'));
  await page.click('.seg[data-key="tone"] button[data-v="clear"]');
  await page.screenshot({ path: path.join(out, '1c-basit.png') });
  // ölçümler gelişmiş moddaki varsayılan zincirle (OBS benzeri) yapılır
  await page.click('#modeSeg button[data-v="advanced"]');
  await page.evaluate(() => { for (const li of [...document.querySelectorAll('#filterList li')]) if (!['noise_suppress_filter_v2', 'noise_gate_filter', 'compressor_filter'].includes(li.dataset.type)) { li.click(); document.getElementById('removeBtn').click(); } });

  await sleep(1500);
  const on = await sample(page, 4000);
  check('Filtreli: gürültü bastırılıyor (≥25 dB)', on.qIn - on.qOut >= 25, JSON.stringify(on));
  check('Filtreli: ses geçiyor', on.lOut > -40, JSON.stringify(on));
  await page.click('#bypassBtn');
  const off = await sample(page, 4000);
  check('Bypass: çıkış = giriş', Math.abs(off.qIn - off.qOut) < 4 && Math.abs(off.lIn - off.lOut) < 2, JSON.stringify(off));
  await page.click('#bypassBtn');
  const toastErr = await page.evaluate(() => { const t = document.getElementById('toast'); return t.hidden ? '' : t.textContent; });
  check('RNNoise yüklendi (hata yok)', !/RNNoise/.test(toastErr), toastErr);

  // filtre ekleme ve kalıcılık
  await page.click('#addBtn'); await page.click('#addMenu button[data-type="basic_eq_filter"]');
  const names = await page.$$eval('#filterList li', (els) => els.map((e) => e.dataset.type));
  check('Filtre ekleme', names.includes('basic_eq_filter'), names.join(' | '));
  // dil değiştir: İngilizce ve Türkçe arayüz
  await setLang(page, 'en');
  const en = await page.textContent('.side .gt span');
  await page.screenshot({ path: path.join(out, '3-english.png') });
  await setLang(page, 'tr');
  const tr = await page.textContent('.side .gt span');
  check('Dil değiştirme (EN/TR)', /audio filters/i.test(en) && /ses filtreleri/i.test(tr), `${en} / ${tr}`);
  await setLang(page, 'en');
  await page.screenshot({ path: path.join(out, '2-filtreler.png') });

  // v1.2: sessize alma, genel kısayol, ses testi, ön ayar, sürüm bilgisi
  const outVals = async (n = 20) => { const v = new Set(); for (let i = 0; i < n; i++) { v.add(await page.textContent('#outDb')); await sleep(60); } return [...v]; };
  await page.click('#muteBtn'); await sleep(300);
  const mv = await outVals();
  check('Sessize alma: çıkış sessiz', mv.length === 1 && mv[0] === '-∞', mv.join(','));
  await page.click('#muteBtn'); await sleep(1500);
  check('Sessizden çıkınca ses geliyor', (await outVals()).some((x) => x !== '-∞'));
  // Ctrl+Alt+M: gerçek tuş basımı (SendKeys) ile genel kısayol
  try {
    execSync('powershell -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait(\'^%m\')"', { stdio: 'ignore' });
    await page.waitForFunction(() => document.getElementById('muteBtn').getAttribute('aria-pressed') === 'true', null, { timeout: 4000 });
    check('Genel kısayol (Ctrl+Alt+M) mikrofonu kapatıyor', true);
    execSync('powershell -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait(\'^%m\')"', { stdio: 'ignore' });
    await page.waitForFunction(() => document.getElementById('muteBtn').getAttribute('aria-pressed') === 'false', null, { timeout: 4000 });
  } catch (e) { check('Genel kısayol (Ctrl+Alt+M) mikrofonu kapatıyor', false, e.message.split('\n')[0]); }
  await page.click('#testBtn'); await page.click('#testRec');
  await page.waitForFunction(() => !document.getElementById('testPlayOut').disabled, null, { timeout: 9000 }).catch(() => {});
  check('Ses testi kaydı', !(await page.isDisabled('#testPlayOut')), await page.textContent('#testLevels'));
  await page.click('#testClose');
  await page.selectOption('#presetSel', 'builtin:chat');
  const pt = await page.$$eval('#filterList li', (els) => els.map((e) => e.dataset.type).join(','));
  check('Hazır ön ayar', pt === 'noise_suppress_filter_v2,noise_gate_filter,compressor_filter,limiter_filter', pt);
  const ver = await page.textContent('#versionText');
  check('Sürüm bilgisi (preload)', /MicDeck \d+\.\d+\.\d+/.test(ver), ver);
  await page.click('#settingsBtn'); await page.click('#checkNow');
  await page.waitForSelector('#toast:not([hidden]), #updateBar:not([hidden])', { timeout: 15000 }).catch(() => {});
  console.log('INFO  Güncelleme denetimi:', await page.textContent('#toast'));
  await page.screenshot({ path: path.join(out, '4-ayarlar.png') });
  await page.click('#settingsClose');
  await page.click('#addBtn'); await page.click('#addMenu button[data-type="basic_eq_filter"]');

  // açılışta başlatma
  let run = '';
  try { run = execSync('reg query HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', { encoding: 'utf8' }); } catch {}
  check('Açılışta başlatma kaydı (Run anahtarı)', /MicDeck/i.test(run) && /--hidden/.test(run), run.split('\n').filter((l) => /micdeck/i.test(l)).join(' ').trim());
  check('Arayüzde "Açılışta başlat" işaretli', await page.$eval('#autostart', (e) => e.checked));

  // pencereyi kapat -> uygulama arka planda çalışmaya devam etmeli
  closeWindowNative(); // kullanıcının X düğmesine basması gibi (WM_CLOSE)
  await sleep(2500);
  let alive = false;
  try { execSync('tasklist /FI "IMAGENAME eq MicDeck.exe" | findstr MicDeck', { stdio: 'ignore' }); alive = true; } catch {}
  check('Pencere kapatılınca arka planda çalışıyor', alive && visibleWindows() === 0, `süreç=${alive} görünür pencere=${visibleWindows()}`);
  // window.close() sonrası Playwright eski sayfa nesnesini kapanmış sayar; CDP'den yeniden bağlan
  let after = null, afterErr = '';
  try {
    await browser.close().catch(() => {});
    browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
    after = await sample(await appPage(browser), 2500);
  } catch (e) { afterErr = e.message; }
  check('Gizliyken ses işleme devam ediyor', after && after.nq + after.nl > 10, after ? JSON.stringify(after) : afterErr);
  check('Sayfa hatası yok', errors.length === 0, errors.join(' ; '));

  // Sayfa içinden window.close(): pencere yeniden (gizli) oluşturulmalı, motor yeniden çalışmalı
  try {
    const pg = await appPage(browser);
    await pg.evaluate(() => window.close()).catch(() => {});
    await sleep(4000);
    await browser.close().catch(() => {});
    browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
    const p3 = await appPage(browser);
    await p3.waitForFunction(() => document.body.dataset.engine === 'running', null, { timeout: 20000 });
    check('window.close() sonrası kendini toparlıyor', true, `görünür pencere=${visibleWindows()}`);
  } catch (e) { check('window.close() sonrası kendini toparlıyor', false, e.message); }

  // --hidden ile başlatma (bilgisayar açılışı gibi): pencere gösterilmemeli ama motor çalışmalı
  await browser.close().catch(() => {}); killAll(); await sleep(2000);
  ({ p: proc, b: browser } = await launch(['--hidden']));
  const p2 = await appPage(browser);
  await p2.waitForFunction(() => document.body.dataset.engine !== 'starting', null, { timeout: 30000 });
  check('--hidden başlatma: motor çalışıyor', (await p2.getAttribute('body', 'data-engine')) === 'running');
  check('--hidden başlatma: pencere gizli', visibleWindows() === 0, visibleWindows());
  const kept = await p2.$$eval('#filterList li', (els) => els.map((e) => e.dataset.type));
  check('Ayarlar yeniden başlatmada korunuyor', kept.includes('basic_eq_filter') && (await p2.getAttribute('html', 'lang')) === 'en', kept.join(' | '));
} catch (e) {
  check('Beklenmeyen hata', false, e.stack || e);
} finally {
  await browser?.close().catch(() => {});
  killAll();
  finish();
}

function finish() {
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} kontrol geçti`);
  process.exit(failed.length ? 1 : 0);
}
