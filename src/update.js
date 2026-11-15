// Güncelleme denetimi: GitHub'daki son sürümü mevcut sürümle karşılaştırır ve bu platforma uygun indirme dosyasını seçer.

export function compareVersions(a, b) {
  const pa = String(a).replace(/^v/, '').split('-')[0].split('.').map(Number);
  const pb = String(b).replace(/^v/, '').split('-')[0].split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

export function pickAsset(assets, platform, arch) {
  const list = assets || [];
  if (platform === 'darwin') {
    const want = arch === 'arm64' ? '-mac-arm64.dmg' : '-mac-x64.dmg';
    return list.find((a) => a.name.endsWith(want)) || null;
  }
  if (platform === 'win32') return list.find((a) => /setup.*\.exe$/i.test(a.name)) || null;
  return null;
}

// release: GitHub API /releases/latest yanıtı. Döner: null ya da { version, url, page }
export function findUpdate(release, current, platform, arch) {
  if (!release || release.draft || release.prerelease || !release.tag_name) return null;
  if (compareVersions(release.tag_name, current) <= 0) return null;
  const asset = pickAsset(release.assets, platform, arch);
  return { version: release.tag_name.replace(/^v/, ''), url: asset?.browser_download_url || release.html_url, page: release.html_url };
}
