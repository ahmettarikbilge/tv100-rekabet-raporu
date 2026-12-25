import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sites = process.argv.slice(2);
if (sites.length === 0) {
  console.error('Kullanım: node scan_preroll.mjs https://www.haberturk.com https://haberglobal.com');
  process.exit(1);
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
    const vastAdTagUri = getTag(block, 'VASTAdTagURI');
    if (adTitle || advertiser || clickThrough || vastAdTagUri) {
      ads.push({
        adTitle,
        advertiser,
        adSystem,
        clickThrough: clickThrough.slice(0, 260),
        duration,
        vastAdTagUri: vastAdTagUri.slice(0, 200)
      });
    }
  }
  return ads;
}

async function dismissPopups(page) {
  const selectors = [
    'button:has-text("Kabul Et")',
    'button:has-text("Tümünü Kabul Et")',
    'button:has-text("Onayla")',
    'button:has-text("Engelle")',
    'button:has-text("Daha Sonra")',
    'button:has-text("İzin Verme")',
    '#onetrust-accept-btn-handler',
    '.fc-cta-consent'
  ];
  for (const sel of selectors) {
    const btn = page.locator(sel).first();
    if (await btn.isVisible({ timeout: 300 }).catch(() => false)) {
      await btn.click({ timeout: 800 }).catch(() => {});
      await page.waitForTimeout(400);
    }
  }
}

async function findVideoLinks(page, baseUrl) {
  const host = new URL(baseUrl).hostname.replace(/^www\./, '');
  const found = [];

  for (const listUrl of [new URL('/video', baseUrl).href, baseUrl]) {
    try {
      await page.goto(listUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForTimeout(2500);
      await dismissPopups(page);

      const links = await page.evaluate((targetHost) => {
        const all = Array.from(document.querySelectorAll('a[href]')).map((a) => a.href);
        const sameHost = all.filter((h) => {
          try {
            return new URL(h).hostname.replace(/^www\./, '') === targetHost;
          } catch {
            return false;
          }
        });
        // 1. Video detail pages with numeric ID or /izle/
        const videoDetails = sameHost.filter((h) =>
          (/\/video\/.*(\d{5,}|izle)/i.test(h) || /\/webtv\/.*\d{5,}/i.test(h)) &&
          !/\/video\/?$/i.test(h)
        );
        // 2. Top news articles with numeric ID (most Turkish news articles embed video players with pre-roll)
        const articles = sameHost.filter((h) =>
          /-\d{5,}/.test(h) && !/\/foto-galeri\//i.test(h) && !/\/galeri\//i.test(h)
        );
        return {
          videoDetails: Array.from(new Set(videoDetails)).slice(0, 2),
          articles: Array.from(new Set(articles)).slice(0, 2)
        };
      }, host);

      for (const u of [...links.videoDetails, ...links.articles]) {
        if (!found.includes(u)) found.push(u);
      }
      if (found.length >= 2) break;
    } catch {}
  }

  console.log(`[${host}] Pre-roll test sayfaları:`, found.slice(0, 2));
  return found.slice(0, 2);
}

async function scanSitePreroll(browser, rawUrl) {
  const baseUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
  const domainSlug = new URL(baseUrl).hostname.replace(/^www\./, '').replace(/[^a-z0-9.-]/gi, '_');
  const outDir = path.resolve('reports', domainSlug, 'preroll');
  fs.mkdirSync(outDir, { recursive: true });

  console.log(`\n==============================\nPre-roll Taraması: ${baseUrl}\n==============================`);
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    locale: 'tr-TR'
  });

  const page = await context.newPage();
  const videoUrls = await findVideoLinks(page, baseUrl);

  const results = [];
  for (let idx = 0; idx < videoUrls.length; idx++) {
    const vUrl = videoUrls[idx];
    console.log(`\n[${domainSlug}] Video #${idx + 1} açılıyor: ${vUrl}`);
    const vPage = await context.newPage();

    const vastAds = [];
    const videoAdUrls = [];

    vPage.on('request', (req) => {
      const u = req.url();
      if (/dclk_video_ads|videoplayback.*dclk|doubleclick.*vast|output=xml_vast|imasdk/i.test(u)) {
        videoAdUrls.push(u.slice(0, 200));
      }
    });

    vPage.on('response', async (res) => {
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
      await vPage.goto(vUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    } catch (e) {
      console.log(`Navigation warning: ${e.message}`);
    }

    await vPage.waitForTimeout(3500);
    await dismissPopups(vPage);

    // Close any interstitial overlay if it blocks the player
    try {
      const closeBtn = vPage.locator('[id*="close" i], [class*="close" i], button:has-text("×"), button:has-text("Kapat")').first();
      if (await closeBtn.isVisible({ timeout: 600 }).catch(() => false)) {
        await closeBtn.click({ timeout: 800 }).catch(() => {});
        await vPage.waitForTimeout(500);
      }
    } catch {}

    // Scroll to player and trigger play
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
      const el = vPage.locator(sel).first();
      if (await el.isVisible({ timeout: 800 }).catch(() => false)) {
        await el.scrollIntoViewIfNeeded().catch(() => {});
        await el.click({ force: true, timeout: 1500 }).catch(() => {});
        console.log(`[${domainSlug}] Video oynatıcı tıklandı: ${sel}`);
        break;
      }
    }

    // Capture frames at 2s, 4.5s, and 7.5s to catch the brand/campaign frame cleanly
    const frames = [];
    const timings = [2000, 2500, 3000];
    for (let t = 0; t < timings.length; t++) {
      await vPage.waitForTimeout(timings[t]);

      // Check if an IMA ad container or video player is visible
      const playerInfo = await vPage.evaluate(() => {
        const ima = document.querySelector('.ima-ad-container:not(.hide-ad-container), [id*="ima-ad-container"]');
        const vjs = document.querySelector('.video-js, .jwplayer, .plyr, video');
        const target = (ima && ima.getBoundingClientRect().width > 200) ? ima : vjs;
        if (!target) return null;
        const r = target.getBoundingClientRect();
        const videos = Array.from(document.querySelectorAll('video')).map((v) => ({
          src: (v.currentSrc || v.src || '').slice(0, 180),
          paused: v.paused,
          currentTime: Math.round(v.currentTime * 10) / 10,
          duration: isFinite(v.duration) ? Math.round(v.duration) : null,
          w: Math.round(v.getBoundingClientRect().width),
          h: Math.round(v.getBoundingClientRect().height)
        }));
        return {
          width: Math.round(r.width),
          height: Math.round(r.height),
          imaVisible: Boolean(ima && !ima.classList.contains('hide-ad-container') && ima.getBoundingClientRect().width > 200),
          videos
        };
      });

      const framePath = path.join(outDir, `video${idx + 1}_frame_${t + 1}.png`);
      const playerLoc = vPage.locator('.ima-ad-container:visible, .video-js:visible, .jwplayer:visible, video:visible, iframe[src*="video-embed"]:visible, iframe[src*="dailymotion"]:visible, iframe[src*="player"]:visible').first();
      if (await playerLoc.isVisible({ timeout: 800 }).catch(() => false)) {
        await playerLoc.scrollIntoViewIfNeeded().catch(() => {});
        await playerLoc.screenshot({ path: framePath, timeout: 4000 }).catch(() => {});
        if (fs.existsSync(framePath)) {
          frames.push({ step: t + 1, path: framePath, playerInfo });
        }
      }
    }

    results.push({
      videoUrl: vUrl,
      vastAds,
      videoAdUrls: Array.from(new Set(videoAdUrls)),
      frames
    });

    await vPage.close();
  }

  await context.close();
  const reportFile = path.join(outDir, 'preroll_report.json');
  fs.writeFileSync(reportFile, JSON.stringify(results, null, 2), 'utf-8');
  console.log(`[${domainSlug}] Pre-roll raporu kaydedildi: ${reportFile}`);
  for (const r of results) {
    console.log(`  URL: ${r.videoUrl}`);
    console.log(`  VAST Ads:`, r.vastAds);
    console.log(`  Frames:`, r.frames.map((f) => path.basename(f.path)));
  }
}

async function main() {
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
    for (const s of sites) {
      await scanSitePreroll(browser, s);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
