"use strict";

const API = "https://api.guildwars2.com/v2";
const DUST = 24277;          // Pile of Crystalline Dust
const SPIRIT_SHARD = 23;     // wallet currency id
const STONES_PER_SHARD = 10; // Philosopher's Stones from Miyani

const MATERIALS = {
  fine: [
    { t5: 24294, t6: 24295 }, // Blood
    { t5: 24341, t6: 24358 }, // Bone
    { t5: 24350, t6: 24351 }, // Claw
    { t5: 24356, t6: 24357 }, // Fang
    { t5: 24288, t6: 24289 }, // Scale
    { t5: 24299, t6: 24300 }, // Totem
    { t5: 24282, t6: 24283 }, // Venom
  ],
  common: [
    { t5: 19700, t6: 19701 }, // Ore
    { t5: 19722, t6: 19725 }, // Wood
    { t5: 19748, t6: 19745 }, // Cloth
    { t5: 19729, t6: 19732 }, // Leather
  ],
};

const DEFAULT_RECIPES = {
  fine:   { t5Qty: 50,  t6Qty: 1, dustQty: 5, stones: 5, avgOut: 6.91 },
  common: { t5Qty: 250, t6Qty: 1, dustQty: 5, stones: 5, avgOut: 6.91 },
};

const RECIPE_FIELDS = [
  ["t5Qty", "T5 input"],
  ["t6Qty", "T6 input"],
  ["dustQty", "Crystalline Dust"],
  ["stones", "Philosopher's Stones"],
  ["avgOut", "Average T6 output"],
];

const STACK = 250;

const COLUMNS = [
  { key: "sel",     label: "", nosort: true },
  { key: "name",    label: "Material" },
  { key: "t5",      label: "T5 each" },
  { key: "t6",      label: "T6 each" },
  { key: "cost",    label: "Cost / craft" },
  { key: "revenue", label: "Revenue / craft" },
  { key: "profit",  label: "Profit / craft" },
  { key: "perShard",label: "Profit / shard" },
  { key: "total",   label: "If all shards here" },
  { key: "storage", label: "Storage covers", account: true },
];

const state = {
  items: {},       // id -> {name, icon}
  prices: {},      // id -> {buy, sell}
  recipes: load("recipes", structuredClone(DEFAULT_RECIPES)),
  apiKey: load("apiKey", ""),
  account: null,   // {materials: {id: count}, shards}
  selected: new Set(load("selected", MATERIALS.fine.map((m) => m.t6))),
  sort: { key: "perShard", asc: false },
  updated: null,
};

const $ = (id) => document.getElementById(id);

// ---------- storage helpers ----------
function load(key, fallback) {
  try {
    const raw = localStorage.getItem("ssc." + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch { return fallback; }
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
  const ids = new Set([DUST]);
  for (const group of Object.values(MATERIALS)) {
    for (const m of group) { ids.add(m.t5); ids.add(m.t6); }
  }
  return [...ids];
}

async function loadItems() {
  const items = await getJSON("/items?ids=" + allIds().join(",") + "&lang=en");
  for (const it of items) state.items[it.id] = { name: it.name, icon: it.icon };
}

async function loadPrices() {
  const prices = await getJSON("/commerce/prices?ids=" + allIds().join(","));
  for (const p of prices) {
    state.prices[p.id] = { buy: p.buys.unit_price, sell: p.sells.unit_price };
  }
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
  const shard = wallet.find((w) => w.id === SPIRIT_SHARD);
  state.account = { materials: counts, shards: shard ? shard.value : 0 };
}

// ---------- math ----------
function price(id, mode) {
  const p = state.prices[id];
  if (!p) return NaN;
  return mode === "buy" ? p.buy : p.sell;
}

function compute(group, m) {
  const r = state.recipes[group];
  const buyMode = $("buyMode").value;
  const sellMode = $("sellMode").value;
  const feeMult = $("fees").checked ? 0.85 : 1;
  const shardsPerCraft = r.stones / STONES_PER_SHARD;

  const t5 = price(m.t5, buyMode);
  const t6In = price(m.t6, buyMode);
  const dust = price(DUST, buyMode);
  const t6Out = price(m.t6, sellMode);

  const cost = r.t5Qty * t5 + r.t6Qty * t6In + r.dustQty * dust;
  const revenue = r.avgOut * t6Out * feeMult;
  const profit = revenue - cost;
  const perShard = shardsPerCraft > 0 ? profit / shardsPerCraft : NaN;

  const shards = Math.max(0, Number($("shards").value) || 0);
  const crafts = shardsPerCraft > 0 ? Math.floor(shards / shardsPerCraft) : 0;

  let storage = null;
  if (state.account) {
    const have = state.account.materials;
    const lim = [
      r.t5Qty ? Math.floor((have[m.t5] || 0) / r.t5Qty) : Infinity,
      r.t6Qty ? Math.floor((have[m.t6] || 0) / r.t6Qty) : Infinity,
      r.dustQty ? Math.floor((have[DUST] || 0) / r.dustQty) : Infinity,
    ];
    storage = Math.min(...lim);
    if (!isFinite(storage)) storage = 0;
  }

  return {
    id: m.t6,
    name: state.items[m.t6]?.name || String(m.t6),
    from: state.items[m.t5]?.name || String(m.t5),
    icon: state.items[m.t6]?.icon,
    t5, t6: t6Out, cost, revenue, profit, perShard,
    total: profit * crafts,
    storage,
  };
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
function signed(v) {
  const cls = v > 0 ? "pos" : v < 0 ? "neg" : "";
  return `<span class="${cls}">${coins(v)}</span>`;
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

// ---------- rendering ----------
function renderTable(group) {
  const table = $("table-" + group);
  const cols = COLUMNS.filter((c) => !c.account || state.account);
  const rows = MATERIALS[group].map((m) => compute(group, m));

  const { key, asc } = state.sort;
  rows.sort((a, b) => {
    const x = a[key], y = b[key];
    const cmp = typeof x === "string" ? x.localeCompare(y) : (x ?? -Infinity) - (y ?? -Infinity);
    return asc ? cmp : -cmp;
  });
  const bestPerShard = Math.max(...rows.map((r) => r.perShard).filter(isFinite));

  const head = cols.map((c) => {
    if (c.key === "sel") {
      const all = MATERIALS[group].every((m) => state.selected.has(m.t6));
      return `<th class="sel"><input type="checkbox" data-selall="${group}" ${all ? "checked" : ""} title="Select all"></th>`;
    }
    return `<th data-key="${c.key}" class="${c.key === key ? "sorted" + (asc ? " asc" : "") : ""}">${c.label}</th>`;
  }).join("");

  const body = rows.map((r) => {
    const cells = cols.map((c) => {
      switch (c.key) {
        case "sel":
          return `<td class="sel"><input type="checkbox" data-sel="${r.id}" ${state.selected.has(r.id) ? "checked" : ""}></td>`;
        case "name":
          return `<td><div class="mat">${r.icon ? `<img src="${esc(r.icon)}" alt="" loading="lazy">` : ""}<div>${esc(r.name)}<span class="from">from ${esc(r.from)}</span></div></div></td>`;
        case "t5": case "t6": case "cost": case "revenue":
          return `<td>${coins(r[c.key])}</td>`;
        case "profit": case "perShard": case "total":
          return `<td>${signed(r[c.key])}</td>`;
        case "storage":
          return `<td>${r.storage == null ? "—" : r.storage.toLocaleString() + " crafts"}</td>`;
      }
    }).join("");
    const best = r.perShard === bestPerShard && r.perShard > 0;
    return `<tr class="${best ? "best" : ""}">${cells}</tr>`;
  }).join("");

  table.innerHTML = `<thead><tr>${head}</tr></thead><tbody>${body}</tbody>`;

  const r = state.recipes[group];
  document.querySelector(`.recipe[data-group="${group}"]`).textContent =
    `${r.t5Qty}× T5 + ${r.t6Qty}× T6 + ${r.dustQty}× Crystalline Dust + ${r.stones}× Philosopher's Stone ` +
    `(${r.stones / STONES_PER_SHARD} shard) → avg ${r.avgOut} T6`;
}

function render() {
  renderTable("fine");
  renderTable("common");
  renderPlan();
  renderTarget();
}

// ---------- craft target ----------
// Expected crafts to own `target` T6: buy t6Qty as seed, each craft nets (avgOut - t6Qty).
function renderTarget() {
  const out = $("targetOut");
  const target = Math.max(0, Math.floor(Number($("target").value) || 0));
  const useStorage = $("targetUseStorage").checked && !!state.account;
  const have = useStorage ? state.account.materials : {};
  const picks = [];
  for (const [group, list] of Object.entries(MATERIALS)) {
    for (const m of list) if (state.selected.has(m.t6)) picks.push({ group, m });
  }
  if (!picks.length || !target) {
    out.innerHTML = `<p class="note">Tick materials in the tables above and enter a target.</p>`;
    return;
  }

  let dustOwned = have[DUST] || 0;
  const tot = { cost: 0, shards: 0, direct: 0, dust: 0 };
  const rows = picks.map(({ group, m }) => {
    const r = state.recipes[group];
    const net = r.avgOut - r.t6Qty;
    const ownedT6 = have[m.t6] || 0;
    const missing = Math.max(0, target - ownedT6);
    const seed = missing > 0 && ownedT6 < r.t6Qty ? r.t6Qty - ownedT6 : 0;
    const crafts = missing > 0 && net > 0 ? Math.ceil((missing - seed) / net) : 0;

    const t5 = Math.max(0, crafts * r.t5Qty - (have[m.t5] || 0));
    const dustNeed = crafts * r.dustQty;
    const dustFromStock = Math.min(dustOwned, dustNeed);
    dustOwned -= dustFromStock;
    const dust = dustNeed - dustFromStock;

    const cost = t5 * price(m.t5, "buy") + dust * price(DUST, "buy") + seed * price(m.t6, "buy");
    const shards = crafts * r.stones / STONES_PER_SHARD;
    const direct = missing * price(m.t6, "buy");
    tot.cost += cost; tot.shards += shards; tot.direct += direct; tot.dust += dust;

    return `<tr>
      <td><div class="mat">${state.items[m.t6]?.icon ? `<img src="${esc(state.items[m.t6].icon)}" alt="" loading="lazy">` : ""}<div>${esc(state.items[m.t6]?.name || m.t6)}
        <span class="from">${useStorage ? `${ownedT6.toLocaleString()} owned, ` : ""}${missing.toLocaleString()} to make</span></div></div></td>
      <td>${crafts.toLocaleString()}</td>
      <td><strong>${stacks(t5)}</strong><span class="from">${esc(state.items[m.t5]?.name || m.t5)}</span></td>
      <td>${stacks(dust)}</td>
      <td>${seed}</td>
      <td>${coins(cost)}</td>
      <td>${+shards.toFixed(1)}</td>
      <td>${coins(direct)}</td>
      <td>${signed(direct - cost)}</td>
    </tr>`;
  }).join("");

  out.innerHTML = `
    <div class="scroll"><table>
      <thead><tr><th>T6 material</th><th>Crafts</th><th>T5 to buy</th><th>Dust to buy</th><th>T6 seed</th>
        <th>Buy-order cost</th><th>Shards</th><th>Buy T6 directly</th><th>Saved vs direct</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td>Total</td><td></td><td></td><td>${stacks(tot.dust)}</td><td></td>
        <td>${coins(tot.cost)}</td><td>${+tot.shards.toFixed(1)}</td><td>${coins(tot.direct)}</td><td>${signed(tot.direct - tot.cost)}</td></tr></tfoot>
    </table></div>
    <p class="note">${Math.ceil(tot.shards * STONES_PER_SHARD).toLocaleString()} Philosopher's Stones (${Math.ceil(tot.shards)} shards).
      Gold per shard saved: ${tot.shards ? coins((tot.direct - tot.cost) / tot.shards) : "—"}.
      Crafts are based on the average yield, so the real result varies (5–12 per craft); keep some margin.
      ${$("targetUseStorage").checked && !state.account ? "Add an API key to subtract what's in storage." : ""}</p>`;
}

// ---------- spending plan ----------
function stacks(n) {
  const s = Math.floor(n / STACK), rest = n % STACK;
  if (!s) return `${rest}`;
  return rest ? `${s} × ${STACK} + ${rest}` : `${s} × ${STACK}`;
}

function buildPlan() {
  const buyMode = $("buyMode").value;
  const shards = Math.max(0, Math.floor(Number($("shards").value) || 0));
  const picks = [];
  for (const [group, list] of Object.entries(MATERIALS)) {
    for (const m of list) if (state.selected.has(m.t6)) picks.push({ group, m });
  }
  if (!picks.length) return { picks, shards, lines: [] };

  const each = shards / picks.length;
  const have = state.account?.materials || {};
  const lines = [];   // {id, name, icon, need, have, buy, unit, role}
  const dustNeed = { need: 0 };
  let stonesTotal = 0, profitTotal = 0;

  const perMat = picks.map(({ group, m }) => {
    const r = state.recipes[group];
    const shardsPerCraft = r.stones / STONES_PER_SHARD;
    const crafts = shardsPerCraft > 0 ? Math.floor(each / shardsPerCraft + 1e-9) : 0;
    const row = compute(group, m);
    stonesTotal += crafts * r.stones;
    profitTotal += crafts * row.profit;
    dustNeed.need += crafts * r.dustQty;
    return {
      group, m, crafts, row,
      shards: crafts * shardsPerCraft,
      t5Need: crafts * r.t5Qty,
      // Each craft returns ~avgOut T6, so only the first craft needs T6 bought in.
      t6Need: crafts ? r.t6Qty : 0,
    };
  });

  const line = (id, need) => {
    const owned = have[id] || 0;
    const buy = Math.max(0, need - owned);
    const unit = price(id, buyMode);
    return { id, name: state.items[id]?.name || String(id), icon: state.items[id]?.icon, need, owned, buy, unit, cost: buy * unit };
  };
  for (const p of perMat) {
    if (!p.crafts) continue;
    lines.push({ ...line(p.m.t5, p.t5Need), mat: p });
    lines.push({ ...line(p.m.t6, p.t6Need), mat: p, sub: true });
  }
  if (dustNeed.need) lines.push({ ...line(DUST, dustNeed.need), shared: true });

  const shardsUsed = stonesTotal / STONES_PER_SHARD;
  return { picks, perMat, lines, shards, each, stonesTotal, shardsUsed, profitTotal,
           costTotal: lines.reduce((s, l) => s + l.cost, 0) };
}

function renderPlan() {
  const out = $("plan");
  const plan = buildPlan();
  if (!plan.picks.length) { out.innerHTML = `<p class="note">Tick materials in the tables above to build a plan.</p>`; return; }
  const acct = !!state.account;

  const summary = plan.perMat.map((p) =>
    `<li><strong>${esc(p.row.name)}</strong>: ${p.crafts} crafts (${+p.shards.toFixed(2)} shards), expected ${signed(p.crafts * p.row.profit)}</li>`
  ).join("");

  const rows = plan.lines.map((l) => `
    <tr class="${l.sub ? "sub" : ""}">
      <td><div class="mat">${l.icon ? `<img src="${esc(l.icon)}" alt="" loading="lazy">` : ""}<div>${esc(l.name)}${l.shared ? `<span class="from">shared by all selected</span>` : ""}${l.sub ? `<span class="from">seed for the first craft, then reuse output</span>` : ""}</div></div></td>
      <td>${l.need.toLocaleString()}</td>
      ${acct ? `<td>${l.owned.toLocaleString()}</td>` : ""}
      <td><strong>${stacks(l.buy)}</strong><span class="from">${l.buy.toLocaleString()} total</span></td>
      <td>${coins(l.unit)}</td>
      <td>${coins(l.cost)}</td>
    </tr>`).join("");

  const leftover = plan.shards - plan.shardsUsed;
  out.innerHTML = `
    <p class="note">${plan.shards} shards ÷ ${plan.picks.length} materials = ${+plan.each.toFixed(2)} shards each.
      Buy <strong>${plan.stonesTotal}</strong> Philosopher's Stones (${+plan.shardsUsed.toFixed(2)} shards${leftover > 0.001 ? `, ${+leftover.toFixed(2)} left over` : ""}).</p>
    <ul class="plan-list">${summary}</ul>
    <div class="scroll"><table>
      <thead><tr><th>Item</th><th>Needed</th>${acct ? "<th>In storage</th>" : ""}<th>Buy (stacks)</th><th>Unit price</th><th>Cost</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td colspan="${acct ? 5 : 4}">Total buy-in</td><td>${coins(plan.costTotal)}</td></tr>
        <tr><td colspan="${acct ? 5 : 4}">Expected profit (at market value)</td><td>${signed(plan.profitTotal)}</td></tr></tfoot>
    </table></div>`;
}

function copyPlan() {
  const plan = buildPlan();
  if (!plan.lines?.length) return;
  const text = [
    `Philosopher's Stone: ${plan.stonesTotal}`,
    ...plan.lines.filter((l) => l.buy > 0).map((l) => `${l.name}: ${stacks(l.buy)} (${l.buy})`),
  ].join("\n");
  navigator.clipboard?.writeText(text).then(
    () => { $("copyPlan").textContent = "Copied"; setTimeout(() => ($("copyPlan").textContent = "Copy shopping list"), 1500); },
    () => {}
  );
}

function renderRecipeSettings() {
  const wrap = $("recipeSettings");
  wrap.innerHTML = Object.keys(DEFAULT_RECIPES).map((group) => `
    <fieldset>
      <legend>${group === "fine" ? "Fine" : "Common"}</legend>
      ${RECIPE_FIELDS.map(([f, label]) => `
        <div class="row"><span>${label}</span>
          <input type="number" min="0" step="${f === "avgOut" ? "0.01" : "1"}"
                 data-group="${group}" data-field="${f}" value="${state.recipes[group][f]}">
        </div>`).join("")}
    </fieldset>`).join("");
}

function renderAccount(error) {
  const info = $("accountInfo");
  $("apiKey").value = state.apiKey ? state.apiKey : "";
  if (error) { info.innerHTML = `<span class="status error">${esc(error)}</span>`; return; }
  if (!state.account) { info.textContent = state.apiKey ? "Loading…" : "No key set."; return; }
  const a = state.account;
  const dust = a.materials[DUST] || 0;
  info.innerHTML = `<div class="account-stats">
    <span>Spirit shards: <strong>${a.shards.toLocaleString()}</strong></span>
    <span>Crystalline Dust in storage: <strong>${dust.toLocaleString()}</strong></span>
    <button type="button" class="secondary" id="useShards">Use my shards</button>
  </div>`;
  $("useShards").onclick = () => { $("shards").value = a.shards; render(); };
}

function setStatus(text, isError) {
  const el = $("status");
  el.textContent = text;
  el.classList.toggle("error", !!isError);
}

// ---------- actions ----------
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
  const prefs = load("prefs", {});
  if (prefs.buyMode) $("buyMode").value = prefs.buyMode;
  if (prefs.sellMode) $("sellMode").value = prefs.sellMode;
  if (prefs.shards != null) $("shards").value = prefs.shards;
  if (prefs.fees != null) $("fees").checked = prefs.fees;
  if (prefs.target != null) $("target").value = prefs.target;
  if (prefs.targetUseStorage != null) $("targetUseStorage").checked = prefs.targetUseStorage;

  const savePrefs = () => save("prefs", {
    buyMode: $("buyMode").value, sellMode: $("sellMode").value,
    shards: $("shards").value, fees: $("fees").checked,
    target: $("target").value, targetUseStorage: $("targetUseStorage").checked,
  });
  for (const id of ["buyMode", "sellMode", "shards", "fees", "target", "targetUseStorage"]) {
    $(id).addEventListener("input", () => { savePrefs(); render(); });
  }

  $("refresh").onclick = refresh;

  $("copyPlan").onclick = copyPlan;

  document.querySelectorAll("table[id^=table-]").forEach((t) => t.addEventListener("change", (ev) => {
    const el = ev.target;
    if (el.dataset.sel) {
      const id = Number(el.dataset.sel);
      el.checked ? state.selected.add(id) : state.selected.delete(id);
    } else if (el.dataset.selall) {
      for (const m of MATERIALS[el.dataset.selall]) el.checked ? state.selected.add(m.t6) : state.selected.delete(m.t6);
    } else return;
    save("selected", [...state.selected]);
    render();
  }));

  document.querySelectorAll("table[id^=table-]").forEach((t) => t.addEventListener("click", (ev) => {
    const th = ev.target.closest("th[data-key]");
    if (!th) return;
    const key = th.dataset.key;
    state.sort = { key, asc: state.sort.key === key ? !state.sort.asc : key === "name" };
    render();
  }));

  renderRecipeSettings();
  $("recipeSettings").addEventListener("input", (ev) => {
    const el = ev.target;
    if (!el.dataset.field) return;
    const v = Number(el.value);
    if (!isFinite(v) || v < 0) return;
    state.recipes[el.dataset.group][el.dataset.field] = v;
    save("recipes", state.recipes);
    render();
  });
  $("resetRecipes").onclick = () => {
    state.recipes = structuredClone(DEFAULT_RECIPES);
    save("recipes", state.recipes);
    renderRecipeSettings();
    render();
  };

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
