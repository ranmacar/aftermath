// Marks every HTML page of the dev deployment (https://aftermath.arbolis.tv/dev/):
//   - <meta name="robots" content="noindex, nofollow">, so search engines keep the dev copy out
//     (an existing robots meta, e.g. the 404's "noindex", is replaced)
//   - a small "dev build <sha>" badge in the bottom-right corner, linking to the commit on GitHub
// Usage: node .github/scripts/dev-marks.mjs <dir> <sha> [repo-url]
import fs from 'node:fs';
import path from 'node:path';

const [dir, sha, repo = 'https://github.com/ranmacar/aftermath'] = process.argv.slice(2);
if (!dir || !sha) {
  console.error('usage: dev-marks.mjs <dir> <sha> [repo-url]');
  process.exit(1);
}
const short = sha.slice(0, 7);
const ROBOTS = '<meta name="robots" content="noindex, nofollow">';
const BADGE =
  `<a id="dev-build-badge" href="${repo}/commit/${sha}" rel="nofollow" ` +
  'style="position:fixed;bottom:calc(.5rem + env(safe-area-inset-bottom,0px));right:.5rem;z-index:2147483000;' +
  'padding:.15rem .55rem;border-radius:999px;background:#e9a94b;color:#1b1408;font:600 11px/1.4 system-ui,sans-serif;' +
  'letter-spacing:.02em;text-decoration:none;opacity:.9;white-space:nowrap">' +
  `dev build ${short}</a>`;

const walk = (d) =>
  fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

let n = 0;
for (const f of walk(dir).filter((f) => f.endsWith('.html'))) {
  let html = fs.readFileSync(f, 'utf8');
  if (/<meta\s+name="robots"[^>]*>/i.test(html)) html = html.replace(/<meta\s+name="robots"[^>]*>/i, ROBOTS);
  else if (/<\/head>/i.test(html)) html = html.replace(/<\/head>/i, `${ROBOTS}\n  </head>`);
  else html = ROBOTS + '\n' + html;
  html = html.replace(/\n?<a id="dev-build-badge"[\s\S]*?<\/a>/, ''); // re-marking: drop the old badge
  if (/<body[^>]*>/i.test(html)) html = html.replace(/<body[^>]*>/i, (m) => `${m}\n${BADGE}`);
  else html += `\n${BADGE}\n`;
  fs.writeFileSync(f, html);
  n += 1;
}
console.log(`dev marks: ${n} HTML pages in ${dir} (${ROBOTS}, badge "dev build ${short}")`);
