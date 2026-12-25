import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const rawUrl = process.argv[2];
const siteNameArg = process.argv[3] || '';
if (!rawUrl) {
  console.error('Kullanım: node deep_scan_site.mjs <url> [Site Adı]');
  process.exit(1);
}

const baseUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
const domainSlug = new URL(baseUrl).hostname.replace(/^www\./, '').replace(/[^a-z0-9.-]/gi, '_');
const siteName = siteNameArg || domainSlug;
const outDir = path.resolve('deep_reports', domainSlug);
const creativesDir = path.join(outDir, 'creatives');
fs.mkdirSync(creativesDir, { recursive: true });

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
    if (await btn.isVisible({ timeout: 300 }).catch(() => false)) {
      await btn.click({ timeout: 800 }).catch(() => {});
      await page.waitForTimeout(350);
    }
  }
}

const seenImageHashes = new Set();
const allCapturedAds = [];
let totalFilteredGoogle = 0;

function fileHash(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('md5').update(buf).digest('hex');
}

async function scanPass(browser, url, passLabel, platformLabel, viewport, isMobile, triggerVideo = false) {
  console.log(`  [${passLabel}] ${url}`);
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
          vastAds.push({ ...p, sourceUrl: u.slice(0, 180) });
        }
      }
    } catch {}
  });

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  } catch (e) {
    console.log(`    [Uyarı] ${e.message.slice(0, 90)}`);
    await context.close();
    return { links: { articles: [], videos: [] }, finalUrl: url };
  }

  await page.waitForTimeout(4000);
  await dismissPopups(page);

  // Scroll gradually (5 steps) to trigger every lazy-loaded ad on the page
  for (let i = 1; i <= 5; i++) {
    await page.evaluate((step) => window.scrollTo(0, step * 750), i).catch(() => {});
    await page.waitForTimeout(950);
  }
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  await page.waitForTimeout(800);

  // Trigger Video Pre-roll & capture 2 opening frames (2.5s and 5.5s)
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
          console.log(`    [Video] Oynatıcı tıklandı: ${sel}`);
          break;
        }
      }

      const playerLoc = page.locator('.ima-ad-container:visible, .video-js:visible, .jwplayer:visible, video:visible, iframe[src*="video-embed"]:visible, iframe[src*="dailymotion"]:visible, iframe[src*="player"]:visible').first();
      const capturedFrames = [];
      for (const waitMs of [2500, 3000]) {
        await page.waitForTimeout(waitMs);
        if (await playerLoc.isVisible({ timeout: 700 }).catch(() => false)) {
          const box = await playerLoc.boundingBox().catch(() => null);
          if (box && box.width >= 200 && box.height >= 120) {
            const fname = `${passLabel}_preroll_${capturedFrames.length + 1}.png`;
            const fpath = path.join(creativesDir, fname);
            await playerLoc.scrollIntoViewIfNeeded().catch(() => {});
            await playerLoc.screenshot({ path: fpath, timeout: 3500 }).catch(() => {});
            if (fs.existsSync(fpath) && fs.statSync(fpath).size > 4000) {
              capturedFrames.push({ path: fpath, dims: `${Math.round(box.width)}x${Math.round(box.height)}` });
            }
          }
        }
      }

      if (vastAds.length > 0 || capturedFrames.length > 0) {
        const bestFrame = capturedFrames[capturedFrames.length - 1] || capturedFrames[0] || null;
        if (bestFrame) {
          const h = fileHash(bestFrame.path);
          if (!seenImageHashes.has(h)) {
            seenImageHashes.add(h);
            allCapturedAds.push({
              pass: passLabel,
              format: 'Video Pre-roll',
              platform: platformLabel,
              dimensions: bestFrame.dims,
              adUnitPath: vastAds[0]?.sourceUrl || '',
              lineItemId: null,
              source: vastAds.length ? `VAST (${vastAds[0].adSystem || 'IMA'})` : 'Video Player',
              vastAds,
              creativeRelPath: path.relative(process.cwd(), bestFrame.path),
              pageUrl: page.url()
            });
          }
        } else if (vastAds.length > 0) {
          allCapturedAds.push({
            pass: passLabel,
            format: 'Video Pre-roll',
            platform: platformLabel,
            dimensions: vastAds[0]?.duration ? `Video (${vastAds[0].duration})` : 'Video (VAST)',
            adUnitPath: vastAds[0]?.sourceUrl || '',
            lineItemId: null,
            source: `VAST (${vastAds[0].adSystem || 'IMA'})`,
            vastAds,
            creativeRelPath: null,
            pageUrl: page.url()
          });
        }
      }
    } catch {}
  }

  // Extract Direct/Premium GPT slots + Direct DOM placements + links
  const pageData = await page.evaluate(() => {
    const out = {
      finalUrl: location.href,
      candidates: [],
      filteredCount: 0,
      links: { articles: [], videos: [] }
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

    let mIdx = 0;
    function register(el, extra = {}) {
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      if (rect.width < 100 || rect.height < 40) return;
      if (rect.width > 1380 && rect.height > 780) return;
      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) return;

      const absBox = {
        left: Math.round(rect.left),
        top: Math.round(rect.top + window.scrollY),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      };
      if (isDup(absBox)) return;
      usedBoxes.push(absBox);

      const marker = `ds-${++mIdx}`;
      el.setAttribute('data-ds-id', marker);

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
        width: absBox.width,
        height: absBox.height,
        position: style.position,
        linkHint,
        textHint,
        source: extra.source || 'GAM Direct'
      });
    }

    // 1. GPT Slots (Direct / Premium only — filter Google AdX backfill & open-auction programmatic)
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
            out.filteredCount++;
            continue;
          }

          register(el, {
            adUnitPath: slot.getAdUnitPath() || '',
            lineItemId: resp.lineItemId,
            advertiserId: resp.advertiserId,
            source: 'GAM Direct'
          });
        }
      }
    } catch {}

    // 2. Direct DOM sponsorships / Pageskins / Interstitials / Non-GPT Direct iframes
    const directSelectors = [
      '[id*="vignette" i]',
      '[id*="interstitial" i]',
      '[class*="interstitial" i]',
      '[class*="pageskin" i]',
      '[id*="pageskin" i]',
      '[class*="masthead" i]',
      '[id*="masthead" i]',
      '[class*="sponsor" i]',
      '[id*="sponsor" i]'
    ];
    for (const sel of directSelectors) {
      let els = [];
      try { els = Array.from(document.querySelectorAll(sel)); } catch { continue; }
      for (const el of els) {
        if (el.closest('ins.adsbygoogle')) continue;
        const hasMedia = el.querySelector('img, iframe, video, canvas');
        if (!hasMedia) continue;
        register(el, { source: 'Direct/DOM' });
      }
    }

    // 3. Collect real article & video URLs on same host
    const host = location.hostname.replace(/^www\./, '');
    const allLinks = Array.from(document.querySelectorAll('a[href]'))
      .map((a) => a.href)
      .filter((h) => {
        try { return new URL(h).hostname.replace(/^www\./, '') === host; } catch { return false; }
      });

    out.links.videos = Array.from(new Set(allLinks.filter((h) =>
      (/\/video\/.*(\d{4,}|izle)/i.test(h) || /\/webtv\/.*(\d{4,}|izle)/i.test(h) || /\/video\/[^/]+\/[^/]+/i.test(h)) &&
      !/\/video\/?$/i.test(h) && !/\/webtv\/?$/i.test(h)
    ))).slice(0, 6);

    out.links.articles = Array.from(new Set(allLinks.filter((h) =>
      (/\/202\d\/\d{2}\/\d{2}\//.test(h) || /-\d{5,}/.test(h)) &&
      !/galeri/i.test(h) && !/\/video\//i.test(h) && !/\/webtv\//i.test(h)
    ))).slice(0, 6);

    return out;
  });

  totalFilteredGoogle += pageData.filteredCount;

  // Screenshot each candidate, deduplicate by MD5 hash across rotations!
  for (let i = 0; i < pageData.candidates.length; i++) {
    const c = pageData.candidates[i];
    const format = classifyFormat(c.width, c.height, c);
    const fname = `${passLabel}_${String(i + 1).padStart(2, '0')}_${safeSlug(format)}_${c.width}x${c.height}.png`;
    const fpath = path.join(creativesDir, fname);

    try {
      const loc = page.locator(`[data-ds-id="${c.marker}"]`).first();
      if (c.position !== 'fixed') {
        await loc.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
        await page.waitForTimeout(300);
      }
      await loc.screenshot({ path: fpath, timeout: 3500 });
    } catch {
      continue;
    }

    if (!fs.existsSync(fpath)) continue;
    if (fs.statSync(fpath).size < 2500) {
      fs.unlinkSync(fpath);
      continue;
    }

    const hash = fileHash(fpath);
    if (seenImageHashes.has(hash)) {
      fs.unlinkSync(fpath);
      continue;
    }
    seenImageHashes.add(hash);

    allCapturedAds.push({
      pass: passLabel,
      format,
      platform: platformLabel,
      dimensions: `${c.width}x${c.height}`,
      adUnitPath: c.adUnitPath,
      lineItemId: c.lineItemId,
      advertiserId: c.advertiserId,
      source: c.source,
      linkHint: c.linkHint,
      textHint: c.textHint,
      creativeRelPath: path.relative(process.cwd(), fpath),
      pageUrl: pageData.finalUrl
    });
  }

  await context.close();
  return { links: pageData.links, finalUrl: pageData.finalUrl };
}

async function main() {
  console.log(`\n=== DERİN TARAMA BAŞLIYOR: ${siteName} (${baseUrl}) ===`);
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

  try {
    let discoveredArticles = [];
    let discoveredVideos = [];
    let finalHomeUrl = baseUrl;

    // 1. Desktop Anasayfa — 4 Rotasyon (Yenileme)
    console.log('\n[1/4] Desktop Anasayfa (4 rotasyon yenileme)...');
    for (let r = 1; r <= 4; r++) {
      const res = await scanPass(browser, baseUrl, `desk_home_r${r}`, 'Desktop – Anasayfa', { width: 1440, height: 900 }, false, false);
      if (r === 1) {
        finalHomeUrl = res.finalUrl || baseUrl;
        discoveredArticles = res.links.articles;
        discoveredVideos = res.links.videos;
      }
    }

    // 2. Desktop Haber Detay — 2 farklı haber (gömülü video pre-roll dahil)
    console.log('\n[2/4] Desktop Haber Detay (2 farklı haber)...');
    for (let i = 0; i < Math.min(2, discoveredArticles.length); i++) {
      await scanPass(browser, discoveredArticles[i], `desk_haber_${i + 1}`, 'Desktop – Haber Detay', { width: 1440, height: 900 }, false, true);
    }

    // 3. Desktop Video — 2 farklı video sayfası (Video Pre-roll rotasyonu)
    console.log('\n[3/4] Desktop Video / Pre-roll (2 video sayfası)...');
    if (discoveredVideos.length === 0) {
      // Try /video or /webtv listing page to discover video URLs
      const vRes = await scanPass(browser, new URL('/video', finalHomeUrl).href, 'desk_video_list', 'Desktop – Video', { width: 1440, height: 900 }, false, false);
      discoveredVideos = vRes.links.videos;
    }
    for (let i = 0; i < Math.min(2, discoveredVideos.length); i++) {
      await scanPass(browser, discoveredVideos[i], `desk_video_${i + 1}`, 'Desktop – Video', { width: 1440, height: 900 }, false, true);
    }

    // 4. Mobil Anasayfa (2 rotasyon) + Mobil Haber Detay (1 haber)
    console.log('\n[4/4] Mobil Anasayfa (2 rotasyon) + Mobil Haber Detay...');
    for (let r = 1; r <= 2; r++) {
      await scanPass(browser, finalHomeUrl, `mob_home_r${r}`, 'Mobil – Anasayfa', { width: 390, height: 844 }, true, false);
    }
    if (discoveredArticles[0]) {
      await scanPass(browser, discoveredArticles[0], 'mob_haber_1', 'Mobil – Haber Detay', { width: 390, height: 844 }, true, true);
    }

    const outJson = path.join(outDir, 'deep_scan.json');
    fs.writeFileSync(outJson, JSON.stringify({
      site: siteName,
      domain: domainSlug,
      url: finalHomeUrl,
      scannedAt: new Date().toISOString(),
      filteredGoogleCount: totalFilteredGoogle,
      ads: allCapturedAds
    }, null, 2), 'utf-8');

    console.log(`\n=== DERİN TARAMA BİTTİ: ${siteName} ===`);
    console.log(`Toplam Benzersiz Direkt/Pre-roll Aday: ${allCapturedAds.length} | Elenen Google/Programatik: ${totalFilteredGoogle}`);
    console.log(`JSON: ${outJson}`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
