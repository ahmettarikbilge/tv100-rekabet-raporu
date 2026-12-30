import { chromium } from 'playwright-core';
import sharp from 'sharp';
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
const CONCURRENCY = 6;
const dateArg = process.argv.find((a) => a.startsWith('--date='));
const DATE_SLUG = dateArg ? dateArg.slice(7) : new Date().toISOString().slice(0, 10);
const FORCE_RESCAN = process.argv.includes('--force');

const sites = JSON.parse(fs.readFileSync(path.resolve('sites.json'), 'utf-8'));
const deepRoot = path.resolve('deep_reports', DATE_SLUG);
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

// IAB + Turkish digital ad format taxonomy
function classifyFormat(width, height, meta = {}) {
  const w = Math.round(width || 0);
  const h = Math.round(height || 0);
  const hint = `${meta.id || ''} ${meta.className || ''} ${meta.adUnitPath || ''} ${meta.src || ''}`.toLowerCase();
  const isFixed = meta.position === 'fixed' || meta.position === 'sticky';

  if (meta.forceFormat) return meta.forceFormat;
  if (/manset|slider|carousel|headline_ad|surmanset/.test(hint) && !/masthead|pageskin/.test(hint)) {
    return 'Manşet İçi (In-Slider)';
  }
  if (/interstitial|vignette|popup|pop-up|overlay|welcome|splash|oop|out-of-page|fullscreen/.test(hint)) {
    if (/pageskin|skin|giydirme|kule|sol|sag|left|right/.test(hint)) return 'Page Skin (Sayfa Giydirme)';
    return 'Interstitial (Sayfalar Arası)';
  }
  if (/pageskin|skin|giydirme|wallpaper|takeover/.test(hint)) return 'Page Skin (Sayfa Giydirme)';
  if (/masthead|tepe|top_banner|header_banner/.test(hint) || (w >= 900 && h >= 180 && h <= 360)) return 'Masthead';
  if (/kule|skyscraper|sol_banner|sag_banner|left_banner|right_banner|wing|kanat|160x600|120x600/.test(hint) || (w >= 100 && w <= 220 && h >= 480)) return 'Skyscraper (Kule Banner)';
  if ((w >= 250 && w <= 360 && h >= 450 && h <= 650) || /300x600|halfpage|half_page/.test(hint)) return 'Half Page (300x600)';
  if (/sticky|anchor|footer_ad|bottom_ad|floating/.test(hint) || (isFixed && h >= 40 && h <= 140 && w >= 280)) return 'Sticky / Anchor Banner';
  if (/pre-?roll|vast|vpaid|ima|video_ad|outstream|inread/.test(hint)) return 'Video / Outstream';
  if (/native|sponsor|advertorial|branded/.test(hint)) return 'Sponsorlu / Native';
  if ((w >= 280 && w <= 360 && h >= 220 && h <= 320) || /mpu|kare|box|300x250|sidebar/.test(hint)) return 'MPU (Kare Banner)';
  if (w >= 700 && w <= 1250 && h >= 70 && h <= 160) return 'Leaderboard (Yatay Banner)';
  if (w >= 280 && w <= 420 && h >= 45 && h <= 130) return 'Mobil Banner';
  if (w > 500 && h > 350 && isFixed) return 'Interstitial (Sayfalar Arası)';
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

async function isBlankImage(filePath) {
  try {
    const stats = await sharp(filePath).stats();
    const maxStd = Math.max(...stats.channels.slice(0, 3).map((c) => c.stdev || 0));
    return maxStd < 3.5;
  } catch {
    return false;
  }
}

// Fast cookie rejection + overlay cleanup so page is never dimmed or blocked
async function dismissPopups(page) {
  await page.evaluate(() => {
    const rejectBtnRe = /^(tümünü reddet|hepsini reddet|reddet|kabul etme|izin verme|engelle|daha sonra|reject all|reject|disagree)$/i;
    const directIds = ['#onetrust-reject-all-handler', '.didomi-continue-without-agreeing', '.fc-cta-do-not-consent'];
    for (const sel of directIds) {
      const b = document.querySelector(sel);
      if (b && b.offsetParent !== null) { try { b.click(); } catch {} }
    }
    for (const b of document.querySelectorAll('button, [role="button"], a.btn')) {
      if (b.offsetParent === null) continue;
      const t = (b.innerText || '').trim();
      if (t.length <= 28 && rejectBtnRe.test(t)) {
        try { b.click(); } catch {}
      }
    }
    const backdropSels = [
      '#onetrust-consent-sdk', '.onetrust-pc-dark-filter',
      '#didomi-host', '.didomi-popup-backdrop',
      '.fc-consent-root', '.fc-dialog-overlay',
      '.qc-cmp2-container', '#CybotCookiebotDialog', '#CybotCookiebotDialogBodyUnderlay',
      '[class*="kvkk" i]', '[id*="kvkk" i]',
      '[class*="cookie" i]', '[id*="cookie" i]',
      '[class*="gdpr" i]', '[class*="consent" i]', '[class*="cerez" i]'
    ];
    for (const s of backdropSels) {
      document.querySelectorAll(s).forEach((el) => {
        const st = getComputedStyle(el);
        const isOverlay = st.position === 'fixed' || st.position === 'sticky' || /backdrop|overlay|underlay|consent-sdk|didomi-host|fc-consent/i.test(`${el.id} ${el.className}`);
        if (!isOverlay) return;
        const t = (el.innerText || '').toLowerCase();
        if (
          /backdrop|overlay|underlay|consent-sdk|didomi|fc-consent|qc-cmp|cookiebot/i.test(`${el.id} ${el.className}`) ||
          (/çerez|cerez|kvkk|kişisel verilerin|gizlilik politikas|cookie|veri politikas/i.test(t) && el.getBoundingClientRect().height < 420)
        ) {
          el.style.setProperty('display', 'none', 'important');
        }
      });
    }
    if (document.body && getComputedStyle(document.body).overflow === 'hidden') {
      document.body.style.setProperty('overflow', 'auto', 'important');
    }
    if (document.documentElement && getComputedStyle(document.documentElement).overflow === 'hidden') {
      document.documentElement.style.setProperty('overflow', 'auto', 'important');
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

  const hardTimer = setTimeout(() => {
    context.close().catch(() => {});
  }, 85000);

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
    clearTimeout(hardTimer);
    await context.close().catch(() => {});
    return { links: { articles: [], videos: [] }, finalUrl: url, slotInventory: [], error: e.message };
  }

  await page.waitForTimeout(3000);
  await dismissPopups(page);

  for (let i = 1; i <= 4; i++) {
    await page.evaluate((step) => window.scrollTo(0, step * 750), i).catch(() => {});
    await page.waitForTimeout(650);
  }
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  await page.waitForTimeout(700);
  await dismissPopups(page);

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
        if (await el.isVisible({ timeout: 500 }).catch(() => false)) {
          await el.scrollIntoViewIfNeeded().catch(() => {});
          await el.click({ force: true, timeout: 900 }).catch(() => {});
          break;
        }
      }

      const playerLoc = page.locator('.ima-ad-container:visible, .video-js:visible, .jwplayer:visible, video:visible, iframe[src*="video-embed"]:visible, iframe[src*="dailymotion"]:visible').first();
      await page.waitForTimeout(3200);
      let framePath = null;
      let frameDims = null;
      if (await playerLoc.isVisible({ timeout: 500 }).catch(() => false)) {
        const box = await playerLoc.boundingBox().catch(() => null);
        if (box && box.width >= 200 && box.height >= 120) {
          const fp = path.join(creativesDir, `${passLabel}_preroll.png`);
          await playerLoc.scrollIntoViewIfNeeded().catch(() => {});
          await playerLoc.screenshot({ path: fp, timeout: 3000 }).catch(() => {});
          if (fs.existsSync(fp) && fs.statSync(fp).size > 4000 && !(await isBlankImage(fp))) {
            framePath = fp;
            frameDims = `${Math.round(box.width)}x${Math.round(box.height)}`;
          } else if (fs.existsSync(fp)) {
            fs.unlinkSync(fp);
          }
        }
      }

      if (vastAds.length > 0 || framePath) {
        const adSys = vastAds[0]?.adSystem || '';
        const isGoogleVast = /google|adsense|adx|gfp|ima/i.test(adSys);
        if (framePath) {
          const h = fileHash(framePath);
          if (!state.seenHashes.has(h)) {
            state.seenHashes.add(h);
            state.ads.push({
              pass: passLabel,
              format: 'Video / Outstream',
              platform: platformLabel,
              dimensions: frameDims,
              adUnitPath: vastAds[0]?.sourceUrl || '',
              lineItemId: null,
              adSource: vastAds.length ? (isGoogleVast ? 'Google AdX / AdSense' : 'Direct Sold') : 'Direct Sold',
              adNetwork: adSys || 'Video Player',
              source: vastAds.length ? `VAST (${adSys || 'IMA'})` : 'Video Player',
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
            format: 'Video / Outstream',
            platform: platformLabel,
            dimensions: vastAds[0]?.duration ? `Video (${vastAds[0].duration})` : 'Video (VAST)',
            adUnitPath: vastAds[0]?.sourceUrl || '',
            lineItemId: null,
            adSource: isGoogleVast ? 'Google AdX / AdSense' : 'Direct Sold',
            adNetwork: adSys || 'VAST',
            source: `VAST (${adSys || 'IMA'})`,
            vastAds,
            creativeRelPath: null,
            pageUrl: page.url()
          });
        }
      }
    } catch {}
  }

  const pageData = await page.evaluate(() => {
    const out = { finalUrl: location.href, candidates: [], slotInventory: [], links: { articles: [], videos: [] } };
    const usedBoxes = [];
    function isDup(r) {
      return usedBoxes.some((b) =>
        Math.abs(b.left - r.left) < 25 &&
        Math.abs(b.top - r.top) < 25 &&
        Math.abs(b.width - r.width) < 35 &&
        Math.abs(b.height - r.height) < 35
      );
    }

    const NETWORK_RULES = [
      { re: /criteo/i, name: 'Criteo', source: '3. Parti Ağ' },
      { re: /admatic/i, name: 'Admatic', source: '3. Parti Ağ' },
      { re: /yango|yandex|yastatic/i, name: 'Yango / Yandex', source: '3. Parti Ağ' },
      { re: /rtbhouse/i, name: 'RTBHouse', source: '3. Parti Ağ' },
      { re: /taboola/i, name: 'Taboola', source: '3. Parti Ağ' },
      { re: /outbrain/i, name: 'Outbrain', source: '3. Parti Ağ' },
      { re: /mgid/i, name: 'MGID', source: '3. Parti Ağ' },
      { re: /teads/i, name: 'Teads', source: '3. Parti Ağ' },
      { re: /adform/i, name: 'Adform', source: '3. Parti Ağ' },
      { re: /pubmatic/i, name: 'PubMatic', source: '3. Parti Ağ' },
      { re: /rubicon|magnite/i, name: 'Magnite / Rubicon', source: '3. Parti Ağ' },
      { re: /appnexus|adnxs|xandr/i, name: 'Xandr / AppNexus', source: '3. Parti Ağ' },
      { re: /openx/i, name: 'OpenX', source: '3. Parti Ağ' },
      { re: /triplelift/i, name: 'TripleLift', source: '3. Parti Ağ' },
      { re: /smartadserver|equativ/i, name: 'Equativ / Smart', source: '3. Parti Ağ' },
      { re: /gumgum/i, name: 'GumGum', source: '3. Parti Ağ' },
      { re: /ilan\.gov\.tr/i, name: 'Basın İlan Kurumu', source: '3. Parti Ağ' },
      { re: /adsbygoogle|googlesyndication|adtrafficquality|adservice\.google|doubleclick\.net\/pagead|youradchoices/i, name: 'Google AdX / AdSense', source: 'Google AdX / AdSense' }
    ];

    function detectNetworkFromNode(el, hbBidder) {
      if (hbBidder) {
        for (const r of NETWORK_RULES) {
          if (r.re.test(hbBidder)) return { adSource: r.source, adNetwork: r.name };
        }
        return { adSource: '3. Parti Ağ', adNetwork: `Header Bidding (${hbBidder})` };
      }
      const inspectStrs = [el.id || '', el.className || '', el.getAttribute?.('src') || '', el.getAttribute?.('data-ad-client') || ''];
      if (el.querySelectorAll) {
        el.querySelectorAll('iframe, script, img, a').forEach((n) => {
          inspectStrs.push(n.id || '', n.className || '', n.getAttribute?.('src') || '', n.getAttribute?.('href') || '');
        });
      }
      const joined = inspectStrs.join(' ');
      for (const r of NETWORK_RULES) {
        if (r.re.test(joined)) return { adSource: r.source, adNetwork: r.name };
      }
      if (el.closest?.('ins.adsbygoogle, [data-ad-client]') || el.querySelector?.('ins.adsbygoogle, [data-ad-client], #abgc, #cbb, .abg, .adchoices, [aria-label*="AdChoices" i]')) {
        return { adSource: 'Google AdX / AdSense', adNetwork: 'Google AdChoices' };
      }
      return null;
    }

    // Tighten wrapper element to the exact inner rendered creative (iframe/img/video/canvas) for clean corner-to-corner crops
    function tightenElement(el) {
      if (!el || el.tagName === 'IFRAME' || el.tagName === 'IMG' || el.tagName === 'VIDEO' || el.tagName === 'CANVAS') return el;
      const parentRect = el.getBoundingClientRect();
      const media = Array.from(el.querySelectorAll('iframe, img, video, canvas')).filter((m) => {
        const mr = m.getBoundingClientRect();
        const ms = getComputedStyle(m);
        return mr.width >= 100 && mr.height >= 40 && ms.display !== 'none' && ms.visibility !== 'hidden' && parseFloat(ms.opacity || '1') > 0.1;
      });
      if (media.length === 1) {
        const mr = media[0].getBoundingClientRect();
        if (mr.width <= parentRect.width + 8 && mr.height <= parentRect.height + 8) {
          return media[0];
        }
      } else if (media.length > 1) {
        // Pick the largest visible iframe if present (common in GAM wrappers with label div + iframe)
        const iframes = media.filter((m) => m.tagName === 'IFRAME').sort((a, b) => {
          const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
          return (rb.width * rb.height) - (ra.width * ra.height);
        });
        if (iframes.length > 0) {
          const ir = iframes[0].getBoundingClientRect();
          if (ir.width >= 120 && ir.height >= 50) return iframes[0];
        }
      }
      return el;
    }

    let mIdx = 0;
    function register(el, extra = {}) {
      if (!el) return;
      const target = tightenElement(el);
      const rect = target.getBoundingClientRect();
      const style = window.getComputedStyle(target);
      if (rect.width < 100 || rect.height < 40) return;
      if (rect.width > 1380 && rect.height > 780) return;
      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') === 0) return;
      const absBox = {
        left: Math.round(rect.left),
        top: Math.round(rect.top + window.scrollY),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      };
      if (isDup(absBox)) return;
      usedBoxes.push(absBox);

      const marker = `db-${++mIdx}`;
      target.setAttribute('data-db-id', marker);
      el.setAttribute('data-db-captured', '1');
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
        id: el.id || target.id || '',
        className: typeof el.className === 'string' ? el.className.slice(0, 100) : '',
        adUnitPath: extra.adUnitPath || '',
        lineItemId: extra.lineItemId || null,
        advertiserId: extra.advertiserId || null,
        width: absBox.width,
        height: absBox.height,
        position: style.position,
        linkHint: extra.linkHint || linkHint,
        textHint: extra.textHint || textHint,
        adSource: extra.adSource || 'Direct Sold',
        adNetwork: extra.adNetwork || 'Yayıncı Direkt',
        source: extra.source || 'GAM Direct',
        forceFormat: extra.forceFormat || null
      });
    }

    // 1. ALL Google Ad Manager (GPT) Slots — ZERO DROP, accurately tagged!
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
          const adUnitPath = slot.getAdUnitPath() || '';

          out.slotInventory.push({ id: domId, path: adUnitPath });

          let adSource = 'Direct Sold';
          let adNetwork = 'GAM Direct';

          if (hbBidder) {
            const net = detectNetworkFromNode(el, hbBidder);
            adSource = net.adSource;
            adNetwork = net.adNetwork;
          } else if (isBackfill || !hasLineItem || hasYieldGroup) {
            const net = detectNetworkFromNode(el, null);
            adSource = net ? net.adSource : 'Google AdX / AdSense';
            adNetwork = net ? net.adNetwork : (hasYieldGroup ? 'Google Open Bidding' : 'Google AdX');
          } else {
            // GAM Direct lineItem — check if DOM explicitly shows a 3rd party network (e.g. Criteo/Admatic)
            const domNet = detectNetworkFromNode(el, null);
            if (domNet && domNet.adSource === '3. Parti Ağ') {
              adSource = domNet.adSource;
              adNetwork = domNet.adNetwork;
            }
          }

          register(el, {
            adUnitPath,
            lineItemId: resp?.lineItemId || null,
            advertiserId: resp?.advertiserId || null,
            adSource,
            adNetwork,
            source: adNetwork
          });
        }
      }
    } catch {}

    // 2. Named Ad Containers (including AdSense ins.adsbygoogle, Admatic, Taboola, Direct wrappers)
    const containerSelectors = [
      'ins.adsbygoogle',
      '[id*="vignette" i]', '[id*="interstitial" i]', '[class*="interstitial" i]',
      '[class*="pageskin" i]', '[id*="pageskin" i]',
      '[class*="masthead" i]', '[id*="masthead" i]',
      '.ek-masthead', '[class*="tepe-reklam" i]', '[class*="ust-reklam" i]',
      '[class*="sponsor" i]', '[id*="sponsor" i]',
      '[class*="reklam" i]', '[id*="reklam" i]',
      '[id*="admatic" i]', '[class*="admatic" i]',
      '[id*="taboola" i]', '[class*="taboola" i]',
      '[id*="criteo" i]', '[class*="criteo" i]'
    ];
    for (const sel of containerSelectors) {
      let els = [];
      try { els = Array.from(document.querySelectorAll(sel)); } catch { continue; }
      for (const el of els) {
        if (el.closest('[data-db-captured="1"]')) continue;
        if (!el.querySelector('img, iframe, video, canvas') && el.tagName !== 'INS') continue;
        const net = detectNetworkFromNode(el, null);
        const isSponsor = /sponsor|native/i.test(`${el.id} ${el.className}`);
        register(el, {
          adSource: net ? net.adSource : (isSponsor ? 'Özel Sponsorluk / Native' : 'Direct Sold'),
          adNetwork: net ? net.adNetwork : (isSponsor ? 'Özel Sponsorluk' : 'Direct/DOM'),
          source: net ? net.adNetwork : 'Direct/DOM'
        });
      }
    }

    // 2b. Standalone Ad-Sized Iframes
    for (const f of document.querySelectorAll('iframe')) {
      if (f.closest('[data-db-captured="1"]')) continue;
      const r = f.getBoundingClientRect();
      const w = Math.round(r.width), h = Math.round(r.height);
      const isAdBox = (w >= 700 && w <= 1300 && h >= 80 && h <= 360) ||
                      (w >= 280 && w <= 360 && h >= 220 && h <= 320) ||
                      (w >= 110 && w <= 320 && h >= 480 && h <= 1000) ||
                      (w >= 280 && w <= 420 && h >= 80 && h <= 140) ||
                      (w >= 500 && w <= 900 && h >= 400 && h <= 700);
      if (isAdBox) {
        const net = detectNetworkFromNode(f, null);
        register(f, {
          adSource: net ? net.adSource : 'Direct Sold',
          adNetwork: net ? net.adNetwork : 'Direct/Iframe',
          source: net ? net.adNetwork : 'Direct/Iframe'
        });
      }
    }

    // 2c. Direct CMS <a><img></a> Banners & In-Slider / Manşet İçi Sponsorlu Reklamlar
    const hostClean = location.hostname.replace(/^www\./, '');
    for (const img of document.querySelectorAll('a img')) {
      if (img.closest('[data-db-captured="1"]')) continue;
      const r = img.getBoundingClientRect();
      const w = Math.round(r.width), h = Math.round(r.height);
      if (w < 120 || h < 50) continue;
      const a = img.closest('a');
      const href = a ? a.href : '';
      const src = img.currentSrc || img.src || '';
      const isExternal = href && /^https?:/i.test(href) && !href.includes(hostClean);
      const inSlider = Boolean(img.closest('.swiper-slide, .carousel-item, [class*="manset" i], [class*="slider" i]'));
      const isAdPath = /\/reklam\/|970x250|980x250|728x90|300x250|160x600|300x600|320x100|masthead|pageskin|banner|gemius\.pl|doubleclick|adclick|utm_medium=manset|utm_campaign=.*reklam/i.test(`${src} ${href}`);
      const isNewsSibling = /(sabah|ahaber|takvim|fotomac|aspor|atv|yeniasir|milliyet|hurriyet|cnnturk|posta|fanatik|haberturk|showtv|bloomberght|ntv|star|aksam|gunes|turkiyegazetesi|tgrthaber|yenisafak|gzt|tvnet|sozcu|dunya|ekonomim|mynet|haber7|ensonhaber|haberler|sondakika|internethaber|superhaber)\.(com|com\.tr)/i.test(href);

      if (inSlider && isExternal && !isNewsSibling && (isAdPath || /reklam|sponsor|advertorial/i.test(`${a?.className || ''} ${img.alt || ''}`)) && !/youtube|twitter|x\.com|instagram|facebook|whatsapp|t\.me|google\.com\/news/i.test(href)) {
        register(img, {
          adSource: 'Özel Sponsorluk / Native',
          adNetwork: 'Manşet İçi Sponsorluk',
          source: 'Direct/In-Slider',
          forceFormat: 'Manşet İçi (In-Slider)',
          linkHint: href
        });
      } else if (!inSlider && !isNewsSibling && (isAdPath || (isExternal && ((w >= 700 && h >= 80 && h <= 350) || (w >= 120 && w <= 320 && h >= 480) || (w >= 280 && w <= 350 && h >= 220 && h <= 320))))) {
        const net = detectNetworkFromNode(a || img, null);
        register(img, {
          adSource: net ? net.adSource : 'Direct Sold',
          adNetwork: net ? net.adNetwork : 'Direct/CMS-Banner',
          source: net ? net.adNetwork : 'Direct/CMS-Banner',
          linkHint: href
        });
      }
    }

    // 2d. Fixed / Floating Bottom Sticky Bars, Corner Sticky Boxes, Floating Outstream Videos & Interstitials
    const vh = window.innerHeight || 900;
    const vw = window.innerWidth || 1440;
    for (const el of document.querySelectorAll('div, section, aside, iframe, video')) {
      const st = getComputedStyle(el);
      if (st.position !== 'fixed' && st.position !== 'sticky') continue;
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') < 0.2) continue;
      if (el.closest('[data-db-captured="1"], header, nav')) continue;
      const r = el.getBoundingClientRect();
      const w = Math.round(r.width), h = Math.round(r.height);
      if (w < 180 || h < 45 || r.bottom < 0 || r.top > vh) continue;
      const t = (el.innerText || '').toLowerCase();
      if (/çerez|cerez|kvkk|kişisel verilerin|bildirimlere izin|veri politikas/i.test(t) && t.length < 360) continue;
      const hasMedia = el.tagName === 'IFRAME' || el.tagName === 'VIDEO' || Boolean(el.querySelector('video, iframe, img, canvas'));
      if (!hasMedia) continue;

      const nearBottom = r.bottom >= vh - 90 && r.top >= vh * 0.35;
      const z = parseInt(st.zIndex || '0', 10) || 0;
      const hasVideo = el.tagName === 'VIDEO' || Boolean(el.querySelector('video, iframe[src*="video"], iframe[src*="player"], iframe[src*="teads"], iframe[src*="primis"], iframe[src*="dailymotion"], iframe[src*="jwplatform"]'));
      const net = detectNetworkFromNode(el, null);

      if (nearBottom && hasVideo && w >= 180 && w <= 560 && h >= 100 && h <= 380) {
        register(el, { adSource: net ? net.adSource : 'Direct Sold', adNetwork: net ? net.adNetwork : 'Floating Video', source: 'Floating-Video', forceFormat: 'Video / Outstream' });
      } else if (nearBottom && w >= 280 && h >= 45 && h <= 165) {
        register(el, { adSource: net ? net.adSource : 'Direct Sold', adNetwork: net ? net.adNetwork : 'Fixed Sticky', source: 'Fixed-Sticky', forceFormat: 'Sticky / Anchor Banner' });
      } else if (nearBottom && (r.right >= vw - 80 || r.left <= 80) && w >= 200 && w <= 420 && h >= 150 && h <= 380) {
        register(el, { adSource: net ? net.adSource : 'Direct Sold', adNetwork: net ? net.adNetwork : 'Corner Sticky', source: 'Corner-Sticky', forceFormat: 'Sticky / Anchor Banner' });
      } else if (st.position === 'fixed' && z >= 50 && w >= 480 && h >= 320 && w <= vw && h <= vh) {
        register(el, { adSource: net ? net.adSource : 'Direct Sold', adNetwork: net ? net.adNetwork : 'Interstitial', source: 'Interstitial', forceFormat: 'Interstitial (Sayfalar Arası)' });
      }
    }

    const host = location.hostname.replace(/^www\./, '');
    const allLinks = Array.from(document.querySelectorAll('a[href]'))
      .map((a) => a.href)
      .filter((h) => { try { return new URL(h).hostname.replace(/^www\./, '') === host; } catch { return false; } });

    out.links.videos = Array.from(new Set(allLinks.filter((h) =>
      (/\/video\/.*(\d{4,}|izle)/i.test(h) || /\/webtv\/.*(\d{4,}|izle)/i.test(h)) &&
      !/\/video\/?$/i.test(h) && !/\/webtv\/?$/i.test(h)
    ))).slice(0, 3);

    out.links.articles = Array.from(new Set(allLinks.filter((h) =>
      (/\/202\d\/\d{2}\/\d{2}\//.test(h) || /-\d{5,}/.test(h) || /\/haber\/\d{4,}/.test(h)) &&
      !/galeri/i.test(h) && !/\/video\//i.test(h) && !/\/webtv\//i.test(h)
    ))).slice(0, 4);

    return out;
  });

  for (let i = 0; i < pageData.candidates.length; i++) {
    const c = pageData.candidates[i];
    const format = classifyFormat(c.width, c.height, c);
    const fname = `${passLabel}_${String(i + 1).padStart(2, '0')}_${safeSlug(format)}_${c.width}x${c.height}.png`;
    const fpath = path.join(creativesDir, fname);

    try {
      const loc = page.locator(`[data-db-id="${c.marker}"]`).first();
      if (c.position !== 'fixed') {
        await loc.scrollIntoViewIfNeeded({ timeout: 1800 }).catch(() => {});
        await page.waitForTimeout(300);
      }
      await loc.screenshot({ path: fpath, timeout: 3000 });
    } catch { continue; }

    if (!fs.existsSync(fpath)) continue;
    if (fs.statSync(fpath).size < 2500 || (await isBlankImage(fpath))) {
      fs.unlinkSync(fpath);
      continue;
    }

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
      adSource: c.adSource,
      adNetwork: c.adNetwork,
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
            if (/kvkk|cookie|gdpr|consent|cerez/i.test(hint)) continue;
            if (el.tagName !== 'IFRAME' && !el.querySelector('img, iframe, video')) continue;
            const t = (el.innerText || '').toLowerCase();
            if (/çerez|kvkk|kişisel verilerin|bildirimlere izin/i.test(t) && t.length < 300) continue;
            const isGoogle = /google_ads_iframe|googlesyndication|vignette/i.test(hint);
            const marker = `db-inter-${++idx}`;
            el.setAttribute('data-db-inter', marker);
            return { marker, width: w, height: h, isGoogle };
          }
          return null;
        }).catch(() => null);
        if (inter) {
          const fpath = path.join(creativesDir, `${passLabel}_click_interstitial_${inter.width}x${inter.height}.png`);
          await page.locator(`[data-db-inter="${inter.marker}"]`).first().screenshot({ path: fpath, timeout: 3000 }).catch(() => {});
          if (fs.existsSync(fpath) && fs.statSync(fpath).size > 4000 && !(await isBlankImage(fpath))) {
            const hash = fileHash(fpath);
            if (!state.seenHashes.has(hash)) {
              state.seenHashes.add(hash);
              state.ads.push({
                pass: `${passLabel}_click`,
                format: 'Interstitial (Sayfalar Arası)',
                platform: 'Desktop - Geçiş (Tıklama)',
                dimensions: `${inter.width}x${inter.height}`,
                adUnitPath: '',
                lineItemId: null,
                advertiserId: null,
                adSource: inter.isGoogle ? 'Google AdX / AdSense' : 'Direct Sold',
                adNetwork: inter.isGoogle ? 'Google Vignette' : 'Click-Interstitial',
                source: inter.isGoogle ? 'Google Vignette' : 'Click-Interstitial',
                linkHint: '',
                textHint: '',
                creativeRelPath: path.relative(process.cwd(), fpath),
                pageUrl: page.url()
              });
            } else {
              fs.unlinkSync(fpath);
            }
          } else if (fs.existsSync(fpath)) {
            fs.unlinkSync(fpath);
          }
        }
      }
    } catch {}
  }

  clearTimeout(hardTimer);
  await context.close().catch(() => {});
  return { links: pageData.links, finalUrl: pageData.finalUrl, slotInventory: pageData.slotInventory };
}

async function deepScanOneSite(browser, siteObj) {
  const domainSlug = new URL(siteObj.url).hostname.replace(/^www\./, '').replace(/[^a-z0-9.-]/gi, '_');
  const outDir = path.join(deepRoot, domainSlug);
  const outJson = path.join(outDir, 'deep_scan.json');

  if (!FORCE_RESCAN && fs.existsSync(outJson)) {
    const existing = JSON.parse(fs.readFileSync(outJson, 'utf-8'));
    if (existing.ads && existing.scannedAt && existing.scannedAt.startsWith(DATE_SLUG)) {
      console.log(`[ATLANDI - MEVCUT] ${siteObj.name} (${existing.ads.length} reklam)`);
      return;
    }
  }

  const creativesDir = path.join(outDir, 'creatives');
  fs.mkdirSync(creativesDir, { recursive: true });

  const startTime = new Date();
  const state = { seenHashes: new Set(), ads: [], slotInventory: [] };
  console.log(`[BAŞLADI] ${siteObj.name} (${startTime.toLocaleTimeString('tr-TR')})`);

  let articles = [];
  let finalHome = siteObj.url;

  // 1. Desktop Anasayfa — 4 Rotasyon (Pass 1 slot haritası + tıklama geçiş + 3 ek rotasyon)
  for (let r = 1; r <= 4; r++) {
    const res = await scanPass(browser, creativesDir, state, siteObj.url, `desk_home_r${r}`, 'Desktop - Anasayfa', { width: 1440, height: 900 }, false, false);
    if (r === 1) {
      finalHome = res.finalUrl || siteObj.url;
      articles = res.links.articles;
      state.slotInventory = res.slotInventory || [];
    }
  }

  // 2. Desktop Haber Detay — 1 haber (Haber içi Pageskin, Outstream ve Pre-roll dahil)
  if (articles[0]) {
    await scanPass(browser, creativesDir, state, articles[0], 'desk_haber_1', 'Desktop - Haber Detay', { width: 1440, height: 900 }, false, true);
  }

  // 3. Mobil Anasayfa — 2 Rotasyon + Mobil Haber Detay (1 haber)
  for (let r = 1; r <= 2; r++) {
    await scanPass(browser, creativesDir, state, finalHome, `mob_home_r${r}`, 'Mobil - Anasayfa', { width: 390, height: 844 }, true, false);
  }
  if (articles[0]) {
    await scanPass(browser, creativesDir, state, articles[0], 'mob_haber_1', 'Mobil - Haber Detay', { width: 390, height: 844 }, true, true);
  }

  const endTime = new Date();
  fs.writeFileSync(outJson, JSON.stringify({
    site: siteObj.name,
    domain: domainSlug,
    url: finalHome,
    dateSlug: DATE_SLUG,
    scannedAt: endTime.toISOString(),
    scannedTimeTR: endTime.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }),
    scannedDateTR: endTime.toLocaleDateString('tr-TR', { day: '2-digit', month: 'long', year: 'numeric' }),
    slotCount: state.slotInventory.length,
    slotInventory: state.slotInventory,
    ads: state.ads
  }, null, 2), 'utf-8');

  console.log(`[BİTTİ] ${siteObj.name} (${endTime.toLocaleTimeString('tr-TR')}): ${state.ads.length} benzersiz kreatif | ${state.slotInventory.length} GAM slot`);
}

const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const onlyFilter = onlyArg ? onlyArg.slice(7).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) : null;
const activeSites = onlyFilter
  ? sites.filter((s) => onlyFilter.some((f) => s.url.toLowerCase().includes(f) || s.name.toLowerCase().includes(f)))
  : sites;

async function main() {
  console.log(`=== ${activeSites.length} SİTE TARAMA BAŞLIYOR (${DATE_SLUG} · Sıfır Eleme · 4 Rotasyon · Paralellik: ${CONCURRENCY}) ===`);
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
  console.log(`\n=== TÜM ${activeSites.length} SİTE TARAMA TAMAMLANDI (${DATE_SLUG}) ===`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
