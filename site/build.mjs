// Builds the static landing site into site/dist from docs/ and git history. No deps.
// Usage: node site/build.mjs [--base /] [--play /play/] [--versions f] [--site https://aftermath.arbolis.tv] [--novels]
// Languages: English at the root, German at <base>de/ and Slovak at <base>sk/ (docs/i18n/<lang>/ and site/i18n.mjs).
import fs from 'node:fs'; import path from 'node:path'; import {execSync} from 'node:child_process';
import {LANGS, LANG_META, STR} from './i18n.mjs';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i+1] : d; };
const BASE = arg('--base', '/'), PLAY = arg('--play', '/play/'); // root: custom domain https://aftermath.arbolis.tv (was /aftermath/ on ranmacar.github.io)
const VERSIONS = arg('--versions', '');
const SITE = arg('--site', 'https://aftermath.arbolis.tv');
// The dev copy of the site (dev branch → /dev/): links to the released versions stay at the root, and no sitemap
// is written, so only the root sitemap (which never lists /dev/) exists.
const DEV = process.argv.includes('--dev');
const REPO = 'https://github.com/ranmacar/aftermath';
const out = path.join(root, 'site/dist'); fs.rmSync(out, {recursive:true, force:true}); fs.mkdirSync(out, {recursive:true});
const esc = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const attr = s => esc(s).replace(/"/g, '&quot;'); // for double-quoted attribute values (a lede can contain "quotes")
const THEMES = ['stewardship','sanctuary-not-conquest','tree-habitats-agroforestry','resilience-seed-pods','long-game','open-design'];
const prefix = l => l === 'en' ? '' : `${l}/`; // English stays at the root: /aftermath/, /aftermath/themes/<id>/
// Translator notes in the docs are one-line HTML comments; they never reach the page.
const doc = rel => fs.readFileSync(path.join(root, rel), 'utf8').replace(/^[ \t]*<!--.*?-->[ \t]*\n/gm, '');
const pages = new Set(); // every page written, as a path under dist; hreflang alternates must point at these
const alternatesToCheck = [];

// Demo links keep the language: ?lang= is added to every link into the demo (English stays as before).
const playUrl = (L, q = '') => PLAY.replace(/\/?$/, '/') + (L === 'en' ? q : q ? `${q}&lang=${L}` : `?lang=${L}`);

// One renderer per language: markdown subset, with links that stay inside that language's pages.
const renderer = L => {
  const linkFix = h => { // docs links -> site pages
    const m = h.match(/(?:themes\/)?([\w-]+)\.md$/); if (m && THEMES.includes(m[1])) return `${BASE}${prefix(L)}themes/${m[1]}/`;
    if (/^https?:/.test(h)) return h;
    // Root-relative and play/?mode= links stay on the site (not GitHub). Map /aftermath/play/ to PLAY so --play works.
    if (h.startsWith('/aftermath/play/') || h.startsWith(PLAY)) return playUrl(L, h.includes('?') ? h.slice(h.indexOf('?')) : '');
    // Landing anchors written as ../../#id in theme pages resolve to this language's landing under any base (/dev/, previews).
    if (h.startsWith('../../#')) return `${BASE}${prefix(L)}${h.slice(6)}`;
    if (h.startsWith('/')) return h;
    return `${REPO}/blob/main/docs/${h}`; };
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>').replace(/\*(.+?)\*/g,'<em>$1</em>')
    .replace(/`(.+?)`/g,'<code>$1</code>').replace(/\[(.+?)\]\((.+?)\)/g,(_,t,h)=>`<a href="${linkFix(h)}">${t}</a>`);
  function md(src, {dropTodo=true}={}) {
    const lines = src.split('\n'); let html='', list=null, para=[];
    const flush = () => { if (para.length) html += `<p>${inline(para.join(' '))}</p>\n`; para=[]; if (list) { html += `</${list}>\n`; list=null; } };
    for (const l of lines) {
      if (dropTodo && /^\s*>?\s*TODO/.test(l)) continue;
      if (dropTodo && /^Draft for Martin/.test(l)) continue;
      let m;
      if (!l.trim()) { flush(); continue; }
      if ((m = l.match(/^(#{1,4})\s+(.*)/))) { flush(); const n=Math.min(m[1].length,4); html += `<h${n}>${inline(m[2])}</h${n}>\n`; continue; }
      if ((m = l.match(/^\s*(?:[-*]|(\d+)\.)\s+(.*)/))) { if (para.length){const p=para;para=[];html+=`<p>${inline(p.join(' '))}</p>\n`;} const t = m[1]?'ol':'ul'; if (list!==t){ if(list) html+=`</${list}>\n`; html+=`<${t}>\n`; list=t;} html += `<li>${inline(m[2])}</li>\n`; continue; }
      if ((m = l.match(/^>\s?(.*)/))) { flush(); html += `<blockquote>${inline(m[1])}</blockquote>\n`; continue; }
      para.push(l.trim());
    }
    flush(); return html;
  }
  return {inline, md};
};
const title = src => src.match(/^#\s+(.*)/m)[1];
const lede = src => src.split('\n\n').find(p => p.trim() && !p.startsWith('#'))?.trim() ?? '';
const fill = (s, o) => s.replace(/\{(\w+)\}/g, (m, k) => k in o ? o[k] : m);

// Old demo links (/aftermath/?procedural=1, ?cad=, ?key=, #...) now land here: forward them to the demo,
// keeping query and hash. The demo has no hash routes, so a hash alone stays on the landing (#themes etc.). See site/README.md.
const redirect = `<script>(function(){var q=new URLSearchParams(location.search);
var demo=["procedural","cad","key","asset","mode","map"].some(function(k){return q.has(k)});
if(demo)location.replace(${JSON.stringify(PLAY)}+location.search+location.hash);})();</script>`;
const NOVELS = process.argv.includes('--novels'); // novels section is left out of the HTML entirely unless set
const FAVICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cpath d='M16 2l12 7v14l-12 7-12-7V9z' fill='%2318201B'/%3E%3Crect x='14' y='9' width='4' height='14' fill='%23E9A94B'/%3E%3C/svg%3E";
const write = (rel, html) => { const f = path.join(out, rel); fs.mkdirSync(path.dirname(f), {recursive:true}); fs.writeFileSync(f, html); pages.add(rel); };

// Language switcher in the header. `url` is the page's path under its language root ('' = home), or null for pages that
// exist only in English (progress): there the other languages link to their home page.
const switcher = (L, url) => `<div class="lang" role="group" aria-label="${STR[L].langLabel}">${LANGS.map(l => {
  const href = `${BASE}${prefix(l)}${url ?? ''}`;
  return `<a href="${href}" hreflang="${l}" lang="${l}" title="${LANG_META[l].label}"${l === L ? ' aria-current="true"' : ''}>${l.toUpperCase()}</a>`; }).join('')}</div>`;
const nav = (L, cur, url) => { const S = STR[L], lb = `${BASE}${prefix(L)}`;
  const progress = `<a href="${BASE}progress/"${cur==='progress'?' aria-current="page"':''}${L==='en'?'':` hreflang="en" title="${esc(S.progressTag + S.progressNote.replace(/[()]/g,''))}"`}>${S.navProgress}${L==='en'?'':` <span class="lang-tag" lang="en">${S.progressTag}</span>`}</a>`;
  return `<a class="skip" href="#main">${S.skip}</a><nav class="nav"><a class="brand" href="${lb}">Aftermath</a><div class="links">
<a href="${lb}#themes"${cur==='themes'?' aria-current="page"':''}>${S.navThemes}</a>${progress}
<a class="play" href="${playUrl(L)}">${S.navPlay}</a></div>${switcher(L, url)}</nav>`; };
const footer = (L, home) => { const S = STR[L];
  return `<footer><p>${S.footIssue} <a href="${REPO}/issues">${S.footIssueLink}</a>.</p>
<p>${home ? '' : `${fill(S.footLicence, {mit: `<a href="${REPO}/blob/main/LICENSE">MIT</a>`})} `}<a href="${REPO}">${S.footSource}</a></p></footer>`; };
// url: path under the language root; alt: false for pages that exist in English only (no hreflang set).
const page = (L, t, body, cur='', {before='', home=false, desc, url='', image='hero', translated=true, extraHead=''}={}) => { const S = STR[L], lb = `${BASE}${prefix(L)}`;
  desc ??= S.desc;
  const alts = translated ? LANGS.map(l => ({l, rel: `${prefix(l)}${url}`})) : [];
  alts.forEach(a => alternatesToCheck.push({from: `${prefix(L)}${url}`, rel: a.rel.endsWith('/') || a.rel === '' ? `${a.rel}index.html` : a.rel}));
  return `<!doctype html><html lang="${L}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t)}</title>
<meta name="description" content="${attr(desc)}"><meta name="theme-color" content="#18201B">
<link rel="canonical" href="${SITE}${lb}${url}">
${alts.map(a => `<link rel="alternate" hreflang="${a.l}" href="${SITE}${BASE}${a.rel}">`).join('')}${alts.length ? `<link rel="alternate" hreflang="x-default" href="${SITE}${BASE}${url}">` : ''}
<meta property="og:type" content="website"><meta property="og:site_name" content="Aftermath"><meta property="og:locale" content="${LANG_META[L].locale}">${alts.filter(a => a.l !== L).map(a => `<meta property="og:locale:alternate" content="${LANG_META[a.l].locale}">`).join('')}
<meta property="og:title" content="${attr(t)}"><meta property="og:description" content="${attr(desc)}">
<meta property="og:url" content="${SITE}${lb}${url}"><meta property="og:image" content="${SITE}${BASE}art/${image}.png">
<meta property="og:image:type" content="image/png"><meta property="og:image:width" content="1600"><meta property="og:image:height" content="900"><meta property="og:image:alt" content="${attr(S.alt[image] ?? S.alt.hero)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${attr(t)}"><meta name="twitter:description" content="${attr(desc)}"><meta name="twitter:image" content="${SITE}${BASE}art/${image}.png"><meta name="twitter:image:alt" content="${attr(S.alt[image] ?? S.alt.hero)}">
${extraHead}<link rel="icon" href="${FAVICON}"><link rel="stylesheet" href="${BASE}style.css">${redirect}</head><body>${nav(L, cur, translated ? url : null)}${before}<main id="main">${body}</main>
${footer(L, home)}</body></html>`; };
// Structured data for the landing pages: the site and the game. Only facts that are on the page itself.
const jsonLd = L => { const S = STR[L], home = `${SITE}${BASE}${prefix(L)}`;
  const data = {'@context': 'https://schema.org', '@graph': [
    {'@type': 'WebSite', '@id': `${home}#website`, url: home, name: 'Aftermath', description: S.desc, inLanguage: L},
    {'@type': 'VideoGame', '@id': `${home}#game`, url: home, name: 'Aftermath', description: S.desc, inLanguage: L,
     genre: 'Simulation', gamePlatform: 'Web browser', applicationCategory: 'Game', operatingSystem: 'Any (web browser)',
     playMode: 'SinglePlayer', image: `${SITE}${BASE}art/hero.png`, isAccessibleForFree: true,
     potentialAction: {'@type': 'PlayAction', target: `${SITE}${playUrl(L)}`}},
  ]};
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`; };

// Art: Paula's placeholders (site/art/*.png). Alt text describes the picture; replace with renders later.
const art = (L, slot, {eager=false, decorative=false}={}) => `<figure class="art" data-art-slot="${slot}"><picture><source type="image/webp" srcset="${BASE}art/${slot}.webp"><img src="${BASE}art/${slot}.png" alt="${decorative ? '' : esc(STR[L].alt[slot])}" width="1600" height="900" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'}></picture></figure>`;

// --- data shared by all languages
let versions = {versions:[]}; try { versions = JSON.parse(VERSIONS ? fs.readFileSync(VERSIONS,'utf8') : execSync('git show origin/gh-pages:versions.json',{cwd:root}).toString()); } catch {}
// versions.json paths are root-relative (/play/, /v0.1.0/); older entries still carry the old project prefix (/aftermath/v0.1.0/).
// Drop that prefix, then resolve against BASE so any --base works.
const vpath = p => (DEV ? '/' : BASE) + String(p).replace(/^\/aftermath(?=\/)/, '').replace(/^\//, '');
const log = execSync(`git log --format=%H%x09%ad%x09%s --date=short ${arg('--ref','HEAD')}`,{cwd:root}).toString().trim().split('\n').map(l=>{const [h,d,s]=l.split('\t');return {h,d,s};});
const tags = {}; execSync('git tag --format="%(refname:short) %(objectname)"',{cwd:root}).toString().trim().split('\n').filter(Boolean).forEach(l=>{const [t,h]=l.split(' ');tags[h]=t;});
const human = (d, L = 'en') => { const [y,m,dd] = String(d).slice(0,10).split('-'); return fill(STR[L].dateFmt, {d: +dd, m: STR[L].months[m-1], y}); };
const latest = versions.latest;

// --- the landing page and the six theme pages, once per language. Order (Bucky 7): hero + CTA, demo, themes, not, roadmap, about, licences, (novels)
function buildLanguage(L) {
  const S = STR[L], lb = `${BASE}${prefix(L)}`, {inline, md} = renderer(L);
  const src = L === 'en' ? {vision: doc('docs/VISION.md'), theme: id => doc(`docs/themes/${id}.md`)}
    : {vision: doc(`docs/i18n/${L}/VISION.md`), theme: id => doc(`docs/i18n/${L}/themes/${id}.md`)};
  const sect = name => { const m = src.vision.split(/^## /m).find(s => s.startsWith(name)); if (!m) throw new Error(`${L}: VISION section "${name}" not found`); return m.slice(name.length).trim(); };
  // The inline glosses must still match the text they extend; stop the build for translations, warn for English.
  const gloss = (text, from, to, what) => { if (!text.includes(from)) { const msg = `${L}: gloss "${from}" not found in ${what}`; if (L !== 'en') throw new Error(msg); console.warn(msg); } return text.replace(from, to); };
  const themes = THEMES.map(id => { const s = src.theme(id); return {id, src: s, t: title(s), card: S.short[id] ?? title(s), lede: lede(s)}; });
  const GH = `<a class="secondary" href="${REPO}">${S.github}</a>`;
  const playNext = `<p class="next"><a class="btn" href="${playUrl(L)}">${S.play}</a> ${GH}</p>`;
  const lead = inline(gloss(sect(S.visionOne), S.leadFrom, S.leadTo, 'the project paragraph'));
  const about = md(gloss(sect(S.visionAbout), S.aboutFrom, S.aboutTo, 'the goals section'));
  // "How the tower runs": a VISION.md section (after Principles), shown on the landing after About.
  const tower = md(sect(S.visionTower));
  const glossLede = (s, id) => id === 'tree-habitats-agroforestry' ? gloss(s, S.glossFrom, S.glossTo, `the ${id} lede`) : s;
  const hero = `<div class="hero-band"><section class="hero">
<div class="hero-text"><h1>${S.heroH1}</h1>
<p class="tagline">${S.desc}</p>
<p class="cta"><a class="btn" href="${playUrl(L)}">${S.play}</a> ${GH} <span class="note">${S.heroNote}</span></p>
<p class="lead">${lead}</p></div>${art(L, 'hero',{eager:true})}</section></div>`;
  const en = L === 'en', enTag = en ? '' : ` <span class="lang-tag" lang="en">${S.progressTag}</span>`;
  const links = {build: playUrl(L, '?mode=walk&map=free'), farm: playUrl(L, '?mode=habitat&map=free'), loop: playUrl(L, '?mode=loop&map=free')};
  write(`${prefix(L)}index.html`, page(L, S.homeTitle, `
<section id="demo"><h2>${S.demoH}</h2>
<p>${S.demoIntro}</p><ul><li>${S.demo1}</li><li>${S.demo2}</li><li>${fill(S.demo3, links)}</li><li>${fill(S.demo4, links)}</li></ul>
<p>${fill(S.demoLoop, links)}</p>
<p>${S.demoRuns}</p>
<ul class="versions"><li><a href="${playUrl(L)}"${latest ? ` title="main @ ${esc(latest.sha.slice(0,7))}"` : ''}>${S.latest}<span class="label">${S.prototype}</span><small>${latest ? fill(S.updated, {d: human(latest.builtAt, L)}) : ''}</small></a></li>
${versions.versions.map(v=>`<li><a href="${vpath(v.path)}" title="${esc(v.ref)} @ ${esc((v.sha||'').slice(0,7))}">${esc(v.version)}<small>${fill(S.earlier, {d: human(v.builtAt, L)})}</small></a></li>`).join('')}
<li><a href="${DEV ? '/' : BASE}versions.html">${S.allVersions}${enTag}</a></li></ul></section>
<section id="themes"><h2>${S.themesH}</h2><p>${S.themesIntro}</p><ul class="cards">
${themes.map(t=>`<li class="card">${art(L, 'theme-'+t.id,{decorative:true})}<h3><a href="${lb}themes/${t.id}/">${inline(t.card)}</a></h3><p>${inline(glossLede(t.lede, t.id))}</p></li>`).join('\n')}</ul></section>
<section id="not"><h2>${S.notH}</h2><ul><li>${S.not1}</li><li>${S.not2}</li>
<li>${S.not3}</li></ul>
<p class="is">${S.is}</p><p class="next"><a class="btn" href="${playUrl(L)}">${S.play}</a></p></section>
<section id="roadmap"><h2>${S.roadmapH}</h2><p>${S.roadmapIntro}</p><ol>
<li>${S.road1}</li>
<li>${S.road2}</li>
<li>${S.road3}</li>
<li>${S.road4}</li></ol>
<p>${S.roadAlong}</p>
<p><a class="more" href="${BASE}progress/"${en ? '' : ' hreflang="en"'}>${S.roadProgress}</a>${en ? '' : `<span class="lang-note" lang="${L}">${S.progressNote}</span>`}</p></section>
<section id="about"><h2>${S.aboutH}</h2>${about}</section>
<section id="tower-runs"><h2>${S.visionTower}</h2>${tower}</section>
${NOVELS ? `<section id="novels" class="night" data-slot="arbolis-novels"><h2>${S.novelsH}</h2><p>${S.novelsP}</p><ul class="novel-links"></ul></section>` : ''}
<section id="licences"><h2>${S.licH}</h2>
<p>${S.licP}</p><p>${GH}</p></section>`, '', {before: hero, home: true, url: '', extraHead: jsonLd(L)}));

  // themes: H1 from the markdown, full-width art, all-themes list and a Play link at the end
  themes.forEach(t => {
    write(`${prefix(L)}themes/${t.id}/index.html`, page(L, `${t.card} · Aftermath`, `<article class="theme">${md(t.src)}</article>
<nav class="others" aria-label="${S.othersAria}"><h2>${S.others}</h2><ul>${themes.map(o => o.id === t.id ? `<li aria-current="page">${inline(o.card)}</li>` : `<li><a href="${lb}themes/${o.id}/">${inline(o.card)}</a></li>`).join('')}</ul></nav>${playNext}`,
    'themes', {before: `<div class="theme-art">${art(L, 'theme-'+t.id,{eager:true})}</div>`, desc: t.lede, url: `themes/${t.id}/`, image: 'theme-'+t.id})); });
}
LANGS.forEach(buildLanguage);

// --- progress (English only): real commits grouped by ISO week. Summaries come from site/progress/YYYY-Www.md, written from those
// commits only; weeks without one show the commit list open. Subject prefixes become category labels.
const {inline: inlineEn} = renderer('en');
const monday = d => { const t = new Date(d+'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - (t.getUTCDay()+6)%7); return t; };
const isoWeek = d => { const t = monday(d); t.setUTCDate(t.getUTCDate()+3); const y = t.getUTCFullYear();
  const j4 = monday(`${y}-01-04`); return `${y}-W${String(1 + Math.round((t - j4 - 3*864e5) / (7*864e5))).padStart(2,'0')}`; };
const cat = s => { const m = s.match(/^(docs(?:\/design)?|CAD|Models):\s*/i);
  if (m) return {label: /^docs/i.test(m[1]) ? 'Design docs' : 'CAD', text: s.slice(m[0].length).replace(/^./, c => c.toUpperCase())};
  return {label: /onshape|asset pipeline/i.test(s) ? 'CAD' : /pages deploy/i.test(s) ? 'Site' : 'Game', text: s}; };
const weeks = {}; log.forEach(c => (weeks[isoWeek(c.d)] ??= {start: monday(c.d).toISOString().slice(0,10), cs: []}).cs.push(c));
const row = c => { const {label, text} = cat(c.s); return `<li><a href="${REPO}/commit/${c.h}"><span class="cat">${label}</span>${tags[c.h]?`<span class="tag">${esc(tags[c.h])}</span>`:''}<span class="msg">${inlineEn(text)}</span><small class="sha">${human(c.d)} · ${c.h.slice(0,7)}</small></a></li>`; };
const weekHtml = ([w, {start, cs}]) => { const f = path.join(root, `site/progress/${w}.md`);
  const sum = fs.existsSync(f) ? `<p class="summary">${inlineEn(fs.readFileSync(f,'utf8').trim())}</p>` : '';
  return `<section class="week"><h2><time datetime="${w}">Week of ${human(start)}</time></h2>${sum}
<details${sum ? '' : ' open'}><summary>${cs.length} change${cs.length>1?'s':''}</summary><ul class="commits">${cs.map(row).join('\n')}</ul></details></section>`; };
const allWeeks = Object.entries(weeks);
let shown = 0; const cut = (allWeeks.findIndex(([, {cs}]) => (shown += cs.length) >= 10) + 1) || allWeeks.length;
const progressNext = `<p class="next"><a class="btn" href="${playUrl('en')}">${STR.en.play}</a> <a class="secondary" href="${REPO}">${STR.en.github}</a></p>`;
write('progress/index.html', page('en', 'Progress · Aftermath', `<h1>Progress</h1>
<p>What changed, week by week. Each line links to the actual code change. Plans live in the <a href="${BASE}#roadmap">roadmap</a>.</p>
${allWeeks.slice(0, cut).map(weekHtml).join('\n')}
${cut < allWeeks.length ? `<details class="older"><summary>Show all</summary>${allWeeks.slice(cut).map(weekHtml).join('\n')}</details>` : ''}${progressNext}`, 'progress', {url: 'progress/', translated: false, desc: 'What has changed in Aftermath, week by week, taken from the project history.'}));
// Stub for the old /aftermath/cad-preview.html URL.
write('cad-preview.html', `<!doctype html><meta charset="utf-8"><title>Moved</title><meta name="robots" content="noindex">
<script>location.replace(${JSON.stringify(PLAY+'cad-preview.html')}+location.search+location.hash)</script>
<p><a href="${PLAY}cad-preview.html">CAD preview moved here</a></p>`);
fs.copyFileSync(path.join(root,'site/style.css'), path.join(out,'style.css'));
for (const d of ['fonts','art']) fs.cpSync(path.join(root,'site',d), path.join(out,d), {recursive:true, filter: f => !f.endsWith('.py')});

// --- sitemap.xml: the landing and theme pages in all languages (with hreflang alternates) and the English progress page.
// Absolute URLs use SITE, so a domain move only changes --site. The demo (/play/) is left out on purpose (see site/README.md).
{
  const xesc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const abs = rel => `${SITE}${BASE}${rel}`;
  const groups = ['', ...THEMES.map(id => `themes/${id}/`)];
  const entries = [];
  for (const g of groups) for (const l of LANGS) {
    const alts = LANGS.map(o => `<xhtml:link rel="alternate" hreflang="${o}" href="${xesc(abs(prefix(o) + g))}"/>`).join('')
      + `<xhtml:link rel="alternate" hreflang="x-default" href="${xesc(abs(g))}"/>`;
    entries.push(`<url><loc>${xesc(abs(prefix(l) + g))}</loc>${alts}</url>`);
  }
  entries.push(`<url><loc>${xesc(abs('progress/'))}</loc></url>`);
  if (!DEV) write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join('\n')}\n</urlset>\n`);
  // robots.txt only counts at the host root. The site is served from the root of https://aftermath.arbolis.tv, so this file is at /robots.txt and crawlers read it.
  write('robots.txt', `User-agent: *\nAllow: /\nDisallow: /dev/\n\nSitemap: ${SITE}${BASE}sitemap.xml\n`);
  // Custom 404 (GitHub Pages serves /404.html from the root of the published site for any missing path).
  const nf = {en: {t: 'Page not found · Aftermath', h: 'This page does not exist.', p: 'The link may be old or mistyped.', home: 'Go to the Aftermath home page'},
              de: {t: 'Seite nicht gefunden · Aftermath', h: 'Diese Seite gibt es nicht.', p: 'Der Link ist vielleicht alt oder falsch geschrieben.', home: 'Zur Startseite von Aftermath'},
              sk: {t: 'Stránka sa nenašla · Aftermath', h: 'Táto stránka neexistuje.', p: 'Odkaz je možno starý alebo nesprávne napísaný.', home: 'Prejsť na úvodnú stránku Aftermath'}};
  write('404.html', `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${nf.en.t}</title><meta name="robots" content="noindex"><link rel="icon" href="${FAVICON}"><link rel="stylesheet" href="${BASE}style.css"></head>
<body><main id="main" class="notfound">${LANGS.map(l => `<section lang="${l}"><${l === 'en' ? 'h1' : 'h2'}>${nf[l].h}</${l === 'en' ? 'h1' : 'h2'}><p>${nf[l].p}</p><p><a class="btn" href="${BASE}${prefix(l)}">${nf[l].home}</a></p></section>`).join('\n')}</main></body></html>`);
}

// --- link check: every internal href/src must exist in dist, or under a path the deploy provides (demo, versions).
// It walks every page, so the German and Slovak ones are covered too.
const external = [PLAY, ...['versions.html', 'versions.json'].map(f => (DEV ? '/' : BASE) + f), ...versions.versions.map(v => vpath(v.path))];
const rootVersions = DEV ? ['/versions.html', '/versions.json', ...versions.versions.map(v => vpath(v.path))] : [];
const bad = [];
const walk = d => fs.readdirSync(d,{withFileTypes:true}).flatMap(e => e.isDirectory() ? walk(path.join(d,e.name)) : [path.join(d,e.name)]);
for (const f of walk(out).filter(f => /\.(html|css)$/.test(f))) {
  const txt = fs.readFileSync(f,'utf8');
  for (const [, u] of [...txt.matchAll(/(?:href|src|srcset)="([^"#? ]+)|url\(["']?([^"')#?]+)/g)].map(m => [m[0], m[1] ?? m[2]])) {
    if (/^(https?:|data:|mailto:)/.test(u)) continue;
    const abs = u.startsWith('/') ? u : path.posix.join('/' + path.relative(out, path.dirname(f)).split(path.sep).join('/'), u).replace(/^\/+/, '/');
    const absB = u.startsWith('/') ? abs : BASE + abs.slice(1);
    if (rootVersions.some(e => absB === e || (e.endsWith('/') && absB.startsWith(e)))) continue; // dev copy → released versions at the root
    if (!absB.startsWith(BASE)) { bad.push(`${path.relative(out,f)}: ${u} (outside base)`); continue; }
    if (external.some(e => absB === e || absB.startsWith(e) && e.endsWith('/'))) continue;
    let rel = absB.slice(BASE.length); if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    if (!fs.existsSync(path.join(out, rel))) bad.push(`${path.relative(out,f)}: ${u}`);
  }
}
// hreflang alternates are absolute URLs, so the loop above skips them: check them against the pages we wrote.
for (const {from, rel} of alternatesToCheck) if (!pages.has(rel)) bad.push(`${from || 'index.html'}: hreflang alternate ${rel} was not built`);
// Every language has the same set of pages.
for (const l of LANGS.filter(x => x !== 'en')) for (const p of [...pages].filter(p => /^(index\.html|themes\/)/.test(p))) if (!pages.has(`${prefix(l)}${p}`)) bad.push(`${l}: missing ${p}`);
if (bad.length) { console.error('Broken internal links:\n  ' + [...new Set(bad)].join('\n  ')); process.exit(1); }
console.log('built', out, 'base', BASE, 'play', PLAY, 'languages', LANGS.join(','), 'pages', pages.size);
