/**
 * Demo loop UI for the Build view: status strip, pod panel (bottom sheet on phones, side panel on
 * desktop), trip planner, event toasts and reward cards. Logic lives in @aftermath/sim/loop.
 */
import { gridDisk } from "h3-js";
import {
  type Card, type Hex, type Msg, type Res, type Run,
  DEFAULT_TUNING, RESOURCES, TUNING, advance, atHome, chooseStorm, stormOutlook, tuningName, useTuning, canHelp, canWorkShelter, dayYield,
  deliver, dismissCard, fmtDay, forecast, generateHexes, helpUnfold, hexById, newRun, owed, queueDeliver, recap, rest,
  shelterOwed, startTrip, stormAt, travelDays, tripPreview, turnBack, weightOf, workShelter,
} from "@aftermath/sim/loop";
import type { Settlement } from "@aftermath/sim";
import { fmtNum, hasKey, t, tn, type Key } from "./i18n";

const KEY = "aftermath:loop:v1:";
const RES_ICON: Record<Res, string> = { food: "🥕", wood: "🪵", stone: "🪨", scrap: "⚙️" };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// ---- translation helpers (strings live in strings/*.ts; the sim sends keys + params, see Msg)
/** Day numbers: whole numbers as is, halves with one decimal; comma in German and Slovak. */
const fd = (d: number) => fmtNum(fmtDay(d));
const unitD = (d: number) => t("unit.d", { d: fd(d) });
const resName = (r: Res) => t(`res.${r}` as Key);
const stageName = (id: string) => t(`loop.stage.${id}` as Key);
const placeIn = (kind: "to" | "from" | "at", type: Hex["type"]) => t(`hex.${kind}.${type}` as Key);
const minus = (n: number) => String(n).replace("-", "−");
/** "food:3|wood:2" → "3 food, 2 wood" in the current language. */
function listText(enc: string): string {
  const parts = enc.split("|").filter(Boolean).map((x) => { const [r, n] = x.split(":"); return `${n}× ${resName(r as Res)}`; });
  return parts.length ? parts.join(", ") : t("ev.nothing");
}
const stormWhen = (w: number) => (w === 1 ? t("ev.stormTomorrow") : t("ev.stormInDays", { days: tn("n.day", w) }));
/** Event text in the current language. Old saves (no message) and unknown keys keep the English text they were saved with. */
export function eventText(e: { text: string; m?: Msg }): string {
  const m = e.m;
  if (!m || !hasKey(`ev.${m.k}`)) return e.text;
  const p = m.p ?? {};
  const n = (k: string) => Number(p[k]);
  switch (m.k) {
    case "setOut": return t("ev.setOut", { to: placeIn("to", p.h as Hex["type"]), days: tn("n.day", n("n")) });
    case "deliveredGate": case "deliveredShelter": return t(`ev.${m.k}` as Key, { list: listText(String(p.list)) });
    case "tripReturned": return t("ev.tripReturned", { list: listText(String(p.list)) });
    case "stageBuilding": return t("ev.stageBuilding", { stage: stageName(String(p.s)), d: fd(n("d")) });
    case "stageBuilt": return t("ev.stageBuilt", { stage: stageName(String(p.s)) });
    case "collapse": return t("ev.collapse", { days: tn("n.day", n("n")) });
    case "stormChoice": return t("ev.stormChoice", { when: stormWhen(n("w")), len: tn("n.day", n("len")), c: minus(n("c")) });
    case "stormWarn": return t("ev.stormWarn", { when: stormWhen(n("w")), len: tn("n.day", n("len")) });
    default: return t(`ev.${m.k}` as Key);
  }
}

function seedOf(cell: string): number { let h = 2166136261; for (const ch of cell) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h | 0; }

export function loopHexes(cell: string): Hex[] {
  const d1 = gridDisk(cell, 1).filter((c) => c !== cell);
  const in1 = new Set([cell, ...d1]);
  const d2 = gridDisk(cell, 2).filter((c) => !in1.has(c)).slice(0, TUNING.hexes.ring2Count);
  const in2 = new Set([...in1, ...d2]);
  const city = gridDisk(cell, TUNING.cityRing).find((c) => !in2.has(c)) ?? cell;
  // OSM landuse typing is not wired yet: types come from the cell seed (spec §3 fallback).
  return generateHexes(seedOf(cell), { ring1: d1, ring2: d2, city });
}

/** Map loop progress onto the old settlement shape so Build's existing visuals follow the pod. */
export function loopToSettlement(run: Run, base: Settlement): Settlement {
  const done = (id: string) => run.stages.find((s) => s.id === id)?.status === "done";
  const floors = run.stages.filter((s) => s.id.startsWith("floor") && s.status === "done").length;
  const completed = (["solar", "dig", "rise"] as const).filter((q) => (q === "solar" ? done("solar") : q === "dig" ? done("dig") : floors > 0));
  return { ...base, power: done("solar") ? 1 : 0, water: done("dig") ? 1 : 0, materials: 0, floors, completed: [...completed] };
}

export type LoopUi = { dispose: () => void; run: () => Run };

export function mountLoop(root: HTMLElement, cell: string, opts: { onChange: (run: Run) => void; onFarm: () => void }): LoopUi {
  // ?tuning=v1 | v1.1 | v1.2 | v1.3 (default). Each tuning keeps its own save; v1 and v1.1 keep their old keys.
  const tuning = tuningName(new URLSearchParams(location.search).get("tuning"));
  useTuning(tuning);
  const storeKey = KEY + ({ "v1": "", "v1.1": "p:", "v1.2": "v12:", "v1.3": "v13:" } as const)[tuning] + cell;
  let run: Run = load() ?? newRun(seedOf(cell), loopHexes(cell));
  let sel: { hex: string | null; days: number; keep: Res } = { hex: null, days: 2, keep: "scrap" };
  let open = window.matchMedia("(min-width: 760px)").matches;

  const el = document.createElement("div");
  el.className = "loop"; el.innerHTML = `<div class="loop-top"><div class="loop-strip" role="status"></div><div class="loop-toasts" aria-live="polite"></div></div>
<section class="loop-panel" aria-label="${t("loop.pod")}"></section><div class="loop-card" hidden></div>`;
  root.appendChild(el);
  const strip = el.querySelector<HTMLElement>(".loop-strip")!, panel = el.querySelector<HTMLElement>(".loop-panel")!;
  const toasts = el.querySelector<HTMLElement>(".loop-toasts")!, card = el.querySelector<HTMLElement>(".loop-card")!;
  for (const n of [strip, panel, card, toasts]) { n.addEventListener("pointerdown", (e) => e.stopPropagation()); n.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true }); }

  function load(): Run | null { try { const raw = localStorage.getItem(storeKey); const r = raw ? (JSON.parse(raw) as Run) : null; if (r) r.storms = r.storms.map((s) => ({ ...s })); return r && r.v === 1 ? r : null; } catch { return null; } }
  function save() { try { localStorage.setItem(storeKey, JSON.stringify(run, (_k, v) => (v === Infinity ? 1e9 : v))); } catch { /* quota */ } }
  function set(next: Run, events: { text: string; kind: string; m?: Msg }[] = []) {
    run = next; save(); for (const e of events) toast(eventText(e), e.kind); render(); opts.onChange(run);
  }
  function toast(text: string, kind: string) {
    const t = document.createElement("p"); t.className = `loop-toast is-${kind}`; t.textContent = text; toasts.prepend(t);
    while (toasts.children.length > 3) toasts.lastElementChild!.remove();
    setTimeout(() => t.remove(), 5000);
  }

  const resLine = (s: Record<Res, number>, cls = "") => RESOURCES.map((r) => `<span class="res ${cls}" title="${resName(r)}">${RES_ICON[r]} ${Math.floor(s[r])}</span>`).join("");
  const costLine = (paid: Record<Res, number>, cost: Record<Res, number>) => RESOURCES.filter((r) => cost[r] > 0).map((r) => `${RES_ICON[r]} ${Math.floor(paid[r])}/${cost[r]}`).join(" · ");

  function activityText(): string {
    const a = run.activity;
    if (a.kind === "home") return t("loop.act.home");
    if (a.kind === "rest") return t("loop.act.rest", { d: fd(a.until) });
    if (a.kind === "out-cold") return t("loop.act.outCold", { d: fd(a.until) });
    if (a.kind === "work") return t(a.task === "help" ? "loop.act.unfold" : "loop.act.shelter", { d: fd(a.until) });
    const hex = hexById(run, a.hexId)!; const load = { w: weightOf(a.load), cap: TUNING.carry.capacity };
    if (a.phase === "out") return t("loop.act.out", { to: placeIn("to", hex.type) });
    if (a.phase === "back") return t("loop.act.back", { from: placeIn("from", hex.type), ...load });
    return t("loop.act.forage", { at: placeIn("at", hex.type), d: Math.min(a.forageDays, Math.floor(a.forageDone) + 1), n: a.forageDays, ...load });
  }

  function renderStrip() {
    const fc = forecast(run), storm = stormAt(run, run.day);
    strip.innerHTML = `<span class="day">${t("loop.day", { d: fd(run.day) })}</span><span class="cond ${run.condition <= TUNING.condition.lowWarning ? "is-low" : ""}" title="${t("loop.condition")}">♥ ${Math.round(run.condition)}/10</span>${resLine(run.stock)}${storm ? `<span class="chip is-storm">${t("loop.storm")}</span>` : fc ? `<span class="chip is-warn">${t("loop.stormIn", { d: fd(fc.start - run.day) })}</span>` : ""}`;
  }

  function hexRow(h: Hex): string {
    const y = dayYield(run, h); const yl = RESOURCES.filter((r) => y[r] > 0).map((r) => `${RES_ICON[r]}${y[r]}`).join(" ");
    return `<button type="button" class="hex ${sel.hex === h.id ? "is-sel" : ""}" data-hex="${h.id}" aria-pressed="${sel.hex === h.id}">
<span class="hex-name">${t(`hex.${h.type}` as Key)}</span><span class="hex-ring">${t("loop.hexRow.ring", { ring: h.ring, d: unitD(travelDays(h)) })}</span>
<span class="hex-yield">${t("loop.hexRow.yield", { y: yl })}</span><span class="hex-mult" style="--m:${h.mult}">${Math.round(h.mult * 100)}%</span></button>`;
  }

  function renderPanel() {
    if (run.status !== "playing") { panel.innerHTML = `<header class="loop-head"><h2>${t("loop.pod")}</h2></header><p class="act">${t(run.status === "moved-in" ? "loop.over.moved-in" : "loop.over.soft-end")}</p><p><button type="button" class="btn ghost" data-act="reset">${t("loop.startOver")}</button></p>`; panel.classList.toggle("is-open", open); return; }
    const home = atHome(run), a = run.activity;
    const stages = run.stages.map((s, i) => `<li class="stage is-${s.status}"><span class="st-name">${stageName(s.id)}</span><span class="st-cost">${s.status === "done" ? t("loop.stage.built") : s.status === "building" ? t("loop.stage.building", { d: fd(s.doneAt!) }) : s.status === "open" ? costLine(s.paid, s.cost) + (s.id === "solar" && !run.solarHelped ? t("loop.stage.needsUnfold") : "") + (i > 0 && run.stages[i - 1]!.status !== "done" ? t("loop.stage.deliverEarly") : "") : t("loop.stage.locked")}</span></li>`).join("");
    const shelterRow = run.shelter.done ? `<li class="stage is-done"><span class="st-name">${t("loop.stage.shelter")}</span><span class="st-cost">${t("loop.stage.built")}</span></li>`
      : `<li class="stage ${run.stages[0]!.status === "done" ? "is-open" : "is-locked"}"><span class="st-name">${t("loop.stage.shelter")}</span><span class="st-cost">${run.stages[0]!.status === "done" ? costLine(run.shelter.paid, { food: 0, wood: TUNING.shelter.wood, stone: TUNING.shelter.stone, scrap: 0 }) + t("loop.stage.shelterWork", { d: TUNING.shelter.workDays }) : t("loop.stage.afterSolar")}</span></li>`;
    const gateNeed = run.stages.some((s) => s.status === "open" && RESOURCES.some((r) => owed(s)[r] > 0 && run.stock[r] > 0));
    const shelterNeed = !run.shelter.done && run.stages[0]!.status === "done" && RESOURCES.some((r) => shelterOwed(run)[r] > 0 && run.stock[r] > 0);
    const homeActs = home ? `<div class="acts">
${gateNeed ? `<button type="button" class="btn" data-act="deliver-gate">${t("loop.btn.deliverGate")}</button>` : ""}
${shelterNeed ? `<button type="button" class="btn" data-act="deliver-shelter">${t("loop.btn.deliverShelter")}</button>` : ""}
${canHelp(run) ? `<button type="button" class="btn" data-act="help">${t("loop.btn.unfold", { d: fd(TUNING.gates.solar.helpDays) })}</button>` : ""}
${canWorkShelter(run) ? `<button type="button" class="btn" data-act="shelter">${t("loop.btn.shelter", { d: TUNING.shelter.workDays })}</button>` : ""}
<button type="button" class="btn ghost" data-act="rest">${t("loop.btn.rest")}</button></div>` : "";
    const awayActs = a.kind === "trip" ? `<div class="acts">${a.phase !== "back" ? `<button type="button" class="btn ghost" data-act="turnback">${t("loop.btn.turnBack")}</button>` : ""}
<label class="queue"><input type="checkbox" data-act="queue" ${run.queuedDeliver ? "checked" : ""}> ${t("loop.queue")}</label></div>` : "";
    let planner = "";
    if (home && !stormAt(run, run.day)) {
      const hexes = [...run.hexes].sort((x, y) => x.ring - y.ring);
      const pv = sel.hex ? tripPreview(run, sel.hex, sel.days) : null;
      planner = `<h3>${t("loop.forage")}</h3><div class="hexes">${hexes.map(hexRow).join("")}</div>
<div class="plan"><div class="days" role="group" aria-label="${t("loop.daysToStay")}"><button type="button" class="btn sq" data-act="days-" aria-label="${t("loop.fewerDays")}">−</button><span>${tn("n.day", sel.days)}</span><button type="button" class="btn sq" data-act="days+" aria-label="${t("loop.moreDays")}">+</button></div>
<label class="keep">${t("loop.carryFirst")} <select data-act="keep">${(["scrap", "stone", "wood", "food"] as Res[]).map((r) => `<option value="${r}" ${sel.keep === r ? "selected" : ""}>${resName(r)}</option>`).join("")}</select></label></div>
${pv ? `<p class="preview">${t("loop.preview", { d: fd(pv.returnDay), food: Math.ceil(pv.totalDays * TUNING.condition.eatPerDay) })}${pv.stormOverlap ? ` · <strong class="warn">${pv.stormOverlap.start - run.day <= TUNING.storms.warningDays ? t("loop.previewStorm") : ""}</strong>` : ""}</p>` : `<p class="preview">${t("loop.pickHex")}</p>`}
<button type="button" class="btn go" data-act="go" ${sel.hex ? "" : "disabled"}>${t("loop.setOut")}</button>`;
    }
    const log = run.log.slice(-5).reverse().map((e) => `<li><span>${fd(e.day)}</span> ${esc(eventText(e))}</li>`).join("");
    panel.innerHTML = `<header class="loop-head"><button type="button" class="sheet-toggle" data-act="toggle" aria-expanded="${open}">${t(open ? "loop.hide" : "loop.pod")}</button><p class="act">${esc(activityText())}</p></header>
<button type="button" class="btn next" data-act="next">${t("loop.next")}</button>
<div class="loop-body"><h3>${t("loop.pod")}</h3><ul class="stages">${stages}${shelterRow}</ul>${homeActs}${awayActs}${planner}
<h3>${t("loop.log")}</h3><ol class="log">${log}</ol><p class="small">${tuning !== DEFAULT_TUNING ? t("loop.tuning", { name: tuning }) : ""}<button type="button" class="link" data-act="reset">${t("loop.startOver")}</button></p></div>`;
    panel.classList.toggle("is-open", open);
  }

  const CARDS: Record<Card, () => string> = {
    "dog-charging": () => `<h2>${t("loop.card.dog.title")}</h2><p>${t("loop.card.dog.body")}</p><p class="small">${t("loop.card.dog.small")}</p>`,
    "cnc-soon": () => `<h2>${t("loop.card.cnc.title")}</h2><p>${t("loop.card.cnc.body")}</p><p class="small">${t("loop.card.cnc.small")}</p>`,
    "move-in": () => recapHtml(t("loop.card.moveIn.title"), t("loop.card.moveIn.body")),
    "soft-end": () => recapHtml(t("loop.card.softEnd.title"), t("loop.card.softEnd.body")),
  };
  function recapHtml(title: string, lead: string) {
    const c = recap(run);
    return `<h2>${title}</h2><p>${lead}</p><ul class="recap"><li>${tn("loop.recap.days", c.days, { par: c.par })}</li><li>${tn("loop.recap.collapses", c.collapses)}</li><li>${tn("loop.recap.storms", c.storms)}</li><li>${t("loop.recap.scrap", { n: c.scrap })}</li><li>${t("loop.recap.floors", { n: c.floors })}</li></ul>`;
  }
  function renderCard() {
    const sp = run.stormPrompt;
    if (sp && run.status === "playing") {
      const len = sp.end - sp.start, after = Math.max(0, Math.round(stormOutlook(run, sp)));
      const tb = chooseStorm(run, "back").activity; const home = fd(tb.kind === "trip" ? tb.phaseEnd : run.day);
      card.hidden = false;
      card.innerHTML = `<div class="card-box is-storm" role="alertdialog" aria-modal="true" aria-labelledby="storm-h"><h2 id="storm-h">${t("loop.storm.title")}</h2>
<p>${t("loop.storm.body", { start: fd(sp.start), len: tn("n.day", len) })}</p>
<ul class="storm-opts"><li>${t("loop.storm.wait", { c: minus(TUNING.condition.stormOutdoorsPerDay), after })}</li>
<li>${t("loop.storm.back", { home })}</li></ul>
<p class="card-acts"><button type="button" class="btn ghost" data-act="storm-back">${t("loop.storm.btnBack")}</button><button type="button" class="btn go" data-act="storm-wait">${t("loop.storm.btnWait")}</button></p></div>`;
      return;
    }
    const c = run.cards[0];
    if (!c) { card.hidden = true; card.innerHTML = ""; return; }
    card.hidden = false;
    card.innerHTML = `<div class="card-box" role="dialog" aria-modal="true">${CARDS[c]()}<p class="card-acts">${c === "move-in" ? `<button type="button" class="btn go" data-act="farm">${t("loop.card.goFarm")}</button>` : ""}<button type="button" class="btn ${c === "move-in" ? "ghost" : "go"}" data-act="card" data-card="${c}">${t(c === "move-in" || c === "soft-end" ? "loop.card.close" : "loop.card.ok")}</button></p></div>`;
  }
  function render() { renderStrip(); renderPanel(); renderCard(); }

  el.addEventListener("click", (e) => {
    const tgt = (e.target as HTMLElement).closest<HTMLElement>("[data-act],[data-hex]"); if (!tgt) return;
    if (tgt.dataset.hex) { sel.hex = tgt.dataset.hex; renderPanel(); return; }
    const act = tgt.dataset.act;
    if (act === "toggle") { open = !open; renderPanel(); return; }
    if (act === "days-" || act === "days+") { sel.days = Math.max(1, Math.min(6, sel.days + (act === "days+" ? 1 : -1))); renderPanel(); return; }
    if (act === "next") { const r = advance(run); set(r.run, r.events.filter((x) => x.kind !== "info" || r.events.length === 1)); return; }
    if (act === "deliver-gate") return set(deliver(run, "gate"), [{ text: t("loop.toast.deliveredGate"), kind: "info" }]);
    if (act === "deliver-shelter") return set(deliver(run, "shelter"), [{ text: t("loop.toast.deliveredShelter"), kind: "info" }]);
    if (act === "help") return set(helpUnfold(run));
    if (act === "shelter") return set(workShelter(run));
    if (act === "rest") return set(rest(run, 1));
    if (act === "turnback") return set(turnBack(run));
    if (act === "go" && sel.hex) { const order = [sel.keep, ...(["scrap", "stone", "wood", "food"] as Res[]).filter((r) => r !== sel.keep)]; set(startTrip(run, sel.hex, sel.days, order)); sel.hex = null; return; }
    if (act === "storm-wait" || act === "storm-back") { const r = chooseStorm(run, act === "storm-wait" ? "wait" : "back"); return set(r, [{ text: t(act === "storm-wait" ? "loop.toast.waitStorm" : "loop.toast.turnedBack"), kind: "info" }]); }
    if (act === "card") return set(dismissCard(run, tgt.dataset.card as Card));
    if (act === "farm") { set(dismissCard(run, "move-in")); opts.onFarm(); return; }
    if (act === "reset") { if (confirm(t("loop.confirmReset"))) set(newRun(seedOf(cell), loopHexes(cell))); return; }
  });
  el.addEventListener("change", (e) => {
    const tgt = e.target as HTMLInputElement | HTMLSelectElement;
    if (tgt.dataset.act === "keep") { sel.keep = tgt.value as Res; renderPanel(); }
    if (tgt.dataset.act === "queue") set(queueDeliver(run, (tgt as HTMLInputElement).checked ? "gate" : null));
  });
  render(); opts.onChange(run);
  return { dispose: () => el.remove(), run: () => run };
}
