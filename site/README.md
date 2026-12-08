# Landing site

Static pages built from docs/VISION.md, docs/themes/*.md and git history (devlog). No dependencies.

    node site/build.mjs --base /aftermath/ --play /aftermath/play/ [--versions path/to/versions.json] [--ref HEAD]
                        [--site https://ranmacar.github.io] [--novels]

Output: `site/dist` (gitignored). Without `--versions` it reads `origin/gh-pages:versions.json`.

## URL layout on GitHub Pages

- `/aftermath/` landing (this site), `/aftermath/themes/<id>/`, `/aftermath/progress/`
- `/aftermath/de/`, `/aftermath/sk/` and `/aftermath/{de,sk}/themes/<id>/`: German and Slovak versions (English stays at the root)
- `/aftermath/play/` latest demo (built from main with `--base /aftermath/play/`)
- `/aftermath/v0.1.0/` and other `v*` tags, unchanged
- `/aftermath/versions.html|json` list of deployed versions; `latest` now points at `/aftermath/play/`

`.github/workflows/pages.yml`: a push to main builds the demo into `play/`, updates versions.*, then builds this site
and replaces the root, keeping `play/`, `v*/`, versions.* and `.nojekyll`.

## Languages (EN, DE, SK)

English is the source and lives at the root. German and Slovak are built into `de/` and `sk/` by the same `build.mjs`:

- Page text comes from `docs/i18n/<lang>/VISION.md` and `docs/i18n/<lang>/themes/<id>.md` (same structure as the English
  docs; a test in `apps/web` checks that). `<!-- one-line comments -->` there are translator notes and are stripped.
  The glossary is `docs/i18n/GLOSSARY.md`.
- Hard-coded page strings (nav, headings, card titles, section intros, footer, alt text) live in `site/i18n.mjs`, one
  table per language. The build fails if a language lacks a key, has an empty string, or if an inline gloss no longer matches its source sentence.
- Every page gets `<html lang>`, a canonical URL, `hreflang` alternates (en, de, sk, x-default), `og:locale` and a header
  switcher (EN/DE/SK). The switcher keeps you on the same page.
- Progress (and versions.html) exist in English only. DE/SK pages link to them with a small "EN" tag and note;
  the progress page's switcher points at the other languages' home pages.
- Links into the demo carry `lang=de|sk` so the demo opens in the same language (the demo UI is translated, see `apps/web/src/i18n.ts`).
- To add a language: add it to `LANGS`, `LANG_META` and `STR` in `site/i18n.mjs`, add `docs/i18n/<lang>/`, and add it to `apps/web/src/strings/` and `LANGS` in `apps/web/src/i18n.ts`.

## Old demo links

The demo used to live at the root. Every landing page carries a small inline script: if the URL has a demo query
parameter (`procedural`, `cad`, `key`, `asset`, `mode`, `map`), it does `location.replace('/aftermath/play/' + search + hash)`.
The demo has no hash routes, so a hash on its own (e.g. `#themes`) stays on the landing. Add new demo params to the
list in `build.mjs` when the app gains them. `/aftermath/cad-preview.html` is a stub that forwards to
`/aftermath/play/cad-preview.html` the same way.

## Build checks

The build fails if any internal link or asset (href, src, CSS url()) in dist doesn't exist. Paths the deploy adds
(play/, v*/ from versions.json, versions.html/json) are allowed. Version paths from versions.json are resolved
against `--base`. The check walks every built page, German and Slovak included, and also confirms that every `hreflang` alternate points at a page that was built.

## Progress page

Commits from `--ref`, grouped by ISO week, with labels from subject prefixes (Game, CAD, Design docs, Site). A week
can have a plain-language summary in `site/progress/YYYY-Www.md`; write it from that week's commits only. Weeks
without one show their commit list open. Newest ~10 commits are shown, the rest behind "Show all".

## Hooks

Art: `site/art/<slot>.png` (hero, theme-<id>), alt text in `ALT` in build.mjs; Paula's tokens are the `:root` block
in `style.css`, fonts in `site/fonts/` (SIL OFL). Arbolis novels: only emitted with `--novels`, so nothing ships in the HTML until then.
TODO lines in VISION.md are dropped from the output.

## Direct demo links

The playable demo at `/aftermath/play/` accepts `?mode=` so a link can open a
named screen. Real mode names:

- `?mode=walk&map=free` — construction / gantry (the Build button)
- `?mode=habitat&map=free` — Farm, the finished hex and its crop ring
- `?mode=loop&map=free` — the early Loop screen
- `?mode=look&map=free` — Look at a hex (uses the last or default cell)
- `?mode=map` — the map (the default; the param is omitted from the URL)

`farm` and `build` are accepted as aliases of `habitat` and `walk` and then
rewritten to the real name. Direct mode links always use free maps: they carry `map=free`, and a recognised `mode` implies free maps even without it, so the password unlock does not appear. Anything else is ignored and the usual start path
runs. Switching modes updates the query with `history.replaceState` so the URL
stays copyable. Other params (`procedural`, `cad`, `key`, …) are left alone.
