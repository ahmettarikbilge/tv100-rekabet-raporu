import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const rawInput = process.argv[2];
if (!rawInput) {
  console.error('Kullanım: node scan_ads.mjs <site_url> [--headed] [--include-google]');
  process.exit(1);
}
const targetUrl = /^https?:\/\//i.test(rawInput) ? rawInput : `https://${rawInput}`;
const headed = process.argv.includes('--headed');
const includeGoogle = process.argv.includes('--include-google');
const domainSlug = new URL(targetUrl).hostname.replace(/^www\./, '').replace(/[^a-z0-9.-]/gi, '_');
const outDir = path.resolve('reports', domainSlug);
const creativesDir = path.join(outDir, 'creatives');
fs.mkdirSync(creativesDir, { recursive: true });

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
  return 'Tanımlı Slot';
}

function safeSlug(str) {
  return String(str || 'ad')
    .toLowerCase()
    .replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's')
    .replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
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
      ads.push({ adTitle, advertiser, adSystem, clickThrough: clickThrough.slice(0, 220), duration });
    }
  }
  return ads;
}

async function scanPage(browser, url, label, platformLabel, viewport, isMobile = false) {
  console.log(`\n=== [${label}] Taranıyor: ${url} (${viewport.width}x${viewport.height}) ===`);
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

  const vastMetadata = [];
  const vastRequestUrls = [];

  page.on('request', (req) => {
    const reqUrl = req.url();
    if (/vast|vmap|output=xml_vast|ad_type=video|preroll/i.test(reqUrl)) {
      vastRequestUrls.push(reqUrl.slice(0, 200));
    }
  });

  page.on('response', async (res) => {
    try {
      const resUrl = res.url();
      const ct = (res.headers()['content-type'] || '').toLowerCase();
      if (/vast|vmap|output=xml_vast|gampad\/ads.*env=vp/i.test(resUrl) && (ct.includes('xml') || ct.includes('text'))) {
        const body = await res.text().catch(() => '');
        const parsed = parseVastXml(body);
        for (const p of parsed) {
          vastMetadata.push({ ...p, sourceUrl: resUrl.slice(0, 160) });
        }
      }
    } catch {}
  });

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 35000 });
  } catch (e) {
    console.log(`[${label}] Navigation warning: ${e.message}`);
  }

  await page.waitForTimeout(4500);

  // Accept cookies & dismiss notification popups
  try {
    const dismissSelectors = [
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
    for (const sel of dismissSelectors) {
      const btn = page.locator(sel).first();
      if (await btn.isVisible({ timeout: 350 }).catch(() => false)) {
        await btn.click({ timeout: 1000 }).catch(() => {});
        await page.waitForTimeout(700);
      }
    }
  } catch {}

  const topShot = path.join(outDir, `${label}_top.png`);
  await page.screenshot({ path: topShot, fullPage: false }).catch(() => {});

  // Scroll gradually to load lazy ads
  for (let i = 1; i <= 4; i++) {
    await page.evaluate((step) => window.scrollTo(0, step * 800), i);
    await page.waitForTimeout(1200);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1000);

  // Trigger Video Pre-roll on video or article pages & capture first-second frame of the ad!
  let prerollCapture = null;
  if (label.includes('video') || label.includes('haber')) {
    try {
      const playSelectors = [
        '.vjs-big-play-button',
        '.jw-icon-display',
        '[aria-label*="Play"]',
        '[aria-label*="Oynat"]',
        '.play-button',
        'video'
      ];
      for (const sel of playSelectors) {
        const el = page.locator(sel).first();
        if (await el.isVisible({ timeout: 800 }).catch(() => false)) {
          await el.scrollIntoViewIfNeeded().catch(() => {});
          await el.click({ force: true, timeout: 1500 }).catch(() => {});
          console.log(`[${label}] Video oynatma tetiklendi: ${sel}`);

          // Wait for pre-roll to start and render its opening frame (2.5s)
          await page.waitForTimeout(2500);

          // Try cropping the video player / IMA ad container directly
          const playerLoc = page.locator('.ima-ad-container:visible, .video-js:visible, .jwplayer:visible, video:visible').first();
          const prerollFile = path.join(creativesDir, `${label}_preroll_frame.png`);
          let saved = false;
          if (await playerLoc.isVisible({ timeout: 1000 }).catch(() => false)) {
            const box = await playerLoc.boundingBox().catch(() => null);
            if (box && box.width >= 200 && box.height >= 120) {
              await playerLoc.screenshot({ path: prerollFile, timeout: 4000 }).catch(() => {});
              saved = fs.existsSync(prerollFile);
              if (saved) {
                prerollCapture = {
                  dimensions: `${Math.round(box.width)}x${Math.round(box.height)}`,
                  creativeImage: prerollFile
                };
              }
            }
          }
          // Also wait 2s more to catch any delayed VAST metadata
          await page.waitForTimeout(2000);
          break;
        }
      }
    } catch {}
  }

  // Collect ad candidates with strict Direct/Premium vs Google/Programmatic classification
  const pageData = await page.evaluate(() => {
    const out = {
      title: document.title,
      finalUrl: location.href,
      candidates: [],
      filteredGoogleCount: 0,
      sampleLinks: { article: null, video: null }
    };

    const usedBoxes = [];
    function isDuplicateBox(rect) {
      return usedBoxes.some((b) =>
        Math.abs(b.left - rect.left) < 25 &&
        Math.abs(b.top - rect.top) < 25 &&
        Math.abs(b.width - rect.width) < 35 &&
        Math.abs(b.height - rect.height) < 35
      );
    }

    let markerIdx = 0;

    function registerCandidate(el, extra = {}) {
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      if (rect.width < 100 || rect.height < 40) return;
      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) return;

      const absBox = {
        left: Math.round(rect.left),
        top: Math.round(rect.top + window.scrollY),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      };
      if (isDuplicateBox(absBox)) return;
      usedBoxes.push(absBox);

      const marker = `ad-scan-${++markerIdx}`;
      el.setAttribute('data-ad-scan-id', marker);

      let textHint = '';
      let linkHint = '';
      try {
        const a = el.tagName === 'A' ? el : el.querySelector('a[href]');
        if (a) linkHint = a.href.slice(0, 180);
        const img = el.tagName === 'IMG' ? el : el.querySelector('img[alt]');
        if (img && img.alt) textHint = img.alt.slice(0, 120);
        if (!textHint && el.innerText) textHint = el.innerText.trim().replace(/\s+/g, ' ').slice(0, 120);
      } catch {}

      out.candidates.push({
        marker,
        tag: el.tagName.toLowerCase(),
        id: el.id || '',
        className: typeof el.className === 'string' ? el.className.slice(0, 120) : '',
        src: el.getAttribute('src')?.slice(0, 140) || '',
        adUnitPath: extra.adUnitPath || '',
        definedSizes: extra.definedSizes || [],
        isDirectPremium: extra.isDirectPremium ?? true,
        filterReason: extra.filterReason || '',
        lineItemId: extra.lineItemId || null,
        advertiserId: extra.advertiserId || null,
        isBackfill: extra.isBackfill || false,
        hbBidder: extra.hbBidder || null,
        width: absBox.width,
        height: absBox.height,
        top: absBox.top,
        left: absBox.left,
        position: style.position,
        textHint,
        linkHint,
        forceFormat: extra.forceFormat || null,
        source: extra.source || 'DOM'
      });
    }

    // 1. GPT Slots — classify Direct/Premium vs Google AdX Backfill / Programmatic
    try {
      if (window.googletag && typeof window.googletag.pubads === 'function') {
        const slots = window.googletag.pubads().getSlots() || [];
        for (const slot of slots) {
          const domId = slot.getSlotElementId();
          const el = document.getElementById(domId);
          if (!el) continue;

          const resp = typeof slot.getResponseInformation === 'function' ? slot.getResponseInformation() : null;
          const sizes = (slot.getSizes() || []).map((s) =>
            typeof s === 'string' ? s : (s.getWidth ? `${s.getWidth()}x${s.getHeight()}` : String(s))
          );

          const targeting = typeof slot.getTargetingKeys === 'function'
            ? Object.fromEntries(slot.getTargetingKeys().map((k) => [k, slot.getTargeting(k)]))
            : {};
          const hbBidder = targeting.hb_bidder?.[0] || null;
          const isBackfill = Boolean(resp?.isBackfill);
          const hasLineItem = Boolean(resp?.lineItemId);
          const adUnitPath = slot.getAdUnitPath() || '';

          // Detect Google AdX / AdSense backfill or obvious open-auction programmatic
          let isDirectPremium = true;
          let filterReason = '';

          if (!resp) {
            isDirectPremium = false;
            filterReason = 'Boş slot (kreatif yok)';
          } else if (isBackfill || !hasLineItem) {
            isDirectPremium = false;
            filterReason = 'Google AdX / AdSense Backfill';
          } else if (/adsense|adx_only/i.test(adUnitPath) && !hasLineItem) {
            isDirectPremium = false;
            filterReason = 'Google AdSense / AdX';
          } else if (hbBidder && /yandex|criteo|pubmatic|rubicon|appnexus|openx|mgid|taboola|outbrain/i.test(hbBidder)) {
            isDirectPremium = false;
            filterReason = `Programatik Header Bidding (${hbBidder})`;
          }

          if (!isDirectPremium) {
            out.filteredGoogleCount++;
          }

          registerCandidate(el, {
            adUnitPath,
            definedSizes: sizes,
            isDirectPremium,
            filterReason,
            lineItemId: resp?.lineItemId || null,
            advertiserId: resp?.advertiserId || null,
            isBackfill,
            hbBidder,
            source: 'GAM/GPT'
          });
        }
      }
    } catch {}

    // 2. Direct Publisher / Non-Google Sponsorships & Custom Direct Banners
    // (Skip ins.adsbygoogle and google_ads_iframe already handled by GPT)
    const directSelectors = [
      '[id*="vignette" i]',
      '[id*="interstitial" i]',
      '[class*="interstitial" i]',
      '[class*="pageskin" i]',
      '[id*="pageskin" i]',
      'header a[href*="utm_"], nav a[href*="utm_"], header a[target="_blank"] img, nav a[target="_blank"] img',
      '[class*="sponsor" i]',
      '[id*="sponsor" i]',
      '[class*="advertorial" i]'
    ];
    for (const sel of directSelectors) {
      let els = [];
      try { els = Array.from(document.querySelectorAll(sel)); } catch { continue; }
      for (const el of els) {
        if (el.closest('ins.adsbygoogle')) continue;
        // Avoid capturing huge full-page wrappers
        const rect = el.getBoundingClientRect();
        if (rect.height > 900 && rect.width > 900) continue;
        registerCandidate(el, {
          isDirectPremium: true,
          source: 'Direct/DOM'
        });
      }
    }

    // 3. Find sample article & video links on same host
    const host = location.hostname.replace(/^www\./, '');
    const links = Array.from(document.querySelectorAll('a[href]'))
      .map((a) => a.href)
      .filter((h) => {
        try {
          const u = new URL(h);
          return u.hostname.replace(/^www\./, '') === host;
        } catch {
          return false;
        }
      });

    out.sampleLinks.video = links.find((h) => /\/video\/.+-\d+|\/webtv\/|\/canli-yayin|\/video-galeri\//i.test(h) && h.length > 35)
      || links.find((h) => /\/video\//i.test(h) && h.length > 35)
      || null;
    out.sampleLinks.article = links.find((h) =>
      /-\d{5,}/.test(h) && !/\/video\//i.test(h) && !/\/foto-galeri\//i.test(h) && !/\/galeri\//i.test(h)
    ) || links.find((h) => h.split('/').length >= 5 && !/\/video\//i.test(h)) || null;

    return out;
  });

  // Keep only Direct/Premium candidates (unless --include-google is passed)
  const keptCandidates = includeGoogle
    ? pageData.candidates
    : pageData.candidates.filter((c) => c.isDirectPremium);

  const ads = [];
  for (let i = 0; i < keptCandidates.length; i++) {
    const c = keptCandidates[i];
    const format = classifyFormat(c.width, c.height, c);
    const fileName = `${label}_${String(i + 1).padStart(2, '0')}_${safeSlug(format)}_${c.width}x${c.height}.png`;
    const filePath = path.join(creativesDir, fileName);

    let screenshotSaved = false;
    try {
      const loc = page.locator(`[data-ad-scan-id="${c.marker}"]`).first();
      if (c.position !== 'fixed') {
        await loc.scrollIntoViewIfNeeded({ timeout: 2500 }).catch(() => {});
        await page.waitForTimeout(400);
      }
      await loc.screenshot({ path: filePath, timeout: 4000 });
      screenshotSaved = true;
    } catch {
      screenshotSaved = false;
    }

    ads.push({
      index: i + 1,
      format,
      platform: platformLabel,
      dimensions: `${c.width}x${c.height}`,
      definedSizes: c.definedSizes,
      adUnitPath: c.adUnitPath,
      lineItemId: c.lineItemId,
      advertiserId: c.advertiserId,
      hbBidder: c.hbBidder,
      source: c.source,
      textHint: c.textHint,
      linkHint: c.linkHint,
      creativeImage: screenshotSaved ? filePath : null
    });
  }

  // Add Video Pre-roll entry if captured or VAST metadata found
  if (prerollCapture || vastMetadata.length > 0) {
    ads.push({
      index: ads.length + 1,
      format: 'Video Pre-roll',
      platform: platformLabel,
      dimensions: prerollCapture?.dimensions || 'Video (VAST)',
      definedSizes: ['VAST'],
      adUnitPath: vastMetadata[0]?.sourceUrl || '',
      source: 'VAST / IMA Video',
      vastMetadata,
      creativeImage: prerollCapture?.creativeImage || null
    });
  }

  await context.close();

  return {
    label,
    platform: platformLabel,
    url: pageData.finalUrl,
    title: pageData.title,
    ads,
    filteredGoogleCount: pageData.filteredGoogleCount,
    vastMetadata,
    vastRequestCount: vastRequestUrls.length,
    pageScreenshots: { top: topShot },
    sampleLinks: pageData.sampleLinks
  };
}

async function main() {
  console.log(`Premium/Direkt Reklam Taraması: ${targetUrl} (Google/Programatik Filtre: ${includeGoogle ? 'Kapalı' : 'Aktif'})`);
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: !headed,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--no-first-run',
      '--no-default-browser-check'
    ]
  });

  try {
    const results = {};

    // 1. Desktop Homepage
    results.desktopHome = await scanPage(browser, targetUrl, 'desktop_anasayfa', 'Desktop - Anasayfa', { width: 1440, height: 900 }, false);

    // 2. Desktop Article Detail
    const articleUrl = results.desktopHome.sampleLinks.article;
    if (articleUrl) {
      results.desktopArticle = await scanPage(browser, articleUrl, 'desktop_haber_detay', 'Desktop - Haber Detay', { width: 1440, height: 900 }, false);
    }

    // 3. Desktop Video Page (Dedicated Pre-roll Check!)
    const videoUrl = results.desktopHome.sampleLinks.video;
    if (videoUrl) {
      results.desktopVideo = await scanPage(browser, videoUrl, 'desktop_video', 'Desktop - Video', { width: 1440, height: 900 }, false);
    }

    // 4. Mobile Homepage
    results.mobileHome = await scanPage(browser, results.desktopHome.url || targetUrl, 'mobil_anasayfa', 'Mobil - Anasayfa', { width: 390, height: 844 }, true);

    const reportPath = path.join(outDir, 'premium_ads_report.json');
    fs.writeFileSync(reportPath, JSON.stringify(results, null, 2), 'utf-8');
    console.log(`\nRapor kaydedildi: ${reportPath}`);

    for (const data of Object.values(results)) {
      if (!data) continue;
      console.log(`\n--- ${data.platform} (${data.url}) ---`);
      console.log(`Direkt/Premium Aday: ${data.ads.length} | Filtrelenen Google/Programatik: ${data.filteredGoogleCount} | VAST Metadata: ${data.vastMetadata.length}`);
      for (const ad of data.ads) {
        console.log(`  [${ad.index}] ${ad.format} | ${ad.dimensions} | LineItem: ${ad.lineItemId || '-'} | Görsel: ${ad.creativeImage ? path.basename(ad.creativeImage) : 'Yok'}`);
        if (ad.vastMetadata?.length) {
          console.log(`      VAST:`, ad.vastMetadata);
        }
      }
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('Tarama hatası:', err);
  process.exit(1);
});
