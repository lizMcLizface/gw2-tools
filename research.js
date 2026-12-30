"use strict";

const API = "https://api.guildwars2.com/v2";
const RESEARCH_NOTE = 61; // wallet currency id
const STACK = 250;

// Master craftsman / master chef coin prices (copper each). Used when cheaper than the TP.
const VENDOR = {
  12153: 8, 12156: 8, 12136: 8, 12155: 8, 12324: 8, 12151: 8, 12158: 8, 12271: 8, 12157: 8, // chef basics
  76839: 56,   // Milling Basin
  19704: 8,    // Lump of Tin
  19750: 16,   // Lump of Coal
  19924: 48,   // Lump of Primordium
  19792: 8, 19789: 16, 19794: 24, 19793: 32, 19791: 48, 19790: 64, // Spools of thread
  46747: 150,  // Thermocatalytic Reagent
};

// Account-bound cooking ingredients sold for karma.
const KARMA = new Set([12152, 12240, 12338, 12252, 12137, 12159, 12517, 12515, 12249, 12328, 12141, 12145, 12337]);

const DISCIPLINES = ["Armorsmith", "Artificer", "Chef", "Huntsman", "Jeweler", "Leatherworker", "Tailor", "Weaponsmith"];

const COLUMNS = [
  { key: "name",     label: "Item" },
  { key: "notes",    label: "Avg notes" },
  { key: "craft",    label: "Craft cost" },
  { key: "craftPer", label: "Per note (craft)" },
  { key: "tp",       label: "TP price" },
  { key: "tpPer",    label: "Per note (TP + kit)" },
  { key: "best",     label: "Best per note" },
];

const state = {
  items: {},     // id -> {name, icon, rarity}
  prices: {},    // id -> {buy, sell}
  apiKey: load("apiKey", ""),
  account: null, // {materials, notes}
  sort: { key: "best", asc: true },
  planId: load("rn.planId", null),
  updated: null,
};

const $ = (id) => document.getElementById(id);

// ---------- storage (shares the ssc.* namespace with the shard page) ----------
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
  if (res.status === 404 && path.includes("ids=")) return []; // none of the ids exist on this endpoint
  if (!res.ok) {
    let msg = res.status + " " + res.statusText;
    try { const body = await res.json(); if (body.text) msg = body.text; } catch { /* ignore */ }
    throw new Error(msg);
  }
  return res.json();
}

function allIds() {
  const ids = new Set(RN_ITEMS.map(([id]) => id));
  for (const [out, r] of Object.entries(RN_RECIPES)) {
    ids.add(Number(out));
    for (const [id] of r[1]) if (typeof id === "number") ids.add(id);
  }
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
    state.items[it.id] = { name: it.name, icon: it.icon, rarity: it.rarity };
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
  const notes = wallet.find((w) => w.id === RESEARCH_NOTE);
  state.account = { materials: counts, notes: notes ? notes.value : 0 };
}

// ---------- pricing ----------
// Cheapest way to get one unit of an item: buy on TP, buy from a vendor, karma, or craft.
// Returns {cost, how: "tp"|"vendor"|"karma"|"craft"|null, sheet, karma}.
function tpPrice(id) {
  const p = state.prices[id];
  if (!p) return Infinity;
  const v = $("buyMode").value === "buy" ? (p.buy || p.sell) : p.sell;
  return v > 0 ? v : Infinity;
}

function makeResolver() {
  const memo = new Map();
  const karmaMode = $("karma").value;

  function craftCost(id, stack) {
    const r = RN_RECIPES[id];
    if (!r) return null;
    const [outCount, ings, , , sheet] = r;
    let cost = 0, needsSheet = !!sheet, karma = false;
    for (const [ing, n] of ings) {
      if (typeof ing !== "number") return { cost: Infinity }; // currency (e.g. Research Notes) as input
      const u = unit(ing, stack);
      cost += u.cost * n;
      needsSheet ||= u.how === "craft" && u.sheet;
      karma ||= u.karma;
    }
    return { cost: cost / outCount, sheet: needsSheet, karma };
  }

  function unit(id, stack = new Set()) {
    if (memo.has(id)) return memo.get(id);
    if (stack.has(id)) return { cost: Infinity, how: null };
    stack.add(id);
    let best = { cost: Infinity, how: null };
    const tp = tpPrice(id);
    if (tp < best.cost) best = { cost: tp, how: "tp" };
    if (VENDOR[id] != null && VENDOR[id] < best.cost) best = { cost: VENDOR[id], how: "vendor" };
    if (KARMA.has(id) && karmaMode === "free") best = { cost: 0, how: "karma", karma: true };
    if (best.how !== "karma") {
      const c = craftCost(id, stack);
      if (c && c.cost < best.cost) best = { cost: c.cost, how: "craft", sheet: c.sheet, karma: c.karma };
    }
    stack.delete(id);
    memo.set(id, best);
    return best;
  }

  return { unit, craftCost };
}

function disciplinesOf(id) {
  const r = RN_RECIPES[id];
  return r ? r[2].split("/") : [];
}

function computeRows() {
  const resolver = makeResolver();
  const kitPer = (Number($("kitPrice").value) || 0) / Math.max(1, Number($("kitCharges").value) || 1);
  return RN_ITEMS.map(([id, notes]) => {
    const r = RN_RECIPES[id];
    const c = resolver.craftCost(id, new Set()) || { cost: Infinity };
    const tp = tpPrice(id);
    const craftPer = c.cost / notes;
    const tpPer = (tp + kitPer) / notes;
    const it = state.items[id] || {};
    return {
      id, notes,
      name: it.name || String(id), icon: it.icon, rarity: it.rarity,
      disciplines: disciplinesOf(id), rating: r ? r[3] : null,
      sheet: !!(r && r[4]) || !!c.sheet, karma: !!c.karma,
      craft: c.cost, craftPer, tp, tpPer,
      best: Math.min(craftPer, tpPer),
      bestHow: craftPer <= tpPer ? "craft" : "tp",
    };
  });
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
// Per-note costs are often fractions of a copper; show one decimal below 1s.
function perNote(v) {
  if (!isFinite(v)) return "—";
  if (v >= 100) return coins(v);
  return `<span class="coin"><span class="c">${v.toFixed(1)}c</span></span>`;
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}
function stacks(n) {
  const s = Math.floor(n / STACK), rest = n % STACK;
  if (!s) return `${rest}`;
  return rest ? `${s} × ${STACK} + ${rest}` : `${s} × ${STACK}`;
}
function itemCell(id, sub) {
  const it = state.items[id] || {};
  return `<div class="mat">${it.icon ? `<img src="${esc(it.icon)}" alt="" loading="lazy">` : ""}<div>${esc(it.name || id)}${sub ? `<span class="from">${sub}</span>` : ""}</div></div>`;
}

// ---------- table ----------
function visibleRows() {
  const disc = $("discipline").value;
  const q = $("search").value.trim().toLowerCase();
  const hideSheets = $("hideSheets").checked;
  const showAll = $("showAll").checked;
  return computeRows().filter((r) =>
    (showAll || isFinite(r.best)) &&
    (!disc || r.disciplines.includes(disc)) &&
    (!q || r.name.toLowerCase().includes(q)) &&
    (!hideSheets || !r.sheet || isFinite(r.tpPer) && r.bestHow === "tp"));
}

function renderTable() {
  const rows = visibleRows();
  const { key, asc } = state.sort;
  rows.sort((a, b) => {
    const x = a[key], y = b[key];
    const cmp = typeof x === "string" ? x.localeCompare(y) : (isFinite(x) ? x : 1e18) - (isFinite(y) ? y : 1e18);
    return asc ? cmp : -cmp;
  });
  if (!RN_ITEMS.some(([id]) => id === state.planId)) {
    const cheapest = rows.filter((r) => isFinite(r.best)).sort((a, b) => a.best - b.best)[0];
    if (cheapest) { state.planId = cheapest.id; $("method").value = cheapest.bestHow; }
  }
  const bestVal = Math.min(...rows.map((r) => r.best).filter(isFinite));

  const head = COLUMNS.map((c) =>
    `<th data-key="${c.key}" class="${c.key === key ? "sorted" + (asc ? " asc" : "") : ""}">${c.label}</th>`).join("");

  const body = rows.slice(0, 150).map((r) => {
    const tags = [
      r.disciplines.length ? `${r.disciplines.join(", ")} ${r.rating}` : "",
      r.sheet ? `<span class="tag">recipe sheet</span>` : "",
      r.karma ? `<span class="tag">karma</span>` : "",
    ].filter(Boolean).join(" ");
    const cls = [r.id === state.planId ? "selected" : "", r.best === bestVal ? "best" : ""].join(" ");
    return `<tr data-id="${r.id}" class="${cls}">
      <td>${itemCell(r.id, tags)}</td>
      <td>${r.notes}</td>
      <td>${coins(r.craft)}</td>
      <td class="${r.bestHow === "craft" && isFinite(r.best) ? "win" : ""}">${perNote(r.craftPer)}</td>
      <td>${coins(r.tp)}</td>
      <td class="${r.bestHow === "tp" && isFinite(r.best) ? "win" : ""}">${perNote(r.tpPer)}</td>
      <td><strong>${perNote(r.best)}</strong></td>
    </tr>`;
  }).join("");

  $("table").innerHTML = `<thead><tr>${head}</tr></thead><tbody>${body}</tbody>`;
  $("tableNote").textContent = rows.length > 150 ? `Showing 150 of ${rows.length} items.` :
    rows.length ? `${rows.length} items.` : "No items match.";
}

// ---------- plan ----------
// Expand `qty` of an item into what to buy, following the cheapest route for each ingredient.
function expand(resolver, id, qty, buy, crafts, top) {
  const u = top ? { how: "craft" } : resolver.unit(id);
  if (u.how === "craft") {
    const [outCount, ings] = RN_RECIPES[id];
    const n = Math.ceil(qty / outCount - 1e-9);
    crafts.set(id, (crafts.get(id) || 0) + n);
    for (const [ing, count] of ings) expand(resolver, ing, n * count, buy, crafts, false);
  } else {
    const line = buy.get(id) || { qty: 0, how: u.how, unit: u.cost };
    line.qty += qty;
    buy.set(id, line);
  }
}

function buildPlan() {
  const id = state.planId;
  const entry = RN_ITEMS.find(([x]) => x === id);
  const wanted = Math.max(0, Math.floor(Number($("notes").value) || 0));
  if (!entry || !wanted) return null;
  const notesEach = entry[1];
  const count = Math.ceil(wanted / notesEach);
  const method = $("method").value;
  const resolver = makeResolver();
  const buy = new Map(), crafts = new Map();

  if (method === "tp") {
    buy.set(id, { qty: count, how: "tp", unit: tpPrice(id) });
  } else {
    if (!RN_RECIPES[id]) return { id, count, wanted, notesEach, method, error: "No recipe for this item." };
    expand(resolver, id, count, buy, crafts, true);
  }

  const useStorage = $("useStorage").checked && !!state.account;
  const have = useStorage ? state.account.materials : {};
  const lines = [...buy.entries()].map(([lid, l]) => {
    const owned = l.how === "karma" ? 0 : Math.min(l.qty, have[lid] || 0);
    const toBuy = l.qty - owned;
    return { id: lid, ...l, owned, toBuy, cost: l.how === "karma" ? 0 : toBuy * l.unit };
  }).sort((a, b) => b.cost - a.cost);

  const kitPer = (Number($("kitPrice").value) || 0) / Math.max(1, Number($("kitCharges").value) || 1);
  const kits = method === "tp" ? Math.ceil(count / Math.max(1, Number($("kitCharges").value) || 1)) : 0;
  const total = lines.reduce((s, l) => s + l.cost, 0) + (method === "tp" ? count * kitPer : 0);
  return { id, count, wanted, notesEach, method, lines, crafts, total, kits, useStorage };
}

function renderPlan() {
  const out = $("plan");
  const plan = buildPlan();
  if (!plan) { out.innerHTML = `<p class="note">Click an item in the table and enter how many notes you want.</p>`; return; }
  if (plan.error) { out.innerHTML = `<p class="note">${esc(plan.error)}</p>`; return; }
  const name = esc(state.items[plan.id]?.name || plan.id);
  const expected = plan.count * plan.notesEach;
  const acct = plan.useStorage;

  if (!isFinite(plan.total)) {
    out.innerHTML = `<p class="note"><strong>${name}</strong> can't be priced with this method (some materials aren't on the Trading Post).</p>`;
    return;
  }

  const howLabel = { tp: "TP", vendor: "vendor", karma: "karma" };
  const rows = plan.lines.map((l) => `
    <tr>
      <td>${itemCell(l.id, howLabel[l.how] || "")}</td>
      <td>${l.qty.toLocaleString()}</td>
      ${acct ? `<td>${l.owned.toLocaleString()}</td>` : ""}
      <td><strong>${stacks(l.toBuy)}</strong><span class="from">${l.toBuy.toLocaleString()} total</span></td>
      <td>${l.how === "karma" ? "karma" : coins(l.unit)}</td>
      <td>${coins(l.cost)}</td>
    </tr>`).join("");

  const craftSteps = [...plan.crafts.entries()].reverse().map(([cid, n]) => {
    const r = RN_RECIPES[cid];
    return `<li>${n.toLocaleString()}× <strong>${esc(state.items[cid]?.name || cid)}</strong>
      <span class="from inline">${esc(r[2].split("/").join(", "))} ${r[3]}${r[4] ? " · recipe sheet" : ""}${r[0] > 1 ? ` · makes ${r[0]} each` : ""}</span></li>`;
  }).join("");

  const cols = acct ? 5 : 4;
  out.innerHTML = `
    <p class="note">${plan.count.toLocaleString()}× <strong>${name}</strong> at ~${plan.notesEach} notes each ≈ <strong>${Math.round(expected).toLocaleString()}</strong> Research Notes
      for <strong>${coins(plan.total)}</strong> (${perNote(plan.total / expected)} per note).
      ${plan.method === "tp" ? `Needs ${plan.kits} Research Kit${plan.kits === 1 ? "" : "s"}.` : `Tick "Automatically salvage output with a research kit" in the crafting window for the last step.`}
      ${$("useStorage").checked && !state.account ? "Add an API key to subtract what's in storage." : ""}</p>
    ${craftSteps ? `<details class="steps"><summary>Crafting steps (${plan.crafts.size})</summary><ol class="plan-list">${craftSteps}</ol></details>` : ""}
    <div class="scroll"><table>
      <thead><tr><th>Item</th><th>Needed</th>${acct ? "<th>In storage</th>" : ""}<th>Buy (stacks)</th><th>Unit price</th><th>Cost</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot>${plan.method === "tp" ? `<tr><td colspan="${cols}">Research Kits</td><td>${coins(plan.count * ((Number($("kitPrice").value) || 0) / Math.max(1, Number($("kitCharges").value) || 1)))}</td></tr>` : ""}
        <tr><td colspan="${cols}">Total</td><td>${coins(plan.total)}</td></tr></tfoot>
    </table></div>`;
}

function copyPlan() {
  const plan = buildPlan();
  if (!plan?.lines?.length) return;
  const text = plan.lines.filter((l) => l.toBuy > 0 && l.how !== "karma")
    .map((l) => `${state.items[l.id]?.name || l.id}: ${stacks(l.toBuy)} (${l.toBuy})`).join("\n");
  navigator.clipboard?.writeText(text).then(
    () => { $("copyPlan").textContent = "Copied"; setTimeout(() => ($("copyPlan").textContent = "Copy shopping list"), 1500); },
    () => {}
  );
}

// ---------- account ----------
function renderAccount(error) {
  const info = $("accountInfo");
  $("apiKey").value = state.apiKey || "";
  if (error) { info.innerHTML = `<span class="status error">${esc(error)}</span>`; return; }
  if (!state.account) { info.textContent = state.apiKey ? "Loading…" : "No key set."; return; }
  info.innerHTML = `<div class="account-stats"><span>Research Notes: <strong>${state.account.notes.toLocaleString()}</strong></span></div>`;
}

function setStatus(text, isError) {
  const el = $("status");
  el.textContent = text;
  el.classList.toggle("error", !!isError);
}

function render() {
  renderTable();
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
  $("discipline").innerHTML += DISCIPLINES.map((d) => `<option>${d}</option>`).join("");

  const fields = ["buyMode", "karma", "discipline", "hideSheets", "showAll", "notes", "method", "useStorage", "kitPrice", "kitCharges"];
  const prefs = load("rn.prefs", {});
  for (const id of fields) {
    if (prefs[id] == null) continue;
    if ($(id).type === "checkbox") $(id).checked = prefs[id]; else $(id).value = prefs[id];
  }
  const savePrefs = () => save("rn.prefs", Object.fromEntries(fields.map((id) =>
    [id, $(id).type === "checkbox" ? $(id).checked : $(id).value])));
  for (const id of fields) $(id).addEventListener("input", () => { savePrefs(); render(); });
  $("search").addEventListener("input", renderTable);

  $("table").addEventListener("click", (ev) => {
    const th = ev.target.closest("th[data-key]");
    if (th) {
      const key = th.dataset.key;
      state.sort = { key, asc: state.sort.key === key ? !state.sort.asc : key !== "notes" };
      renderTable();
      return;
    }
    const tr = ev.target.closest("tr[data-id]");
    if (!tr) return;
    state.planId = Number(tr.dataset.id);
    save("rn.planId", state.planId);
    const row = computeRows().find((r) => r.id === state.planId);
    if (row && isFinite(row.best)) $("method").value = row.bestHow;
    render();
    $("plan").scrollIntoView({ behavior: "smooth", block: "nearest" });
  });

  $("refresh").onclick = refresh;
  $("copyPlan").onclick = copyPlan;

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
