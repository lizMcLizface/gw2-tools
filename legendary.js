"use strict";

const API = "https://api.guildwars2.com/v2";
const STACK = 250, CLOVER = 19675;
const WEIGHTS = ["Heavy", "Medium", "Light"];
const PIECES = { Helm: "Helm", Shoulders: "Shoulders", Coat: "Chest", Gloves: "Gloves", Leggings: "Leggings", Boots: "Boots" };
const LINE_NOTE = {
  "Perfected Envoy": "The first Refined Envoy set comes from the raid collections: click \"have it\" on those pieces in the tree.",
};

// One craft per day and account. Only what's already owned is used, new ones are never planned.
const COOLDOWN = new Set([46742, 46740, 46745, 46744, 43772]); // Mithrillium, Silk Weaving Thread, Elonian Cord, Elder Spirit Residue, Charged Quartz
// Coin prices at vendors (copper each). Used when cheaper than the TP.
const VENDOR = {
  19704: 8, 19750: 16, 19924: 48,
  19792: 8, 19789: 16, 19794: 24, 19793: 32, 19791: 48, 19790: 64,
  46747: 150, 76839: 56,
  19676: 10000, 79418: 10000, // Icy Runestone, Mystic Runestone
};
// Bound materials with a fixed currency price: item -> [wallet currency, amount each]
const CURRENCY = { 23: "Spirit Shards", 29: "Provisioner Tokens", 70: "Legendary Insights" };
const COSTS = {
  20796: [23, 0.1], 20799: [23, 0.6], 20797: [23, 200], 20852: [23, 50], 46752: [23, 20], // Philosopher's Stone, Mystic Crystal, Bloodstone Shard, Eldritch Scroll, Augur's Stone
  77451: [29, 50],                 // Gift of Craftsmanship
  78989: [70, 25], 80516: [70, 25], // Gift of Prowess, Envoy Insignia
};
const SOURCE = {
  46731: "world events and chests", 46733: "world bosses", 46735: "jumping puzzles, dungeons and chests",
  46681: "salvage exotic or ascended gear", 19925: "karma, laurels, map vendors, fractals", 45175: "salvaging, fishing, daily rewards",
  19677: "map completion of central Tyria", 19678: "WvW reward track", 95813: "Research Notes", 97829: "End of Dragons vendors",
};
const hintOf = (id) => (COSTS[id] ? `${+COSTS[id][1].toFixed(1)} ${CURRENCY[COSTS[id][0]]} each` : SOURCE[id]);

const state = {
  items: {}, prices: {}, account: null, accountError: "", updated: null,
  apiKey: load("apiKey", ""),
  weight: "Heavy",
  list: load("leg.list", []).filter((e) => LG_RECIPES[e?.id]), // [{id, count}]
  force: load("leg.force", {}),     // item id -> "buy" | "craft", set in the crafting tree
  version: load("leg.version", {}), // item id -> index into LG_ALTS
  got: load("leg.got", {}),         // item id -> how many the player says they have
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

// ---------- what's on offer ----------
const armorInfo = {}; // item id -> [line, weight, piece]
for (const [line, set] of Object.entries(LG_ARMOR)) for (const [k, id] of Object.entries(set)) armorInfo[id] = [line, ...k.split(".")];
const otherInfo = Object.fromEntries(LG_OTHER.map((o) => [o[0], o]));
const kindOf = (id) => (armorInfo[id] ? `${armorInfo[id][1]} ${PIECES[armorInfo[id][2]].toLowerCase()} · ${LG_LINES[armorInfo[id][0]]}` : otherInfo[id]?.[2] || "");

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
  const ids = new Set();
  for (const [out, r] of Object.entries(LG_RECIPES)) for (const v of [r, ...(LG_ALTS[out] || [])]) { ids.add(Number(out)); for (const [id] of v[1]) ids.add(id); }
  return [...ids].filter((id) => id > 0);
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
// Everything on the account, worn gear included: a precursor is often in use.
async function loadAccount() {
  if (!state.apiKey) { state.account = null; return; }
  const failed = [], key = state.apiKey;
  const opt = (label, path) => getJSON(path, key).catch(() => { failed.push(label); return []; });
  const [materials, bank, shared, chars, wallet, recipes, armory] = await Promise.all([
    getJSON("/account/materials", key), opt("bank", "/account/bank"), opt("shared slots", "/account/inventory"),
    opt("characters", "/characters?ids=all&v=latest"), opt("wallet", "/account/wallet"),
    getJSON("/account/recipes", key).catch(() => null), getJSON("/account/legendaryarmory", key).catch(() => []),
  ]);
  const have = {};
  const add = (e) => { if (e) have[e.id] = (have[e.id] || 0) + (e.count || 1); };
  materials.forEach(add); bank.forEach(add); shared.forEach(add);
  for (const c of chars) {
    for (const bag of c.bags || []) (bag?.inventory || []).forEach(add);
    for (const e of c.equipment || []) if (!/LegendaryArmory/.test(e.location || "")) add({ id: e.id });
  }
  state.account = {
    have, failed, recipes: recipes && new Set(recipes),
    wallet: Object.fromEntries(wallet.map((w) => [w.id, w.value])),
    armory: Object.fromEntries(armory.map((a) => [a.id, a.count])),
  };
}

// ---------- pricing and planning ----------
function marketPrice(id) {
  const p = state.prices[id];
  const tp = p ? ($("buyMode").value === "buy" ? p.buy || p.sell : p.sell) : 0;
  let best = { unit: tp > 0 ? tp : Infinity, how: "tp" };
  if (VENDOR[id] != null && VENDOR[id] < best.unit) best = { unit: VENDOR[id], how: "vendor" };
  return best;
}
// Bound things beyond the everyday ones: something that needs them is bought when it can be.
const special = (l) => Object.keys(l.bound).some((id) => !SOURCE[id] && COSTS[id]?.[0] !== 23);
// Clover chance as set on the clover page.
const cloverRate = () => Math.min(0.99, Math.max(0.01, (+load("clover.rates", {}).cloverPct || 28.96) / 100));

const makePlanner = (owned) => createPlanner({
  owned, recipes: LG_RECIPES, alts: LG_ALTS, cooldown: COOLDOWN, special, force: state.force, version: state.version,
  rates: { [CLOVER]: cloverRate() }, raw: $("intermediates").value === "raw", learned: state.account?.recipes,
  price: (id) => marketPrice(id).unit, isBound: (id) => !!state.items[id]?.bound,
});
function planList(owned) {
  const p = makePlanner(owned), total = p.empty();
  const rows = state.list.map((e) => { const l = p.make(e.id, e.count); p.merge(total, l); return { e, l }; });
  return { rows, total };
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
const station = (r) => { const l = r[2].split("/"); return esc(l.length > 3 ? "any crafter" : l.join(", ")) + (r[3] ? ` ${r[3]}` : ""); };
const sheetTag = (recipe) => {
  if (!recipe) return "";
  const known = state.account?.recipes;
  return known ? (known.has(recipe) ? "" : `<span class="tag warn">recipe not learned</span>`) : `<span class="tag">recipe sheet</span>`;
};
const keys = (m) => Object.keys(m).map(Number);
const costCell = (l) => coins(l.cost) + (keys(l.noPrice).length || keys(l.cooldown).length ? `<span class="from warn">+ unpriced</span>`
  : keys(l.bound).length ? `<span class="from">+ things to earn</span>` : "");

// ---------- picker and list ----------
const inList = (id) => state.list.find((e) => e.id === id);
function tile(id, label) {
  const n = inList(id)?.count || 0, icon = state.items[id]?.icon, got = state.account?.armory[id] || 0;
  const title = `${label}: ${nameOf(id)}${got ? ` (${got} in your armory)` : ""}`;
  return `<button type="button" class="ftile${n ? " on" : ""}${got ? " lg-got" : ""}" data-item="${id}" title="${esc(title)}" aria-label="${esc(title)}" aria-pressed="${!!n}">${icon ? `<img src="${esc(icon)}" alt="">` : `<span class="ft-text">${esc(label.slice(0, 2))}</span>`}${n > 1 ? `<span class="stk">${n}</span>` : ""}</button>`;
}
function renderPicker() {
  const line = $("line").value;
  $("lineNote").textContent = LINE_NOTE[line] || "";
  $("weightTiles").innerHTML = WEIGHTS.map((w) => `<button type="button" class="role role-armor${state.weight === w ? " on" : ""}" data-weight="${w}" aria-pressed="${state.weight === w}">${w}</button>`).join("");
  $("armorTiles").innerHTML = Object.entries(PIECES).map(([p, label]) => tile(LG_ARMOR[line][`${state.weight}.${p}`], label)).join("") +
    `<button type="button" class="secondary small" id="fullSet">Full set</button>`;
  const groups = {};
  for (const [id, group, type] of LG_OTHER) ((groups[group] ||= {})[type] ||= []).push(id);
  $("otherTiles").innerHTML = Object.entries(groups).sort((a, b) => (b[0] === "Weapons") - (a[0] === "Weapons")).map(([, types]) => Object.entries(types).sort((a, b) => a[0].localeCompare(b[0]))
    .map(([type, ids]) => `<div class="fgroup"><span class="rf-label">${esc(type)}</span><div class="fgroup-items">${ids.map((id) => tile(id, type)).join("")}</div></div>`).join("")).join("");
}
function renderList(plan) {
  if (!state.list.length) { $("list").innerHTML = `<p class="note">Nothing yet. Click an armor piece, <em>Full set</em> or another legendary above.</p>`; return; }
  const priced = !!state.updated;
  const body = plan.rows.map(({ e, l }, i) => {
    const got = state.account?.armory[e.id], unit = marketPrice(e.id).unit;
    const max = armorInfo[e.id] ? 1 : otherInfo[e.id]?.[3] || 1;
    return `<tr><td>${itemCell(e.id, esc(kindOf(e.id)) + (got ? ` · <span class="pos">${got} in your armory</span>` : "") + sheetTag(LG_RECIPES[e.id][4]))}</td>
      <td>${max > 1 ? `<input type="number" class="ac-count" min="1" max="${max}" value="${e.count}" data-i="${i}" aria-label="Count">` : e.count}</td>
      <td><strong>${priced ? costCell(l) : "…"}</strong></td><td>${isFinite(unit) ? coins(unit * e.count) : "—"}</td>
      <td><button type="button" class="secondary small ac-del" data-del="${i}" aria-label="Remove">✕</button></td></tr>`;
  }).join("");
  $("list").innerHTML = `<div class="scroll"><table class="ac-list"><thead><tr><th>Item</th><th>Count</th><th>Crafting</th><th>Trading Post</th><th></th></tr></thead><tbody>${body}</tbody></table></div>`;
}

// ---------- crafting tree ----------
const versionList = (id) => (LG_ALTS[id]?.length <= 6 ? LG_ALTS[id] : null); // 50 ways to make an Amalgamated Gemstone: always the cheapest
function versionLabels(id) {
  const list = versionList(id);
  if (!list) return null;
  // Only what differs between the versions.
  const labels = list.map((r, i) => r[1].filter(([x, n]) => !list.every((o) => o[1].some(([y, m]) => x === y && n === m))).map(([x, n]) => `${n > 1 ? n + " " : ""}${nameOf(x)}`).join(" + ") || `Recipe ${i + 1}`);
  return labels.map((t, i) => (labels.indexOf(t) !== labels.lastIndexOf(t) ? `${t} (${i + 1})` : t)); // same names, e.g. per armor class
}
const tree = createCraftTree($("tree"), {
  key: "leg.tree", canHave: true, name: (id) => nameOf(id), icon: (id) => state.items[id]?.icon, coins: (v) => coins(v), station,
  price: (id) => marketPrice(id).unit, hint: hintOf,
  estimate: (x) => (x.id === CLOVER ? `about ${x.crafts.toLocaleString()} forges at ${+(cloverRate() * 100).toFixed(1)}% each` : ""),
  choice: (id) => ({ canBuy: isFinite(marketPrice(id).unit), canCraft: !!LG_RECIPES[id], canHave: !!state.items[id]?.bound }),
  onChoice: (id, to, n) => {
    if (to === "have") { state.got[id] = (state.got[id] || 0) + n; save("leg.got", state.got); }
    else { state.force[id] = to; save("leg.force", state.force); }
    render();
  },
  versions: versionLabels, versionOf: (x) => versionList(x.id).indexOf(x.recipe),
  onVersion: (id, i) => { state.version[id] = i; save("leg.version", state.version); render(); },
});
function renderTree(plan) {
  $("tree").hidden = !state.list.length || !state.updated;
  const n = keys(state.force).length + keys(state.version).length + keys(state.got).length;
  $("resetChoices").hidden = !n;
  $("resetChoices").textContent = `Undo my choices in the tree (${n})`;
  if (!$("tree").hidden) tree.draw(plan.total.nodes.map((x) => ({ ...x, fixed: true })));
}

// ---------- results ----------
function renderResult(plan, full) {
  if (!state.list.length || !state.updated) { $("summary").innerHTML = $("result").innerHTML = ""; return; }
  const open = new Set([...$("result").querySelectorAll("details[open]")].map((d) => d.dataset.k));
  const { total } = plan, owned = !!state.account, using = owned && $("useOwned").checked;
  const pieces = state.list.reduce((s, e) => s + e.count, 0);

  // Currencies for what's still missing.
  const cur = {};
  for (const id of keys(total.bound)) if (COSTS[id]) cur[COSTS[id][0]] = (cur[COSTS[id][0]] || 0) + total.bound[id] * COSTS[id][1];
  const card = (label, value, sub, hl) => `<div class="card${hl ? " hl" : ""}"><span class="label">${label}</span><strong>${value}</strong>${sub ? `<span class="from">${sub}</span>` : ""}</div>`;
  const incomplete = keys(total.noPrice).length || keys(total.cooldown).length;
  const cards = card("To pay", coins(total.cost), incomplete ? `<span class="warn">without the unpriced materials below</span>` : `${pieces} item${pieces === 1 ? "" : "s"}, ${$("buyMode").value === "buy" ? "with buy orders" : "bought instantly"}`, true) +
    keys(cur).map((c) => { const n = Math.ceil(cur[c] - 1e-9), w = state.account?.wallet[c]; return card(CURRENCY[c], n.toLocaleString(), w == null ? "for what's still missing" : w >= n ? `<span class="pos">you have ${w.toLocaleString()}</span>` : `you have ${w.toLocaleString()}`); }).join("") +
    (owned ? card("Owning nothing", coins(full.total.cost), `what you own saves ${coins(Math.max(0, full.total.cost - total.cost))}`) : "");
  const noPrice = keys(total.noPrice).length ? `<p class="note"><span class="warn">No price on the Trading Post:</span> ${keys(total.noPrice).map((id) => `${total.noPrice[id]}× ${esc(nameOf(id))}`).join(", ")}.</p>` : "";
  $("summary").innerHTML = `<section class="panel"><div class="cards">${cards}</div>${noPrice}</section>`;

  const lines = keys(total.buy).map((id) => ({ id, n: total.buy[id], ...marketPrice(id) })).map((l) => ({ ...l, cost: l.n * l.unit })).sort((a, b) => b.cost - a.cost);
  const shopping = lines.length ? `<div class="scroll"><table><thead><tr><th>Item</th>${using ? "<th>Used from account</th>" : ""}<th>Buy (stacks)</th><th>Unit price</th><th>Cost</th></tr></thead><tbody>${lines.map((l) => `<tr>
      <td>${itemCell(l.id, l.how === "vendor" ? "vendor" : "")}</td>${using ? `<td>${(total.used[l.id] || 0).toLocaleString()}</td>` : ""}
      <td><strong>${stacks(l.n)}</strong>${l.n >= STACK ? `<span class="from">${l.n.toLocaleString()} total</span>` : ""}</td><td>${coins(l.unit)}</td><td>${coins(l.cost)}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td colspan="${using ? 4 : 3}">Total</td><td>${coins(total.cost)}</td></tr></tfoot></table></div>` : `<p class="note">Nothing to buy.</p>`;

  // Bound and daily materials: needed, owned, still missing. Biggest gaps first.
  const miss = (id) => (total.bound[id] || 0) + (total.cooldown[id] || 0);
  const ids = [...new Set([...keys(total.bound), ...keys(total.cooldown), ...keys(total.used).filter((id) => COOLDOWN.has(id) || (state.items[id]?.bound && !LG_RECIPES[id]))])]
    .sort((a, b) => !!miss(b) - !!miss(a) || nameOf(a).localeCompare(nameOf(b)));
  const earn = ids.length ? `<section class="panel"><div class="table-head"><h2>To earn</h2><span class="recipe">Gold can't buy these, so they're not in the cost.</span></div>
    <div class="scroll"><table><thead><tr><th>Item</th><th>Needed</th><th>Have</th><th>Missing</th></tr></thead><tbody>${ids.map((id) => {
      const m = miss(id), have = total.used[id] || 0;
      return `<tr><td>${itemCell(id, esc(COOLDOWN.has(id) ? "one craft per day" : hintOf(id) || ""))}</td><td>${(have + m).toLocaleString()}</td><td>${have.toLocaleString()}</td><td>${m ? `<strong class="neg">${m.toLocaleString()}</strong>` : `<span class="pos">✓</span>`}</td></tr>`;
    }).join("")}</tbody></table></div></section>` : "";

  const order = craftOrder(total.nodes);
  const steps = order.map(({ id, crafts, recipe: r }) => `<li>${crafts.toLocaleString()}× <strong>${esc(nameOf(id))}</strong> <span class="from inline">${station(r)}${id === CLOVER ? " · average number of forges" : r[0] > 1 ? ` · makes ${r[0]} each` : ""}</span>${sheetTag(r[4])}</li>`).join("");

  $("result").innerHTML = `<section class="panel"><div class="table-head"><h2>Shopping list</h2><button id="copyList" type="button" class="secondary small">Copy shopping list</button></div>${shopping}</section>
    ${earn}<details class="panel" data-k="steps"${open.has("steps") ? " open" : ""}><summary>All crafting steps in order (${order.length})</summary><ol class="plan-list">${steps}</ol></details>`;
  $("copyList").onclick = (ev) => {
    const btn = ev.currentTarget, text = lines.map((l) => `${nameOf(l.id)}: ${stacks(l.n)}${l.n >= STACK ? ` (${l.n})` : ""}`).join("\n");
    navigator.clipboard?.writeText(text).then(() => { btn.textContent = "Copied"; setTimeout(() => (btn.textContent = "Copy shopping list"), 1500); }, () => {});
  };
}

// Cooldown materials on the account are always used, the rest only with "Subtract what I own". What was marked "have it" always counts.
function ownedStock() {
  const all = state.account?.have || {};
  const have = { ...($("useOwned").checked ? all : Object.fromEntries(Object.entries(all).filter(([id]) => COOLDOWN.has(Number(id))))) };
  for (const id in state.got) have[id] = (have[id] || 0) + state.got[id];
  return have;
}
function render() {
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

// ---------- events ----------
function changed() { save("leg.list", state.list); render(); }
function toggle(id) {
  if (inList(id)) state.list = state.list.filter((e) => e.id !== id);
  else state.list.push({ id, count: 1 });
  changed();
}
function init() {
  $("line").innerHTML = Object.keys(LG_LINES).filter((l) => LG_ARMOR[l]).map((l) => `<option value="${esc(l)}">${esc(l)} (${esc(LG_LINES[l])})</option>`).join("");
  const fields = ["buyMode", "intermediates", "useOwned", "line"], prefs = load("leg.prefs", {});
  if (WEIGHTS.includes(prefs.weight)) state.weight = prefs.weight;
  for (const id of fields) if (prefs[id] != null && (id !== "line" || LG_ARMOR[prefs[id]])) { if ($(id).type === "checkbox") $(id).checked = prefs[id]; else $(id).value = prefs[id]; }
  const savePrefs = () => save("leg.prefs", { weight: state.weight, ...Object.fromEntries(fields.map((id) => [id, $(id).type === "checkbox" ? $(id).checked : $(id).value])) });
  for (const id of fields) $(id).addEventListener("change", () => { savePrefs(); render(); });

  $("weightTiles").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-weight]");
    if (b) { state.weight = b.dataset.weight; savePrefs(); renderPicker(); }
  });
  $("armorTiles").addEventListener("click", (ev) => {
    const b = ev.target.closest("button");
    if (!b) return;
    if (b.dataset.item) return toggle(Number(b.dataset.item));
    for (const p of Object.keys(PIECES)) { const id = LG_ARMOR[$("line").value][`${state.weight}.${p}`]; if (!inList(id)) state.list.push({ id, count: 1 }); }
    changed();
  });
  $("otherTiles").addEventListener("click", (ev) => { const b = ev.target.closest("[data-item]"); if (b) toggle(Number(b.dataset.item)); });
  $("list").addEventListener("click", (ev) => { const b = ev.target.closest("[data-del]"); if (b) { state.list.splice(Number(b.dataset.del), 1); changed(); } });
  $("list").addEventListener("change", (ev) => {
    const e = state.list[ev.target.dataset.i];
    if (e) { e.count = Math.min(Number(ev.target.max) || 1, Math.max(1, Math.floor(ev.target.value) || 1)); changed(); }
  });
  $("clearList").onclick = () => { state.list = []; changed(); };
  $("resetChoices").onclick = () => { for (const k of ["force", "version", "got"]) { state[k] = {}; save("leg." + k, {}); } render(); };

  $("refresh").onclick = refresh;
  $("saveKey").onclick = async () => { state.apiKey = $("apiKey").value.trim(); save("apiKey", state.apiKey); state.account = null; renderAccount(); await refreshAccount(); render(); };
  $("clearKey").onclick = () => { state.apiKey = ""; state.account = null; state.accountError = ""; save("apiKey", ""); renderAccount(); render(); };

  renderAccount();
  render();
  refresh();
  setInterval(refresh, 5 * 60 * 1000);
}
init();
