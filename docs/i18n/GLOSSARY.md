# Aftermath translation glossary (EN · DE · SK)

One term, one translation, everywhere: landing page, theme pages, VISION and the demo UI (`apps/web/src/strings/`).
Rows marked **?** were open questions; they are answered below. "Pending Martin" marks the three decisions still open.

## Style rules

- **Register:** German "du", Slovak "vy" (capital letters not used). This matches the Hexiles site and the friendly, direct tone of the English copy. Sophia confirmed this, except that she recommends "ty" for the Slovak **game UI** (site and docs stay "vy"). **Pending Martin:** a ready switch is in the review pack under `pending/`.
- **Numbers:** decimal comma in German and Slovak (1,5 ha). Thousands separator is a space in Slovak and a point in German where a number needs one.
- **Typography:** in German and Slovak a non-breaking space (U+00A0) sits between a number and its unit (5 %, 60 m, 1,5 ha, 3 T / 3 d) and inside dates (8. Dez. 2026).
- **Counts in lists:** resource lists are written "3× food" (`listText` in `loop-ui.ts`), which avoids Slovak case endings after numerals.
- **Slovak plurals:** 1 · 2–4 · 5 and more (and fractions use the "other" form). German: 1 · other.
- **Short UI labels** stay short. German may abbreviate (Et. = Etage, T = Tage) where a button or HUD line would otherwise overflow on a phone.
- **Sentence case** for headings, as in English.
- Code identifiers, debug logs, CAD part names and the `?tuning=` panel are not translated.

## Stays as it is (all languages)

| Term | Why |
| --- | --- |
| Aftermath | Product name |
| Agrokruh | Product name (the farm ring). Slovak copy says "kruh Agrokruh" once, to explain it |
| Arbolis | Name of the story world and its city |
| Loop | Name of the screen/mode (the survival loop). Treated as a proper noun. Sophia: keep it in both languages ("Schleife"/"Slučka" would sound like a programming construct) |
| H3, r10, hex ids | Technical identifiers |
| MIT, CC BY-SA 4.0, CERN-OHL-S-2.0 | Licence names |
| Mu Mak | Author's name |

## Terms

| English | Deutsch | Slovenčina | Notes |
| --- | --- | --- | --- |
| hex (one H3 cell, about 1.5 ha) | Hexfeld | hex (explained at first use) | Sophia: keep both. "Hex" alone reads as "Hexe" (witch) in German; "Sechseck" and "šesťuholník" are the plain shape; SK "políčko" collides with "pole" (Field) |
| tower | Turm | veža | |
| seed pod / pod | Saatkapsel / Kapsel | semenná kapsula / kapsula | Long form on first use, short form after |
| caisson | Caisson | kesón | The buried geopolymer shell. Glossed once on the landing page |
| gantry (build stage 6) | Schwenkarm | otočné rameno | UI only. Stage 6 shows a boom on a sleeve around the central column that turns and climbs it (a slewing jib), not a portal crane on legs, so not Portalkran / portálový žeriav |
| Faraday shell | Faraday-Hülle | Faradayov plášť | |
| Consortium | Konsortium | Konzorcium | The organisation in the novels |
| stewardship | Landpflege | správcovstvo | Sophia: keep. Do not use "Verwalter" (administrative, implies ownership) |
| steward (the player's role) | not used in the UI | správca | German uses neutral wording instead: Menschen, Überlebende, Spielende, Nachbarschaft, Autorenteam (no stars, colons or Binnen-I) |
| keystone species | Schlüsselart | kľúčový druh | |
| sanctuary | Zuflucht | útočisko | Theme title: "Zuflucht, nicht Eroberung" / "Útočisko, nie dobývanie" |
| food forest | Waldgarten | lesná záhrada | Sophia: keep both (standard rendering of "forest garden"); "jedlý les" is the permaculture-community word, Martin may flip it |
| swale | Swale (explained) | swale (explained) | No common word in either language; explained in brackets at first use |
| agroforestry | Agroforst | agrolesníctvo | |
| sealed (built-over land) | versiegelt | zastavané | **Pending Martin:** Sophia recommends keeping zastavané; alternative zapečatené. Switch in the review pack `pending/` |
| permission by performance | Genehmigung durch Leistung | povolenie podľa výkonu | |
| long game | das lange Spiel | dlhá hra | |
| open design | Offenes Design | Otvorený dizajn | |
| survivor(s) | Überlebende | preživší | |
| Condition (health/stamina in Loop) | Kondition | Kondícia | Slovak Kondícia stays. **Pending Martin (DE only):** Sophia recommends Verfassung (Kondition means fitness). Switch in the review pack `pending/` |
| Map / Look / Build / Farm / Loop (screens) | Karte / Ansicht / Bauen / Farm / Loop | Mapa / Pohľad / Stavba / Farma / Loop | Look = photoreal 3D view. Sophia: keep Ansicht / Pohľad; not "3D" (Build is 3D too) |
| Water edge | Ufer | Breh | Sophia: keep |
| Free maps only | Nur kostenlose Karten | Len bezplatné mapy | Unlock button: no password needed |
| Play the demo | Demo spielen | Zahrať si demo | |
| Progress | Fortschritt | Vývoj | Page stays English, so links carry an "EN" tag |
