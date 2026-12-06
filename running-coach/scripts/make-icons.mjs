// Génère les icônes PNG à partir de public/icons/icon.svg (Playwright/Chromium).
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
import { readFileSync } from 'node:fs';
const svg = readFileSync(new URL('../public/icons/icon.svg', import.meta.url), 'utf8');
const out = (n) => new URL(`../public/icons/${n}`, import.meta.url).pathname;
const browser = await chromium.launch();
const page = await browser.newPage();
async function shot(size, name, { square = false, pad = 0 } = {}) {
  await page.setViewportSize({ width: size, height: size });
  const body = square ? svg.replace(/rx="112"/, 'rx="0"') : svg;
  await page.setContent(`<html><body style="margin:0;background:#0b0b0c"><div style="width:${size}px;height:${size}px;display:grid;place-items:center"><div style="width:${size - pad * 2}px;height:${size - pad * 2}px">${body.replace('<svg ', '<svg width="100%" height="100%" ')}</div></div></body></html>`);
  await page.screenshot({ path: out(name), omitBackground: false });
}
await shot(180, 'apple-touch-icon.png', { square: true });
await shot(192, 'icon-192.png', { square: true });
await shot(512, 'icon-512.png', { square: true });
await shot(512, 'icon-maskable-512.png', { square: true, pad: 52 });
await browser.close();
console.log('icônes générées');
