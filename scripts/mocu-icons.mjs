#!/usr/bin/env node
/**
 * mocu-icons.mjs — renders the Mocu home-screen icons and the link-preview card.
 *
 * WHY A SCRIPT AND NOT A ONE-OFF EXPORT. These four PNGs are the app's identity on a phone
 * home screen and in an iMessage bubble. If the palette ever moves, the icons have to move with
 * it, and a binary somebody exported by hand in 2026 cannot be re-derived. Everything here is
 * read from the same two colours the page already ships: the header avatar's warm tan and the
 * cream ground. No new palette decisions are made in this file.
 *
 * Output, all committed at the repo root:
 *   mocu-icon-180.png          apple-touch-icon
 *   mocu-icon-192.png          manifest icon
 *   mocu-icon-512.png          manifest icon / splash
 *   mocu-card-1200x630.png     og:image
 *
 *   npm run icons:mocu
 */

import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const OUT = fileURLToPath(new URL('../', import.meta.url));
mkdirSync(OUT, { recursive: true });

// The only colours in this file, and all four are already in tools/mocu.html.
const BG = '#F4F1EB';      // --bg
const TAN = '#F3E2C8';     // .avatar background
const TAN_LINE = '#E8D2AE';// .avatar border
const INK = '#33302B';     // --ink
const INK_2 = '#6B655C';   // --ink-2
const ACCENT = '#3E7A8A';  // --accent

const FONT = '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
  '<link href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800&display=swap" rel="stylesheet">';
const STACK = `'Nunito',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif`;

// The icon IS the page header's avatar, full bleed. A cat on warm tan reads at 40px on a home
// screen; the cream ground does not, which is why the tile is tan and the page is cream.
const iconHtml = (px) => `<!doctype html><meta charset="utf-8">${FONT}
<style>
  html,body{margin:0;padding:0}
  body{width:${px}px;height:${px}px;background:${TAN};
       display:flex;align-items:center;justify-content:center;overflow:hidden}
  .cat{font-size:${Math.round(px * 0.72)}px;line-height:1}
</style>
<div class="cat">&#128049;</div>`;

// The preview card. Plain, on the app's own ground, per the brief: no photo of him exists in
// the asset folder, so nothing here pretends to be one.
const cardHtml = `<!doctype html><meta charset="utf-8">${FONT}
<style>
  html,body{margin:0;padding:0}
  body{width:1200px;height:630px;background:${BG};font-family:${STACK};
       display:flex;flex-direction:column;justify-content:center;
       padding:0 96px;box-sizing:border-box;overflow:hidden}
  .row{display:flex;align-items:center;gap:36px}
  .avatar{width:132px;height:132px;border-radius:50%;background:${TAN};
          border:5px solid ${TAN_LINE};display:flex;align-items:center;justify-content:center;
          font-size:70px;flex:none}
  h1{margin:0;font-size:104px;font-weight:800;color:${INK};line-height:1.05;letter-spacing:-1px}
  .sub{margin-top:8px;font-size:38px;font-weight:700;color:${INK_2}}
  .desc{margin-top:44px;font-size:36px;font-weight:600;color:${INK_2}}
  .rule{margin-top:40px;width:180px;height:8px;border-radius:4px;background:${ACCENT}}
</style>
<div class="row">
  <div class="avatar">&#128049;</div>
  <div>
    <h1>Mocu</h1>
    <div class="sub">1 unit &middot; every 12 hours</div>
  </div>
</div>
<div class="desc">Everything you need to look after Mocu.</div>
<div class="rule"></div>`;

const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {},
);
const made = [];

async function shot(html, w, h, file) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  try { await page.evaluate(() => document.fonts.ready); } catch {}
  await page.screenshot({ path: path.join(OUT, file), type: 'png' });
  await page.close();
  made.push(file);
}

for (const px of [180, 192, 512]) await shot(iconHtml(px), px, px, `mocu-icon-${px}.png`);
await shot(cardHtml, 1200, 630, 'mocu-card-1200x630.png');

await browser.close();
console.log('wrote:');
for (const f of made) console.log(`  ${f}`);
