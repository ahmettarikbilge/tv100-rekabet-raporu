import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

console.log('=== GÜNLÜK DİJİTAL REKLAM REKABET RAPORU BAŞLIYOR ===');
const forceFresh = process.argv.includes('--fresh');
const publish = process.argv.includes('--publish');

if (forceFresh) {
  console.log('[1/4] Eski tarama önbellekleri temizleniyor (--fresh)...');
  const deepRoot = path.resolve('deep_reports');
  if (fs.existsSync(deepRoot)) {
    const ocrCache = path.join(deepRoot, 'all_deep_ocr.json');
    if (fs.existsSync(ocrCache)) fs.unlinkSync(ocrCache);
    for (const d of fs.readdirSync(deepRoot)) {
      const f = path.join(deepRoot, d, 'deep_scan.json');
      if (fs.existsSync(f)) fs.unlinkSync(f);
      const cr = path.join(deepRoot, d, 'creatives');
      if (fs.existsSync(cr)) fs.rmSync(cr, { recursive: true, force: true });
    }
  }
}

console.log('\n[1/4] 28 haber sitesi derin çoklu-rotasyon taraması çalışıyor...');
execSync('node deep_batch_all.mjs', { stdio: 'inherit' });

console.log('\n[2/4] Reklam görselleri OCR ile okunuyor...');
if (process.platform === 'darwin') {
  execSync('swiftc -O ocr_deep_all.swift -o /tmp/ocr_deep_all && /tmp/ocr_deep_all', { stdio: 'inherit' });
} else {
  console.log('macOS dışı sistem algılandı — mevcut OCR önbelleği korunuyor (Windows/Linux için tesseract.js eklenebilir).');
}

console.log('\n[3/4] WebP sıkıştırmalı public/ sitesi oluşturuluyor...');
execSync('node build_tabbed_html.mjs', { stdio: 'inherit' });

if (publish) {
  console.log('\n[4/4] GitHub yedekleme ve Cloudflare Pages otomatik yayını tetikleniyor...');
  const today = new Date().toISOString().slice(0, 10);
  execSync('git add -A', { stdio: 'inherit' });
  try {
    execSync(`git commit -m "Günlük dijital reklam raporu: ${today}"`, { stdio: 'inherit' });
    execSync('git push', { stdio: 'inherit' });
    console.log('GitHub + Cloudflare Pages yayını başarıyla tetiklendi!');
  } catch {
    console.log('Yeni değişiklik yok veya git remote henüz bağlı değil.');
  }
}

console.log('\n=== GÜNLÜK RAPOR TAMAMLANDI ===');
