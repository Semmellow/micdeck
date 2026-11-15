# MicDeck — tasarım (onaylandı 2026-11-15)

**Amaç:** OBS mikrofon filtrelerini OBS dışında (Discord, kayıt, her yer) gerçek zamanlı kullanmak. macOS + Windows.

**Yaklaşımlar:** (1) Electron + AudioWorklet — tek kod iki platform, seçildi. (2) Python + PortAudio — örnek bazlı DSP için yavaş, paketleme zor. (3) Yerel C++/Rust — en düşük gecikme ama iki platformda derleme/bakım yükü.

**Kararlar:** İşlenmiş ses sanal kabloya (BlackHole / VB-Cable) gider. Filtreler OBS kaynak algoritmalarından taşındı, ayar anahtarları OBS JSON'uyla aynı. RNNoise pakete gömülü (kullanıcı şartı). Pencere kapatılınca tepside çalışmaya devam eder. İlk çalıştırmada açılışta başlatma açılır, iki platformda da (kullanıcı şartı). OBS sahne koleksiyonundan içe aktarma vardır.

**Kapsam dışı:** VST, NVIDIA denoiser, yan zincir.
