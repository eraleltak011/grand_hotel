// Side-by-side / stacked comparison sheet: node scripts/sbs.mjs out.png a.png b.png [c.png...] [--cols=2] [--w=800]
import { chromium } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';
const args = process.argv.slice(2);
const opt = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const files = args.filter((a) => !a.startsWith('--'));
const out = files.shift();
const cols = +(opt.cols || 2), w = +(opt.w || 800);
const html = `<body style="margin:0;background:#111;display:grid;grid-template-columns:repeat(${cols},${w}px);gap:4px;font:12px sans-serif;color:#ccc">` +
  files.map((f) => `<div><img src="data:image/png;base64,${fs.readFileSync(f).toString('base64')}" style="width:${w}px;display:block"><div style="padding:2px 4px">${f}</div></div>`).join('') + '</body>';
const b = await chromium.launch({ executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', args: ['--allow-file-access-from-files'] });
const p = await b.newPage({ viewport: { width: cols * (w + 4), height: 400 } });
await p.setContent(html, { waitUntil: 'load' });
await p.waitForTimeout(300);
await p.screenshot({ path: out, fullPage: true });
await b.close();
