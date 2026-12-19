**OBS Studio's microphone filters for every app: Discord, Zoom, recording and more.** · [Türkçe aşağıda](#türkçe)

### Download
| Platform | File |
|---|---|
| macOS – Apple Silicon (M1/M2/M3/M4) | `MicDeck-*-mac-arm64.dmg` |
| macOS – Intel | `MicDeck-*-mac-x64.dmg` |
| Windows 10/11 (64-bit) | `MicDeck-Setup-*.exe` |
| Linux (64-bit, any distro) | `MicDeck-*-linux-x86_64.AppImage` |
| Ubuntu / Debian | `MicDeck-*-linux-amd64.deb` |

**Before you start:** install a free virtual audio cable. On macOS use [BlackHole 2ch](https://existential.audio/blackhole/); on Windows use [VB-Audio Virtual Cable](https://vb-audio.com/Cable/). On Linux MicDeck creates its own virtual mic (`MicDeck Microphone`). Then choose it as the microphone in Discord etc. Full guide: [README](https://github.com/Semmellow/micdeck#readme).

- **macOS:** open the DMG and drag MicDeck into Applications. On the first launch, go to *System Settings → Privacy & Security → Open Anyway* (the app is not notarized by Apple).
- **Windows:** run the installer. If SmartScreen appears, click *More info → Run anyway* (the installer is not code-signed).
- **Linux:** make the AppImage executable and run it, or `sudo apt install ./MicDeck-*.deb`.

### New in this version
**New look:** a sidebar with your filter chain and live levels, a clear mic → MicDeck → app route, **Light / Dark / System** themes, a live noise-gate view, **hold to hear without filters**, and gate presets · on macOS the window has a translucent sidebar; Windows and Linux keep the system frame · **Export to OBS:** save your MicDeck settings as a new OBS scene collection (*Scene Collection → Import* in OBS) · **Fixed:** importing from OBS no longer turns RNNoise noise suppression into Speex.

**Earlier:** 1.3.1 fixed slider dragging in Advanced mode and added the macOS drag-to-Applications window.

**1.3:** MikFX is now **MicDeck** (your settings carry over) · **Simple mode** with four easy settings and a **setup wizard** · new filters: **High-Pass Filter**, **De-esser**, **Parametric Equalizer**, **De-reverb** (room echo), **Voice Changer** (deep/high, robot, radio), RNNoise **Intensity** · **live spectrum** with the EQ curve · **Linux** support · "Start at login" now survives updates.

### What's included
RNNoise noise suppression, Noise Gate, Compressor, Limiter, Expander, Upward Compressor, 3-Band EQ, Gain and Invert Polarity (ported from OBS) · one-click import of your OBS filters · **Auto setup** for your mic · **before/after sound test** · **presets** (built-in, your own, shareable) · **global hotkeys** to mute or toggle filters · update notifications · runs in the background and starts with your computer · English and Turkish.

---

### Türkçe
**OBS Studio'nun mikrofon filtreleri her uygulamada: Discord, Zoom, kayıt ve daha fazlası.**

**Başlamadan önce:** ücretsiz bir sanal ses kablosu kur. macOS için [BlackHole 2ch](https://existential.audio/blackhole/), Windows için [VB-Audio Virtual Cable](https://vb-audio.com/Cable/). Linux'ta MicDeck kendi sanal mikrofonunu (`MicDeck Microphone`) oluşturur. Sonra Discord vb.'de mikrofon olarak bu kabloyu seç. Ayrıntılı kılavuz: [README](https://github.com/Semmellow/micdeck/blob/main/README.tr.md).

- **macOS:** DMG'yi aç ve MicDeck'i Uygulamalar klasörüne sürükle. İlk açılışta *Sistem Ayarları → Gizlilik ve Güvenlik → Yine de Aç*'a tıkla (uygulama Apple tarafından onaylanmadı).
- **Windows:** Kurulum dosyasını çalıştır. SmartScreen uyarısı çıkarsa *Ek bilgi → Yine de çalıştır*'a tıkla (kurulum dosyası dijital olarak imzalı değil).
- **Linux:** AppImage'ı çalıştırılabilir yapıp aç ya da `sudo apt install ./MicDeck-*.deb`.

**Bu sürümde yeni:** **Yeni görünüm:** filtre zincirini ve canlı seviyeleri gösteren kenar çubuğu, mikrofon → MicDeck → uygulama yolu, **Açık / Koyu / Sistem** temaları, canlı gürültü kapısı görünümü, **basılı tutunca filtresiz dinleme** ve kapı hazır ayarları · macOS'ta yarı saydam kenar çubuğu; Windows ve Linux'ta sistem çerçevesi · **OBS'e aktar:** MicDeck ayarlarını yeni bir OBS sahne koleksiyonu olarak kaydet (OBS'te *Sahne Koleksiyonu → İçe Aktar*) · **Düzeltme:** OBS'ten içe aktarırken RNNoise gürültü bastırma artık Speex'e dönmüyor.

**Önceki:** 1.3.1 gelişmiş moddaki kaydırıcı sürüklemeyi düzeltti ve macOS'a Uygulamalar'a sürükle penceresini ekledi.

**1.3 ile gelenler:** MikFX'in yeni adı **MicDeck** (ayarların taşınır) · dört kolay ayarlı **basit mod** ve **kurulum sihirbazı** · yeni filtreler: **Alçak Frekans Kesici**, **Sibilans Giderici**, **Parametrik Ekolayzır**, **Yankı Giderici**, **Ses Değiştirici** (kalın/ince, robot, telsiz), RNNoise **Bastırma Şiddeti** · ekolayzır eğrili **canlı spektrum** · **Linux** desteği · "Açılışta başlat" artık güncellemelerden sonra kapanmıyor.
