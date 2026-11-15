# MicDeck

**OBS Studio'nun mikrofon filtreleri, her uygulamada.** MicDeck, OBS'te kullandığın filtreleri (RNNoise gürültü bastırma, gürültü kapısı, sıkıştırıcı, sınırlayıcı, genişletici, 3 bantlı EQ…) mikrofonuna gerçek zamanlı uygular. Temizlenmiş ses Discord, Zoom, Teams, kayıt programları ve mikrofon kullanan diğer tüm uygulamalara gider. macOS ve Windows'ta çalışır.

[English](README.md) · [**İndir**](https://github.com/Semmellow/micdeck/releases/latest)

![MicDeck](docs/screenshot-tr.png)

```
Mikrofon ──► MicDeck (filtre zinciri) ──► Sanal kablo ──► Discord / Zoom / kayıt / …
                                    └──► (isteğe bağlı) kulaklık: "Kendini dinle"
```

## Özellikler

- **OBS'teki filtrelerin aynısı:** Gürültü Bastırma (RNNoise), Gürültü Kapısı, Sıkıştırıcı, Sınırlayıcı, Genişletici, Yukarı Doğru Sıkıştırıcı, 3 Bantlı Ekolayzır, Kazanç ve Polariteyi Ters Çevir. Algoritmalar OBS'in kendi kaynak kodundan taşındı; ayarlar, aralıklar ve varsayılanlar da OBS'tekiyle aynı.
- **OBS'ten tek tıkla içe aktarma:** MicDeck, OBS'teki sahne koleksiyonlarını bulur ve mikrofonundaki filtreleri ayarlarıyla birlikte birebir alır.
- **Arka planda çalışma:** Pencereyi kapatınca menü çubuğunda (macOS) veya sistem tepsisinde (Windows) çalışmaya devam eder.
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

MicDeck kabloyu kendisi bulur ve çıkış olarak seçer.

### 2. MicDeck'i kur

En son sürümü [**Releases**](https://github.com/Semmellow/micdeck/releases/latest) sayfasından indir.

**macOS:** `MicDeck-x.y.z-mac-arm64.dmg` (Apple Silicon: M1/M2/M3/M4) ya da `MicDeck-x.y.z-mac-x64.dmg` (Intel) dosyasını indir. Dosyayı aç ve **MicDeck**'i **Applications (Uygulamalar)** klasörüne sürükle.

Uygulama Apple tarafından onaylanmadığı (notarize edilmediği) için ilk açılış engellenir:

1. MicDeck'i bir kez açmayı dene ve çıkan uyarıyı kapat.
2. **Sistem Ayarları → Gizlilik ve Güvenlik** bölümüne git ve MicDeck'in yanındaki **Yine de Aç**'a tıkla.
3. Mikrofon izni istendiğinde izin ver.

**Windows:** `MicDeck-Setup-x.y.z.exe` dosyasını indirip çalıştır. Tek tıkla kurulur ve MicDeck'i açar. Kurulum dosyası dijital olarak imzalı olmadığı için Windows SmartScreen uyarı gösterebilir: **Ek bilgi → Yine de çalıştır**'a tıkla.

### 3. Uygulamalarını ayarla

- **Discord:** Ayarlar → Ses ve Görüntü → **Giriş Aygıtı**: `BlackHole 2ch` (macOS) veya `CABLE Output` (Windows).
- **Discord'un kendi filtrelerini kapat:** Gürültü Bastırma, Yankı Giderme ve Otomatik Kazanç Kontrolü. Aksi halde sesin iki kez işlenir.
- **Diğer uygulamalar** (Zoom, OBS, QuickTime, Audacity…): mikrofon olarak aynı aygıtı seç.

## Kullanım

- **Filtre ekleme:** **+** düğmesi OBS'teki filtre listesinin aynısını açar. **−** seçili filtreyi kaldırır, **↑ ↓** sırayı değiştirir, kutucuk filtreyi açıp kapatır. Değişiklikler anında duyulur.
- **OBS'ten içe aktarma:** Mikrofon kaynağını seç ve **Değiştir**'e (veya **Sona ekle**'ye) bas. MicDeck şu klasörlere bakar:
  - macOS: `~/Library/Application Support/obs-studio/basic/scenes/`
  - Windows: `%APPDATA%\obs-studio\basic\scenes\`

  İstersen bir sahne koleksiyonu `.json` dosyasını elle de seçebilirsin.
- **Filtreler: AÇIK/KAPALI:** Tüm zinciri tek tıkla devre dışı bırakır, böylece önceki ve sonraki sesi karşılaştırabilirsin.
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
```

`v*` biçiminde bir etiket gönderildiğinde GitHub Actions iki platformu da derler ve yeni bir sürüm yayınlar.

## Lisans

GPL-2.0-or-later ([LICENSE](LICENSE)). Filtre algoritmaları OBS Studio'yu (GPL-2.0) izler. RNNoise © Xiph.Org Foundation (BSD-3-Clause), WebAssembly derlemesi © Jitsi (Apache-2.0). Ayrıntılar için [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) dosyasına bak.

MicDeck'in OBS Project ile bir bağlantısı yoktur ve OBS Project tarafından desteklenmez.
