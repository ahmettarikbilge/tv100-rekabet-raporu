import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function resolveChromePath() {
  const candidates = process.platform === 'darwin'
    ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
    : process.platform === 'win32'
      ? [
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
          path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe')
        ]
      : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return candidates.find((p) => p && fs.existsSync(p)) || undefined;
}
const CHROME_PATH = resolveChromePath();
const CONCURRENCY = 4;
const sites = JSON.parse(fs.readFileSync(path.resolve('sites.json'), 'utf-8'));
const deepRoot = path.resolve('deep_reports');
fs.mkdirSync(deepRoot, { recursive: true });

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

function fileHash(filePath) {
  return crypto.createHash('md5').update(fs.readFileSync(filePath)).digest('hex');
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
    if (await btn.isVisible({ timeout: 220 }).catch(() => false)) {
      await btn.click({ timeout: 650 }).catch(() => {});
      await page.waitForTimeout(250);
    }
  }
  // Hide leftover fixed KVKK / cookie strips so they never cover bottom sticky ads
  await page.evaluate(() => {
    const sels = ['[class*="kvkk" i]', '[id*="kvkk" i]', '[class*="cookie" i]', '[id*="cookie" i]', '[class*="gdpr" i]', '[class*="consent" i]', '[class*="cerez" i]'];
    for (const s of sels) {
      document.querySelectorAll(s).forEach((el) => {
        const st = getComputedStyle(el);
        if (st.position === 'fixed' || st.position === 'sticky') {
          const t = (el.innerText || '').toLowerCase();
          if (/çerez|cerez|kvkk|kişisel verilerin|gizlilik politikas|cookie/i.test(t) && el.getBoundingClientRect().height < 260) {
            el.style.setProperty('display', 'none', 'important');
          }
        }
      });
    }
  }).catch(() => {});
}

async function scanPass(browser, creativesDir, state, url, passLabel, platformLabel, viewport, isMobile, triggerVideo = false) {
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
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
  } catch (e) {
    console.error(`  [GOTO HATA] ${passLabel} (${url}): ${e.message.split('\n')[0]}`);
    await context.close();
    return { links: { articles: [], videos: [] }, finalUrl: url, error: e.message };
  }

  await page.waitForTimeout(3200);
  await dismissPopups(page);

  for (let i = 1; i <= 4; i++) {
    await page.evaluate((step) => window.scrollTo(0, step * 750), i).catch(() => {});
    await page.waitForTimeout(750);
  }
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  await page.waitForTimeout(600);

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
        if (await el.isVisible({ timeout: 600 }).catch(() => false)) {
          await el.scrollIntoViewIfNeeded().catch(() => {});
          await el.click({ force: true, timeout: 1000 }).catch(() => {});
          break;
        }
      }

      const playerLoc = page.locator('.ima-ad-container:visible, .video-js:visible, .jwplayer:visible, video:visible, iframe[src*="video-embed"]:visible, iframe[src*="dailymotion"]:visible').first();
      await page.waitForTimeout(3500);
      let framePath = null;
      let frameDims = null;
      if (await playerLoc.isVisible({ timeout: 600 }).catch(() => false)) {
        const box = await playerLoc.boundingBox().catch(() => null);
        if (box && box.width >= 200 && box.height >= 120) {
          const fp = path.join(creativesDir, `${passLabel}_preroll.png`);
          await playerLoc.scrollIntoViewIfNeeded().catch(() => {});
          await playerLoc.screenshot({ path: fp, timeout: 3000 }).catch(() => {});
          if (fs.existsSync(fp) && fs.statSync(fp).size > 4000) {
            framePath = fp;
            frameDims = `${Math.round(box.width)}x${Math.round(box.height)}`;
          }
        }
      }

      if (vastAds.length > 0 || framePath) {
        if (framePath) {
          const h = fileHash(framePath);
          if (!state.seenHashes.has(h)) {
            state.seenHashes.add(h);
            state.ads.push({
              pass: passLabel,
              format: 'Video Pre-roll',
              platform: platformLabel,
              dimensions: frameDims,
              adUnitPath: vastAds[0]?.sourceUrl || '',
              lineItemId: null,
              source: vastAds.length ? `VAST (${vastAds[0].adSystem || 'IMA'})` : 'Video Player',
              vastAds,
              creativeRelPath: path.relative(process.cwd(), framePath),
              pageUrl: page.url()
            });
          } else {
            fs.unlinkSync(framePath);
          }
        } else if (vastAds.length > 0) {
          state.ads.push({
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

  const pageData = await page.evaluate(() => {
    const out = { finalUrl: location.href, candidates: [], filteredCount: 0, links: { articles: [], videos: [] } };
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

      const marker = `db-${++mIdx}`;
      el.setAttribute('data-db-id', marker);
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

    const PROG_RE = /google_ads_iframe|googlesyndication|safeframe|tpc\.googlesyndication|adservice\.google|adtrafficquality\.google|doubleclick\.net\/pagead|admatic\.com\.tr|youradchoices\.com|criteo|rtbhouse|yango|yandex|yastatic|taboola|outbrain|mgid|adnxs|pubmatic|rubicon|openx|ilan\.gov\.tr/i;
    const HB_PROG_RE = /admatic|yango|yandex|criteo|pubmatic|rubicon|appnexus|openx|mgid|taboola|outbrain|adform|rtbhouse|triplelift|sovrn|gumgum|smartadserver|onetag|smilewanted|teads|ix/i;

    function isProgrammaticNode(el) {
      if (!el) return true;
      if (el.closest('[data-db-rejected="1"], ins.adsbygoogle, [data-ad-client]')) return true;
      if (el.querySelector && el.querySelector('[data-db-rejected="1"], ins.adsbygoogle, [data-ad-client], #abgc, #cbb, .abg, .adchoices, [aria-label*="AdChoices" i], [href*="adssettings.google"], [href*="youradchoices"], [href*="criteo.com/privacy"], [src*="admatic.com.tr"]')) return true;
      if (el.tagName === 'IFRAME' && PROG_RE.test(`${el.id || ''} ${el.className || ''} ${el.src || ''} ${el.name || ''}`)) return true;
      if (el.querySelectorAll) {
        for (const f of el.querySelectorAll('iframe')) {
          if (PROG_RE.test(`${f.id || ''} ${f.className || ''} ${f.src || ''} ${f.name || ''}`)) return true;
        }
      }
      return false;
    }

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
          const hasYieldGroup = Array.isArray(resp?.yieldGroupIds) && resp.yieldGroupIds.length > 0;

          if (!resp || isBackfill || !hasLineItem || hasYieldGroup || (hbBidder && HB_PROG_RE.test(hbBidder))) {
            el.setAttribute('data-db-rejected', '1');
            out.filteredCount++;
            continue;
          }
          el.setAttribute('data-db-approved', '1');
          register(el, {
            adUnitPath: slot.getAdUnitPath() || '',
            lineItemId: resp.lineItemId,
            advertiserId: resp.advertiserId,
            source: 'GAM Direct'
          });
        }
      }
    } catch {}

    const directSelectors = [
      '[id*="vignette" i]', '[id*="interstitial" i]', '[class*="interstitial" i]',
      '[class*="pageskin" i]', '[id*="pageskin" i]',
      '[class*="masthead" i]', '[id*="masthead" i]',
      '.ek-masthead', '[class*="tepe-reklam" i]', '[class*="ust-reklam" i]',
      '[class*="sponsor" i]', '[id*="sponsor" i]',
      '[class*="reklam" i]', '[id*="reklam" i]'
    ];
    for (const sel of directSelectors) {
      let els = [];
      try { els = Array.from(document.querySelectorAll(sel)); } catch { continue; }
      for (const el of els) {
        if (el.closest('[data-db-approved="1"]')) continue;
        if (isProgrammaticNode(el)) { out.filteredCount++; continue; }
        if (!el.querySelector('img, iframe, video, canvas')) continue;
        register(el, { source: 'Direct/DOM' });
      }
    }

    // 2b. Unnamed / Direct HTML5 Iframes (e.g. Milat Turkcell 970x250, local ad servers)
    for (const f of document.querySelectorAll('iframe')) {
      if (f.closest('[data-db-approved="1"]')) continue;
      if (isProgrammaticNode(f)) { out.filteredCount++; continue; }
      const r = f.getBoundingClientRect();
      const w = Math.round(r.width), h = Math.round(r.height);
      const isAdBox = (w >= 700 && w <= 1300 && h >= 80 && h <= 360) ||
                      (w >= 280 && w <= 360 && h >= 220 && h <= 320) ||
                      (w >= 110 && w <= 320 && h >= 500 && h <= 1000) ||
                      (w >= 280 && w <= 420 && h >= 80 && h <= 140) ||
                      (w >= 500 && w <= 900 && h >= 400 && h <= 700);
      if (isAdBox) {
        register(f, { source: 'Direct/Iframe' });
      }
    }

    // 2c. Direct CMS <a><img></a> Banners (e.g. TE Haber teimg.com/uploads/.../970x250, gemius.pl click trackers)
    const hostClean = location.hostname.replace(/^www\./, '');
    for (const img of document.querySelectorAll('a img')) {
      if (img.closest('.swiper-slide, ins.adsbygoogle')) continue;
      const r = img.getBoundingClientRect();
      const w = Math.round(r.width), h = Math.round(r.height);
      if (w < 120 || h < 50) continue;
      const a = img.closest('a');
      const href = a ? a.href : '';
      const src = img.currentSrc || img.src || '';
      const isExternal = href && !href.includes(hostClean);
      const isAdPath = /\/reklam\/|970x250|980x250|728x90|300x250|160x600|300x600|320x100|masthead|pageskin|banner|gemius\.pl|doubleclick/i.test(`${src} ${href}`);
      if (isAdPath || (isExternal && ((w >= 700 && h >= 80 && h <= 350) || (w >= 120 && w <= 320 && h >= 500) || (w >= 280 && w <= 350 && h >= 220 && h <= 320)))) {
        register(img, { source: 'Direct/CMS-Banner' });
      }
    }

    // 2d. Fixed / Floating Bottom Sticky Bars, Corner Sticky Boxes, Floating Outstream Videos & Fullscreen Interstitials
    const vh = window.innerHeight || 900;
    const vw = window.innerWidth || 1440;
    for (const el of document.querySelectorAll('div, section, aside, iframe, video')) {
      const st = getComputedStyle(el);
      if (st.position !== 'fixed' && st.position !== 'sticky') continue;
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') < 0.2) continue;
      if (el.closest('[data-db-approved="1"], header, nav')) continue;
      if (isProgrammaticNode(el)) { out.filteredCount++; continue; }
      const r = el.getBoundingClientRect();
      const w = Math.round(r.width), h = Math.round(r.height);
      if (w < 180 || h < 45 || r.bottom < 0 || r.top > vh) continue;
      const t = (el.innerText || '').toLowerCase();
      if (/çerez|cerez|kvkk|kişisel verilerin|bildirimlere izin/i.test(t) && t.length < 300) continue;
      const hasMedia = el.tagName === 'IFRAME' || el.tagName === 'VIDEO' || Boolean(el.querySelector('video, iframe, img, canvas'));
      if (!hasMedia) continue;

      const nearBottom = r.bottom >= vh - 90 && r.top >= vh * 0.35;
      const z = parseInt(st.zIndex || '0', 10) || 0;
      const hasVideo = el.tagName === 'VIDEO' || Boolean(el.querySelector('video, iframe[src*="video"], iframe[src*="player"], iframe[src*="teads"], iframe[src*="primis"], iframe[src*="dailymotion"], iframe[src*="jwplatform"]'));

      if (nearBottom && hasVideo && w >= 180 && w <= 560 && h >= 100 && h <= 380) {
        register(el, { source: 'Direct/Floating-Video', forceFormat: 'Video Pre-roll' });
      } else if (nearBottom && w >= 280 && h >= 45 && h <= 165) {
        register(el, { source: 'Direct/Fixed-Sticky', forceFormat: 'Sticky Banner' });
      } else if (nearBottom && (r.right >= vw - 80 || r.left <= 80) && w >= 200 && w <= 420 && h >= 150 && h <= 380) {
        register(el, { source: 'Direct/Corner-Sticky', forceFormat: 'Sticky Banner' });
      } else if (st.position === 'fixed' && z >= 50 && w >= 480 && h >= 320 && w <= vw && h <= vh) {
        register(el, { source: 'Direct/Interstitial', forceFormat: 'Pop-up / Interstitial' });
      }
    }

    const host = location.hostname.replace(/^www\./, '');
    const allLinks = Array.from(document.querySelectorAll('a[href]'))
      .map((a) => a.href)
      .filter((h) => { try { return new URL(h).hostname.replace(/^www\./, '') === host; } catch { return false; } });

    out.links.videos = Array.from(new Set(allLinks.filter((h) =>
      (/\/video\/.*(\d{4,}|izle)/i.test(h) || /\/webtv\/.*(\d{4,}|izle)/i.test(h)) &&
      !/\/video\/?$/i.test(h) && !/\/webtv\/?$/i.test(h)
    ))).slice(0, 4);

    out.links.articles = Array.from(new Set(allLinks.filter((h) =>
      (/\/202\d\/\d{2}\/\d{2}\//.test(h) || /-\d{5,}/.test(h) || /\/haber\/\d{4,}/.test(h)) &&
      !/galeri/i.test(h) && !/\/video\//i.test(h) && !/\/webtv\//i.test(h)
    ))).slice(0, 4);

    return out;
  });

  state.filteredGoogleCount += pageData.filteredCount;

  for (let i = 0; i < pageData.candidates.length; i++) {
    const c = pageData.candidates[i];
    const format = classifyFormat(c.width, c.height, c);
    const fname = `${passLabel}_${String(i + 1).padStart(2, '0')}_${safeSlug(format)}_${c.width}x${c.height}.png`;
    const fpath = path.join(creativesDir, fname);

    try {
      const loc = page.locator(`[data-db-id="${c.marker}"]`).first();
      if (c.position !== 'fixed') {
        await loc.scrollIntoViewIfNeeded({ timeout: 1800 }).catch(() => {});
        await page.waitForTimeout(250);
      }
      await loc.screenshot({ path: fpath, timeout: 3000 });
    } catch { continue; }

    if (!fs.existsSync(fpath)) continue;
    if (fs.statSync(fpath).size < 2500) { fs.unlinkSync(fpath); continue; }

    const hash = fileHash(fpath);
    if (state.seenHashes.has(hash)) { fs.unlinkSync(fpath); continue; }
    state.seenHashes.add(hash);

    state.ads.push({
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

  // Real click-triggered interstitial check on Desktop Anasayfa Pass 1
  if (passLabel === 'desk_home_r1' && pageData.links.articles.length > 0) {
    try {
      const targetHref = pageData.links.articles[0];
      const targetPath = new URL(targetHref).pathname;
      const linkLoc = page.locator(`a[href*="${targetPath.slice(0, 40)}"]`).first();
      if (await linkLoc.isVisible({ timeout: 1000 }).catch(() => false)) {
        await linkLoc.click({ timeout: 2500 }).catch(() => {});
        await page.waitForTimeout(2400);
        const inter = await page.evaluate(() => {
          const vh = window.innerHeight || 900, vw = window.innerWidth || 1440;
          let idx = 0;
          for (const el of document.querySelectorAll('div, iframe, section')) {
            const st = getComputedStyle(el);
            if (st.position !== 'fixed') continue;
            if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') < 0.2) continue;
            const r = el.getBoundingClientRect();
            const w = Math.round(r.width), h = Math.round(r.height);
            const z = parseInt(st.zIndex || '0', 10) || 0;
            if (w < 480 || h < 320 || z < 20) continue;
            const hint = `${el.id || ''} ${el.className || ''} ${el.src || ''}`.toLowerCase();
            if (/google_ads_iframe|googlesyndication|vignette|kvkk|cookie|gdpr|consent/i.test(hint)) continue;
            if (el.tagName !== 'IFRAME' && !el.querySelector('img, iframe, video')) continue;
            const t = (el.innerText || '').toLowerCase();
            if (/çerez|kvkk|kişisel verilerin|bildirimlere izin/i.test(t) && t.length < 300) continue;
            const marker = `db-inter-${++idx}`;
            el.setAttribute('data-db-inter', marker);
            return { marker, width: w, height: h };
          }
          return null;
        }).catch(() => null);
        if (inter) {
          const fpath = path.join(creativesDir, `${passLabel}_click_interstitial_${inter.width}x${inter.height}.png`);
          await page.locator(`[data-db-inter="${inter.marker}"]`).first().screenshot({ path: fpath, timeout: 3000 }).catch(() => {});
          if (fs.existsSync(fpath) && fs.statSync(fpath).size > 4000) {
            const hash = fileHash(fpath);
            if (!state.seenHashes.has(hash)) {
              state.seenHashes.add(hash);
              state.ads.push({
                pass: `${passLabel}_click`,
                format: 'Pop-up / Interstitial',
                platform: 'Desktop – Geçiş (Tıklama)',
                dimensions: `${inter.width}x${inter.height}`,
                adUnitPath: '',
                lineItemId: null,
                advertiserId: null,
                source: 'Direct/Click-Interstitial',
                linkHint: '',
                textHint: '',
                creativeRelPath: path.relative(process.cwd(), fpath),
                pageUrl: page.url()
              });
            } else {
              fs.unlinkSync(fpath);
            }
          }
        }
      }
    } catch {}
  }

  await context.close();
  return { links: pageData.links, finalUrl: pageData.finalUrl };
}

async function deepScanOneSite(browser, siteObj) {
  const domainSlug = new URL(siteObj.url).hostname.replace(/^www\./, '').replace(/[^a-z0-9.-]/gi, '_');
  const outDir = path.join(deepRoot, domainSlug);
  const outJson = path.join(outDir, 'deep_scan.json');

  // Skip if already deep-scanned today!
  if (fs.existsSync(outJson)) {
    const existing = JSON.parse(fs.readFileSync(outJson, 'utf-8'));
    if (existing.ads && existing.scannedAt && existing.scannedAt.startsWith(new Date().toISOString().slice(0, 10))) {
      console.log(`[ATLANDI - MEVCUT] ${siteObj.name} (${existing.ads.length} aday)`);
      return;
    }
  }

  const creativesDir = path.join(outDir, 'creatives');
  fs.mkdirSync(creativesDir, { recursive: true });

  const startTime = new Date();
  const state = { seenHashes: new Set(), ads: [], filteredGoogleCount: 0 };
  console.log(`[BAŞLADI] ${siteObj.name} (${startTime.toLocaleTimeString('tr-TR')})`);

  let articles = [];
  let videos = [];
  let finalHome = siteObj.url;

  // 1. Desktop Anasayfa — 3 Rotasyon
  for (let r = 1; r <= 3; r++) {
    const res = await scanPass(browser, creativesDir, state, siteObj.url, `desk_home_r${r}`, 'Desktop – Anasayfa', { width: 1440, height: 900 }, false, false);
    if (r === 1) {
      finalHome = res.finalUrl || siteObj.url;
      articles = res.links.articles;
      videos = res.links.videos;
    }
  }

  // 2. Desktop Haber Detay — 2 farklı haber (gömülü video pre-roll dahil)
  for (let i = 0; i < Math.min(2, articles.length); i++) {
    await scanPass(browser, creativesDir, state, articles[i], `desk_haber_${i + 1}`, 'Desktop – Haber Detay', { width: 1440, height: 900 }, false, true);
  }

  // 3. Desktop Video — 1-2 video sayfası (Pre-roll)
  if (videos.length === 0) {
    const vList = await scanPass(browser, creativesDir, state, new URL('/video', finalHome).href, 'desk_video_list', 'Desktop – Video', { width: 1440, height: 900 }, false, false);
    videos = vList.links.videos;
  }
  for (let i = 0; i < Math.min(2, videos.length); i++) {
    await scanPass(browser, creativesDir, state, videos[i], `desk_video_${i + 1}`, 'Desktop – Video', { width: 1440, height: 900 }, false, true);
  }

  // 4. Mobil Anasayfa (2 rotasyon) + Mobil Haber Detay (1 haber)
  for (let r = 1; r <= 2; r++) {
    await scanPass(browser, creativesDir, state, finalHome, `mob_home_r${r}`, 'Mobil – Anasayfa', { width: 390, height: 844 }, true, false);
  }
  if (articles[0]) {
    await scanPass(browser, creativesDir, state, articles[0], 'mob_haber_1', 'Mobil – Haber Detay', { width: 390, height: 844 }, true, true);
  }

  const endTime = new Date();
  fs.writeFileSync(outJson, JSON.stringify({
    site: siteObj.name,
    domain: domainSlug,
    url: finalHome,
    scannedAt: endTime.toISOString(),
    scannedTimeTR: endTime.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }),
    scannedDateTR: endTime.toLocaleDateString('tr-TR', { day: '2-digit', month: 'long', year: 'numeric' }),
    filteredGoogleCount: state.filteredGoogleCount,
    ads: state.ads
  }, null, 2), 'utf-8');

  console.log(`[BİTTİ] ${siteObj.name} (${endTime.toLocaleTimeString('tr-TR')}): ${state.ads.length} benzersiz aday | ${state.filteredGoogleCount} Google/prog. elendi`);
}

const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const onlyFilter = onlyArg ? onlyArg.slice(7).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) : null;
const activeSites = onlyFilter
  ? sites.filter((s) => onlyFilter.some((f) => s.url.toLowerCase().includes(f) || s.name.toLowerCase().includes(f)))
  : sites;

async function main() {
  console.log(`=== ${activeSites.length} SİTE DERİN ÇOKLU-ROTASYON TARAMA BAŞLIYOR (Paralellik: ${CONCURRENCY}) ===`);
  const browser = await chromium.launch({
    ...(CHROME_PATH ? { executablePath: CHROME_PATH } : { channel: 'chrome' }),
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
    let cursor = 0;
    async function worker() {
      while (cursor < activeSites.length) {
        const idx = cursor++;
        try {
          await deepScanOneSite(browser, activeSites[idx]);
        } catch (e) {
          console.error(`[HATA] ${activeSites[idx].name}:`, e.message);
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, activeSites.length) }, () => worker()));
  } finally {
    await browser.close();
  }
  console.log(`\n=== TÜM ${activeSites.length} SİTE DERİN TARAMA TAMAMLANDI ===`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
