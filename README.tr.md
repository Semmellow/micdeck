# MicDeck

**OBS Studio'nun mikrofon filtreleri, her uygulamada.** MicDeck, OBS'te kullandığın filtreleri (RNNoise gürültü bastırma, gürültü kapısı, sıkıştırıcı, sınırlayıcı, genişletici, 3 bantlı EQ…) mikrofonuna gerçek zamanlı uygular. Temizlenmiş ses Discord, Zoom, Teams, kayıt programları ve mikrofon kullanan diğer tüm uygulamalara gider. macOS, Windows ve Linux'ta çalışır.

[English](README.md) · [**İndir**](https://github.com/Semmellow/micdeck/releases/latest)

![MicDeck basit mod](docs/simple-tr.png)

```
Mikrofon ──► MicDeck (filtre zinciri) ──► Sanal kablo ──► Discord / Zoom / kayıt / …
                                    └──► (isteğe bağlı) kulaklık: "Kendini dinle"
```

## Özellikler

- **Herkes için basit mod:** dört anlaşılır ayar (isteğe bağlı oda yankısı azaltmalı gürültü temizleme, ses seviyesi, konuşmuyorken sustur, ses tonu), eğlenceli bir ses efekti (Kalın, İnce, Robot, Telsiz) ve tek bir *Otomatik ayarla* düğmesi. Filtre zincirini MicDeck senin için kurar. Canlı seviyeler, gürültü kapısı görünümü ve *basılı tut: filtresiz dinle* düğmesiyle tam filtre zinciri için istediğin zaman **Gelişmiş**'e geçebilirsin:

  ![Gelişmiş mod](docs/screenshot-tr.png)
- **Kurulum sihirbazı:** İlk açılışta MicDeck seni adım adım yönlendirir: mikrofonunu seçersin, sanal kabloyu kurarsın, ayarlar sesine göre yapılır ve Discord'u ayarlarsın. Ekrandaki durum satırı sesinin nereye gittiğini her zaman söyler.

- **OBS'teki filtrelerin aynısı:** Gürültü Bastırma (RNNoise), Gürültü Kapısı, Sıkıştırıcı, Sınırlayıcı, Genişletici, Yukarı Doğru Sıkıştırıcı, 3 Bantlı Ekolayzır, Kazanç ve Polariteyi Ters Çevir. Algoritmalar OBS'in kendi kaynak kodundan taşındı; ayarlar, aralıklar ve varsayılanlar da OBS'tekiyle aynı.
- **OBS'te olmayan ek filtreler:** Alçak Frekans Kesici (uğultuyu ve masa darbelerini keser), Sibilans Giderici (sert "s" seslerini yumuşatır), 4 bantlı Parametrik Ekolayzır, oda yankısını azaltan **Yankı Giderici** ve **Ses Değiştirici** (kalın/ince ses, robot ve telsiz efektleri). RNNoise'a da *Bastırma Şiddeti* ayarı geldi; ortam sesinin bir kısmını bırakabilirsin.
- **Canlı spektrum:** Sesini filtrelerden önce ve sonra gör; düzenlediğin ekolayzırın ya da kesicinin eğrisini birebir izle.
- **OBS'ten tek tıkla içe aktarma:** MicDeck, OBS'teki sahne koleksiyonlarını bulur ve mikrofonundaki filtreleri ayarlarıyla birlikte birebir alır.
- **OBS'e aktarma:** MicDeck ayarlarını, mikrofon kaynağı ve filtreleriyle yeni bir OBS sahne koleksiyonu olarak kaydeder. OBS'te karşılığı olmayan filtreler atlanır ve hangileri olduğu söylenir.
- **Açık, Koyu ya da Sistem teması**; macOS, Windows ve Linux'ta sisteme uygun pencere.
- **Arka planda çalışma:** Pencereyi kapatınca menü çubuğunda (macOS) veya sistem tepsisinde (Windows, Linux) çalışmaya devam eder.
- **Bilgisayarla birlikte başlar** (istersen kapatabilirsin) ve arka planda, pencere açmadan açılır.
- **Düşük CPU ve düşük gecikme:** Filtreler gerçek zamanlı ses iş parçacığında çalışır ve yaklaşık 10–20 ms gecikme ekler.
- **Otomatik ayarla:** 3 saniye sessiz kal, 5 saniye konuş. MicDeck mikrofonunu ölçer ve kazancı, gürültü kapısını ve sıkıştırıcıyı senin için ayarlar.
- **Önce/sonra ses testi:** 5 saniye kayıt al ve sesini filtresiz ve filtreli olarak dinle.
- **Ön ayarlar:** Discord, yayın ve podcast için hazır filtre zincirleri. Kendi ön ayarlarını kaydedebilir, dışa aktarıp başkalarıyla paylaşabilirsin.
- **Genel kısayollar ve sessize alma:** Mikrofonu tüm uygulamalar için aynı anda kapatabilir ya da filtreleri açıp kapatabilirsin; MicDeck arka plandayken de çalışır. Varsayılan kısayollar Ctrl/⌘+Alt+M ve Ctrl/⌘+Alt+B, istersen değiştirebilirsin.
- **Güncelleme bildirimi:** Yeni bir sürüm çıktığında MicDeck sana haber verir.
- **Diller:** Türkçe ve İngilizce.

## Kurulum

### 1. Ücretsiz sanal ses kablosunu kur (bir kez)

MicDeck işlenmiş sesi sanal bir ses aygıtına gönderir. Uygulamaların da bu aygıtı mikrofon olarak kullanır.

| | Kurulacak | MicDeck çıkışı | Discord vb.'de mikrofon |
|---|---|---|---|
| **macOS** | [BlackHole 2ch](https://existential.audio/blackhole/) (veya `brew install blackhole-2ch`) | `BlackHole 2ch` | `BlackHole 2ch` |
| **Windows** | [VB-Audio Virtual Cable](https://vb-audio.com/Cable/) (kurulumdan sonra bilgisayarı yeniden başlat) | `CABLE Input` | `CABLE Output` |
| **Linux** | Gerek yok: MicDeck kendisi oluşturur (PipeWire veya PulseAudio; `pactl` gerekir) | `MicDeck Output` | `MicDeck Microphone` |

MicDeck kabloyu kendisi bulur ve çıkış olarak seçer.

### 2. MicDeck'i kur

En son sürümü [**Releases**](https://github.com/Semmellow/micdeck/releases/latest) sayfasından indir.

**macOS:** `MicDeck-x.y.z-mac-arm64.dmg` (Apple Silicon: M1/M2/M3/M4) ya da `MicDeck-x.y.z-mac-x64.dmg` (Intel) dosyasını indir. Dosyayı aç ve **MicDeck**'i **Applications (Uygulamalar)** klasörüne sürükle.

Uygulama Apple tarafından onaylanmadığı (notarize edilmediği) için ilk açılış engellenir:

1. MicDeck'i bir kez açmayı dene ve çıkan uyarıyı kapat.
2. **Sistem Ayarları → Gizlilik ve Güvenlik** bölümüne git ve MicDeck'in yanındaki **Yine de Aç**'a tıkla.
3. Mikrofon izni istendiğinde izin ver.

**Windows:** `MicDeck-Setup-x.y.z.exe` dosyasını indirip çalıştır. Tek tıkla kurulur ve MicDeck'i açar. Kurulum dosyası dijital olarak imzalı olmadığı için Windows SmartScreen uyarı gösterebilir: **Ek bilgi → Yine de çalıştır**'a tıkla.

**Linux:** `MicDeck-x.y.z-linux-x86_64.AppImage` (her dağıtımda çalışır: çalıştırılabilir yap ve aç) ya da `MicDeck-x.y.z-linux-amd64.deb` (Ubuntu/Debian: `sudo apt install ./MicDeck-*.deb`) indir. AppImage `libfuse.so.2` hatasıyla açılmazsa FUSE 2'yi kur (`sudo apt install libfuse2t64`, Ubuntu 22.04'te `libfuse2`) ya da `.deb`'i kullan.

### 3. Uygulamalarını ayarla

- **Discord:** Ayarlar → Ses ve Görüntü → **Giriş Aygıtı**: `BlackHole 2ch` (macOS), `CABLE Output` (Windows) veya `MicDeck Microphone` (Linux).
- **Discord'un kendi filtrelerini kapat:** Gürültü Bastırma, Yankı Giderme ve Otomatik Kazanç Kontrolü. Aksi halde sesin iki kez işlenir.
- **Diğer uygulamalar** (Zoom, OBS, QuickTime, Audacity…): mikrofon olarak aynı aygıtı seç.

## Kullanım

- **Basit ya da Gelişmiş:** sol üstteki düğmeyle geçiş yap. Gelişmiş'i ilk açtığında basit ayarların oraya taşınır; sonrasında her mod kendi ayarını korur.
- **Filtre ekleme:** Kenar çubuğundaki **Filtre ekle…** OBS'teki filtre listesinin aynısını açar. **−** seçili filtreyi kaldırır, **↑ ↓** sırayı değiştirir, filtre adının yanındaki anahtar filtreyi açıp kapatır. Değişiklikler anında duyulur.
- **OBS'ten içe aktarma:** Mikrofon kaynağını seç ve **Değiştir**'e (veya **Sona ekle**'ye) bas. MicDeck şu klasörlere bakar:
  - macOS: `~/Library/Application Support/obs-studio/basic/scenes/`
  - Windows: `%APPDATA%\obs-studio\basic\scenes\`

  İstersen bir sahne koleksiyonu `.json` dosyasını elle de seçebilirsin.
- **OBS'e aktarma:** Kenar çubuğunda **OBS'e aktar**'a tıkla ve dosyayı kaydet. OBS'te *Sahne Koleksiyonu → İçe Aktar* ile dosyayı seç, sonra *MicDeck* koleksiyonuna geç. OBS'teki mevcut sahnelerin değişmez.
- **Filtreler anahtarı** (sağ üst): Tüm zinciri tek tıkla devre dışı bırakır, böylece önceki ve sonraki sesi karşılaştırabilirsin.
- **Kendini dinle:** İşlenmiş sesi kulaklığından çalar.
- **Mikrofonun kısık mı?** **Otomatik ayarla**'yı kullan. İstersen gürültü kapısının *Açılma/Kapanma Eşiği*'ni elle de düşürebilir ya da sistem ses ayarlarından giriş seviyesini artırabilirsin.

## Kaynaktan derleme

[Node.js](https://nodejs.org) 20 veya üstü gerekir.

```bash
npm install
npm start            # geliştirme modunda çalıştır
npm test             # filtre (DSP) ve OBS içe aktarma testleri
npm run dist:mac     # macOS'ta  → dist/*.dmg
npm run dist:win     # Windows'ta → dist/*.exe
npm run dist:linux   # Linux'ta   → dist/*.AppImage, dist/*.deb
```

`v*` biçiminde bir etiket gönderildiğinde GitHub Actions üç platformu da derler ve yeni bir sürüm yayınlar.

## Lisans

GPL-2.0-or-later ([LICENSE](LICENSE)). Filtre algoritmaları OBS Studio'yu (GPL-2.0) izler. RNNoise © Xiph.Org Foundation (BSD-3-Clause), WebAssembly derlemesi © Jitsi (Apache-2.0). Ayrıntılar için [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) dosyasına bak.

MicDeck'in OBS Project ile bir bağlantısı yoktur ve OBS Project tarafından desteklenmez.
