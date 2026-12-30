"use strict";

const API = "https://api.guildwars2.com/v2";
const CLOVER = 19675, COIN = 19976, ECTO = 19721, OBSIDIAN = 19925, CRYSTAL = 20799, STONE = 20796;
const SPIRIT_SHARD = 23, KARMA = 2, LAUREL = 3, VOLATILE = 45; // wallet currency ids
const SHARDS_PER_STONE = 0.1;   // Miyani: 10 Philosopher's Stones per spirit shard
const SHARDS_PER_CRYSTAL = 0.6; // Miyani: 5 Mystic Crystals for 3 spirit shards
const STONES_PER_FORGE = 6;     // 1-clover recipe; the 10-clover recipe uses 10 crystals = the same 6 shards per clover-forge

// Results of one 1-clover forge. n = times seen in the wiki drop research (1× and 10× tables combined),
// qty = average amount per result. Items within a group are equally likely.
const OUTCOMES = [
  { key: "clover",   label: "Mystic Clover",            items: [CLOVER], qty: 1, n: 2867 },
  { key: "fine",     label: "T6 fine material",         items: [24295, 24358, 24351, 24277, 24357, 24289, 24300, 24283], qty: 3, range: "2–4", n: 4240 },
  { key: "refined",  label: "T6 refined material",      items: [19746, 19685, 19737, 19712], qty: 2, range: "1–3", n: 1906 },
  { key: "lodestone",label: "Lodestone",                items: [24340, 24330, 24325], qty: 1, n: 256 },
  { key: "putrid",   label: "Pile of Putrid Essence",   items: [24335], qty: 1, n: 68 },
  { key: "treasure", label: "Hidden Treasure",          items: [9267], qty: 1, n: 104 },
  { key: "ecto",     label: "Glob of Ectoplasm",        items: [ECTO], qty: 2, n: 119, reuse: true },
  { key: "coin",     label: "Mystic Coin",              items: [COIN], qty: 5, n: 115, reuse: true },
  { key: "obsidian", label: "Obsidian Shard",           items: [OBSIDIAN], qty: 2, n: 111, reuse: true },
  { key: "crystal",  label: "Mystic Crystal",           items: [CRYSTAL], qty: 2, n: 113, reuse: true },
];
const SAMPLE = OUTCOMES.reduce((s, o) => s + o.n, 0);
const DEFAULT_RATES = {
  cloverPct: +(OUTCOMES[0].n / SAMPLE * 100).toFixed(2),
  fineQty: 3,
  refinedQty: 2,
};
const OBSIDIAN_SOURCES = {
  karma:     { costs: [["karma", 2100]] },
  laurel:    { costs: [["laurel", 1]] },
  magic:     { costs: [["volatile", 100]], copper: 96 },
  aurillium: { costs: [["map currency (HoT)", 25], ["karma", 1050]] },
};
const CURRENCY_LABEL = { karma: "Karma", laurel: "Laurels", volatile: "Volatile Magic" };

const state = {
  items: {},
  prices: {},
  rates: { ...DEFAULT_RATES, ...load("clover.rates", {}) },
  apiKey: load("apiKey", ""),
  account: null,
  updated: null,
};

const $ = (id) => document.getElementById(id);

// ---------- storage ----------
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
  if (!res.ok) {
    let msg = res.status + " " + res.statusText;
    try { const body = await res.json(); if (body.text) msg = body.text; } catch { /* ignore */ }
    throw new Error(msg);
  }
  return res.json();
}
function allIds() {
  return [...new Set([STONE, ...OUTCOMES.flatMap((o) => o.items)])];
}
async function loadItems() {
  const items = await getJSON("/items?ids=" + allIds().join(",") + "&lang=en");
  for (const it of items) state.items[it.id] = { name: it.name, icon: it.icon };
}
async function loadPrices() {
  const prices = await getJSON("/commerce/prices?ids=" + allIds().join(","));
  for (const p of prices) state.prices[p.id] = { buy: p.buys.unit_price, sell: p.sells.unit_price };
  state.updated = new Date();
}
async function loadAccount() {
  if (!state.apiKey) { state.account = null; return; }
  const [materials, wallet] = await Promise.all([
    getJSON("/account/materials", state.apiKey),
    getJSON("/account/wallet", state.apiKey),
  ]);
  const mats = {};
  for (const m of materials) mats[m.id] = (mats[m.id] || 0) + m.count;
  const cur = {};
  for (const w of wallet) cur[w.id] = w.value;
  state.account = { mats, wallet: cur };
}

// ---------- math ----------
function tp(id, mode) {
  const p = state.prices[id];
  const v = p ? (mode === "buy" ? p.buy : p.sell) : 0;
  return v || NaN;
}
const feeMult = () => ($("fees").checked ? 0.85 : 1);
const sellValue = (id) => tp(id, $("sellMode").value) * feeMult();
const buyCost = (id) => tp(id, $("buyMode").value);
const shardCopper = () => Math.max(0, +$("shardValue").value || 0);
function obsidianCopper() {
  const src = OBSIDIAN_SOURCES[$("obsidian").value];
  return (src.copper || 0) + Math.max(0, +$("obsidianValue").value || 0);
}

// Chance per forge of each result, with the clover chance from the settings and the rest scaled to fit.
function chances() {
  const p = Math.min(0.99, Math.max(0.01, (+state.rates.cloverPct || DEFAULT_RATES.cloverPct) / 100));
  const restN = SAMPLE - OUTCOMES[0].n;
  const qty = { fine: +state.rates.fineQty || 0, refined: +state.rates.refinedQty || 0 };
  return OUTCOMES.map((o) => ({
    ...o,
    qty: qty[o.key] ?? o.qty,
    chance: o.key === "clover" ? p : (o.n / restN) * (1 - p),
  }));
}

// Everything per forge (1-clover recipe; the 10× recipe is exactly ten of these).
function model() {
  const outs = chances();
  const p = outs[0].chance;
  const back = Object.fromEntries(outs.filter((o) => o.reuse).map((o) => [o.key, o.chance * o.qty]));
  const inputs = [
    { key: "coin", id: COIN, gross: 1, back: back.coin, unit: buyCost(COIN), gold: true },
    { key: "ecto", id: ECTO, gross: 1, back: back.ecto, unit: buyCost(ECTO), gold: true },
    { key: "obsidian", id: OBSIDIAN, gross: 1, back: back.obsidian, unit: obsidianCopper() },
    // Philosopher's Stones / Mystic Crystals, counted in spirit shards. Returned crystals count at their shard price.
    { key: "shards", id: STONE, gross: STONES_PER_FORGE * SHARDS_PER_STONE, back: back.crystal * SHARDS_PER_CRYSTAL, unit: shardCopper() },
  ].map((r) => ({ ...r, net: r.gross - r.back }));

  const side = [];
  for (const o of outs) {
    if (o.key === "clover" || o.reuse) continue;
    const each = o.chance / o.items.length;
    for (const id of o.items) side.push({ group: o, id, chance: each, qty: o.qty, amount: each * o.qty, unit: sellValue(id) });
  }
  const val = (r) => (isFinite(r.unit) ? r.unit : 0);
  const netGold = inputs.reduce((s, r) => s + r.net * val(r), 0);
  const sideGold = side.reduce((s, r) => s + r.amount * val(r), 0);
  return { p, outs, inputs, side, netGold, sideGold, missing: side.some((r) => !isFinite(r.unit)) || inputs.some((r) => r.gold && !isFinite(r.unit)) };
}

// Smallest number of trials so that P(Binomial(trials, p) >= k) >= conf.
function trialsFor(k, p, conf) {
  if (k <= 0) return 0;
  for (let n = k; n < k * 200 / p; n++) {
    // P(X < k) = sum_{j<k} C(n,j) p^j (1-p)^(n-j), in log space
    let logPmf = n * Math.log1p(-p), below = Math.exp(logPmf);
    for (let j = 1; j < k; j++) {
      logPmf += Math.log((n - j + 1) / j) + Math.log(p) - Math.log1p(-p);
      below += Math.exp(logPmf);
    }
    if (1 - below >= conf) return n;
  }
  return Math.ceil(k / p);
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
const num = (v, d = 2) => (isFinite(v) ? v.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }) : "—");
const int = (v) => Math.ceil(v - 1e-9).toLocaleString();
const pct = (v) => (v * 100).toFixed(v < 0.01 ? 2 : 1) + "%";
const nameOf = (id) => state.items[id]?.name || (id === STONE ? "Philosopher's Stone" : "#" + id);
function itemCell(id, label, sub) {
  const it = state.items[id] || {};
  return `<div class="mat">${it.icon ? `<img src="${esc(it.icon)}" alt="" loading="lazy">` : ""}<div>${esc(label || nameOf(id))}${sub ? `<span class="from">${sub}</span>` : ""}</div></div>`;
}
function obsidianCurrency(n) {
  const src = OBSIDIAN_SOURCES[$("obsidian").value];
  const parts = src.costs.map(([c, v]) => `${Math.round(v * n).toLocaleString()} ${CURRENCY_LABEL[c] || c}`);
  if (src.copper) parts.push(coins(src.copper * n));
  return parts.join(" + ");
}

// ---------- rendering ----------
function renderSummary(m) {
  const per = 1 / m.p;
  const t6 = m.side.filter((r) => r.group.key === "fine" || r.group.key === "refined");
  const t6Count = t6.reduce((s, r) => s + r.amount, 0) * per;
  const t6Value = t6.reduce((s, r) => s + r.amount * (r.unit || 0), 0) * per;
  const inp = Object.fromEntries(m.inputs.map((r) => [r.key, r]));
  const goldIn = (inp.coin.net * (inp.coin.unit || 0) + inp.ecto.net * (inp.ecto.unit || 0)) * per;
  const bound = [
    `${num(inp.obsidian.net * per)} Obsidian Shards (${obsidianCurrency(inp.obsidian.net * per)})`,
    `${num(inp.shards.net * per)} Spirit Shards`,
  ];
  $("recipeLine").textContent = `Clover chance ${pct(m.p)} per forge, so ${num(per)} forges per clover.`;
  $("summary").innerHTML = `
    <div class="card"><span class="label">Coins and ectos per clover</span><strong>${num(inp.coin.net * per)} + ${num(inp.ecto.net * per)}</strong>
      <span class="from">net of what misses give back · ${coins(goldIn)}</span></div>
    <div class="card"><span class="label">Plus account-bound</span><strong>${bound.join("<br>")}</strong></div>
    <div class="card"><span class="label">T6 materials from misses</span><strong>${num(t6Count)} per clover</strong>
      <span class="from">worth ${coins(t6Value)} after sale · all side results ${coins(m.sideGold * per)}</span></div>
    <div class="card hl"><span class="label">Gold per clover after selling side results</span><strong>${coins((m.netGold - m.sideGold) * per)}</strong>
      <span class="from">${coins(m.netGold * per)} spent − ${coins(m.sideGold * per)} back${shardCopper() || +$("obsidianValue").value ? "" : " · shards and obsidian at 0 gold"}</span></div>`;
}

function renderInputs(m) {
  const per = 1 / m.p;
  const unitCell = (r) => {
    if (r.key === "shards") return shardCopper() ? coins(r.unit) : `<span class="from inline">not valued</span>`;
    if (r.key === "obsidian") return r.unit ? coins(r.unit) : `<span class="from inline">${esc(obsidianCurrency(1).replace(/<[^>]+>/g, ""))}</span>`;
    return coins(r.unit);
  };
  const label = {
    coin: [COIN, "Mystic Coin"],
    ecto: [ECTO, "Glob of Ectoplasm"],
    obsidian: [OBSIDIAN, "Obsidian Shard"],
    shards: [STONE, "Spirit Shards", "for 6 Philosopher's Stones a forge; returned Mystic Crystals at 0.6 shards each"],
  };
  const rows = m.inputs.map((r) => {
    const [id, name, sub] = label[r.key];
    return `<tr><td>${itemCell(id, name, sub)}</td><td>${num(r.gross * per)}</td><td>${num(r.back * per)}</td><td><strong>${num(r.net * per)}</strong></td>
      <td>${unitCell(r)}</td><td>${r.unit ? coins(r.net * per * r.unit) : "—"}</td></tr>`;
  }).join("");
  $("inputs").innerHTML = `<thead><tr><th>Material</th><th>Put in</th><th>Returned</th><th>Net</th><th>Each</th><th>Net cost</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td colspan="5">Gold per clover</td><td>${coins(m.netGold * per)}</td></tr></tfoot>`;
}

function renderOutcomes(m) {
  const per = 1 / m.p;
  let body = "";
  for (const o of m.outs) {
    if (o.key === "clover" || o.reuse) continue;
    const rows = m.side.filter((r) => r.group === o);
    const amount = rows.reduce((s, r) => s + r.amount, 0) * per;
    const value = rows.reduce((s, r) => s + r.amount * (r.unit || 0), 0) * per;
    const qty = o.range ? `${num(o.qty, 1)} avg (${o.range})` : o.qty;
    if (rows.length === 1) {
      const r = rows[0];
      body += `<tr><td>${itemCell(r.id)}</td><td>${pct(o.chance)}</td><td>${qty}</td><td>${num(amount)}</td><td>${coins(r.unit)}</td><td>${coins(value)}</td></tr>`;
      continue;
    }
    body += `<tr class="grp"><td>${esc(o.label)} <span class="from inline">one of ${rows.length}</span></td><td>${pct(o.chance)}</td><td>${qty}</td><td>${num(amount)}</td><td></td><td>${coins(value)}</td></tr>`;
    body += rows.map((r) => `<tr><td>${itemCell(r.id)}</td><td>${pct(r.chance)}</td><td></td><td>${num(r.amount * per)}</td>
      <td>${coins(r.unit)}</td><td>${coins(r.amount * per * r.unit)}</td></tr>`).join("");
  }
  const plural = { ecto: "Globs of Ectoplasm", coin: "Mystic Coins", obsidian: "Obsidian Shards", crystal: "Mystic Crystals" };
  const back = m.outs.filter((o) => o.reuse).map((o) => `${o.qty} ${plural[o.key]} (${pct(o.chance)})`).join(", ");
  $("outcomes").innerHTML = `<thead><tr><th>Result</th><th>Chance / forge</th><th>Amount</th><th>Per clover</th><th>Each (after fees)</th><th>Value per clover</th></tr></thead>
    <tbody>${body}</tbody>
    <tfoot><tr><td colspan="5">Side results per clover</td><td>${coins(m.sideGold * per)}</td></tr>
    <tr><td colspan="6" class="left note">Also: ${esc(back)} — counted as returned ingredients.</td></tr></tfoot>`;
}

function buildPlan(m) {
  const per10 = +$("recipe").value === 10;
  const conf = +$("confidence").value;
  const acc = $("useStorage").checked ? state.account : null;
  const have = acc ? acc.mats[CLOVER] || 0 : 0;
  const want = Math.max(0, Math.floor(+$("target").value || 0) - have);
  const unit = per10 ? 10 : 1;
  const forges = trialsFor(Math.ceil(want / unit), m.p, conf) * unit; // in 1-clover forge equivalents
  const expected = want / m.p;
  const inp = Object.fromEntries(m.inputs.map((r) => [r.key, r]));
  // Returns can only be reused once they've come out, so keep a full forge's worth on top of the net need.
  const need = (r) => Math.max(0, forges * r.net + (r.back > 0 ? unit * r.gross : 0));
  const lines = [
    { id: COIN, name: "Mystic Coin", amount: need(inp.coin), own: acc ? acc.mats[COIN] || 0 : 0, unit: inp.coin.unit, tp: true },
    { id: ECTO, name: "Glob of Ectoplasm", amount: need(inp.ecto), own: acc ? acc.mats[ECTO] || 0 : 0, unit: inp.ecto.unit, tp: true },
    { id: OBSIDIAN, name: "Obsidian Shard", amount: need(inp.obsidian), own: acc ? acc.mats[OBSIDIAN] || 0 : 0, unit: inp.obsidian.unit },
    { id: STONE, name: "Spirit Shards", amount: need(inp.shards), own: acc ? acc.wallet[SPIRIT_SHARD] || 0 : 0, unit: inp.shards.unit },
  ].map((l) => ({ ...l, amount: Math.ceil(l.amount), buy: Math.max(0, Math.ceil(l.amount) - l.own) }));
  return { want, have, unit, forges, expected, conf, lines };
}

function renderPlan(m) {
  const plan = buildPlan(m);
  if (!plan.want) {
    $("plan").innerHTML = `<p class="note">${plan.have ? `You already have ${plan.have.toLocaleString()} clovers.` : "Enter how many clovers you want."}</p>`;
    return;
  }
  const recipeN = plan.forges / plan.unit;
  const head = `<p>${plan.have ? `${plan.have.toLocaleString()} in storage, so ${plan.want.toLocaleString()} to forge. ` : ""}
    On average that's <strong>${num(plan.expected, 0)}</strong> forges; to be ${Math.round(plan.conf * 100)}% sure of getting
    ${plan.want.toLocaleString()}, plan for <strong>${recipeN.toLocaleString()}</strong> ${plan.unit === 10 ? "10× forges (" + plan.forges.toLocaleString() + " clover-forges)" : "forges"}.
    Leftovers carry over to the next batch.</p>`;
  const rows = plan.lines.map((l) => {
    const isShard = l.id === STONE;
    const each = l.tp ? coins(l.unit) : l.unit ? coins(l.unit) : `<span class="from inline">${isShard ? "Miyani" : esc(obsidianCurrency(1).replace(/<[^>]+>/g, ""))}</span>`;
    const buyCell = l.id === OBSIDIAN && l.buy ? `${l.buy.toLocaleString()}<span class="from">${obsidianCurrency(l.buy)}</span>` : l.buy.toLocaleString();
    return `<tr><td>${itemCell(l.id, l.name)}</td><td>${l.amount.toLocaleString()}</td><td>${state.account && $("useStorage").checked ? l.own.toLocaleString() : "—"}</td>
      <td><strong>${buyCell}</strong></td><td>${each}</td><td>${l.unit ? coins(l.buy * l.unit) : "—"}</td></tr>`;
  }).join("");
  const total = plan.lines.reduce((s, l) => s + (l.unit ? l.buy * l.unit : 0), 0);
  const misses = plan.forges * (1 - m.p);
  const side = m.outs.filter((o) => o.key === "fine" || o.key === "refined" || o.key === "lodestone")
    .map((o) => `${num(misses * o.chance / (1 - m.p) * o.qty, 0)} ${o.label}s`).join(", ");
  $("plan").innerHTML = head + `<div class="scroll"><table>
    <thead><tr><th>Material</th><th>Needed</th><th>In storage</th><th>To get</th><th>Each</th><th>Cost</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td colspan="5">Gold to spend</td><td>${coins(total)}</td></tr></tfoot></table></div>
    <p class="note">Includes one extra forge's worth up front, since returned coins, ectos and obsidian only come back as you go.
    Side results over ${plan.forges.toLocaleString()} forges: about ${side}, worth ${coins(m.sideGold * plan.forges)} after sale.</p>`;
  state.lastPlan = plan;
}

function copyPlan() {
  const plan = state.lastPlan;
  if (!plan) return;
  const text = plan.lines.filter((l) => l.buy).map((l) => `${l.buy} ${l.name}`).join("\n");
  navigator.clipboard.writeText(text).then(() => setStatus("Shopping list copied"), () => setStatus("Copy failed", true));
}

function renderAccount(error) {
  const info = $("accountInfo");
  $("apiKey").value = state.apiKey || "";
  if (error) { info.innerHTML = `<span class="status error">${esc(error)}</span>`; return; }
  if (!state.account) { info.textContent = state.apiKey ? "Loading…" : "No key set."; return; }
  const a = state.account;
  const stat = (label, v) => `<span>${label}: <strong>${(v || 0).toLocaleString()}</strong></span>`;
  info.innerHTML = `<div class="account-stats">
    ${stat("Mystic Clovers", a.mats[CLOVER])}${stat("Mystic Coins", a.mats[COIN])}${stat("Ectoplasm", a.mats[ECTO])}
    ${stat("Obsidian Shards", a.mats[OBSIDIAN])}${stat("Spirit Shards", a.wallet[SPIRIT_SHARD])}${stat("Karma", a.wallet[KARMA])}
    ${stat("Laurels", a.wallet[LAUREL])}${stat("Volatile Magic", a.wallet[VOLATILE])}</div>
    <p class="note">Only material storage and wallet are counted, not bank or bags.</p>`;
}

function render() {
  const m = model();
  renderSummary(m);
  renderInputs(m);
  renderOutcomes(m);
  renderPlan(m);
}

function setStatus(text, isError) {
  const el = $("status");
  el.textContent = text;
  el.classList.toggle("error", !!isError);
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
  try {
    await loadAccount();
    renderAccount();
  } catch (e) {
    state.account = null;
    renderAccount("Account load failed: " + e.message);
  }
  render();
  btn.disabled = false;
}

function init() {
  $("sampleSize").textContent = SAMPLE.toLocaleString();
  const fields = ["buyMode", "sellMode", "obsidian", "fees", "target", "recipe", "confidence", "useStorage", "shardValue", "obsidianValue"];
  const prefs = load("clover.prefs", {});
  for (const id of fields) {
    if (prefs[id] == null) continue;
    if ($(id).type === "checkbox") $(id).checked = prefs[id]; else $(id).value = prefs[id];
  }
  const savePrefs = () => save("clover.prefs", Object.fromEntries(fields.map((id) => [id, $(id).type === "checkbox" ? $(id).checked : $(id).value])));
  for (const id of fields) $(id).addEventListener("input", () => { savePrefs(); render(); });

  const rateFields = Object.keys(DEFAULT_RATES);
  const showRates = () => { for (const k of rateFields) $(k).value = state.rates[k]; };
  showRates();
  for (const k of rateFields) {
    $(k).addEventListener("input", () => {
      const v = parseFloat($(k).value);
      if (!isFinite(v)) return;
      state.rates[k] = v;
      save("clover.rates", state.rates);
      render();
    });
  }
  $("resetRates").onclick = () => { state.rates = { ...DEFAULT_RATES }; save("clover.rates", state.rates); showRates(); render(); };

  $("refresh").onclick = refresh;
  $("copyPlan").onclick = copyPlan;
  $("saveKey").onclick = () => {
    state.apiKey = $("apiKey").value.trim();
    save("apiKey", state.apiKey);
    renderAccount();
    refresh();
  };
  $("clearKey").onclick = () => {
    state.apiKey = "";
    state.account = null;
    save("apiKey", "");
    renderAccount();
    render();
  };

  renderAccount();
  render();
  refresh();
}

init();
