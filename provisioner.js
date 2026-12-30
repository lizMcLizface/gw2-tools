"use strict";

const API = "https://api.guildwars2.com/v2";
const PROVISIONER_TOKEN = 29; // wallet currency id
const RESEARCH_NOTE = 61;
const NOTE = "c61";
const STACK = 250;
const TRADES_PER_WEEK = 7;

// Master craftsman coin prices (copper each). Used when cheaper than the TP.
const VENDOR = {
  19704: 8, 19750: 16, 19924: 48,                                      // tin, coal, primordium
  19792: 8, 19789: 16, 19794: 24, 19793: 32, 19791: 48, 19790: 64,    // spools of thread
  46747: 150,                                                          // Thermocatalytic Reagent
  76839: 56,                                                           // Milling Basin (for Linseed Oil)
};
// Items with no recipe in the API that are made from TP materials: id -> [[ingredient, count]].
const EQUIV = { 43772: [[43773, 25]] }; // Charged Quartz Crystal = 25 Quartz Crystals, charged at a node

const state = {
  items: {},
  prices: {},
  apiKey: load("apiKey", ""),
  account: null, // {materials, tokens, notes}
  sort: { key: "order", asc: true },
  open: new Set(),      // expanded tab rows
  openWeek: new Set(),  // expansions with the weekly list open
  updated: null,
};

const $ = (id) => document.getElementById(id);

// ---------- storage (shares the ssc.* namespace with the other pages) ----------
function load(key, fallback) {
  try { const raw = localStorage.getItem("ssc." + key); return raw == null ? fallback : JSON.parse(raw); }
  catch { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem("ssc." + key, JSON.stringify(value)); } catch { /* ignore */ }
}

// ---------- API ----------
// The key goes in access_token: the API's CORS preflight rejects an Authorization header from browsers.
const withKey = (path, key) => (key ? path + (path.includes("?") ? "&" : "?") + "access_token=" + encodeURIComponent(key) : path);
async function getJSON(path, key) {
  const res = await fetch(API + withKey(path, key));
  if (res.status === 404 && path.includes("ids=")) return [];
  if (!res.ok) {
    let msg = res.status + " " + res.statusText;
    try { const body = await res.json(); if (body.text) msg = body.text; } catch { /* ignore */ }
    throw new Error(msg);
  }
  return res.json();
}

function allIds() {
  const ids = new Set();
  const add = (id) => { if (typeof id === "number") ids.add(id); };
  for (const v of PV_VENDORS) for (const t of v.tabs) for (const [id] of t.options) add(id);
  for (const [id] of PV_ROTATION) add(id);
  for (const [out, r] of Object.entries(PV_RECIPES)) { add(Number(out)); for (const [id] of r[1]) add(id); }
  for (const list of Object.values(EQUIV)) for (const [id] of list) add(id);
  return [...ids];
}

async function batched(path, ids, fn) {
  const chunks = [];
  for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
  const results = await Promise.all(chunks.map((c) => getJSON(path + c.join(","))));
  for (const list of results) for (const x of list) fn(x);
}

async function loadItems() {
  await batched("/items?lang=en&ids=", allIds(), (it) => {
    state.items[it.id] = { name: it.name, icon: it.icon, rarity: it.rarity, bound: (it.flags || []).includes("AccountBound") };
  });
}

async function loadPrices() {
  state.prices = {};
  await batched("/commerce/prices?ids=", allIds(), (p) => {
    state.prices[p.id] = { buy: p.buys.unit_price, sell: p.sells.unit_price };
  });
  state.updated = new Date();
}

async function loadAccount() {
  if (!state.apiKey) { state.account = null; return; }
  const [materials, wallet] = await Promise.all([
    getJSON("/account/materials", state.apiKey),
    getJSON("/account/wallet", state.apiKey),
  ]);
  const counts = {};
  for (const m of materials) counts[m.id] = (counts[m.id] || 0) + m.count;
  const cur = (id) => wallet.find((w) => w.id === id)?.value || 0;
  state.account = { materials: counts, tokens: cur(PROVISIONER_TOKEN), notes: cur(RESEARCH_NOTE) };
}

// ---------- pricing ----------
function tpPrice(id) {
  const p = state.prices[id];
  if (!p) return Infinity;
  const v = $("buyMode").value === "buy" ? (p.buy || p.sell) : p.sell;
  return v > 0 ? v : Infinity;
}
function noteValue() {
  const v = Number($("noteValue").value);
  return v >= 0 ? v : Infinity;
}
function recipeOf(id) {
  if (PV_RECIPES[id]) return PV_RECIPES[id];
  if (EQUIV[id]) return [1, EQUIV[id], "", 0, 0];
  return null;
}

// Cheapest way to get one unit: TP, vendor, or craft. {cost, how: "tp"|"vendor"|"craft"|"note"|null, sheet}
// raw: every intermediate (ingots, inscriptions, …) is crafted from raw materials whenever it can be.
// cheapest: buy an intermediate on the TP when that's cheaper (assumes those buy orders actually fill).
function makeResolver() {
  const memo = new Map();
  const raw = $("intermediates").value === "raw";

  function craftCost(id, stack) {
    const r = recipeOf(id);
    if (!r) return null;
    const [outCount, ings, , , sheet] = r;
    let cost = 0, needsSheet = !!sheet;
    const bound = new Set();
    for (const [ing, n] of ings) {
      const u = unit(ing, stack);
      cost += u.cost * n;
      needsSheet ||= u.how === "craft" && u.sheet;
      for (const b of u.bound || []) bound.add(b);
    }
    return { cost: cost / outCount, sheet: needsSheet, bound: [...bound] };
  }

  function unit(id, stack = new Set()) {
    if (id === NOTE) return { cost: noteValue(), how: "note" };
    if (typeof id !== "number") return { cost: Infinity, how: null }; // other currencies
    if (memo.has(id)) return memo.get(id);
    if (stack.has(id)) return { cost: Infinity, how: null };
    stack.add(id);
    let best = { cost: Infinity, how: null };
    const tp = tpPrice(id);
    if (tp < best.cost) best = { cost: tp, how: "tp" };
    if (VENDOR[id] != null && VENDOR[id] < best.cost) best = { cost: VENDOR[id], how: "vendor" };
    const c = craftCost(id, stack);
    if (c && (c.cost < best.cost || (raw && isFinite(c.cost)))) best = { cost: c.cost, how: "craft", sheet: c.sheet, bound: c.bound };
    // Account-bound ingredients with no gold price (map-currency items like Case of Captured Lightning):
    // count them as free but keep track of them, so the recipe can still be priced.
    if (!isFinite(best.cost) && !recipeOf(id) && state.items[id]?.bound) best = { cost: 0, how: "bound", bound: [id] };
    stack.delete(id);
    memo.set(id, best);
    return best;
  }

  // The item handed to the provisioner. Anything craftable is crafted ("craft", the default: dozens of
  // buy orders for finished rares/exotics won't fill), or crafted/bought whichever is cheaper ("best").
  // Items with no recipe (ectoplasm, drop-only sigils, raw materials) are always bought.
  function tradeItem(id) {
    if (id === NOTE) return { cost: noteValue(), how: "note" };
    if (typeof id !== "number") return { cost: Infinity, how: null };
    const c = recipeOf(id) ? craftCost(id, new Set([id])) : null;
    if (c && $("tradeSource").value === "craft") {
      return isFinite(c.cost) ? { cost: c.cost, how: "craft", sheet: c.sheet, bound: c.bound } : { cost: Infinity, how: null, uncraftable: true };
    }
    const tp = tpPrice(id);
    let best = { cost: tp, how: isFinite(tp) ? "tp" : null };
    if (VENDOR[id] != null && VENDOR[id] < best.cost) best = { cost: VENDOR[id], how: "vendor" };
    if (c && c.cost < best.cost) best = { cost: c.cost, how: "craft", sheet: c.sheet, bound: c.bound };
    return best;
  }

  return { unit, tradeItem, craftCost };
}

// ---------- rows: one per provisioner tab ----------
// Time-gated materials (Mithrillium, Elder Spirit Residue, Elonian Cord, Charged Quartz) need a daily
// cooldown craft, so their value isn't a plain gold cost: they're listed but never priced.
const isCooldown = (o) => o.free && o.id !== NOTE;

function priceOption(resolver, [id, qty, , free], tokens) {
  const u = resolver.tradeItem(id);
  const o = { id, qty, free: !!free, how: u.how, sheet: !!u.sheet, uncraftable: !!u.uncraftable, bound: u.bound || [], tokens };
  if (isCooldown(o)) return { ...o, cooldown: true, cost: Infinity, perToken: Infinity };
  const cost = u.cost * qty;
  return { ...o, cost, perToken: cost / tokens };
}

function computeRows(resolver = makeResolver()) {
  const rows = [];
  PV_VENDORS.forEach((v, vi) => {
    v.tabs.forEach((t, ti) => {
      const options = t.options.map((o) => priceOption(resolver, o, t.tokens));
      const best = options.filter((o) => isFinite(o.cost)).sort((a, b) => a.perToken - b.perToken)[0] || null;
      const unlimited = best && best.free; // 300 Research Notes at the Wizard's Tower
      rows.push({
        key: `${vi}.${ti}`, vendor: v, vi, order: vi * 100 + ti, tab: t, tabName: t.name, region: v.region,
        options, best, itemName: best ? nameOf(best.id) : "",
        cost: best ? best.cost : Infinity, tokens: t.tokens, perToken: best ? best.perToken : Infinity,
        trades: best ? (unlimited ? Infinity : TRADES_PER_WEEK) : 0,
        weekly: best ? (unlimited ? Infinity : TRADES_PER_WEEK * t.tokens) : 0,
      });
    });
  });
  return rows;
}

// ---------- formatting ----------
function coins(v) {
  if (!isFinite(v)) return "—";
  const neg = v < 0;
  let c = Math.round(Math.abs(v));
  const g = Math.floor(c / 10000); c -= g * 10000;
  const s = Math.floor(c / 100); c -= s * 100;
  const parts = [];
  if (g) parts.push(`<span class="g">${g.toLocaleString()}g</span>`);
  if (g || s) parts.push(`<span class="s">${s}s</span>`);
  parts.push(`<span class="c">${c}c</span>`);
  return `<span class="coin">${neg ? "−" : ""}${parts.join(" ")}</span>`;
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}
function stacks(n) {
  const s = Math.floor(n / STACK), rest = n % STACK;
  if (!s) return `${rest}`;
  return rest ? `${s} × ${STACK} + ${rest}` : `${s} × ${STACK}`;
}
function nameOf(id) { return id === NOTE ? "Research Note" : state.items[id]?.name || String(id); }
function itemCell(id, sub, qty) {
  const it = state.items[id] || {};
  const name = (qty > 1 ? `${qty.toLocaleString()} × ` : "") + nameOf(id);
  return `<div class="mat">${it.icon ? `<img src="${esc(it.icon)}" alt="" loading="lazy">` : ""}<div>${esc(name)}${sub ? `<span class="from">${sub}</span>` : ""}</div></div>`;
}
const HOW = { tp: "TP", vendor: "vendor", craft: "craft", note: "Research Notes", bound: "account bound — from map currency, not priced" };
function disciplines(r) {
  const d = r[2].split("/");
  return d.length > 3 ? "any crafter" : d.join(", ");
}
function optionTags(o) {
  if (o.cooldown) return `<span class="tag">daily cooldown — not priced</span>`;
  const r = PV_RECIPES[o.id];
  return [
    o.how === "craft" && r ? `craft: ${disciplines(r)} ${r[3]}` : HOW[o.how] || "",
    o.sheet ? `<span class="tag">recipe sheet</span>` : "",
    o.free ? `<span class="tag">no trade limit</span>` : "",
    !isFinite(o.cost) && state.items[o.id]?.bound ? `<span class="tag">account bound</span>` : "",
    o.uncraftable ? `<span class="tag">can't be crafted from TP materials</span>` : "",
    o.bound.length ? `<span class="tag">+ ${esc(o.bound.map(nameOf).join(", "))} (account bound, not priced)</span>` : "",
  ].filter(Boolean).join(" ");
}
const perTokenSort = (a, b) => (isFinite(a.perToken) ? a.perToken : 1e18) - (isFinite(b.perToken) ? b.perToken : 1e18);

// ---------- shopping list for a set of trades ----------
// picks: [{o: priced option, trades}]
function shopping(picks, resolver) {
  const buy = new Map(), crafts = new Map();
  let notes = 0;
  const expand = (id, qty, top, path = new Set()) => {
    if (id === NOTE) { notes += qty; return; }
    const u = top ? resolver.tradeItem(id) : resolver.unit(id);
    const r = u.how === "craft" && !path.has(id) ? recipeOf(id) : null;
    if (r) {
      const n = Math.ceil(qty / r[0] - 1e-9);
      crafts.set(id, (crafts.get(id) || 0) + n);
      const next = new Set(path).add(id);
      for (const [ing, count] of r[1]) expand(ing, n * count, false, next);
    } else {
      const how = u.how === "craft" ? "tp" : u.how;
      const line = buy.get(id) || { qty: 0, how, unit: u.how === "craft" ? tpPrice(id) : u.cost };
      line.qty += qty;
      buy.set(id, line);
    }
  };
  for (const p of picks) expand(p.o.id, p.o.qty * p.trades, true);

  const useStorage = $("useStorage").checked && !!state.account;
  const have = useStorage ? state.account.materials : {};
  const lines = [...buy.entries()].map(([id, l]) => {
    const owned = Math.min(l.qty, have[id] || 0);
    const toBuy = l.qty - owned;
    return { id, ...l, owned, toBuy, cost: toBuy * l.unit };
  }).sort((a, b) => b.cost - a.cost);
  const notesOwned = useStorage ? Math.min(notes, state.account.notes) : 0;
  const total = lines.reduce((s, l) => s + l.cost, 0) + (notes - notesOwned) * noteValue();
  return { lines, crafts, notes, notesOwned, total, useStorage };
}

function shoppingHtml(list) {
  const acct = list.useStorage;
  const craftSteps = [...list.crafts.entries()].reverse().map(([cid, n]) => {
    const r = PV_RECIPES[cid];
    const how = r ? `${disciplines(r)} ${r[3]}${r[4] ? " · recipe sheet" : ""}${r[0] > 1 ? ` · makes ${r[0]} each` : ""}` : "";
    return `<li>${n.toLocaleString()}× <strong>${esc(nameOf(cid))}</strong> <span class="from inline">${esc(how)}</span></li>`;
  }).join("");
  const lines = list.lines.map((l) => `<tr>
      <td>${itemCell(l.id, HOW[l.how] || "")}</td>
      <td>${l.qty.toLocaleString()}</td>
      ${acct ? `<td>${l.owned.toLocaleString()}</td>` : ""}
      <td><strong>${stacks(l.toBuy)}</strong><span class="from">${l.toBuy.toLocaleString()} total</span></td>
      <td>${coins(l.unit)}</td>
      <td>${coins(l.cost)}</td>
    </tr>`).join("");
  const noteLine = list.notes ? `<tr>
      <td>${itemCell(NOTE, "wallet")}</td>
      <td>${list.notes.toLocaleString()}</td>
      ${acct ? `<td>${list.notesOwned.toLocaleString()}</td>` : ""}
      <td><strong>${(list.notes - list.notesOwned).toLocaleString()}</strong></td>
      <td>${coins(noteValue())}</td>
      <td>${coins((list.notes - list.notesOwned) * noteValue())}</td>
    </tr>` : "";
  return `
    ${craftSteps ? `<details class="steps"><summary>Crafting steps (${list.crafts.size})</summary><ol class="plan-list">${craftSteps}</ol></details>` : ""}
    <div class="scroll"><table>
      <thead><tr><th>Item</th><th>Needed</th>${acct ? "<th>In storage</th>" : ""}<th>Buy (stacks)</th><th>Unit price</th><th>Cost</th></tr></thead>
      <tbody>${lines}${noteLine}</tbody>
      <tfoot><tr><td colspan="${acct ? 5 : 4}">Total</td><td>${coins(list.total)}</td></tr></tfoot>
    </table></div>`;
}
function shoppingText(list) {
  return list.lines.filter((l) => l.toBuy > 0 && (l.how === "tp" || l.how === "vendor"))
    .map((l) => `${nameOf(l.id)}: ${stacks(l.toBuy)} (${l.toBuy})`).join("\n");
}

// ---------- one section per expansion ----------
const COLUMNS = [
  { key: "order",    label: "Provisioner" },
  { key: "tabName",  label: "Tab", left: true },
  { key: "itemName", label: "Cheapest item", left: true },
  { key: "cost",     label: "Per trade" },
  { key: "tokens",   label: "Tokens" },
  { key: "perToken", label: "Per token" },
  { key: "weekly",   label: "Tokens / week" },
];

function expansions() {
  const want = $("region").value;
  return [...new Set(PV_VENDORS.map((v) => v.region))].filter((r) => !want || r === want);
}

function sortRows(rows) {
  const { key, asc } = state.sort;
  return [...rows].sort((a, b) => {
    const x = a[key], y = b[key];
    const cmp = typeof x === "string" ? x.localeCompare(y) || a.order - b.order : (isFinite(x) ? x : 1e18) - (isFinite(y) ? y : 1e18) || a.order - b.order;
    return asc ? cmp : -cmp;
  });
}

function tabTable(rows) {
  const { key, asc } = state.sort;
  const grouped = key === "order";
  const bestVal = Math.min(...rows.map((r) => r.perToken).filter(isFinite));
  const head = COLUMNS.map((c) =>
    `<th data-key="${c.key}" class="${c.left ? "left " : ""}${c.key === key ? "sorted" + (asc ? " asc" : "") : ""}">${c.label}</th>`).join("");
  let lastVendor = null;
  const body = sortRows(rows).map((r) => {
    const v = r.vendor;
    const same = grouped && lastVendor === r.vi;
    lastVendor = r.vi;
    const limit = v.limit === "day" ? "1 trade/day for this provisioner" : "7 trades/week for this tab";
    const open = state.open.has(r.key);
    const cls = [open ? "selected" : "", r.perToken === bestVal ? "best" : "", same ? "same" : ""].join(" ");
    const bestCell = r.best ? itemCell(r.best.id, optionTags(r.best), r.best.qty) : `<span class="note">No priced option</span>`;
    let html = `<tr data-key="${r.key}" class="${cls}">
      <td>${same ? "" : `<strong>${esc(v.map)}</strong><span class="from">${esc(v.npc)} · ${esc(v.wp)}</span>`}</td>
      <td class="left">${esc(r.tabName)}<span class="from">${limit}</span></td>
      <td class="left">${bestCell}</td>
      <td>${coins(r.cost)}</td>
      <td>${r.tokens}</td>
      <td><strong>${coins(r.perToken)}</strong></td>
      <td>${r.weekly === Infinity ? "no limit" : r.weekly || "—"}</td>
    </tr>`;
    if (open) html += `<tr class="detail"><td colspan="7">${optionsTable(r)}</td></tr>`;
    return html;
  }).join("");
  return `<div class="scroll"><table class="tabs">${`<thead><tr>${head}</tr></thead>`}<tbody>${body}</tbody></table></div>`;
}

function optionsTable(r) {
  const rows = [...r.options].sort(perTokenSort).map((o) => `<tr class="${r.best && o.id === r.best.id ? "best" : ""}">
      <td>${itemCell(o.id, optionTags(o), o.qty)}</td>
      <td>${coins(o.cost)}</td>
      <td>${coins(o.perToken)}</td>
    </tr>`).join("");
  return `<table class="inner"><thead><tr><th>Item</th><th>Per trade</th><th>Per token</th></tr></thead><tbody>${rows}</tbody></table>`;
}

// All 10 daily-rotation materials side by side with this expansion's cheapest weapon/armor trade.
function rotationTable(region, rows, resolver) {
  const daily = PV_VENDORS.filter((v) => v.region === region && v.daily);
  if (!daily.length) return "";
  const mats = PV_ROTATION.map(([id, qty]) => ({ ...priceOption(resolver, [id, qty, "", 0], 1), kind: "mat" }));
  const gear = rows.filter((r) => r.vendor.daily && r.best).sort(perTokenSort)[0];
  const all = [...mats];
  if (gear) all.push({ ...gear.best, kind: "gear", where: gear.vendor });
  all.sort(perTokenSort);
  const body = all.map((o) => o.kind === "gear"
    ? `<tr class="ref"><td>${itemCell(o.id, `cheapest weapon/armor · ${esc(o.where.map)}, ${esc(o.where.npc)}`, o.qty)}</td>
        <td>${coins(o.cost)}</td><td>${o.tokens}</td><td><strong>${coins(o.perToken)}</strong></td></tr>`
    : `<tr><td>${itemCell(o.id, HOW[o.how] || "", o.qty)}</td>
        <td>${coins(o.cost)}</td><td>1</td><td><strong>${coins(o.perToken)}</strong></td></tr>`).join("");
  const npcs = [...new Set(daily.map((v) => `${v.npc.replace(/ \(.*\)$/, "")} (${v.map})`))];
  return `
    <h3 class="sub-head">Daily-rotation materials</h3>
    <p class="note">Each of these provisioners offers 3 of the 10 materials per day: ${esc(npcs.join(", "))}.
      Any trade, material or ${region === "Janthir Wilds" ? "armor/weapon" : "weapon"}, uses up that provisioner's one trade for the day — a material gives 1 token, gear gives 5.</p>
    <div class="scroll"><table class="rotation">
      <thead><tr><th>Item</th><th>Per trade</th><th>Tokens</th><th>Per token</th></tr></thead>
      <tbody>${body}</tbody>
    </table></div>`;
}

// Every tab's cheapest option at its full weekly limit (excluding unlimited Research Note trades).
function weekPicks(rows) {
  return rows.filter((r) => r.best && isFinite(r.trades)).map((r) => ({ row: r, o: r.best, trades: r.trades }));
}

function renderSections() {
  const resolver = makeResolver();
  const all = computeRows(resolver);
  const q = $("search").value.trim().toLowerCase();
  const match = (r) => !q || [r.vendor.map, r.vendor.npc, r.tabName, r.vendor.wp, ...r.options.map((o) => nameOf(o.id))]
    .some((s) => s.toLowerCase().includes(q));

  $("sections").innerHTML = expansions().map((region) => {
    const rows = all.filter((r) => r.region === region);
    const shown = rows.filter(match);
    const picks = weekPicks(rows);
    const list = shopping(picks, resolver);
    const tokens = picks.reduce((s, p) => s + p.trades * p.o.tokens, 0);
    const trades = picks.reduce((s, p) => s + p.trades, 0);
    const open = state.openWeek.has(region);
    return `<section class="panel" data-region="${esc(region)}">
      <div class="table-head">
        <h2>${esc(region)}</h2>
        <span class="recipe">${tokens ? `Every tab, every week: <strong>${tokens}</strong> tokens from ${trades} trades for <strong>${coins(list.total)}</strong> (${coins(list.total / tokens)} per token)` : "No priced trades"}</span>
      </div>
      ${shown.length ? tabTable(shown) : `<p class="note">No tabs match the search.</p>`}
      ${rotationTable(region, rows, resolver)}
      ${tokens ? `<details class="steps week" data-region="${esc(region)}" ${open ? "open" : ""}>
        <summary>What to craft and buy for every ${esc(region)} tab this week</summary>
        <button type="button" class="secondary small copy" data-region="${esc(region)}">Copy shopping list</button>
        ${shoppingHtml(list)}
      </details>` : ""}
    </section>`;
  }).join("");
}

// ---------- plan for N tokens across the selected expansions ----------
// Greedy, cheapest per token first, within the limits: 7 per tab (weekly tabs), 7 per provisioner (daily ones).
// Rotation materials are left out: which 3 are on offer changes daily.
function buildPlan() {
  const wanted = Math.max(0, Math.floor(Number($("tokens").value) || 0));
  if (!wanted) return null;
  const resolver = makeResolver();
  const regions = new Set(expansions());
  const cands = [];
  for (const r of computeRows(resolver)) {
    if (!regions.has(r.region)) continue;
    for (const o of r.options) {
      if (!isFinite(o.cost)) continue;
      const group = o.free ? "free:" + o.id : r.vendor.limit === "day" ? "v" + r.vi : "t" + r.key;
      cands.push({ row: r, o, group, cap: o.free ? Infinity : TRADES_PER_WEEK });
    }
  }
  cands.sort((a, b) => a.o.perToken - b.o.perToken);
  const used = new Map();
  const picks = [];
  let got = 0;
  for (const c of cands) {
    if (got >= wanted) break;
    const left = c.cap - (used.get(c.group) || 0);
    if (left <= 0) continue;
    const n = Math.min(left, Math.ceil((wanted - got) / c.o.tokens));
    used.set(c.group, (used.get(c.group) || 0) + n);
    got += n * c.o.tokens;
    picks.push({ ...c, trades: n });
  }
  return { wanted, got, picks, list: shopping(picks, resolver) };
}

function renderPlan() {
  const out = $("plan");
  const plan = buildPlan();
  if (!plan) { out.innerHTML = `<p class="note">Enter how many tokens you want.</p>`; return; }
  if (!plan.picks.length) { out.innerHTML = `<p class="note">No priced trades in the selected expansion.</p>`; return; }
  const trades = plan.picks.map((p) => `<tr>
      <td><strong>${esc(p.row.vendor.map)}</strong><span class="from">${esc(p.row.region)} · ${esc(p.row.vendor.npc)} · ${esc(p.row.tabName)}</span></td>
      <td class="left">${itemCell(p.o.id, optionTags(p.o), p.o.qty)}</td>
      <td>${p.trades}</td>
      <td>${p.trades * p.o.tokens}</td>
      <td>${coins(p.o.perToken)}</td>
      <td>${coins(p.o.cost * p.trades)}</td>
    </tr>`).join("");
  const short = plan.got < plan.wanted ? `<strong>Only ${plan.got.toLocaleString()} tokens fit in one week</strong> in the selected expansion. ` : "";
  out.innerHTML = `
    <p class="note">${short}${plan.picks.reduce((s, p) => s + p.trades, 0)} trades for <strong>${plan.got.toLocaleString()}</strong> Provisioner Tokens
      costing <strong>${coins(plan.list.total)}</strong> (${coins(plan.list.total / plan.got)} per token).
      ${$("useStorage").checked && !state.account ? "Add an API key to subtract what's in storage." : ""}</p>
    <div class="scroll"><table>
      <thead><tr><th>Provisioner</th><th class="left">Trade</th><th>Trades</th><th>Tokens</th><th>Per token</th><th>Cost</th></tr></thead>
      <tbody>${trades}</tbody>
    </table></div>
    <h3 class="sub-head">Shopping list</h3>
    ${shoppingHtml(plan.list)}`;
}

function copyText(btn, text) {
  if (!text) return;
  const label = btn.textContent;
  navigator.clipboard?.writeText(text).then(
    () => { btn.textContent = "Copied"; setTimeout(() => (btn.textContent = label), 1500); },
    () => {}
  );
}

// ---------- account ----------
function renderAccount(error) {
  const info = $("accountInfo");
  $("apiKey").value = state.apiKey || "";
  if (error) { info.innerHTML = `<span class="status error">${esc(error)}</span>`; return; }
  if (!state.account) { info.textContent = state.apiKey ? "Loading…" : "No key set."; return; }
  info.innerHTML = `<div class="account-stats"><span>Provisioner Tokens: <strong>${state.account.tokens.toLocaleString()}</strong></span>
    <span>Research Notes: <strong>${state.account.notes.toLocaleString()}</strong></span></div>`;
}

function setStatus(text, isError) {
  const el = $("status");
  el.textContent = text;
  el.classList.toggle("error", !!isError);
}

function render() {
  renderSections();
  renderPlan();
}

async function refresh() {
  const btn = $("refresh");
  btn.disabled = true;
  setStatus("Loading prices…");
  try {
    if (!Object.keys(state.items).length) await loadItems();
    await loadPrices();
    setStatus("Updated " + state.updated.toLocaleTimeString());
  } catch (e) {
    setStatus("Price load failed: " + e.message, true);
  }
  try { await loadAccount(); renderAccount(); }
  catch (e) { state.account = null; renderAccount("Account load failed: " + e.message); }
  render();
  btn.disabled = false;
}

function init() {
  const regions = [...new Set(PV_VENDORS.map((v) => v.region))];
  $("region").innerHTML += regions.map((r) => `<option>${esc(r)}</option>`).join("");

  const fields = ["buyMode", "tradeSource", "intermediates", "region", "tokens", "useStorage", "noteValue"];
  const prefs = load("pv.prefs", {});
  for (const id of fields) {
    if (prefs[id] == null) continue;
    if ($(id).type === "checkbox") $(id).checked = prefs[id]; else $(id).value = prefs[id];
  }
  if (![...$("region").options].some((o) => o.value === $("region").value)) $("region").value = "";
  const savePrefs = () => save("pv.prefs", Object.fromEntries(fields.map((id) =>
    [id, $(id).type === "checkbox" ? $(id).checked : $(id).value])));
  for (const id of fields) $(id).addEventListener("input", () => { savePrefs(); render(); });
  $("search").addEventListener("input", renderSections);

  const sections = $("sections");
  sections.addEventListener("click", (ev) => {
    const copy = ev.target.closest("button.copy");
    if (copy) {
      const rows = computeRows().filter((r) => r.region === copy.dataset.region);
      copyText(copy, shoppingText(shopping(weekPicks(rows), makeResolver())));
      return;
    }
    const th = ev.target.closest("table.tabs th[data-key]");
    if (th) {
      const key = th.dataset.key;
      state.sort = { key, asc: state.sort.key === key ? !state.sort.asc : !["tokens", "weekly"].includes(key) };
      renderSections();
      return;
    }
    const tr = ev.target.closest("table.tabs tr[data-key]");
    if (!tr) return;
    const k = tr.dataset.key;
    if (state.open.has(k)) state.open.delete(k); else state.open.add(k);
    renderSections();
  });
  sections.addEventListener("toggle", (ev) => {
    const d = ev.target;
    if (!d.classList?.contains("week")) return;
    if (d.open) state.openWeek.add(d.dataset.region); else state.openWeek.delete(d.dataset.region);
  }, true);

  $("refresh").onclick = refresh;
  $("copyPlan").onclick = () => { const p = buildPlan(); if (p) copyText($("copyPlan"), shoppingText(p.list)); };

  $("saveKey").onclick = async () => {
    state.apiKey = $("apiKey").value.trim();
    save("apiKey", state.apiKey);
    state.account = null;
    renderAccount();
    try { await loadAccount(); renderAccount(); }
    catch (e) { state.account = null; renderAccount("Account load failed: " + e.message); }
    render();
  };
  $("clearKey").onclick = () => {
    state.apiKey = ""; state.account = null;
    save("apiKey", "");
    renderAccount(); render();
  };

  renderAccount();
  refresh();
  setInterval(refresh, 5 * 60 * 1000);
}

init();
