// icons/icon.svg から PNG を作る：node scripts/icons.mjs
import {chromium} from 'playwright'; import {readFileSync, writeFileSync} from 'node:fs';
const svg = readFileSync('icons/icon.svg', 'utf8'), b = await chromium.launch();
for (const s of [180, 512]) { const p = await b.newPage({viewport: {width: s, height: s}}); await p.setContent(`<style>body{margin:0}svg{display:block;width:${s}px;height:${s}px}</style>${svg}`); writeFileSync(`icons/icon-${s}.png`, await p.screenshot()); }
await b.close();
