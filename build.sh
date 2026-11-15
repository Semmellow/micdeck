#!/bin/bash
# MicDeck'i macOS (dmg) ve Windows (zip + kurulum) için derler. Kullanım: bash build.sh
set -e
cd "$(dirname "$0")"
exec > >(tee build.log) 2>&1

if ! command -v npm >/dev/null; then
  echo "❌ Node.js bulunamadı. Önce:  brew install node   (veya https://nodejs.org)"; exit 1
fi
echo "▶ Node $(node -v), npm $(npm -v)"

echo "▶ Bağımlılıklar kuruluyor (Electron iniyor, birkaç dakika sürebilir)…"
npm install --no-audit --no-fund

echo "▶ Testler…"
npm test

echo "▶ macOS paketi (Apple Silicon + Intel)…"
npx electron-builder --mac --publish never

# Mac'te Windows derlerken exe kaynak düzenleme (simge/sürüm bilgisi) Wine ister; atlanır.
echo "▶ Windows paketi (zip, kurulum gerektirmez)…"
npx electron-builder --win zip --x64 -c.win.signAndEditExecutable=false --publish never

echo "▶ Windows kurulum dosyası (NSIS)…"
if npx electron-builder --win nsis --x64 -c.win.signAndEditExecutable=false --publish never; then
  echo "✓ Kurulum dosyası hazır"
else
  echo "⚠ NSIS kurulum dosyası bu Mac'te üretilemedi (Wine gerekiyor olabilir). Windows için zip sürümü hazır."
fi

echo
echo "✅ BİTTİ. Çıktılar:"
ls -lh dist/*.dmg dist/*.zip dist/*.exe 2>/dev/null || true
open dist
