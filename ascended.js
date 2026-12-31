"use strict";

const API = "https://api.guildwars2.com/v2";
const STACK = 250;
const WEAPONS = ["Axe", "Dagger", "Mace", "Pistol", "Scepter", "Sword", "Focus", "Shield", "Torch", "Warhorn", "Greatsword", "Hammer", "Longbow", "Rifle", "Shortbow", "Spear", "Staff", "Speargun", "Trident"];
const TWO_HANDED = new Set(["Greatsword", "Hammer", "Longbow", "Rifle", "Shortbow", "Spear", "Staff", "Speargun", "Trident"]);
const WEIGHTS = ["Heavy", "Medium", "Light"];
const PIECES = { Helm: "Helm", Shoulders: "Shoulders", Coat: "Chest", Gloves: "Gloves", Leggings: "Leggings", Boots: "Boots" };
const PIECE_LABEL = { ...PIECES, HelmAquatic: "Breather" };

// One craft per day and account. Only what's already owned is used, new ones are never planned.
const COOLDOWN = new Set([46742, 46740, 46745, 46744, 43772]); // Mithrillium, Silk Weaving Thread, Elonian Cord, Elder Spirit Residue, Charged Quartz
// Master craftsman coin prices (copper each). Used when cheaper than the TP.
const VENDOR = {
  19704: 8, 19750: 16, 19924: 48,
  19792: 8, 19789: 16, 19794: 24, 19793: 32, 19791: 48, 19790: 64,
  46747: 150, 76839: 56,
};
// Stat swap in the Mystic Forge: ascended piece + 1 exotic inscription/insignia + these.
const ANTHOLOGY = 69953, SHARDS_PER_ANTHOLOGY = 10;
const SWAP_EXTRAS = [[19721, 5], [ANTHOLOGY, 1]];
const SOURCE = {
  [ANTHOLOGY]: `Miyani, ${SHARDS_PER_ANTHOLOGY} spirit shards each`,
  46731: "world events and chests", 46733: "world bosses", 46735: "jumping puzzles, dungeons and chests",
  46681: "salvage exotic or ascended gear", 19925: "karma, laurels, map vendors, fractals", 46752: "spirit shards",
};

const state = {
  items: {}, prices: {}, account: null, accountError: "", updated: null,
  apiKey: load("apiKey", ""),
  weight: "Heavy",
  list: load("asc.list", []),     // [{kind: "weapon"|"armor", slot, weight, stat, ups: [rune/sigil names], checked}] or {kind: "upgrade", up, name, count, checked}
  force: load("asc.force", {}),   // item id -> "buy" | "craft", set in the crafting tree
  build: load("asc.build", null), // {name, checked, skipped, previous}: set when the list came from a build
};

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- storage (shares the ssc.* namespace with the other pages) ----------
function load(key, fallback) {
  try { const raw = localStorage.getItem("ssc." + key); return raw == null ? fallback : JSON.parse(raw); }
  catch { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem("ssc." + key, JSON.stringify(value)); } catch { /* ignore */ }
}
const saveList = () => { save("asc.list", state.list); save("asc.build", state.build); };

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
async function batched(path, ids, fn) {
  const chunks = [];
  for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
  for (const list of await Promise.all(chunks.map((c) => getJSON(path + c.join(","))))) for (const x of list) fn(x);
}
function allIds() {
  const ids = new Set([ANTHOLOGY]);
  for (const s of Object.values(AC_SWAP)) for (const id of Object.values(s)) ids.add(id);
  for (const g of Object.values(AC_GEAR)) for (const [, ings] of Object.values(g)) for (const [id] of ings) ids.add(id);
  for (const [out, r] of Object.entries(AC_RECIPES)) { ids.add(Number(out)); for (const [id] of r[1]) ids.add(id); }
  for (const u of [...BUILDS_DATA.runes, ...BUILDS_DATA.sigils]) for (const id of u.ids) if (id !== u.legendary) ids.add(id);
  return [...ids].filter((id) => typeof id === "number");
}
async function loadItems() {
  await batched("/items?lang=en&ids=", allIds(), (it) => {
    state.items[it.id] = { name: it.name, icon: it.icon, bound: (it.flags || []).some((f) => f === "AccountBound" || f === "SoulbindOnAcquire") };
  });
}
async function loadPrices() {
  const prices = {};
  await batched("/commerce/prices?ids=", allIds(), (p) => { prices[p.id] = { buy: p.buys.unit_price, sell: p.sells.unit_price }; });
  state.prices = prices;
  state.updated = new Date();
}
// Everything loose on the account: material storage, bank, shared slots, character bags.
async function loadAccount() {
  if (!state.apiKey) { state.account = null; return; }
  const failed = [];
  const opt = (label, path) => getJSON(path, state.apiKey).catch(() => { failed.push(label); return []; });
  const [materials, bank, shared, chars, recipes] = await Promise.all([
    getJSON("/account/materials", state.apiKey),
    opt("bank", "/account/bank"),
    opt("shared slots", "/account/inventory"),
    opt("character bags", "/characters?ids=all&v=latest"),
    getJSON("/account/recipes", state.apiKey).catch(() => null),
  ]);
  const have = {};
  const add = (e) => { if (e) have[e.id] = (have[e.id] || 0) + (e.count || 1); };
  materials.forEach(add); bank.forEach(add); shared.forEach(add);
  for (const c of chars) for (const bag of c.bags || []) (bag?.inventory || []).forEach(add);
  state.account = { have, recipes: recipes && new Set(recipes), failed };
}

// ---------- pricing ----------
function marketPrice(id) {
  const p = state.prices[id];
  const tp = p ? ($("buyMode").value === "buy" ? p.buy || p.sell : p.sell) : 0;
  let best = { unit: tp > 0 ? tp : Infinity, how: "tp" };
  if (VENDOR[id] != null && VENDOR[id] < best.unit) best = { unit: VENDOR[id], how: "vendor" };
  return best;
}

const special = (l) => Object.keys(l.bound).some((id) => !SOURCE[id]);

const makePlanner = (owned) => createPlanner({
  owned, recipes: AC_RECIPES, cooldown: COOLDOWN, special, force: state.force,
  raw: $("intermediates").value === "raw", learned: state.account?.recipes,
  price: (id) => marketPrice(id).unit, isBound: (id) => !!state.items[id]?.bound,
});

// ---------- the list ----------
const upgrades = { rune: BUILDS_DATA.runes, sigil: BUILDS_DATA.sigils };
const norm = (s) => String(s || "").replace(/^(Superior|Legendary)\s+/i, "").trim().toLowerCase();
const findUpgrade = (kind, name) => upgrades[kind].find((u) => u.name.toLowerCase() === norm(name));
const upgradeIds = (u) => u.ids.filter((id) => id !== u.legendary);
// Some names exist more than once; take the one that can be crafted or bought.
const upgradeId = (u) => { const ids = upgradeIds(u); return ids.find((id) => AC_RECIPES[id]) || ids.find((id) => isFinite(marketPrice(id).unit)) || ids[0]; };
const upKind = (e) => (e.kind === "armor" ? "rune" : e.kind === "weapon" ? "sigil" : e.up);
const upSlots = (e) => (e.kind === "weapon" && TWO_HANDED.has(e.slot) ? 2 : 1);
const gearKey = (e) => (e.kind === "armor" ? `${e.weight}.${e.slot}` : e.slot);
const gearOf = (e) => AC_GEAR[e.stat]?.[gearKey(e)];
const typeLabel = (e) => (e.kind === "armor" ? `${e.weight} ${PIECE_LABEL[e.slot].toLowerCase()}` : e.slot);
const iconOf = (e) => (e.kind === "armor" ? AC_ARMOR_ICONS[gearKey(e)] : e.kind === "weapon" ? BUILDS_DATA.weaponIcons[e.slot] : findUpgrade(e.up, e.name)?.icon);

function newWeapon(slot) {
  const [a, b] = [$("sigil1").value.trim(), $("sigil2").value.trim()];
  if (TWO_HANDED.has(slot)) return { kind: "weapon", slot, stat: $("stat").value, ups: [a, b] };
  // One-handers carry one sigil each: alternate, so a pair gets both.
  const n = state.list.filter((e) => e.kind === "weapon" && !TWO_HANDED.has(e.slot)).length;
  return { kind: "weapon", slot, stat: $("stat").value, ups: [n % 2 ? b || a : a || b] };
}
const newArmor = (slot) => ({ kind: "armor", slot, weight: state.weight, stat: $("stat").value, ups: [$("rune").value.trim()] });

// ---------- ways to get a piece: craft it directly, or craft other stats and swap ----------
const swapPart = (e) => AC_SWAP[e.stat]?.[e.kind];
function gearOptions(e) {
  const g = gearOf(e);
  if (!g) return [];
  const direct = { via: "direct", stat: e.stat, piece: g, ings: g[1] };
  const via = e.via || $("method").value, part = swapPart(e);
  if (via === "direct" || !part) return [direct];
  const key = gearKey(e), known = state.account?.recipes;
  const all = Object.keys(AC_GEAR).filter((s) => s !== e.stat && AC_GEAR[s][key]);
  let bases = [$("base").value].filter((s) => all.includes(s));
  if ($("base").value === "any") bases = all;
  else if ($("base").value === "learned" && known) bases = all.filter((s) => known.has(AC_GEAR[s][key][3]));
  if (!bases.length) bases = all.includes("Berserker's") ? ["Berserker's"] : []; // no key, or nothing learned yet
  const swaps = bases.map((s) => ({ via: "swap", stat: s, piece: AC_GEAR[s][key], part, ings: [...AC_GEAR[s][key][1], [part, 1], ...SWAP_EXTRAS] }));
  return via === "swap" && swaps.length ? swaps : [direct, ...swaps];
}
function optionScore(o, l) {
  const known = state.account?.recipes;
  const sheets = new Set([o.piece[3], ...Object.keys(l.craft).map((id) => AC_RECIPES[id][4])]);
  const unlearned = known ? [...sheets].filter((r) => r && !known.has(r)).length : 0;
  return [l.short, unlearned, Object.keys(l.bound).filter((id) => !SOURCE[id]).length, l.cost];
}

function planList(owned) {
  const p = makePlanner(owned);
  const total = p.empty();
  const steps = [];
  const rows = state.list.map((e) => {
    const g = e.kind === "upgrade" ? null : gearOf(e);
    // The finished piece itself is always crafted, copies in the bank don't count.
    const pick = g ? p.choose(gearOptions(e), (o) => p.ingredients(o.ings, 1), optionScore) : null;
    const gear = pick ? pick.ledger : p.empty();
    if (g) steps.push({ e, o: pick.best });
    const ups = p.empty();
    const bad = [];
    const want = e.kind === "upgrade" ? Array(e.count).fill(e.name) : e.ups.filter(Boolean);
    for (const name of want) {
      const u = findUpgrade(upKind(e), name);
      if (!u) { bad.push(name); continue; }
      const id = upgradeId(u);
      // Missing runes/sigils sent over by a build check are already net of the spares on the account.
      p.merge(ups, p.solve(id, 1, [], e.checked));
    }
    p.merge(total, gear); p.merge(total, ups);
    return { e, g, pick, gear, ups, bad };
  });
  return { rows, total, steps };
}

// ---------- formatting ----------
function coins(v) {
  if (!isFinite(v)) return "—";
  let c = Math.round(v);
  const g = Math.floor(c / 10000); c -= g * 10000;
  const s = Math.floor(c / 100); c -= s * 100;
  const parts = [];
  if (g) parts.push(`<span class="g">${g.toLocaleString()}g</span>`);
  if (g || s) parts.push(`<span class="s">${s}s</span>`);
  parts.push(`<span class="c">${c}c</span>`);
  return `<span class="coin">${parts.join(" ")}</span>`;
}
function stacks(n) {
  const s = Math.floor(n / STACK), rest = n % STACK;
  if (!s) return `${rest}`;
  return rest ? `${s} × ${STACK} + ${rest}` : `${s} × ${STACK}`;
}
const nameOf = (id) => state.items[id]?.name || String(id);
function itemCell(id, sub) {
  const it = state.items[id] || {};
  return `<div class="mat">${it.icon ? `<img src="${esc(it.icon)}" alt="" loading="lazy">` : ""}<div>${esc(nameOf(id))}${sub ? `<span class="from">${sub}</span>` : ""}</div></div>`;
}
const crafters = (d) => { const l = d.split("/"); return l.length > 3 ? "any crafter" : l.join(", "); };
const sheetTag = (recipe) => {
  if (!recipe) return "";
  const known = state.account?.recipes;
  return known ? (known.has(recipe) ? "" : `<span class="tag warn">recipe not learned</span>`) : `<span class="tag">recipe sheet</span>`;
};
const costCell = (l) => coins(l.cost) + (Object.keys(l.noPrice).length || Object.keys(l.cooldown).length ? `<span class="from warn">+ unpriced</span>`
  : special(l) ? `<span class="from">+ account bound</span>` : "");

// ---------- rendering ----------
function tile(attrs, n, icon, label) {
  return `<button type="button" class="ftile${n ? " on" : ""}" ${attrs} title="${esc(label)}" aria-label="${esc(label)}${n ? `, ${n} in the list` : ""}">${icon ? `<img src="${esc(icon)}" alt="">` : `<span class="ft-text">${esc(label.slice(0, 2))}</span>`}${n ? `<span class="stk">${n}</span>` : ""}</button>`;
}
function renderPicker() {
  const stat = $("stat").value;
  const count = (f) => state.list.filter(f).length;
  $("weaponTiles").innerHTML = WEAPONS.map((w) => tile(`data-weapon="${w}"`, count((e) => e.kind === "weapon" && e.slot === w), BUILDS_DATA.weaponIcons[w],
    AC_GEAR[stat]?.[w] ? `${w}: ${AC_GEAR[stat][w][0]}` : `${w}: no ${stat} recipe`)).join("");
  $("weightTiles").innerHTML = WEIGHTS.map((w) => `<button type="button" class="role role-armor${state.weight === w ? " on" : ""}" data-weight="${w}" aria-pressed="${state.weight === w}">${w}</button>`).join("");
  $("armorTiles").innerHTML = Object.entries(PIECES).map(([p, label]) => tile(`data-armor="${p}"`, count((e) => e.kind === "armor" && e.slot === p && e.weight === state.weight),
    AC_ARMOR_ICONS[`${state.weight}.${p}`], `${label}: ${AC_GEAR[stat]?.[`${state.weight}.${p}`]?.[0] || `no ${stat} recipe`}`)).join("") +
    `<button type="button" class="secondary small" data-armor="all">Full set</button>`;
}
function statOptions(cur) {
  const list = Object.keys(AC_GEAR);
  return (list.includes(cur) ? "" : `<option selected>${esc(cur)}</option>`) + list.map((s) => `<option value="${esc(s)}"${s === cur ? " selected" : ""}>${esc(s)} (${esc(AC_FAMILY[s])})</option>`).join("");
}
// What was picked for a piece, and what the other way would cost.
function methodCell(e, pick, i) {
  if (!pick) return "";
  const { best, tried } = pick;
  const select = `<select data-i="${i}" data-field="via" aria-label="How to get the stats">${[["", "As set above"], ["best", "Easier way"], ["direct", "Craft directly"], ["swap", "Stat swap"]]
    .map(([v, t]) => `<option value="${v}"${(e.via || "") === v ? " selected" : ""}>${t}</option>`).join("")}</select>`;
  const other = tried.find((t) => t.o.via !== best.via);
  const why = !swapPart(e) ? "no stat swap for these stats" : best.via === "swap" ? `swap from ${best.stat}` : (e.via || $("method").value) === "swap" ? "crafted directly" : "directly";
  return `${select}<span class="from">${esc(why)}${other && state.updated ? ` · ${other.o.via === "swap" ? "swap" : "direct"}: ${costCell(other.l)}` : ""}</span>`;
}
function renderBanner() {
  const b = state.build;
  if (!b) { $("buildBanner").innerHTML = ""; return; }
  $("buildBanner").innerHTML = `<section class="panel ac-banner"><div><strong>${esc(b.name)}</strong>
    <span class="from">${b.checked ? `What ${esc(b.checked)} is missing for this build.` : "All craftable gear of this build. It was not checked against a character."}
    ${b.skipped?.length ? ` Not included: ${esc(b.skipped.join(", "))}.` : ""}</span></div>
    <span class="bt-actions"><a class="secondary small filebtn" href="builds.html">Back to builds</a>${b.previous?.length ? `<button type="button" class="secondary small" id="restoreList">Restore my previous list</button>` : ""}</span></section>`;
}
function renderList(plan) {
  if (!state.list.length) { $("list").innerHTML = `<p class="note">Nothing yet. Click a weapon or armor piece above, or open a build from the <a href="builds.html">build templates</a>.</p>`; return; }
  const priced = !!state.updated;
  const body = plan.rows.map(({ e, g, pick, gear, ups, bad }, i) => {
    const icon = iconOf(e);
    const img = icon ? `<img src="${esc(icon)}" alt="">` : "";
    const remove = `<button type="button" class="secondary small ac-del" data-del="${i}" aria-label="Remove">✕</button>`;
    if (e.kind === "upgrade") {
      return `<tr><td><div class="mat">${img}<div>${esc(e.name)}<span class="from">${bad.length ? `<span class="neg">not found</span>` : "for gear you already have"}</span></div></div></td><td class="left"></td>
        <td class="left"><input type="number" class="ac-count" min="1" max="99" value="${e.count}" data-i="${i}" data-field="count" aria-label="Count"></td><td></td><td>${priced ? costCell(ups) : "…"}</td><td>${priced ? costCell(ups) : "…"}</td><td>${remove}</td></tr>`;
    }
    const kind = upKind(e);
    const inputs = Array.from({ length: upSlots(e) }, (_, k) => {
      const v = e.ups[k] || "";
      return `<input type="text" list="${kind}List" value="${esc(v)}" placeholder="${kind}" data-i="${i}" data-field="up" data-k="${k}" aria-label="${kind}" class="${v && !findUpgrade(kind, v) ? "bad" : ""}">`;
    }).join("");
    const total = { cost: gear.cost + ups.cost, noPrice: { ...gear.noPrice, ...ups.noPrice }, cooldown: { ...gear.cooldown, ...ups.cooldown }, bound: { ...gear.bound, ...ups.bound } };
    return `<tr><td><div class="mat">${img}<div>${esc(g ? g[0] : typeLabel(e))}<span class="from">${esc(typeLabel(e))}${g ? ` · ${esc(pick.best.piece[2])} 500 ${sheetTag(pick.best.piece[3])}` : ` · <span class="neg">no crafting recipe with these stats</span>`}</span></div></div></td>
      <td class="left"><select data-i="${i}" data-field="stat" aria-label="Stats">${statOptions(e.stat)}</select><div class="ac-via">${methodCell(e, pick, i)}</div></td>
      <td class="left"><div class="ac-ups">${inputs}</div></td>
      <td>${g ? (priced ? costCell(gear) : "…") : "—"}</td><td>${priced ? costCell(ups) : "…"}</td><td><strong>${priced ? costCell(total) : "…"}</strong></td><td>${remove}</td></tr>`;
  }).join("");
  $("list").innerHTML = `<div class="scroll"><table class="ac-list"><thead><tr><th>Item</th><th class="left">Stats</th><th class="left">Rune / sigils</th><th>Crafting</th><th>Rune / sigils</th><th>Total</th><th></th></tr></thead><tbody>${body}</tbody></table></div>`;
}

// ---------- crafting tree ----------
const tree = createCraftTree($("tree"), {
  key: "asc.tree", name: (id) => nameOf(id), icon: (id) => state.items[id]?.icon, coins: (v) => coins(v),
  price: (id) => marketPrice(id).unit, hint: (id) => SOURCE[id],
  station: (r) => esc(crafters(r[2])) + (r[3] ? ` ${r[3]}` : ""),
  choice: (id) => ({ canBuy: isFinite(marketPrice(id).unit), canCraft: !!AC_RECIPES[id] }),
  onChoice: (id, to) => { state.force[id] = to; save("asc.force", state.force); render(); },
});
function treeRoots(plan) {
  const roots = [];
  for (const { e, g, pick, gear, ups } of plan.rows) {
    if (g) {
      const { best } = pick, sub = gear.nodes, partial = gear.short > 0 || Object.keys(gear.bound).length > 0;
      const base = { fixed: true, n: 1, crafts: 1, icon: iconOf(e), partial, used: 0, buy: 0, missing: 0 };
      const piece = (kids, x) => ({ ...base, key: x[0], name: x[0], station: `${esc(x[2])} 500`, kids, cost: kids.reduce((s, k) => s + k.cost, 0) });
      if (best.via === "swap") {
        const cut = best.piece[1].length;
        roots.push({ ...piece([piece(sub.slice(0, cut), best.piece), ...sub.slice(cut)], g), station: "Mystic Forge" });
      } else roots.push(piece(sub, g));
    }
    roots.push(...ups.nodes);
  }
  return roots;
}
function renderTree(plan) {
  $("tree").hidden = !state.list.length || !state.updated;
  if ($("tree").hidden) return;
  tree.draw(treeRoots(plan));
  const n = Object.keys(state.force).length;
  $("resetChoices").hidden = !n;
  $("resetChoices").textContent = `Undo my buy/craft choices (${n})`;
}

function renderResult(plan, full) {
  const out = $("result");
  if (!state.list.length || !state.updated) { out.innerHTML = ""; return; }
  const open = new Set([...out.querySelectorAll("details[open]")].map((d) => d.dataset.k));
  const { total } = plan;
  const owned = !!state.account;
  const using = owned && $("useOwned").checked;
  const gearCost = plan.rows.reduce((s, r) => s + r.gear.cost, 0), upCost = plan.rows.reduce((s, r) => s + r.ups.cost, 0);
  const keys = (m) => Object.keys(m).map(Number);
  const incomplete = keys(total.noPrice).length || keys(total.cooldown).length;
  const pieces = plan.steps.length, swaps = plan.steps.filter((s) => s.o.via === "swap").length;

  const card = (label, value, sub, hl) => `<div class="card${hl ? " hl" : ""}"><span class="label">${label}</span><strong>${value}</strong>${sub ? `<span class="from">${sub}</span>` : ""}</div>`;
  const cards = card("To pay", coins(total.cost), incomplete ? `<span class="warn">without the unpriced materials below</span>` : $("buyMode").value === "buy" ? "with buy orders" : "bought instantly", true) +
    card("Crafting", coins(gearCost), `${pieces} piece${pieces === 1 ? "" : "s"}${swaps ? ` · ${swaps} stat swap${swaps === 1 ? "" : "s"}, ${swaps * SHARDS_PER_ANTHOLOGY} spirit shards` : ""}`) + card("Runes and sigils", coins(upCost)) +
    (owned ? card("Owning nothing", coins(full.total.cost), `what you own saves ${coins(Math.max(0, full.total.cost - total.cost))}`) : "");

  const lines = keys(total.buy).map((id) => ({ id, n: total.buy[id], ...marketPrice(id) })).map((l) => ({ ...l, cost: l.n * l.unit })).sort((a, b) => b.cost - a.cost);
  const shopping = lines.length ? `<div class="scroll"><table><thead><tr><th>Item</th>${using ? "<th>Used from account</th>" : ""}<th>Buy (stacks)</th><th>Unit price</th><th>Cost</th></tr></thead><tbody>${lines.map((l) => `<tr>
      <td>${itemCell(l.id, l.how === "vendor" ? "master craftsman" : "")}</td>${using ? `<td>${(total.used[l.id] || 0).toLocaleString()}</td>` : ""}
      <td><strong>${stacks(l.n)}</strong>${l.n >= STACK ? `<span class="from">${l.n.toLocaleString()} total</span>` : ""}</td><td>${coins(l.unit)}</td><td>${coins(l.cost)}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td colspan="${using ? 4 : 3}">Total</td><td>${coins(total.cost)}</td></tr></tfoot></table></div>` : `<p class="note">Nothing to buy.</p>`;

  // Account-bound materials and daily-cooldown materials: needed, owned, still missing.
  const missRow = (id, miss, sub) => `<tr><td>${itemCell(id, sub)}</td><td>${((total.used[id] || 0) + miss).toLocaleString()}</td><td>${(state.account?.have[id] || 0).toLocaleString()}</td><td>${miss ? `<strong class="neg">${miss.toLocaleString()}</strong>` : `<span class="pos">✓</span>`}</td></tr>`;
  const boundIds = [...new Set([...keys(total.bound), ...keys(total.used).filter((id) => state.items[id]?.bound && !COOLDOWN.has(id) && !AC_RECIPES[id])])];
  const bound = boundIds.length ? `<section class="panel"><div class="table-head"><h2>Account-bound materials</h2><span class="recipe">Can't be bought with gold, so they're not in the cost.</span></div>
    <div class="scroll"><table><thead><tr><th>Item</th><th>Needed</th><th>On account</th><th>Missing</th></tr></thead><tbody>${boundIds.map((id) => missRow(id, total.bound[id] || 0, SOURCE[id])).join("")}</tbody></table></div></section>` : "";

  const cdIds = [...new Set([...keys(total.cooldown), ...keys(total.used).filter((id) => COOLDOWN.has(id))])];
  const made = keys(total.craft).filter((id) => AC_RECIPES[id][1].some(([x]) => COOLDOWN.has(x)));
  const bought = lines.filter((l) => AC_RECIPES[l.id]?.[1].some(([x]) => COOLDOWN.has(x)));
  const refined = [...new Set([...made, ...bought.map((l) => l.id)])];
  const cooldown = cdIds.length || refined.length ? `<section class="panel"><div class="table-head"><h2>Daily cooldowns</h2><span class="recipe">Only what you already have is used. No new cooldown crafts are planned.</span></div>
    ${cdIds.length ? `<div class="scroll"><table><thead><tr><th>Item</th><th>Used</th><th>On account</th><th>Missing</th></tr></thead><tbody>${cdIds.map((id) => `<tr><td>${itemCell(id)}</td><td>${total.used[id] || 0}</td><td>${(state.account?.have[id] || 0).toLocaleString()}</td>
      <td>${total.cooldown[id] ? `<strong class="neg">${total.cooldown[id]}</strong><span class="from">the finished material can't be bought</span>` : `<span class="pos">✓</span>`}</td></tr>`).join("")}</tbody></table></div>` : `<p class="note">${owned ? "You have none of the cooldown materials needed" : "No API key, so none are counted"}: the refined materials are all bought.</p>`}
    ${refined.length ? `<ul class="plan-list">${refined.map((id) => { const c = made.includes(id) ? total.craft[id] * AC_RECIPES[id][0] : 0, b = total.buy[id] || 0, u = total.used[id] || 0;
      return `<li><strong>${esc(nameOf(id))}</strong>: ${[u && `${u} owned`, c && `${c} crafted`, b && `${b} bought`].filter(Boolean).join(", ")}</li>`; }).join("")}</ul>` : ""}</section>` : "";

  const unpriced = keys(total.noPrice);
  const noPrice = unpriced.length ? `<p class="note"><span class="warn">No price on the Trading Post:</span> ${unpriced.map((id) => `${total.noPrice[id]}× ${esc(nameOf(id))}`).join(", ")}.</p>` : "";

  // Deepest ingredients first: an item comes after everything it is made from.
  const order = [], seen = new Set();
  const visit = (id) => { if (seen.has(id) || !total.craft[id]) return; seen.add(id); for (const [x] of AC_RECIPES[id][1]) visit(x); order.push(id); };
  keys(total.craft).forEach(visit);
  const steps = order.map((id) => { const r = AC_RECIPES[id]; return `<li>${total.craft[id].toLocaleString()}× <strong>${esc(nameOf(id))}</strong> <span class="from inline">${esc(crafters(r[2]))} ${r[3]}${r[0] > 1 ? ` · makes ${r[0]} each` : ""}</span>${sheetTag(r[4])}</li>`; }).join("") +
    plan.steps.map(({ e, o }) => `<li>1× <strong>${esc(o.piece[0])}</strong> <span class="from inline">${esc(typeLabel(e))} · ${esc(o.piece[2])} 500</span>${sheetTag(o.piece[3])}</li>` + (o.via === "swap"
      ? `<li>Mystic Forge: ${esc(o.piece[0])} + ${esc(nameOf(o.part))} + ${SWAP_EXTRAS.map(([id, n]) => `${n} ${esc(nameOf(id))}`).join(" + ")} → <strong>${esc(gearOf(e)[0])}</strong> <span class="from inline">${esc(e.stat)} · before slotting runes, sigils or infusions</span></li>` : "")).join("");
  const stepCount = order.length + plan.steps.length + plan.steps.filter((s) => s.o.via === "swap").length;

  out.innerHTML = `<section class="panel"><div class="cards">${cards}</div>${noPrice}</section>
    <section class="panel"><div class="table-head"><h2>Shopping list</h2><button id="copyList" type="button" class="secondary small">Copy shopping list</button></div>${shopping}</section>
    ${cooldown}${bound}
    ${steps ? `<details class="panel" data-k="steps"${open.has("steps") ? " open" : ""}><summary>Crafting steps (${stepCount})</summary><ol class="plan-list">${steps}</ol></details>` : ""}`;
  $("copyList").onclick = (ev) => {
    const btn = ev.currentTarget, text = lines.map((l) => `${nameOf(l.id)}: ${stacks(l.n)}${l.n >= STACK ? ` (${l.n})` : ""}`).join("\n");
    navigator.clipboard?.writeText(text).then(() => { btn.textContent = "Copied"; setTimeout(() => (btn.textContent = "Copy shopping list"), 1500); }, () => {});
  };
}

// Cooldown materials on the account are always used, the rest only with "Subtract what I own".
function ownedStock() {
  const have = state.account?.have || {};
  return $("useOwned").checked ? have : Object.fromEntries(Object.entries(have).filter(([id]) => COOLDOWN.has(Number(id))));
}
function render() {
  renderBanner();
  renderPicker();
  const plan = planList(ownedStock());
  renderList(plan);
  renderResult(plan, state.account ? planList({}) : plan);
  renderTree(plan);
}
function renderAccount() {
  $("apiKey").value = state.apiKey || "";
  const info = $("accountInfo");
  if (state.accountError) info.innerHTML = `<span class="status error">${esc(state.accountError)}</span>`;
  else if (!state.account) info.textContent = state.apiKey ? "Loading…" : "No key set.";
  else info.innerHTML = `${Object.keys(state.account.have).length.toLocaleString()} different items found.${state.account.failed.length ? ` <span class="warn">Couldn't read: ${esc(state.account.failed.join(", "))} (missing key permission?).</span>` : ""}`;
}
async function refreshAccount() {
  const key = state.apiKey;
  state.accountError = "";
  try { await loadAccount(); }
  catch (e) { state.account = null; state.accountError = "Account load failed: " + e.message; }
  if (key !== state.apiKey) return refreshAccount(); // the key changed while loading
  renderAccount();
}
async function refresh() {
  const status = $("status");
  $("refresh").disabled = true;
  status.className = "status"; status.textContent = "Loading prices…";
  const acct = refreshAccount();
  try {
    if (!Object.keys(state.items).length) await loadItems();
    await loadPrices();
    status.textContent = "Updated " + state.updated.toLocaleTimeString();
  } catch (e) {
    status.className = "status error"; status.textContent = "Price load failed: " + e.message;
  }
  await acct;
  // Don't rebuild the list under someone typing in it.
  if (!$("list").contains(document.activeElement)) render();
  $("refresh").disabled = false;
}

// ---------- coming from a build: ascended.html#build=<json> (made by craftLink in builds.js) ----------
function readHash() {
  const m = location.hash.match(/^#build=(.+)$/);
  if (!m) return;
  history.replaceState(null, "", location.pathname + location.search); // a reload keeps later edits
  let d;
  try { d = JSON.parse(decodeURIComponent(m[1])); } catch { return; }
  if (!d || typeof d !== "object") return;
  const arr = (x) => (Array.isArray(x) ? x : []);
  const text = (x) => String(x ?? "").slice(0, 80);
  const checked = !!d.checked;
  const list = [];
  for (const x of arr(d.gear)) {
    const [slot, stat, ups] = arr(x);
    const e = { stat: text(stat) || $("stat").value, ups: arr(ups).slice(0, 2).map(text), checked };
    if (WEAPONS.includes(slot)) list.push({ kind: "weapon", slot, ...e });
    else if (PIECE_LABEL[slot] && WEIGHTS.includes(d.weight)) list.push({ kind: "armor", slot, weight: d.weight, ...e });
  }
  for (const x of arr(d.ups)) {
    const [up, name, count] = arr(x);
    if (upgrades[up]) list.push({ kind: "upgrade", up, name: text(name), count: Math.min(99, Math.max(1, Math.floor(count) || 1)), checked });
  }
  const previous = state.build ? state.build.previous : state.list; // the last list made by hand
  if (WEIGHTS.includes(d.weight)) state.weight = d.weight;
  state.build = { name: text(d.name), checked: text(d.checked), skipped: arr(d.skipped).map(text), previous };
  state.list = list;
  saveList();
}

// ---------- events ----------
function changed() { saveList(); render(); }
function init() {
  $("stat").innerHTML = statOptions("Berserker's");
  $("runeList").innerHTML = upgrades.rune.map((u) => `<option value="${esc(u.name)}">`).join("");
  $("sigilList").innerHTML = upgrades.sigil.map((u) => `<option value="${esc(u.name)}">`).join("");
  $("base").innerHTML = `<option value="learned">Cheapest I've learned (API key)</option><option value="any">Cheapest of all stats</option>${Object.keys(AC_GEAR).map((s) => `<option value="${esc(s)}">${esc(s)} (${esc(AC_FAMILY[s])})</option>`).join("")}`;
  const fields = ["buyMode", "intermediates", "method", "base", "useOwned", "stat", "rune", "sigil1", "sigil2"];
  const prefs = { rune: "Rune of the Scholar", sigil1: "Sigil of Force", sigil2: "Sigil of Impact", ...load("asc.prefs", {}) };
  if (WEIGHTS.includes(prefs.weight)) state.weight = prefs.weight;
  for (const id of fields) if (prefs[id] != null) { if ($(id).type === "checkbox") $(id).checked = prefs[id]; else $(id).value = prefs[id]; }
  const savePrefs = () => save("asc.prefs", { weight: state.weight, ...Object.fromEntries(fields.map((id) => [id, $(id).type === "checkbox" ? $(id).checked : $(id).value])) });
  for (const id of fields) $(id).addEventListener("change", () => { savePrefs(); render(); });
  readHash();
  window.addEventListener("hashchange", () => { readHash(); render(); });

  $("weaponTiles").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-weapon]");
    if (b) { state.list.push(newWeapon(b.dataset.weapon)); changed(); }
  });
  $("weightTiles").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-weight]");
    if (b) { state.weight = b.dataset.weight; savePrefs(); renderPicker(); }
  });
  // Armor pieces toggle: nobody wears two helms.
  $("armorTiles").addEventListener("click", (ev) => {
    const slot = ev.target.closest("[data-armor]")?.dataset.armor;
    if (!slot) return;
    const has = (p) => state.list.some((e) => e.kind === "armor" && e.slot === p && e.weight === state.weight);
    if (slot === "all") for (const p of Object.keys(PIECES)) { if (!has(p)) state.list.push(newArmor(p)); }
    else if (has(slot)) state.list = state.list.filter((e) => !(e.kind === "armor" && e.slot === slot && e.weight === state.weight));
    else state.list.push(newArmor(slot));
    changed();
  });
  $("list").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-del]");
    if (b) { state.list.splice(Number(b.dataset.del), 1); changed(); }
  });
  $("list").addEventListener("change", (ev) => {
    const el = ev.target, e = state.list[el.dataset.i];
    if (!e) return;
    if (el.dataset.field === "stat") e.stat = el.value;
    else if (el.dataset.field === "via") { if (el.value) e.via = el.value; else delete e.via; }
    else if (el.dataset.field === "count") e.count = Math.min(99, Math.max(1, Math.floor(el.value) || 1));
    else if (el.dataset.field === "up") e.ups[el.dataset.k] = el.value.trim();
    changed();
  });
  $("allStat").onclick = () => { for (const e of state.list) if (e.kind !== "upgrade") e.stat = $("stat").value; changed(); };
  $("clearList").onclick = () => { state.list = []; state.build = null; changed(); };
  $("buildBanner").addEventListener("click", (ev) => {
    if (ev.target.id !== "restoreList") return;
    state.list = state.build.previous; state.build = null; changed();
  });

  $("resetChoices").onclick = () => { state.force = {}; save("asc.force", state.force); render(); };
  $("refresh").onclick = refresh;
  $("saveKey").onclick = async () => { state.apiKey = $("apiKey").value.trim(); save("apiKey", state.apiKey); state.account = null; renderAccount(); await refreshAccount(); render(); };
  $("clearKey").onclick = () => { state.apiKey = ""; state.account = null; state.accountError = ""; save("apiKey", ""); renderAccount(); render(); };

  renderAccount();
  render();
  refresh();
  setInterval(refresh, 5 * 60 * 1000);
}
init();
