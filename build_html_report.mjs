import fs from 'node:fs';
import path from 'node:path';

const allSites = JSON.parse(fs.readFileSync(path.resolve('reports/all_sites_data.json'), 'utf-8'));
const ocrMap = JSON.parse(fs.readFileSync(path.resolve('reports/ocr_results.json'), 'utf-8'));

// Noise / cookie / self-promo / residual Google-programmatic filter
const NOISE_REGEX = /tüm çerezleri kabul|çerez ayarlarına git|çerez politikası|google'da takip edin|tercih edilen kaynaklar|bildirimlere izin ver|size bildirim göndermek|nadirgold|siteye git|occasion|tchibo|honor x9e|semrush|ilaçsız yaşam|üm[iı]t akta[sş]|troy \*|giris$|reklam[iı] geç$/i;

// Known Turkish & Global Direct/Premium Brand Rules (order matters for specificity)
const BRAND_RULES = [
  { regex: /garanti\s*bbv|tami\s*(fiziki\s*)?pos|paracard\s*bonus/i, brand: 'Garanti BBVA', sector: 'Bankacılık & Finans' },
  { regex: /türkiye\s*hayat\s*emekl|turkiye\s*hayat\s*emekl/i, brand: 'Türkiye Hayat Emeklilik', sector: 'Sigorta & BES' },
  { regex: /kat[iı]l[iı]m\s*emeklilik|erken\s*bes/i, brand: 'Katılım Emeklilik', sector: 'Sigorta & BES' },
  { regex: /hayat\s*finans|günlük\s*hayat\s*hesap/i, brand: 'Hayat Finans', sector: 'Bankacılık & Finans' },
  { regex: /vak[iı]f\s*kat[iı]l[iı]m|vaki[ef]m.*40\.000/i, brand: 'Vakıf Katılım', sector: 'Bankacılık & Finans' },
  { regex: /vak[iı]fbank/i, brand: 'VakıfBank', sector: 'Bankacılık & Finans' },
  { regex: /kuveytt[üu]rk|kuueytt[üu]rk|ceb[iı]mpos/i, brand: 'Kuveyt Türk', sector: 'Bankacılık & Finans' },
  { regex: /halkbank|paraf\s*premium|halk[iı]n\s*akademisi/i, brand: 'Halkbank', sector: 'Bankacılık & Finans' },
  { regex: /i[sş]cep|i[sş]\s*banka|isbank\.com|maxipuan/i, brand: 'Türkiye İş Bankası', sector: 'Bankacılık & Finans' },
  { regex: /i[sş]\s*sanat|isanai|schönbrunn/i, brand: 'İş Sanat', sector: 'Kültür & Sanat' },
  { regex: /akbank|wings.*mil\s*puan|juzdan/i, brand: 'Akbank', sector: 'Bankacılık & Finans' },
  { regex: /teb\s*portf[öo]y|bnp\s*paribas/i, brand: 'TEB Portföy', sector: 'Bankacılık & Finans' },
  { regex: /yap[iı]\s*kredi|yapikredi/i, brand: 'Yapı Kredi', sector: 'Bankacılık & Finans' },
  { regex: /denizbank/i, brand: 'DenizBank', sector: 'Bankacılık & Finans' },
  { regex: /\bqnb\b|qnbcard|anbcard/i, brand: 'QNB', sector: 'Bankacılık & Finans' },
  { regex: /fibabanka|kiraz\s*hesap/i, brand: 'Fibabanka', sector: 'Bankacılık & Finans' },
  { regex: /merkezi\s*kay[iı]t/i, brand: 'Merkezi Kayıt İstanbul (MKK)', sector: 'Bankacılık & Finans' },
  { regex: /kat[iı]l[iı]m\s*finans\s*sekt[öo]r/i, brand: 'TKBB / Katılım Finans', sector: 'Bankacılık & Finans' },
  { regex: /eminevim/i, brand: 'Eminevim', sector: 'Tasarruf Finansman' },
  { regex: /fuzul/i, brand: 'Fuzul Ev', sector: 'Tasarruf Finansman' },
  { regex: /albayrak\s*tasarruf/i, brand: 'Albayrak Tasarruf Finansman', sector: 'Tasarruf Finansman' },
  { regex: /turkish\s*airlines|tk\s*asistan/i, brand: 'Türk Hava Yolları (THY)', sector: 'Turizm & Havacılık' },
  { regex: /\bajet\b/i, brand: 'AJet', sector: 'Turizm & Havacılık' },
  { regex: /etstur|ets'des/i, brand: 'Etstur', sector: 'Turizm & Havacılık' },
  { regex: /turkcell|superonline|superfiber|turkci.*1000/i, brand: 'Turkcell Superonline', sector: 'Telekomünikasyon' },
  { regex: /t[üu]rk\s*telekom|playstore\.com/i, brand: 'Türk Telekom', sector: 'Telekomünikasyon' },
  { regex: /emlak\s*konut|prakkonut|drakkonut|enlak\s*konut/i, brand: 'Emlak Konut', sector: 'Gayrimenkul & AVM' },
  { regex: /i[sş][iı]l\s*i[sş][iı]l|istanbul\s*al[iı][sş]veri[sş]\s*merkezi/i, brand: 'İstanbul Alışveriş Merkezi (İFM)', sector: 'Gayrimenkul & AVM' },
  { regex: /casper|excalibur|nirvana\s*s100/i, brand: 'Casper', sector: 'Teknoloji & Elektronik' },
  { regex: /volvo/i, brand: 'Volvo', sector: 'Otomotiv & Akaryakıt' },
  { regex: /audi\s*a3/i, brand: 'Audi', sector: 'Otomotiv & Akaryakıt' },
  { regex: /jeep\.?\s*compass/i, brand: 'Jeep', sector: 'Otomotiv & Akaryakıt' },
  { regex: /petlas/i, brand: 'Petlas', sector: 'Otomotiv & Akaryakıt' },
  { regex: /castrol/i, brand: 'Castrol', sector: 'Otomotiv & Akaryakıt' },
  { regex: /opet|fasty/i, brand: 'Opet', sector: 'Otomotiv & Akaryakıt' },
  { regex: /trendyol/i, brand: 'Trendyol', sector: 'E-Ticaret & Perakende' },
  { regex: /ki[gğ][iı]l[iı]/i, brand: 'Kiğılı', sector: 'Moda & Perakende' },
  { regex: /vogel/i, brand: 'Vogel', sector: 'Moda & Perakende' },
  { regex: /north\s*sails|nobth\s*sails/i, brand: 'North Sails', sector: 'Moda & Perakende' },
  { regex: /\blilly\b/i, brand: 'Eli Lilly', sector: 'Sağlık & İlaç' },
  { regex: /terakki/i, brand: 'Terakki Vakfı Okulları', sector: 'Eğitim' },
  { regex: /h[iı]zl[iı]\s*[çc]i[çc]ek/i, brand: 'Hızlı Çiçek', sector: 'E-Ticaret & Perakende' },
  { regex: /binance/i, brand: 'Binance', sector: 'Kripto & Fintech' },
  { regex: /daha\s*17|dahaizoyun/i, brand: 'Daha Daha (Coca-Cola)', sector: 'FMCG & İçecek' },
  { regex: /ak[iı]ll[iı]\s*fatura/i, brand: 'Akıllı Fatura', sector: 'Teknoloji & Yazılım' },
  { regex: /iphone\s*18\s*pro|va'dan.*fiyatlarla/i, brand: 'Garanti BBVA', sector: 'Bankacılık & Finans' }
];

function extractCampaign(brand, ocrText, fallback) {
  const t = (ocrText || '').replace(/\s+/g, ' ').trim();
  if (/iphone\s*kirala|iphone\s*18\s*pro/i.test(t)) return 'Garanti BBVA Mobil\'den iPhone Kirala (Aylık 5.750 TL)';
  if (/dijital\s*asistan.*ugi/i.test(t)) return 'İşinizin Dijital Asistanı Ugi';
  if (/bist\s*30/i.test(t)) return 'BIST 30 Al/Sat Sinyalleri';
  if (/tami\s*(fiziki\s*)?pos/i.test(t)) return 'Tami Fiziki POS\'a Başvur';
  if (/bes\s*birikim/i.test(t)) return 'BES Birikimlerinizi Yıl Bitmeden İleri Taşıyın (Son Gün 30 Aralık)';
  if (/40\.000.*promosyon/i.test(t)) return 'Emeklilere 40.000 TL\'ye Varan Promosyon';
  if (/100\.000.*0,99/i.test(t)) return 'İşCep 100.000 TL %0,99 Faizli Nakit Fırsatı';
  if (/250\s*tl.*sabit.*visa/i.test(t)) return 'İşCep Visa ile 250 TL Sabit Yurt Dışı Para Transferi';
  if (/is\s*cep\s*hayat|iscep\s*hayat/i.test(t)) return 'İşCep Hayatım — Evinizin Tüm İhtiyaçları';
  if (/maxipuan/i.test(t)) return 'Maximum Kart MaxiPuan Fırsatı';
  if (/kobi.*özel|bana\s*göre\s*bankacılık/i.test(t)) return 'Bana Göre Bankacılık — KOBİ\'lere Özel Çözümler';
  if (/paraf\s*premium/i.test(t)) return 'Paraf Premium\'la Hayat Size Özel (Ayda 36.000 TL Kazanç)';
  if (/halk[iı]n\s*akademisi/i.test(t)) return 'Halkın Akademisi — Herkese Açık & Ücretsiz';
  if (/excalibur.*g915/i.test(t)) return 'Excalibur G915 — Güçlü. Hızlı. İnce.';
  if (/excalibur.*g8|excalibur.*gab7|b[üu]y[üu]k\s*ekran/i.test(t)) return 'Excalibur G887 — Büyük Ekran Büyük Heyecan';
  if (/nirvana\s*s100.*intel/i.test(t)) return 'Nirvana S100 — Intel Core Ultra Yapay Zeka';
  if (/nirvana\s*s100/i.test(t)) return 'Casper Nirvana S100 AI — 6 Taksit';
  if (/pad\s*z10\s*pro/i.test(t)) return 'Casper PAD Z10 PRO — 14.2" OLED';
  if (/ilk\s*ad[iı]m|hayalinizdeki\s*eve/i.test(t)) return 'İlk Adım Ödeme Sistemi (%5 Peşinat, 120 Ay Vade, Son Gün 31 Aralık)';
  if (/k[iı][sş]\s*festivali|i[sş][iı]l\s*i[sş][iı]l/i.test(t)) return 'Işıl Işıl İstanbul Kış Festivali (11 Aralık – 10 Ocak)';
  if (/tk\s*asistan/i.test(t)) return 'TK Asistan — Seyahatin Her Adımında Yanında';
  if (/official\s*store/i.test(t)) return 'Turkish Airlines Official Store';
  if (/1000\s*megabit|superfiber/i.test(t)) return '1000 Megabit Superfiber (İlk 2 Ay Ücretsiz)';
  if (/playstore/i.test(t)) return 'Playstore.com — 12 Aya Varan Taksit Fırsatı';
  if (/bu\s*fiyatlara\s*u[çc]ars[iı]n/i.test(t)) return 'AJet Mobil — Bu Fiyatlara Uçarsın!';
  if (/ets'des|bu\s*yaz\s*da\s*ets/i.test(t)) return 'Bu Yaz da ETS\'desin — %45\'e Varan Erken Rezervasyon';
  if (/volvo\s*es90/i.test(t)) return 'Tamamen Elektrikli Volvo ES90';
  if (/audi\s*a3/i.test(t)) return 'Değişimin Kapısını Aç — Yeni Audi A3';
  if (/jeep.*compass/i.test(t)) return 'Jeep Compass — Orijinal Jeep';
  if (/petlas/i.test(t)) return 'Sen Güçlü Dur Diye Biz Durmadan Çalışıyoruz';
  if (/castrol/i.test(t)) return 'Castrol MAGNATEC — Ford\'un Bi Bildiği Var';
  if (/opet/i.test(t)) return 'Herkesin Keyfine Göre Kahvesi Opet\'te';
  if (/wings.*100\.000/i.test(t)) return 'Wings — 100.000\'e Varan Mil Puan Ayrıcalığı';
  if (/birikimin\s*i[çc]in\s*net/i.test(t)) return 'Avantajlı Hesap — Birikimin İçin Net Kazanç';
  if (/günlük\s*hayat\s*hesap/i.test(t)) return 'Günlük Hayat Hesap — Bugün Hayat\'tan Ne Kazandın?';
  if (/teb\s*portf/i.test(t)) return 'TEB Portföy Üçüncü Fon Sepeti Fonu (TCF)';
  if (/ithalat\s*[öo]demeleri/i.test(t)) return 'Yapı Kredi Mobil Dış Ticaret';
  if (/denizbank/i.test(t)) return 'Fırsatların Maksimumu DenizBank Kredi Kartlarında';
  if (/burak\s*kut|qnb\s*kredi/i.test(t)) return 'QNB Kredi Kartı — Dünya Kadar ParaPuan (Burak Kut)';
  if (/kiraz\s*hesap/i.test(t)) return 'Kiraz Hesap %43 Hoş Geldin Faizi';
  if (/erken\s*bes/i.test(t)) return 'Erken BES — %100 Faizsiz +%20 Devlet Katkısı';
  if (/3\.000\.000/i.test(t)) return '3.000.000 TL\'lik Araba Ayda 30.000 TL Peşinatsız';
  if (/araba\s*sahibi|7\.\s*ayda\s*teslim/i.test(t)) return 'Doğru Plan ile 7. Ayda Teslim';
  if (/arac[iı]na\s*giden\s*plan/i.test(t)) return 'Aracına Giden Plan Hazır — 7. Ayda Teslim';
  if (/trendyol/i.test(t)) return 'Türk Futbolunun En Büyük Destekçisi Trendyol Süper Lig';
  if (/ki[gğ][iı]l[iı]/i.test(t)) return 'Yeni Yıl Fırsatları %50 İndirim';
  if (/vogel/i.test(t)) return 'Vogel Yeni Kış Koleksiyonu';
  if (/north\s*sails/i.test(t)) return 'Aralık Fırsatları Net %60 İndirim';
  if (/schönbrunn/i.test(t)) return 'Schönbrunn Saray Orkestrası (13 Mayıs 2027)';
  if (/terakki/i.test(t)) return 'Öğrenci Kabul Sınavı — Tek Terakki İki Yerleşke';
  if (/h[iı]zl[iı]\s*[çc]i[çc]ek/i.test(t)) return 'Hediyeni Unuttun Mu? 30 Dakikada Kapında';
  if (/lilly/i.test(t)) return 'We\'ll Never Stop Looking for Answers for Patients';
  if (/t[üu]rkiye'ye\s*de[gğ]er/i.test(t)) return 'İnsana, Üretime ve Geleceğe Verilen Değer';
  if (/sermaye\s*piyasalar/i.test(t)) return 'Finansal Altyapı Hizmetleri Kurumsal';
  if (/ak[iı]ll[iı]\s*fatura/i.test(t)) return 'Akıllı Fatura — Ücretsiz (Video Pre-roll)';
  if (/daha\s*17|dahaizoyun/i.test(t)) return 'Daha 17 Oyunu Yayında';

  if (fallback && fallback !== '—' && !/^video pre-roll$/i.test(fallback)) return fallback;
  // Clean first ~75 chars of OCR
  const cleaned = t.split('|').map((s) => s.trim()).filter((s) => s.length > 2).slice(0, 3).join(' — ');
  return cleaned.slice(0, 85) || 'Marka Kampanyası';
}

const rows = [];
const seenKeys = new Set();

function addRow(r) {
  // Deduplicate identical Site + Format + Platform + Brand + Campaign
  const key = `${r.site}|${r.format}|${r.platform}|${r.brand}|${r.campaign}`.toLowerCase();
  if (seenKeys.has(key)) return;
  seenKeys.add(key);
  rows.push(r);
}

// 1. Process all 28 sites from batch scan + OCR
for (const siteData of allSites) {
  for (const ad of (siteData.ads || [])) {
    const rel = ad.creativeRelPath || '';
    const ocrText = rel ? (ocrMap[rel] || '') : '';

    // Skip noise / cookie / residual Google-programmatic ads
    if (ocrText && NOISE_REGEX.test(ocrText)) continue;
    // Skip empty OCR non-video slots (usually blank or unrendered wrapper)
    if (!ocrText && ad.format !== 'Video Pre-roll') continue;
    // Skip tiny fragment OCR (< 4 chars) unless matched by brand
    const combinedText = `${ocrText} ${ad.brand || ''} ${ad.campaign || ''}`;

    let matchedBrand = null;
    let matchedSector = 'Diğer';
    for (const rule of BRAND_RULES) {
      if (rule.regex.test(combinedText)) {
        matchedBrand = rule.brand;
        matchedSector = rule.sector;
        break;
      }
    }

    if (!matchedBrand) {
      // Skip obvious non-ad UI fragments (e.g. "Bildirimler", "Milliyet", "adimda", "manşetlerin dili" promo)
      if (/^(bildirimler|«?milliyet|g:|syon|‹ adimda|men incele|nda \| hemen|ansetlern|nomim)/i.test(ocrText.trim())) continue;
      if (ad.brand && ad.brand !== 'İncelenecek') {
        matchedBrand = ad.brand;
      } else {
        continue;
      }
    }

    const campaign = extractCampaign(matchedBrand, ocrText, ad.campaign);
    addRow({
      site: siteData.site,
      domain: siteData.domain,
      format: ad.format,
      platform: ad.platform,
      dimensions: ad.dimensions,
      brand: matchedBrand,
      sector: matchedSector,
      campaign,
      creativeRelPath: rel || null,
      pageUrl: ad.pageUrl || siteData.url
    });
  }
}

// 2. Merge our verified manual/deep-scan Pre-roll & Direct entries from Habertürk & Haber Global
const verifiedExtras = [
  {
    site: 'Habertürk',
    domain: 'haberturk.com',
    format: 'Video Pre-roll',
    platform: 'Desktop – Video',
    dimensions: '640x480 (25 sn)',
    brand: 'Albayrak Tasarruf Finansman',
    sector: 'Tasarruf Finansman',
    campaign: 'Birgül & Erdem Şanlı Tasarruf Finansman Reklam Filmi',
    creativeRelPath: 'reports/haberturk.com/preroll/video2_frame_3.png',
    pageUrl: 'https://www.haberturk.com/video'
  },
  {
    site: 'Habertürk',
    domain: 'haberturk.com',
    format: 'Pop-up / Interstitial',
    platform: 'Desktop – Haber Detay',
    dimensions: '800x600',
    brand: 'Fuzul Ev',
    sector: 'Tasarruf Finansman',
    campaign: 'Şimdi Dilediğiniz Fırsatla Kendi Aracınızla Yola Çıkmanın Vakti!',
    creativeRelPath: 'reports/haberturk.com/desktop_haber_detay_video_play.png',
    pageUrl: 'https://www.haberturk.com/'
  },
  {
    site: 'Habertürk',
    domain: 'haberturk.com',
    format: 'Mobil Banner',
    platform: 'Mobil – Anasayfa',
    dimensions: '320x100',
    brand: 'Garanti BBVA',
    sector: 'Bankacılık & Finans',
    campaign: 'Paracard Bonus Sanal\'la',
    creativeRelPath: 'reports/haberturk.com/mobil_anasayfa_top.png',
    pageUrl: 'https://www.haberturk.com/'
  },
  {
    site: 'Habertürk',
    domain: 'haberturk.com',
    format: 'Menü Sponsorluğu',
    platform: 'Desktop – Anasayfa',
    dimensions: 'Özel (Header)',
    brand: 'Etstur',
    sector: 'Turizm & Havacılık',
    campaign: 'etstur Gastro Menü Sponsorluğu',
    creativeRelPath: 'reports/haberturk.com/desktop_anasayfa_top.png',
    pageUrl: 'https://www.haberturk.com/'
  },
  {
    site: 'Haber Global',
    domain: 'haberglobal.com',
    format: 'Video Pre-roll',
    platform: 'Desktop – Video',
    dimensions: 'Video (21 sn, VAST)',
    brand: 'Eminevim',
    sector: 'Tasarruf Finansman',
    campaign: 'Ev Almanın En Kolay Yolu (eminevim.com)',
    creativeRelPath: 'reports/haberglobal.com/creatives/desktop_anasayfa_03_kare_banner_mpu_300x250.png',
    pageUrl: 'https://haberglobal.com/'
  },
  {
    site: 'Haber Global',
    domain: 'haberglobal.com',
    format: 'Mobil Video Masthead',
    platform: 'Mobil – Anasayfa',
    dimensions: '320x100',
    brand: 'Binance',
    sector: 'Kripto & Fintech',
    campaign: 'Scammers are getting smarter / 310M+',
    creativeRelPath: 'reports/haberglobal.com/creatives/mobil_anasayfa_01_masthead_390x121.png',
    pageUrl: 'https://haberglobal.com/'
  }
];

for (const ex of verifiedExtras) {
  if (!ex.creativeRelPath || fs.existsSync(path.resolve(ex.creativeRelPath))) {
    addRow(ex);
  }
}

// Sort rows nicely by Site then Format
rows.sort((a, b) => a.site.localeCompare(b.site, 'tr') || a.format.localeCompare(b.format, 'tr'));

// Compute site summary for all 28 sites
const siteSummary = allSites.map((s) => {
  const directCount = rows.filter((r) => r.site === s.site).length;
  const prerollCount = rows.filter((r) => r.site === s.site && r.format === 'Video Pre-roll').length;
  return {
    site: s.site,
    url: s.url,
    directCount,
    prerollCount,
    filteredGoogleCount: s.filteredGoogleCount || 0,
    status: s.status
  };
});

// Save clean JSON too
fs.writeFileSync(path.resolve('reports/final_premium_ads.json'), JSON.stringify({ generatedAt: new Date().toISOString(), rows, siteSummary }, null, 2), 'utf-8');

const html = `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Dijital Haber Kanalları — Direkt Reklam & Pre-roll Rekabet Raporu</title>
  <style>
    :root {
      --bg: #f4f6f9;
      --surface: #ffffff;
      --border: #dfe4ec;
      --text: #1a2233;
      --muted: #5f6c80;
      --primary: #1d4ed8;
      --primary-soft: #eff6ff;
      --green: #0f766e;
      --green-soft: #f0fdfa;
      --purple: #7e22ce;
      --purple-soft: #faf5ff;
      --amber: #b45309;
      --amber-soft: #fffbeb;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      background: var(--bg);
      color: var(--text);
      font-size: 14px;
    }
    header {
      background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%);
      color: #fff;
      padding: 22px 28px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    header h1 { margin: 0; font-size: 21px; font-weight: 700; letter-spacing: -0.3px; }
    header p { margin: 4px 0 0; font-size: 13px; color: #cbd5e1; }
    .header-actions { display: flex; gap: 10px; flex-wrap: wrap; }
    .btn {
      border: none;
      border-radius: 8px;
      padding: 9px 15px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: all .15s;
    }
    .btn-excel { background: #16a34a; color: #fff; }
    .btn-excel:hover { background: #15803d; }
    .btn-reset { background: rgba(255,255,255,0.14); color: #fff; border: 1px solid rgba(255,255,255,0.25); }
    .btn-reset:hover { background: rgba(255,255,255,0.24); }
    .btn-sites { background: #fff; color: #0f172a; }
    .btn-sites:hover { background: #e2e8f0; }

    .container { max-width: 1560px; margin: 0 auto; padding: 20px 24px 48px; }

    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 14px;
      margin-bottom: 18px;
    }
    .kpi-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 15px 18px;
      box-shadow: 0 1px 2px rgba(15,23,42,.04);
    }
    .kpi-label { font-size: 12px; color: var(--muted); font-weight: 600; text-transform: uppercase; letter-spacing: .4px; }
    .kpi-value { font-size: 26px; font-weight: 800; margin-top: 4px; color: var(--text); }
    .kpi-sub { font-size: 12px; color: var(--muted); margin-top: 2px; }

    .filter-bar {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 14px 16px;
      margin-bottom: 16px;
      display: grid;
      grid-template-columns: 1.5fr repeat(5, 1fr);
      gap: 10px;
      align-items: end;
      box-shadow: 0 1px 3px rgba(15,23,42,.04);
    }
    @media (max-width: 1100px) {
      .filter-bar { grid-template-columns: repeat(2, 1fr); }
    }
    .filter-group label {
      display: block;
      font-size: 11px;
      font-weight: 700;
      color: var(--muted);
      text-transform: uppercase;
      margin-bottom: 5px;
    }
    .filter-group input, .filter-group select {
      width: 100%;
      padding: 8px 10px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      font-size: 13px;
      background: #fff;
      color: var(--text);
      outline: none;
    }
    .filter-group input:focus, .filter-group select:focus {
      border-color: var(--primary);
      box-shadow: 0 0 0 3px rgba(29,78,216,.12);
    }

    .table-wrap {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow-x: auto;
      box-shadow: 0 2px 6px rgba(15,23,42,.05);
    }
    table {
      width: 100%;
      border-collapse: collapse;
      min-width: 1080px;
    }
    thead th {
      background: #f8fafc;
      color: #334155;
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: .3px;
      padding: 12px 14px;
      border-bottom: 2px solid var(--border);
      text-align: left;
      cursor: pointer;
      user-select: none;
      white-space: nowrap;
      position: sticky;
      top: 0;
      z-index: 2;
    }
    thead th:hover { background: #eef2ff; color: var(--primary); }
    thead th.center, tbody td.center { text-align: center; }
    tbody tr { border-bottom: 1px solid #edf1f7; transition: background .1s; }
    tbody tr:hover { background: #f8fbff; }
    tbody td { padding: 12px 14px; vertical-align: middle; }

    .badge {
      display: inline-block;
      padding: 4px 9px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
    }
    .badge-format { background: var(--primary-soft); color: var(--primary); }
    .badge-preroll { background: var(--purple-soft); color: var(--purple); border: 1px solid #e9d5ff; }
    .badge-interstitial { background: var(--amber-soft); color: var(--amber); }
    .badge-platform { background: #f1f5f9; color: #334155; }
    .badge-sector { background: var(--green-soft); color: var(--green); font-size: 11px; }

    .site-name { font-weight: 700; color: #0f172a; }
    .site-link { font-size: 11px; color: var(--muted); text-decoration: none; display: block; margin-top: 2px; }
    .site-link:hover { color: var(--primary); text-decoration: underline; }
    .brand-name { font-weight: 700; font-size: 14px; color: #0f172a; }
    .campaign-text { color: #334155; line-height: 1.4; max-width: 280px; }
    .dims { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: #475569; white-space: nowrap; }

    .creative-cell { text-align: center; width: 290px; }
    .creative-thumb {
      max-width: 260px;
      max-height: 135px;
      width: auto;
      height: auto;
      border-radius: 8px;
      border: 1px solid #dbe2ec;
      box-shadow: 0 2px 5px rgba(15,23,42,.08);
      cursor: zoom-in;
      display: block;
      margin: 0 auto;
      background: #f8fafc;
      transition: transform .15s;
    }
    .creative-thumb:hover { transform: scale(1.03); }

    /* Lightbox Modal */
    .modal-backdrop {
      display: none;
      position: fixed;
      inset: 0;
      background: rgba(15,23,42,.82);
      z-index: 1000;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .modal-backdrop.open { display: flex; }
    .modal-box {
      background: #fff;
      border-radius: 14px;
      max-width: 92vw;
      max-height: 92vh;
      overflow: auto;
      padding: 20px 24px;
      position: relative;
      text-align: center;
      box-shadow: 0 20px 50px rgba(0,0,0,.45);
    }
    .modal-box img {
      max-width: 100%;
      max-height: 74vh;
      border-radius: 8px;
      border: 1px solid #e2e8f0;
      display: block;
      margin: 12px auto 0;
    }
    .modal-close {
      position: absolute;
      top: 12px;
      right: 14px;
      background: #f1f5f9;
      border: none;
      border-radius: 50%;
      width: 34px;
      height: 34px;
      font-size: 18px;
      cursor: pointer;
    }
    .modal-close:hover { background: #e2e8f0; }

    /* Sites Drawer */
    .sites-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 10px;
      text-align: left;
      margin-top: 14px;
    }
    .site-chip {
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 10px 12px;
      background: #f8fafc;
      font-size: 12px;
    }
    .site-chip strong { display: block; font-size: 13px; margin-bottom: 4px; }
    .empty-state { text-align: center; padding: 48px 20px; color: var(--muted); font-size: 15px; }
  </style>
</head>
<body>

<header>
  <div>
    <h1>Dijital Haber Kanalları — Direkt / Premium Reklam Rekabet Raporu</h1>
    <p>28 haber sitesi tarandı · Google AdSense / AdX ve programatik ağlar filtrelendi · Oluşturma: ${new Date().toLocaleString('tr-TR')}</p>
  </div>
  <div class="header-actions">
    <button class="btn btn-sites" onclick="openSitesModal()">28 Site Tarama Özeti</button>
    <button class="btn btn-excel" onclick="exportCSV()">Excel (.csv) İndir</button>
    <button class="btn btn-reset" onclick="resetFilters()">Filtreleri Sıfırla</button>
  </div>
</header>

<div class="container">
  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-label">Görüntülenen Reklam</div>
      <div class="kpi-value" id="kpi-total">0</div>
      <div class="kpi-sub">Sadece direkt / premium kampanyalar</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Aktif Marka Sayısı</div>
      <div class="kpi-value" id="kpi-brands">0</div>
      <div class="kpi-sub">Filtrelenen listedeki tekil marka</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Video Pre-roll</div>
      <div class="kpi-value" id="kpi-preroll">0</div>
      <div class="kpi-sub">Yakalanan video reklamı</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Aktif Haber Sitesi</div>
      <div class="kpi-value" id="kpi-sites">0</div>
      <div class="kpi-sub">28 takip edilen siteden</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">En Yoğun Marka</div>
      <div class="kpi-value" id="kpi-top-brand" style="font-size:20px;">—</div>
      <div class="kpi-sub" id="kpi-top-brand-sub"></div>
    </div>
  </div>

  <div class="filter-bar">
    <div class="filter-group">
      <label>Hızlı Arama (Marka, Kampanya, Site, Boyut)</label>
      <input type="text" id="f-search" placeholder="Örn: Eminevim, Garanti, 970x250, Pre-roll..." oninput="render()" />
    </div>
    <div class="filter-group">
      <label>Site</label>
      <select id="f-site" onchange="render()"><option value="">Tüm Siteler</option></select>
    </div>
    <div class="filter-group">
      <label>Reklam Formatı</label>
      <select id="f-format" onchange="render()"><option value="">Tüm Formatlar</option></select>
    </div>
    <div class="filter-group">
      <label>Platform</label>
      <select id="f-platform" onchange="render()"><option value="">Tüm Platformlar</option></select>
    </div>
    <div class="filter-group">
      <label>Marka Adı</label>
      <select id="f-brand" onchange="render()"><option value="">Tüm Markalar</option></select>
    </div>
    <div class="filter-group">
      <label>Sektör</label>
      <select id="f-sector" onchange="render()"><option value="">Tüm Sektörler</option></select>
    </div>
  </div>

  <div class="table-wrap">
    <table>
      <thead>
        <tr>
          <th onclick="sortBy('site')">Site ⇅</th>
          <th onclick="sortBy('format')">Reklam Formatı ⇅</th>
          <th onclick="sortBy('platform')">Platform ⇅</th>
          <th onclick="sortBy('dimensions')">Boyutlar ⇅</th>
          <th onclick="sortBy('brand')">Marka Adı ⇅</th>
          <th onclick="sortBy('sector')">Sektör ⇅</th>
          <th onclick="sortBy('campaign')">Kampanya Adı ⇅</th>
          <th class="center">Reklam Görseli (Büyütmek için tıkla)</th>
        </tr>
      </thead>
      <tbody id="tbody"></tbody>
    </table>
  </div>
</div>

<!-- Creative Zoom Lightbox -->
<div class="modal-backdrop" id="imgModal" onclick="if(event.target===this) closeImgModal()">
  <div class="modal-box">
    <button class="modal-close" onclick="closeImgModal()">×</button>
    <div id="modalMeta" style="font-size:15px;font-weight:700;color:#0f172a;padding-right:32px;"></div>
    <div id="modalSub" style="font-size:13px;color:#64748b;margin-top:4px;"></div>
    <img id="modalImg" src="" alt="Reklam Görseli" />
  </div>
</div>

<!-- 28 Sites Summary Modal -->
<div class="modal-backdrop" id="sitesModal" onclick="if(event.target===this) closeSitesModal()">
  <div class="modal-box" style="width:920px;">
    <button class="modal-close" onclick="closeSitesModal()">×</button>
    <h2 style="margin:0 0 6px;font-size:18px;">Takip Edilen 28 Haber Sitesi — Tarama Durumu</h2>
    <p style="margin:0;color:#64748b;font-size:13px;">Direkt reklam sayısı 0 olan sitelerde tarama anında yalnızca Google/programatik ağ reklamları dönmüştür.</p>
    <div class="sites-grid" id="sitesGrid"></div>
  </div>
</div>

<script>
const DATA = ${JSON.stringify(rows)};
const SITE_SUMMARY = ${JSON.stringify(siteSummary)};

let sortCol = 'site';
let sortDir = 1;

function populateSelect(id, field) {
  const sel = document.getElementById(id);
  const counts = {};
  DATA.forEach(r => { counts[r[field]] = (counts[r[field]] || 0) + 1; });
  Object.keys(counts).sort((a, b) => a.localeCompare(b, 'tr')).forEach(val => {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = val + ' (' + counts[val] + ')';
    sel.appendChild(opt);
  });
}

populateSelect('f-site', 'site');
populateSelect('f-format', 'format');
populateSelect('f-platform', 'platform');
populateSelect('f-brand', 'brand');
populateSelect('f-sector', 'sector');

function getFiltered() {
  const q = document.getElementById('f-search').value.trim().toLowerCase();
  const site = document.getElementById('f-site').value;
  const format = document.getElementById('f-format').value;
  const platform = document.getElementById('f-platform').value;
  const brand = document.getElementById('f-brand').value;
  const sector = document.getElementById('f-sector').value;

  return DATA.filter(r => {
    if (site && r.site !== site) return false;
    if (format && r.format !== format) return false;
    if (platform && r.platform !== platform) return false;
    if (brand && r.brand !== brand) return false;
    if (sector && r.sector !== sector) return false;
    if (q) {
      const hay = [r.site, r.format, r.platform, r.dimensions, r.brand, r.sector, r.campaign].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => String(a[sortCol] || '').localeCompare(String(b[sortCol] || ''), 'tr') * sortDir);
}

function sortBy(col) {
  if (sortCol === col) sortDir *= -1;
  else { sortCol = col; sortDir = 1; }
  render();
}

function resetFilters() {
  ['f-search','f-site','f-format','f-platform','f-brand','f-sector'].forEach(id => {
    document.getElementById(id).value = '';
  });
  render();
}

function badgeClass(fmt) {
  if (/pre-roll/i.test(fmt)) return 'badge badge-preroll';
  if (/interstitial|pop-up/i.test(fmt)) return 'badge badge-interstitial';
  return 'badge badge-format';
}

function esc(str) {
  return String(str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function render() {
  const list = getFiltered();
  const tbody = document.getElementById('tbody');

  // KPIs
  document.getElementById('kpi-total').textContent = list.length;
  document.getElementById('kpi-brands').textContent = new Set(list.map(r => r.brand)).size;
  document.getElementById('kpi-preroll').textContent = list.filter(r => r.format === 'Video Pre-roll').length;
  document.getElementById('kpi-sites').textContent = new Set(list.map(r => r.site)).size;

  const brandCounts = {};
  list.forEach(r => { brandCounts[r.brand] = (brandCounts[r.brand] || 0) + 1; });
  const top = Object.entries(brandCounts).sort((a,b) => b[1] - a[1])[0];
  document.getElementById('kpi-top-brand').textContent = top ? top[0] : '—';
  document.getElementById('kpi-top-brand-sub').textContent = top ? (top[1] + ' yerleşimde aktif') : '';

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty-state">Seçili filtrelere uygun direkt reklam bulunamadı.</td></tr>';
    return;
  }

  tbody.innerHTML = list.map((r, idx) => \`
    <tr>
      <td>
        <span class="site-name">\${esc(r.site)}</span>
        <a class="site-link" href="\${esc(r.pageUrl)}" target="_blank" rel="noopener">\${esc(r.domain)} ↗</a>
      </td>
      <td><span class="\${badgeClass(r.format)}">\${esc(r.format)}</span></td>
      <td><span class="badge badge-platform">\${esc(r.platform)}</span></td>
      <td class="dims">\${esc(r.dimensions)}</td>
      <td class="brand-name">\${esc(r.brand)}</td>
      <td><span class="badge badge-sector">\${esc(r.sector)}</span></td>
      <td class="campaign-text">\${esc(r.campaign)}</td>
      <td class="creative-cell">
        \${r.creativeRelPath
          ? \`<img class="creative-thumb" src="\${esc(r.creativeRelPath)}" alt="\${esc(r.brand)}" loading="lazy" onclick="openImgModal(\${idx})" />\`
          : '<span style="color:#94a3b8;font-size:12px;">Görsel yok</span>'}
      </td>
    </tr>
  \`).join('');

  window._currentList = list;
}

function openImgModal(idx) {
  const r = window._currentList[idx];
  if (!r || !r.creativeRelPath) return;
  document.getElementById('modalMeta').textContent = r.brand + ' — ' + r.campaign;
  document.getElementById('modalSub').textContent = r.site + ' · ' + r.format + ' · ' + r.platform + ' · ' + r.dimensions;
  document.getElementById('modalImg').src = r.creativeRelPath;
  document.getElementById('imgModal').classList.add('open');
}
function closeImgModal() { document.getElementById('imgModal').classList.remove('open'); }

function openSitesModal() {
  const grid = document.getElementById('sitesGrid');
  grid.innerHTML = SITE_SUMMARY.map(s => \`
    <div class="site-chip">
      <strong>\${esc(s.site)}</strong>
      <div>Direkt Reklam: <b>\${s.directCount}</b> · Pre-roll: <b>\${s.prerollCount}</b></div>
      <div style="color:#64748b;margin-top:2px;">Elenen Google/Prog.: \${s.filteredGoogleCount}</div>
    </div>
  \`).join('');
  document.getElementById('sitesModal').classList.add('open');
}
function closeSitesModal() { document.getElementById('sitesModal').classList.remove('open'); }

function exportCSV() {
  const list = getFiltered();
  const headers = ['Site','Reklam Formatı','Platform','Boyutlar','Marka Adı','Sektör','Kampanya Adı','Görsel Dosyası','Sayfa URL'];
  const csvRows = [headers.join(';')];
  list.forEach(r => {
    const vals = [r.site, r.format, r.platform, r.dimensions, r.brand, r.sector, r.campaign, r.creativeRelPath || '', r.pageUrl || '']
      .map(v => '"' + String(v).replace(/"/g, '""') + '"');
    csvRows.push(vals.join(';'));
  });
  const blob = new Blob(['\\uFEFF' + csvRows.join('\\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'dijital_reklam_rekabet_raporu.csv';
  a.click();
}

render();
</script>
</body>
</html>`;

const htmlOut = path.resolve('rekabet_raporu.html');
fs.writeFileSync(htmlOut, html, 'utf-8');
console.log(`HTML Raporu oluşturuldu: ${htmlOut}`);
console.log(`Toplam Temiz Direkt/Pre-roll Reklam Satırı: ${rows.length}`);
console.log(`Tekil Marka Sayısı: ${new Set(rows.map(r => r.brand)).size}`);
console.log(`Video Pre-roll Sayısı: ${rows.filter(r => r.format === 'Video Pre-roll').length}`);
const topBrands = Object.entries(rows.reduce((acc, r) => { acc[r.brand] = (acc[r.brand] || 0) + 1; return acc; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 10);
console.log('En Çok Reklam Veren İlk 10 Marka:', topBrands);
