import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CONCURRENCY = 4;
const sites = JSON.parse(fs.readFileSync(path.resolve('sites.json'), 'utf-8'));
const reportsRoot = path.resolve('reports');
fs.mkdirSync(reportsRoot, { recursive: true });

function safeSlug(str) {
  return String(str || 'ad')
    .toLowerCase()
    .replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's')
    .replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

function classifyFormat(width, height, meta = {}) {
  const w = Math.round(width || 0);
  const h = Math.round(height || 0);
  const hint = `${meta.id || ''} ${meta.className || ''} ${meta.adUnitPath || ''} ${meta.src || ''}`.toLowerCase();
  const isFixed = meta.position === 'fixed' || meta.position === 'sticky';

  if (meta.forceFormat) return meta.forceFormat;
  if (/interstitial|vignette|popup|pop-up|overlay|welcome|splash|oop|out-of-page|fullscreen/.test(hint)) {
    if (/pageskin|skin|giydirme|kule|sol|sag|left|right/.test(hint)) return 'Pageskin / Kule Banner';
    return 'Pop-up / Interstitial';
  }
  if (/pageskin|skin|giydirme|wallpaper|takeover/.test(hint)) return 'Pageskin (Sayfa Giydirme)';
  if (/masthead|tepe|top_banner|header_banner/.test(hint) || (w >= 900 && h >= 180 && h <= 360)) return 'Masthead';
  if (/kule|skyscraper|sol_banner|sag_banner|left_banner|right_banner|wing|kanat|160x600|120x600/.test(hint) || (w >= 100 && w <= 320 && h >= 500)) return 'Kule Banner';
  if (/sticky|anchor|footer_ad|bottom_ad|floating/.test(hint) || (isFixed && h >= 40 && h <= 140 && w >= 280)) return 'Sticky Banner';
  if (/pre-?roll|vast|vpaid|ima|video_ad|outstream|inread/.test(hint)) return 'Video Pre-roll';
  if (/native|sponsor|advertorial|branded/.test(hint)) return 'Sponsorlu / Native';
  if ((w >= 280 && w <= 360 && h >= 220 && h <= 320) || /mpu|kare|box|300x250|sidebar/.test(hint)) return 'Kare Banner (MPU)';
  if (w >= 700 && w <= 1250 && h >= 70 && h <= 160) return 'Leaderboard / Yatay Banner';
  if (w >= 280 && w <= 420 && h >= 45 && h <= 130) return 'Mobil Banner';
  if (w >= 250 && w <= 360 && h >= 400 && h <= 650) return 'Half-Page (300x600)';
  if (w > 500 && h > 350 && isFixed) return 'Pop-up / Interstitial';
  if (w > 0 && h > 0) return `Banner (${w}x${h})`;
  return 'Diğer';
}

function parseVastXml(xml) {
  const ads = [];
  if (!xml || !/<VAST/i.test(xml)) return ads;
  const getTag = (str, tag) => {
    const m = str.match(new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?<\\/${tag}>`, 'i'));
    return m ? m[1].trim() : '';
  };
  const adBlocks = xml.match(/<Ad[\s\S]*?<\/Ad>/gi) || [xml];
  for (const block of adBlocks) {
    const adTitle = getTag(block, 'AdTitle');
    const advertiser = getTag(block, 'Advertiser');
    const adSystem = getTag(block, 'AdSystem');
    const clickThrough = getTag(block, 'ClickThrough');
    const duration = getTag(block, 'Duration');
    if (adTitle || advertiser || clickThrough) {
      ads.push({ adTitle, advertiser, adSystem, clickThrough: clickThrough.slice(0, 320), duration });
    }
  }
  return ads;
}

function extractBrandFromUrl(urlStr) {
  if (!urlStr) return '';
  try {
    // Check nested redirect params like vdbn_click=, adurl=, dest=, url=
    const decoded = decodeURIComponent(urlStr);
    const nested = decoded.match(/(?:vdbn_click|adurl|dest|redirect|url)=(https?:\/\/[^&\s]+)/i);
    const target = nested ? nested[1] : decoded;
    const host = new URL(target).hostname.replace(/^www\./, '');
    if (/doubleclick|googlesyndication|googleadservices|vidban|adform|criteo|pubmatic|yandex|teads/i.test(host)) {
      return '';
    }
    const base = host.split('.')[0];
    return base ? base.charAt(0).toUpperCase() + base.slice(1) : '';
  } catch {
    return '';
  }
}

async function dismissPopups(page) {
  const selectors = [
    'button:has-text("Kabul Et")',
    'button:has-text("Tümünü Kabul Et")',
    'button:has-text("Onayla")',
    'button:has-text("Accept")',
    '#onetrust-accept-btn-handler',
    '.fc-cta-consent',
    'button:has-text("Engelle")',
    'button:has-text("Daha Sonra")',
    'button:has-text("İzin Verme")',
    'button:has-text("Reddet")'
  ];
  for (const sel of selectors) {
    const btn = page.locator(sel).first();
    if (await btn.isVisible({ timeout: 250 }).catch(() => false)) {
      await btn.click({ timeout: 700 }).catch(() => {});
      await page.waitForTimeout(300);
    }
  }
}

async function scanSingleView(browser, siteName, domainSlug, url, label, platformLabel, viewport, isMobile, outDir, triggerVideo = false) {
  const creativesDir = path.join(outDir, 'creatives');
  fs.mkdirSync(creativesDir, { recursive: true });

  const context = await browser.newContext({
    viewport,
    isMobile,
    hasTouch: isMobile,
    userAgent: isMobile
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
      : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    locale: 'tr-TR'
  });

  const page = await context.newPage();
  const vastAds = [];

  page.on('response', async (res) => {
    try {
      const u = res.url();
      const ct = (res.headers()['content-type'] || '').toLowerCase();
      if (/vast|vmap|output=xml_vast|gampad\/ads.*env=vp/i.test(u) && (ct.includes('xml') || ct.includes('text'))) {
        const body = await res.text().catch(() => '');
        const parsed = parseVastXml(body);
        for (const p of parsed) {
          vastAds.push({ ...p, sourceUrl: u.slice(0, 160) });
        }
      }
    } catch {}
  });

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
  } catch (e) {
    await context.close();
    return { error: e.message, ads: [], sampleLinks: {}, filteredGoogleCount: 0 };
  }

  await page.waitForTimeout(3500);
  await dismissPopups(page);

  // Scroll 3 steps to trigger lazy ads
  for (let i = 1; i <= 3; i++) {
    await page.evaluate((step) => window.scrollTo(0, step * 800), i).catch(() => {});
    await page.waitForTimeout(900);
  }
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  await page.waitForTimeout(700);

  // Video Pre-roll trigger & frame capture
  let prerollCapture = null;
  if (triggerVideo) {
    try {
      const playSelectors = [
        '.vjs-big-play-button',
        '.jw-icon-display',
        '.plyr__control--overlaid',
        '[aria-label*="Play" i]',
        '[aria-label*="Oynat" i]',
        '.play-btn',
        '.play-button',
        'video'
      ];
      for (const sel of playSelectors) {
        const el = page.locator(sel).first();
        if (await el.isVisible({ timeout: 700 }).catch(() => false)) {
          await el.scrollIntoViewIfNeeded().catch(() => {});
          await el.click({ force: true, timeout: 1200 }).catch(() => {});
          break;
        }
      }
      await page.waitForTimeout(3500);

      const playerLoc = page.locator('.ima-ad-container:visible, .video-js:visible, .jwplayer:visible, video:visible, iframe[src*="video-embed"]:visible, iframe[src*="dailymotion"]:visible').first();
      if (await playerLoc.isVisible({ timeout: 800 }).catch(() => false)) {
        const box = await playerLoc.boundingBox().catch(() => null);
        if (box && box.width >= 200 && box.height >= 120) {
          const prerollFile = path.join(creativesDir, `${label}_preroll.png`);
          await playerLoc.scrollIntoViewIfNeeded().catch(() => {});
          await playerLoc.screenshot({ path: prerollFile, timeout: 3500 }).catch(() => {});
          if (fs.existsSync(prerollFile)) {
            prerollCapture = {
              dimensions: `${Math.round(box.width)}x${Math.round(box.height)}`,
              relPath: path.relative(process.cwd(), prerollFile)
            };
          }
        }
      }
    } catch {}
  }

  // Collect Direct / Premium candidates + sample links
  const pageData = await page.evaluate(() => {
    const out = {
      finalUrl: location.href,
      candidates: [],
      filteredGoogleCount: 0,
      sampleLinks: { video: null, article: null }
    };

    const usedBoxes = [];
    function isDup(r) {
      return usedBoxes.some((b) =>
        Math.abs(b.left - r.left) < 25 &&
        Math.abs(b.top - r.top) < 25 &&
        Math.abs(b.width - r.width) < 35 &&
        Math.abs(b.height - r.height) < 35
      );
    }

    let markerIdx = 0;
    function register(el, extra = {}) {
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      if (rect.width < 100 || rect.height < 40) return;
      if (rect.width > 1350 && rect.height > 750) return;
      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) return;

      const absBox = {
        left: Math.round(rect.left),
        top: Math.round(rect.top + window.scrollY),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      };
      if (isDup(absBox)) return;
      usedBoxes.push(absBox);

      const marker = `ad-b-${++markerIdx}`;
      el.setAttribute('data-ad-b-id', marker);

      let linkHint = '';
      let textHint = '';
      try {
        const a = el.tagName === 'A' ? el : el.querySelector('a[href]');
        if (a) linkHint = a.href.slice(0, 220);
        const img = el.tagName === 'IMG' ? el : el.querySelector('img[alt]');
        if (img && img.alt) textHint = img.alt.slice(0, 120);
      } catch {}

      out.candidates.push({
        marker,
        id: el.id || '',
        className: typeof el.className === 'string' ? el.className.slice(0, 100) : '',
        adUnitPath: extra.adUnitPath || '',
        lineItemId: extra.lineItemId || null,
        advertiserId: extra.advertiserId || null,
        isDirectPremium: extra.isDirectPremium ?? true,
        width: absBox.width,
        height: absBox.height,
        position: style.position,
        linkHint,
        textHint,
        source: extra.source || 'GAM/Direct'
      });
    }

    // 1. GPT Slots — Keep ONLY Direct / Premium (exclude isBackfill, null lineItemId, open-auction programmatic)
    try {
      if (window.googletag && typeof window.googletag.pubads === 'function') {
        const slots = window.googletag.pubads().getSlots() || [];
        for (const slot of slots) {
          const domId = slot.getSlotElementId();
          const el = document.getElementById(domId);
          if (!el) continue;
          const resp = typeof slot.getResponseInformation === 'function' ? slot.getResponseInformation() : null;
          const targeting = typeof slot.getTargetingKeys === 'function'
            ? Object.fromEntries(slot.getTargetingKeys().map((k) => [k, slot.getTargeting(k)]))
            : {};
          const hbBidder = targeting.hb_bidder?.[0] || null;
          const isBackfill = Boolean(resp?.isBackfill);
          const hasLineItem = Boolean(resp?.lineItemId);

          if (!resp || isBackfill || !hasLineItem || (hbBidder && /yandex|criteo|pubmatic|rubicon|appnexus|openx|mgid|taboola|outbrain|adform|rtbhouse/i.test(hbBidder))) {
            out.filteredGoogleCount++;
            continue;
          }

          register(el, {
            adUnitPath: slot.getAdUnitPath() || '',
            lineItemId: resp.lineItemId,
            advertiserId: resp.advertiserId,
            isDirectPremium: true,
            source: 'GAM Direct'
          });
        }
      }
    } catch {}

    // 2. Direct Interstitials / Pageskins / Sponsored headers (non-AdSense)
    const directSelectors = [
      '[id*="vignette" i]',
      '[id*="interstitial" i]',
      '[class*="interstitial" i]',
      '[class*="pageskin" i]',
      '[id*="pageskin" i]'
    ];
    for (const sel of directSelectors) {
      let els = [];
      try { els = Array.from(document.querySelectorAll(sel)); } catch { continue; }
      for (const el of els) {
        if (el.closest('ins.adsbygoogle')) continue;
        // Skip if it only contains an empty/Google backfill iframe
        const hasChild = el.querySelector('img, iframe, video, canvas');
        if (!hasChild) continue;
        register(el, { isDirectPremium: true, source: 'Direct/DOM' });
      }
    }

    // 3. Find sample video & article links for Pre-roll
    const host = location.hostname.replace(/^www\./, '');
    const links = Array.from(document.querySelectorAll('a[href]'))
      .map((a) => a.href)
      .filter((h) => {
        try { return new URL(h).hostname.replace(/^www\./, '') === host; } catch { return false; }
      });

    out.sampleLinks.video = links.find((h) => (/\/video\/.*(\d{4,}|izle)/i.test(h) || /\/webtv\/.*\d{4,}/i.test(h)) && !/\/video\/?$/i.test(h)) || null;
    out.sampleLinks.article = links.find((h) => /-\d{5,}/.test(h) && !/galeri/i.test(h) && !/\/video\//i.test(h))
      || links.find((h) => h.split('/').length >= 5 && !/galeri/i.test(h))
      || null;

    return out;
  });

  const ads = [];
  for (let i = 0; i < pageData.candidates.length; i++) {
    const c = pageData.candidates[i];
    const format = classifyFormat(c.width, c.height, c);
    const fileName = `${label}_${String(i + 1).padStart(2, '0')}_${safeSlug(format)}_${c.width}x${c.height}.png`;
    const filePath = path.join(creativesDir, fileName);

    let saved = false;
    try {
      const loc = page.locator(`[data-ad-b-id="${c.marker}"]`).first();
      if (c.position !== 'fixed') {
        await loc.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
        await page.waitForTimeout(300);
      }
      await loc.screenshot({ path: filePath, timeout: 3500 });
      saved = fs.existsSync(filePath);
    } catch {
      saved = false;
    }

    if (!saved) continue;

    // Check file size — skip blank/tiny (<2KB) screenshots
    const stat = fs.statSync(filePath);
    if (stat.size < 2000) {
      fs.unlinkSync(filePath);
      continue;
    }

    const guessedBrand = extractBrandFromUrl(c.linkHint) || '';

    ads.push({
      site: siteName,
      domain: domainSlug,
      format,
      platform: platformLabel,
      dimensions: `${c.width}x${c.height}`,
      brand: guessedBrand || 'İncelenecek',
      campaign: c.textHint || '—',
      creativeRelPath: path.relative(process.cwd(), filePath),
      adUnitPath: c.adUnitPath,
      lineItemId: c.lineItemId,
      source: c.source,
      pageUrl: pageData.finalUrl
    });
  }

  // Add Video Pre-roll entry if captured or VAST found
  const bestVast = vastAds.find((v) => v.clickThrough && extractBrandFromUrl(v.clickThrough)) || vastAds[0] || null;
  if (bestVast || (triggerVideo && prerollCapture && vastAds.length > 0)) {
    const brandFromVast = bestVast?.advertiser || extractBrandFromUrl(bestVast?.clickThrough) || 'İncelenecek';
    const campaignFromVast = bestVast?.adTitle && !/^(preroll|allvideoads|\d+)$/i.test(bestVast.adTitle)
      ? bestVast.adTitle
      : (bestVast?.clickThrough ? (() => {
          try {
            const dec = decodeURIComponent(bestVast.clickThrough);
            const m = dec.match(/(?:vdbn_click|adurl)=(https?:\/\/[^&\s]+)/i);
            const u = new URL(m ? m[1] : dec);
            return u.pathname.replace(/^\/|\/$/g, '').replace(/[-_]/g, ' ').slice(0, 60) || 'Video Pre-roll';
          } catch { return 'Video Pre-roll'; }
        })() : 'Video Pre-roll');

    ads.push({
      site: siteName,
      domain: domainSlug,
      format: 'Video Pre-roll',
      platform: platformLabel,
      dimensions: prerollCapture?.dimensions || (bestVast?.duration ? `Video (${bestVast.duration})` : 'Video (VAST)'),
      brand: brandFromVast,
      campaign: `${campaignFromVast}${bestVast?.duration ? ` (${bestVast.duration})` : ''}`,
      creativeRelPath: prerollCapture?.relPath || null,
      adUnitPath: bestVast?.sourceUrl || '',
      lineItemId: null,
      source: `VAST (${bestVast?.adSystem || 'IMA'})`,
      pageUrl: pageData.finalUrl
    });
  }

  await context.close();
  return {
    ads,
    filteredGoogleCount: pageData.filteredGoogleCount,
    sampleLinks: pageData.sampleLinks,
    finalUrl: pageData.finalUrl
  };
}

async function scanSite(browser, siteObj) {
  const domainSlug = new URL(siteObj.url).hostname.replace(/^www\./, '').replace(/[^a-z0-9.-]/gi, '_');
  const outDir = path.join(reportsRoot, domainSlug);
  fs.mkdirSync(outDir, { recursive: true });

  console.log(`[BAŞLADI] ${siteObj.name} (${siteObj.url})`);
  const siteResult = {
    site: siteObj.name,
    url: siteObj.url,
    domain: domainSlug,
    scannedAt: new Date().toISOString(),
    status: 'ok',
    filteredGoogleCount: 0,
    ads: []
  };

  try {
    // 1. Desktop Anasayfa
    const home = await scanSingleView(
      browser, siteObj.name, domainSlug, siteObj.url,
      'desktop_anasayfa', 'Desktop – Anasayfa', { width: 1440, height: 900 }, false, outDir, false
    );
    if (home.error) {
      siteResult.status = `error: ${home.error.slice(0, 100)}`;
    }
    siteResult.ads.push(...home.ads);
    siteResult.filteredGoogleCount += home.filteredGoogleCount;

    // 2. Desktop Video / Haber Detay (for Pre-roll + Interstitial + In-Article Direct)
    const detailUrl = home.sampleLinks.video || home.sampleLinks.article;
    if (detailUrl) {
      const isVideo = Boolean(home.sampleLinks.video);
      const detail = await scanSingleView(
        browser, siteObj.name, domainSlug, detailUrl,
        isVideo ? 'desktop_video' : 'desktop_haber',
        isVideo ? 'Desktop – Video' : 'Desktop – Haber Detay',
        { width: 1440, height: 900 }, false, outDir, true
      );
      siteResult.ads.push(...detail.ads);
      siteResult.filteredGoogleCount += detail.filteredGoogleCount;
    }

    // 3. Mobil Anasayfa
    const mobile = await scanSingleView(
      browser, siteObj.name, domainSlug, home.finalUrl || siteObj.url,
      'mobil_anasayfa', 'Mobil – Anasayfa', { width: 390, height: 844 }, true, outDir, false
    );
    siteResult.ads.push(...mobile.ads);
    siteResult.filteredGoogleCount += mobile.filteredGoogleCount;
  } catch (err) {
    siteResult.status = `error: ${err.message.slice(0, 120)}`;
  }

  console.log(`[BİTTİ] ${siteObj.name}: ${siteResult.ads.length} direkt/pre-roll aday | ${siteResult.filteredGoogleCount} Google/programatik elendi`);
  return siteResult;
}

async function main() {
  console.log(`Toplam ${sites.length} site taranıyor (Paralellik: ${CONCURRENCY})...`);
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--autoplay-policy=no-user-gesture-required',
      '--mute-audio',
      '--no-first-run',
      '--no-default-browser-check'
    ]
  });

  const outFile = path.join(reportsRoot, 'all_sites_data.json');
  const resumeMode = process.argv.includes('--resume');
  const allResults = new Array(sites.length).fill(null);

  if (resumeMode && fs.existsSync(outFile)) {
    const prev = JSON.parse(fs.readFileSync(outFile, 'utf-8'));
    for (const item of prev) {
      const idx = sites.findIndex((s) => s.name === item.site);
      if (idx !== -1 && item.status === 'ok') {
        allResults[idx] = item;
      }
    }
    const doneCount = allResults.filter(Boolean).length;
    console.log(`Devam modu (--resume): ${doneCount} tamamlanmış site korunuyor, kalan ${sites.length - doneCount} site taranacak...`);
  }

  try {
    let cursor = 0;
    async function worker() {
      while (cursor < sites.length) {
        const idx = cursor++;
        if (allResults[idx]) continue;
        const siteObj = sites[idx];
        const res = await scanSite(browser, siteObj);
        allResults[idx] = res;
        // Incremental save
        fs.writeFileSync(outFile, JSON.stringify(allResults.filter(Boolean), null, 2), 'utf-8');
      }
    }

    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  } finally {
    await browser.close();
  }

  const totalAds = allResults.reduce((s, r) => s + (r?.ads?.length || 0), 0);
  const totalFiltered = allResults.reduce((s, r) => s + (r?.filteredGoogleCount || 0), 0);
  console.log(`\n=== TÜM TARAMA TAMAMLANDI ===`);
  console.log(`Taranan Site: ${allResults.length} | Toplam Direkt/Pre-roll Reklam: ${totalAds} | Elenen Google/Programatik: ${totalFiltered}`);
  console.log(`Veri dosyası: ${outFile}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
