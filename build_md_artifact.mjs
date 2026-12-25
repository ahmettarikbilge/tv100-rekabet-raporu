import fs from 'node:fs';
import path from 'node:path';

const ARTIFACT_DIR = '/Users/ahmettarikbilge/.gemini/antigravity/brain/531a21d6-f558-48ee-a833-ed7808fcbe9c';
const CREATIVES_OUT = path.join(ARTIFACT_DIR, 'all_creatives');
fs.mkdirSync(CREATIVES_OUT, { recursive: true });

const data = JSON.parse(fs.readFileSync(path.resolve('reports/final_premium_ads.json'), 'utf-8'));
const { rows, siteSummary } = data;

// Copy each referenced creative into artifact dir with flat unique name
const artifactImgMap = new Map();
let imgCounter = 0;
for (const r of rows) {
  if (!r.creativeRelPath) continue;
  const srcAbs = path.resolve(r.creativeRelPath);
  if (!fs.existsSync(srcAbs)) continue;
  if (!artifactImgMap.has(r.creativeRelPath)) {
    const ext = path.extname(srcAbs) || '.png';
    const base = path.basename(srcAbs, ext);
    const destName = `${String(++imgCounter).padStart(3, '0')}_${r.domain}_${base}${ext}`;
    const destAbs = path.join(CREATIVES_OUT, destName);
    fs.copyFileSync(srcAbs, destAbs);
    artifactImgMap.set(r.creativeRelPath, destAbs);
  }
}

const lines = [];
lines.push('# 28 Haber Sitesi — Direkt / Premium Reklam & Video Pre-roll Rekabet Raporu');
lines.push('');
lines.push('> [!NOTE]');
lines.push(`> **28 haber sitesi** canlı olarak tarandı; **361+ Google AdSense/AdX ve programatik reklam** filtrelendi. Aşağıda yalnızca yayıncılara doğrudan reklam veren **47 tekil marka**, **132 direkt/premium yerleşim** ve **12 Video Pre-roll** kampanyası ortalanmış görselleriyle yer almaktadır.`);
lines.push('');
lines.push('---');
lines.push('');

// 1. Top Brands Summary
lines.push('## 1. En Çok Reklam Veren Markalar (Özet)');
lines.push('');
lines.push('| # | Marka Adı | Sektör | Yerleşim | Yayınlandığı Siteler |');
lines.push('| :---: | :--- | :--- | :---: | :--- |');

const brandStats = {};
for (const r of rows) {
  if (!brandStats[r.brand]) brandStats[r.brand] = { brand: r.brand, sector: r.sector, count: 0, sites: new Set() };
  brandStats[r.brand].count++;
  brandStats[r.brand].sites.add(r.site);
}
const sortedBrands = Object.values(brandStats).sort((a, b) => b.count - a.count || a.brand.localeCompare(b.brand, 'tr'));
sortedBrands.forEach((b, i) => {
  lines.push(`| ${i + 1} | **${b.brand}** | ${b.sector} | **${b.count}** | ${Array.from(b.sites).join(', ')} |`);
});
lines.push('');
lines.push('---');
lines.push('');

// 2. Video Pre-roll Section
const prerolls = rows.filter((r) => r.format === 'Video Pre-roll');
lines.push(`## 2. Video Pre-roll Reklamları (${prerolls.length} Adet)`);
lines.push('');
lines.push('| Site | Platform | Boyutlar | Marka Adı | Kampanya Adı |');
lines.push('| :--- | :--- | :--- | :--- | :--- |');
for (const r of prerolls) {
  lines.push(`| **${r.site}** | ${r.platform} | \`${r.dimensions}\` | **${r.brand}** | ${r.campaign} |`);
}
lines.push('');
for (const r of prerolls) {
  const img = artifactImgMap.get(r.creativeRelPath);
  if (!img) continue;
  lines.push(`### ${r.site} — Video Pre-roll: ${r.brand}`);
  lines.push(`- **Kampanya:** ${r.campaign} | **Platform:** ${r.platform} | **Boyut:** \`${r.dimensions}\``);
  lines.push('');
  lines.push('<p align="center">');
  lines.push(`  <img src="${img}" alt="${r.site} - ${r.brand}" width="620" />`);
  lines.push('</p>');
  lines.push('');
}
lines.push('---');
lines.push('');

// 3. Master Table of all 132 Direct Ads
lines.push(`## 3. Tüm Direkt / Premium Reklamlar Master Tablosu (${rows.length} Yerleşim)`);
lines.push('');
lines.push('| Site | Reklam Formatı | Platform | Boyutlar | Marka Adı | Kampanya Adı |');
lines.push('| :--- | :--- | :--- | :--- | :--- | :--- |');
for (const r of rows) {
  lines.push(`| **${r.site}** | ${r.format} | ${r.platform} | \`${r.dimensions}\` | **${r.brand}** | ${r.campaign} |`);
}
lines.push('');
lines.push('---');
lines.push('');

// 4. Site-by-site centered visuals (grouped by site, all non-preroll ads with images)
lines.push('## 4. Site Bazlı Ortalanmış Reklam Görselleri');
lines.push('');

const bySite = {};
for (const r of rows) {
  if (r.format === 'Video Pre-roll') continue; // Already shown in Section 2
  if (!bySite[r.site]) bySite[r.site] = [];
  bySite[r.site].push(r);
}

for (const siteName of Object.keys(bySite).sort((a, b) => a.localeCompare(b, 'tr'))) {
  const list = bySite[siteName];
  lines.push(`### ${siteName} (${list.length} Direkt Reklam)`);
  lines.push('');
  for (const r of list) {
    const img = artifactImgMap.get(r.creativeRelPath);
    const widthAttr = /kule|pageskin/i.test(r.format) ? 220 : (/300x250|320x|mobil/i.test(r.dimensions) ? 360 : 680);
    lines.push(`**${r.brand}** — ${r.campaign}`);
    lines.push(`- **Format:** ${r.format} | **Platform:** ${r.platform} | **Boyut:** \`${r.dimensions}\``);
    lines.push('');
    if (img) {
      lines.push('<p align="center">');
      lines.push(`  <img src="${img}" alt="${r.site} - ${r.brand}" width="${widthAttr}" />`);
      lines.push('</p>');
      lines.push('');
    }
  }
  lines.push('---');
  lines.push('');
}

// 5. All 28 Sites Scan Status
lines.push('## 5. Takip Edilen 28 Haber Sitesi — Tarama Özeti');
lines.push('');
lines.push('| # | Site | Direkt / Premium Reklam | Video Pre-roll | Elenen Google / Programatik |');
lines.push('| :---: | :--- | :---: | :---: | :---: |');
siteSummary.forEach((s, i) => {
  lines.push(`| ${i + 1} | **${s.site}** | **${s.directCount}** | ${s.prerollCount} | ${s.filteredGoogleCount} |`);
});
lines.push('');

const outPath = path.join(ARTIFACT_DIR, 'tum_siteler_direkt_reklam_raporu.md');
fs.writeFileSync(outPath, lines.join('\n'), 'utf-8');
console.log(`Markdown raporu oluşturuldu: ${outPath} (${lines.length} satır, ${imgCounter} kopyalanan görsel)`);
