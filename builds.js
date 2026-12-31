"use strict";

const API = "https://api.guildwars2.com/v2";
const PROF_SCHEMA = "2019-12-19T00:00:00.000Z"; // adds code + skills_by_palette to /v2/professions
const PROFESSIONS = ["Guardian", "Warrior", "Revenant", "Ranger", "Thief", "Engineer", "Elementalist", "Mesmer", "Necromancer"];
const WEIGHT = { Guardian: "Heavy", Warrior: "Heavy", Revenant: "Heavy", Ranger: "Medium", Thief: "Medium", Engineer: "Medium", Elementalist: "Light", Mesmer: "Light", Necromancer: "Light" };
// Weapon type ids in the build chat link (the list the game added with weapon mastery). Unknown ids are shown as numbers.
const WEAPON_CODES = { 5: "Axe", 35: "Longbow", 47: "Dagger", 49: "Focus", 50: "Greatsword", 51: "Hammer", 53: "Mace", 54: "Pistol", 85: "Rifle", 86: "Scepter", 87: "Shield", 89: "Staff", 90: "Sword", 102: "Torch", 103: "Warhorn", 107: "Shortbow", 265: "Spear", 6: "Speargun" };
const ITEM_WEAPON = { LongBow: "Longbow", ShortBow: "Shortbow", Harpoon: "Spear" }; // /v2/items names -> /v2/professions names

const SLOTS = [
  { key: "Helm", label: "Helm", kind: "armor", piece: "Helm" },
  { key: "Shoulders", label: "Shoulders", kind: "armor", piece: "Shoulders" },
  { key: "Coat", label: "Chest", kind: "armor", piece: "Coat" },
  { key: "Gloves", label: "Gloves", kind: "armor", piece: "Gloves" },
  { key: "Leggings", label: "Leggings", kind: "armor", piece: "Leggings" },
  { key: "Boots", label: "Boots", kind: "armor", piece: "Boots" },
  { key: "WeaponA1", label: "Set 1 main hand", kind: "weapon", hand: "main" },
  { key: "WeaponA2", label: "Set 1 off hand", kind: "weapon", hand: "off", pair: "WeaponA1" },
  { key: "WeaponB1", label: "Set 2 main hand", kind: "weapon", hand: "main", setB: true },
  { key: "WeaponB2", label: "Set 2 off hand", kind: "weapon", hand: "off", pair: "WeaponB1", setB: true },
  { key: "Backpack", label: "Back", kind: "trinket", piece: "Back" },
  { key: "Amulet", label: "Amulet", kind: "trinket", piece: "Amulet" },
  { key: "Ring1", label: "Ring 1", kind: "trinket", piece: "Ring" },
  { key: "Ring2", label: "Ring 2", kind: "trinket", piece: "Ring" },
  { key: "Accessory1", label: "Accessory 1", kind: "trinket", piece: "Accessory" },
  { key: "Accessory2", label: "Accessory 2", kind: "trinket", piece: "Accessory" },
  { key: "Relic", label: "Relic", kind: "relic" },
  { key: "HelmAquatic", label: "Breather", kind: "armor", piece: "HelmAquatic", aquatic: true },
  { key: "WeaponAquaticA", label: "Underwater weapon 1", kind: "weapon", hand: "aquatic", aquatic: true },
  { key: "WeaponAquaticB", label: "Underwater weapon 2", kind: "weapon", hand: "aquatic", aquatic: true, setB: true },
];
// Role tags for a template (any combination, e.g. Heal + Quickness).
const ROLES = [
  { key: "power", label: "Power DPS" },
  { key: "condi", label: "Condi DPS" },
  { key: "hybrid", label: "Hybrid DPS" },
  { key: "heal", label: "Heal" },
  { key: "quick", label: "Quickness" },
  { key: "alac", label: "Alacrity" },
  { key: "tank", label: "Tank" },
  { key: "support", label: "Support" },
];
const roleBadges = (t) => (t.roles || []).map((k) => ROLES.find((r) => r.key === k)).filter(Boolean)
  .map((r) => `<span class="role role-${r.key}">${r.label}</span>`).join("");
const SLOT = Object.fromEntries(SLOTS.map((s) => [s.key, s]));

// Default templates and an API snapshot (builds-defaults.js, from tools/build-builds-defaults.mjs).
const DEFAULTS = typeof BUILD_DEFAULTS !== "undefined" ? BUILD_DEFAULTS : [];
const SNAP = typeof BUILD_SNAPSHOT !== "undefined" ? BUILD_SNAPSHOT : null;
const SNAP_BY = SNAP ? {
  "/specializations": Object.fromEntries(SNAP.specializations.map((x) => [x.id, x])),
  "/traits": Object.fromEntries(SNAP.traits.map((x) => [x.id, x])),
  "/skills": Object.fromEntries(SNAP.skills.map((x) => [x.id, x])),
} : {};
// Older versions remembered the last checked character per profession: use those as main characters.
function migrateMainChars() {
  const out = {};
  for (const p of PROFESSIONS) { const v = load("builds.char." + p, ""); if (v) out[p] = v; }
  return out;
}
// First visit: start with the default templates.
// Default templates you haven't edited since they were added follow fixes to the bundled defaults.
function normFilter(f) {
  const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  return { type: arr(f.type), boon: arr(f.boon), armor: arr(f.armor), weapon: arr(f.weapon), relic: arr(f.relic) };
}
function syncDefaults(list) {
  const byId = new Map(DEFAULTS.map((d) => [d.id, d]));
  let changed = false;
  const out = list.map((t) => {
    const d = byId.get(t.id);
    if (!d || t.updated !== d.updated || JSON.stringify(t) === JSON.stringify(d)) return t;
    changed = true;
    return structuredClone(d);
  });
  if (changed) { try { localStorage.setItem("ssc.builds.templates", JSON.stringify(out)); } catch { /* ignore */ } }
  return out;
}
function seedDefaults() {
  const list = structuredClone(DEFAULTS);
  try { localStorage.setItem("ssc.builds.templates", JSON.stringify(list)); } catch { /* ignore */ }
  return list;
}
const D = typeof BUILDS_DATA !== "undefined" ? BUILDS_DATA : { runes: [], sigils: [], relics: [], stats: [] };
const familyOf = (name) => (name || "").replace(/^(Superior|Legendary|Major|Minor)\s+/i, "").trim();
const norm = (s) => familyOf(s).toLowerCase();

const state = {
  templates: syncDefaults(load("builds.templates", null) ?? seedDefaults()),
  selected: load("builds.selected", null),
  filter: load("builds.filter", "All"),
  roleFilter: normFilter(load("builds.roleFilter", {})),
  sort: load("builds.sort", "class"),
  mainChars: load("builds.mainChars", null) ?? migrateMainChars(),
  account: null, readiness: {}, skins: {},
  apiKey: load("apiKey", ""),
  professions: null,       // name -> /v2/professions entry
  profData: {},            // name -> { specs, traits, skills, palette, rpalette }
  pets: null, legends: null,
  chars: null,
  items: {}, itemstats: {}, hintSkills: {},
  build: null,             // decoded build of the selected template
};

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- storage ----------
function load(key, fallback) {
  try { const raw = localStorage.getItem("ssc." + key); return raw == null ? fallback : JSON.parse(raw); }
  catch { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem("ssc." + key, JSON.stringify(value)); } catch { /* ignore */ }
}
const saveTemplates = () => save("builds.templates", state.templates);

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
async function getMany(endpoint, ids, extra = "") {
  ids = [...new Set(ids.filter((x) => x != null && x !== 0))];
  const out = [];
  // Serve what the bundled snapshot has; fetch only the rest (e.g. skills added after it was made).
  const snap = !extra && SNAP_BY[endpoint];
  if (snap) {
    const rest = [];
    for (const id of ids) (snap[id] ? out.push(snap[id]) : rest.push(id));
    ids = rest;
  }
  const chunks = [];
  for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
  await Promise.all(chunks.map(async (c) => {
    try { out.push(...await getJSON(`${endpoint}?ids=${c.join(",")}${extra}`)); }
    catch (e) { if (!/no valid id/i.test(e.message)) throw e; }
  }));
  return out;
}
async function loadProfessions() {
  if (state.professions) return;
  const list = SNAP?.professions || await getJSON(`/professions?ids=all&v=${PROF_SCHEMA}`);
  state.professions = Object.fromEntries(list.map((p) => [p.id, p]));
}
async function loadProfData(name) {
  if (state.profData[name]) return state.profData[name];
  await loadProfessions();
  const prof = state.professions[name];
  const specs = await getMany("/specializations", prof.specializations);
  const traitIds = specs.flatMap((s) => [...s.major_traits, ...s.minor_traits]);
  const [traits, skills] = await Promise.all([
    getMany("/traits", traitIds),
    getMany("/skills", [...prof.skills_by_palette.map(([, s]) => s), ...Object.values(prof.weapons).flatMap((w) => w.skills.map((x) => x.id))]),
  ]);
  const pd = {
    specs: Object.fromEntries(specs.map((s) => [s.id, s])),
    traits: Object.fromEntries(traits.map((t) => [t.id, t])),
    skills: Object.fromEntries(skills.map((s) => [s.id, s])),
    palette: Object.fromEntries(prof.skills_by_palette.map(([p, s]) => [p, s])),
    rpalette: {},
  };
  for (const [p, s] of prof.skills_by_palette) if (!(s in pd.rpalette)) pd.rpalette[s] = p;
  if (name === "Ranger" && !state.pets) {
    state.pets = Object.fromEntries((SNAP?.pets || await getJSON("/pets?ids=all")).map((p) => [p.id, p]));
  }
  if (name === "Revenant" && !state.legends) {
    const legends = structuredClone(SNAP?.legends || await getJSON("/legends?ids=all&v=latest"));
    const swap = await getMany("/skills", legends.flatMap((l) => [l.swap, l.heal, l.elite, ...l.utilities]));
    state.legendSkills = Object.fromEntries(swap.map((s) => [s.id, s]));
    for (const l of legends) l.skill = state.legendSkills[l.swap];
    state.legends = Object.fromEntries(legends.map((l) => [l.code, l]));
  }
  if (name === "Revenant") {
    for (const l of Object.values(state.legends)) for (const id of [l.heal, l.elite, ...l.utilities]) if (state.legendSkills[id]) pd.skills[id] = state.legendSkills[id];
  }
  state.profData[name] = pd;
  return pd;
}

// ---------- build chat link ----------
// Layout (little endian): 0x0D, profession code, 3 × (specialization id, trait choices: 2 bits per tier),
// 10 × uint16 skill palette ids (heal, utility 1–3, elite; land and underwater interleaved),
// 16 profession bytes (ranger: 4 pet ids; revenant: 4 legend codes + 6 × uint16 inactive-legend utilities),
// then optionally uint8 weapon count + uint16 weapon type ids, uint8 override count + uint32 skill ids.
function emptyBuild(profCode) {
  return { prof: profCode, specs: [0, 1, 2].map(() => ({ id: 0, traits: [0, 0, 0] })), skills: Array(10).fill(0),
    pets: [0, 0, 0, 0], legends: [0, 0, 0, 0], inactive: Array(6).fill(0), weapons: [], overrides: [] };
}
function decodeBuild(link) {
  const m = String(link).trim().match(/^\[&([A-Za-z0-9+/=]+)\]$/) || String(link).trim().match(/^([A-Za-z0-9+/=]{40,})$/);
  if (!m) throw new Error("That is not a chat code. Build codes look like [&DQ…].");
  let bin;
  try { bin = atob(m[1]); } catch { throw new Error("The code is not valid base64."); }
  const b = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  if (b[0] !== 0x0D) throw new Error("That chat code is not a build template (it is type 0x" + b[0].toString(16).toUpperCase() + ").");
  if (b.length < 44) throw new Error("The build code is too short.");
  const u16 = (o) => b[o] | (b[o + 1] << 8);
  const u32 = (o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  const build = emptyBuild(b[1]);
  for (let i = 0; i < 3; i++) {
    const t = b[3 + i * 2];
    build.specs[i] = { id: b[2 + i * 2], traits: [t & 3, (t >> 2) & 3, (t >> 4) & 3] };
  }
  for (let i = 0; i < 10; i++) build.skills[i] = u16(8 + i * 2);
  build.pets = [b[28], b[29], b[30], b[31]];
  build.legends = [b[28], b[29], b[30], b[31]];
  for (let i = 0; i < 6; i++) build.inactive[i] = u16(32 + i * 2);
  let o = 44;
  if (b.length > o) {
    const n = b[o++];
    for (let i = 0; i < n && o + 1 < b.length; i++, o += 2) build.weapons.push(u16(o));
    if (o < b.length) {
      const k = b[o++];
      for (let i = 0; i < k && o + 3 < b.length; i++, o += 4) build.overrides.push(u32(o));
    }
  }
  return build;
}
function encodeBuild(build) {
  const len = 44 + 1 + build.weapons.length * 2 + 1 + build.overrides.length * 4;
  const b = new Uint8Array(len);
  const p16 = (o, v) => { b[o] = v & 255; b[o + 1] = (v >> 8) & 255; };
  b[0] = 0x0D; b[1] = build.prof;
  build.specs.forEach((s, i) => {
    b[2 + i * 2] = s.id;
    b[3 + i * 2] = (s.traits[0] & 3) | ((s.traits[1] & 3) << 2) | ((s.traits[2] & 3) << 4);
  });
  build.skills.forEach((v, i) => p16(8 + i * 2, v));
  const profName = profByCode(build.prof);
  if (profName === "Ranger") build.pets.forEach((v, i) => { b[28 + i] = v; });
  if (profName === "Revenant") {
    build.legends.forEach((v, i) => { b[28 + i] = v; });
    build.inactive.forEach((v, i) => p16(32 + i * 2, v));
  }
  let o = 44;
  b[o++] = build.weapons.length;
  for (const w of build.weapons) { p16(o, w); o += 2; }
  b[o++] = build.overrides.length;
  for (const s of build.overrides) { b[o] = s & 255; b[o + 1] = (s >>> 8) & 255; b[o + 2] = (s >>> 16) & 255; b[o + 3] = (s >>> 24) & 255; o += 4; }
  return "[&" + btoa(String.fromCharCode(...b)) + "]";
}
function profByCode(code) {
  if (state.professions) for (const p of Object.values(state.professions)) if (p.code === code) return p.id;
  return PROFESSIONS[[1, 2, 9, 4, 5, 3, 6, 7, 8].indexOf(code)] || null;
}
const profCode = (name) => state.professions?.[name]?.code ?? [1, 2, 9, 4, 5, 3, 6, 7, 8][PROFESSIONS.indexOf(name)];

// Trait ids chosen in a build: [[spec, [traitId×3]]×3]
function chosenTraits(build, pd) {
  return build.specs.map((s) => {
    const spec = pd.specs[s.id];
    return { id: s.id, traits: s.traits.map((c, tier) => (spec && c ? spec.major_traits[tier * 3 + c - 1] : 0)) };
  });
}

// ---------- templates ----------
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function current() { return state.templates.find((t) => t.id === state.selected) || null; }
function blankTemplate(prof) {
  return { id: newId(), name: "New " + prof + " build", profession: prof, code: "", gear: {}, notes: "", updated: Date.now() };
}
function touch(t) { t.updated = Date.now(); saveTemplates(); }

function shareCode(t) {
  const payload = { n: t.name, p: t.profession, c: t.code, g: t.gear, o: t.notes, r: t.roles || [], ...(t.skillHints ? { k: t.skillHints } : {}) };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  return "GW2BT1:" + btoa(String.fromCharCode(...bytes));
}
function fromShareCode(text) {
  text = text.trim();
  if (/^\[&/.test(text)) {
    const build = decodeBuild(text);
    const prof = profByCode(build.prof);
    if (!prof) throw new Error("Unknown profession in that code.");
    const t = blankTemplate(prof);
    t.name = "Imported " + prof + " build";
    t.code = text;
    const names = build.weapons.map((w) => WEAPON_CODES[w]).filter(Boolean);
    if (names.length && state.professions) prefillWeapons(t, names);
    return t;
  }
  const m = text.match(/^GW2BT1:([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error("Paste a share code (GW2BT1:…) or a build chat code ([&DQ…]).");
  const json = new TextDecoder().decode(Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0)));
  const p = JSON.parse(json);
  if (!PROFESSIONS.includes(p.p)) throw new Error("Unknown profession in that share code.");
  return { id: newId(), name: String(p.n || "Imported build"), profession: p.p, code: String(p.c || ""), gear: p.g || {}, notes: String(p.o || ""), roles: rolesFrom(p.r), ...(p.k ? { skillHints: p.k } : {}), updated: Date.now() };
}

// ---------- rendering: list ----------
// Filters: any selected entry within a group matches, all groups must match. Each entry shows how many
// templates it would add given the other groups, like a buff's stack count in game.
const TYPE_KEYS = ["power", "condi", "hybrid", "heal", "tank", "support"];
const BOON_KEYS = ["quick", "alac", "none"];
const BOON_ICONS = {
  quick: "https://render.guildwars2.com/file/D4AB6401A6D6917C3D4F230764452BCCE1035B0D/1012835.png",
  alac: "https://render.guildwars2.com/file/4FDAC2113B500104121753EF7E026E45C141E94D/1938787.png",
};
const ARMOR_KEYS = ["Heavy", "Medium", "Light"];
const ARMOR_OF = { Guardian: "Heavy", Warrior: "Heavy", Revenant: "Heavy", Ranger: "Medium", Thief: "Medium", Engineer: "Medium", Elementalist: "Light", Mesmer: "Light", Necromancer: "Light" };
// Land weapons in the game's order: one-handed, off-hand only, two-handed.
const LAND_WEAPONS = ["Axe", "Dagger", "Mace", "Pistol", "Scepter", "Sword", "Focus", "Shield", "Torch", "Warhorn", "Greatsword", "Hammer", "Longbow", "Rifle", "Shortbow", "Spear", "Staff"];
const WEAPON_SLOT_KEYS = ["WeaponA1", "WeaponA2", "WeaponB1", "WeaponB2"];
const tplWeapons = (t) => [...new Set(WEAPON_SLOT_KEYS.map((k) => t.gear?.[k]?.type).filter(Boolean))];
const tplRelic = (t) => familyOf(t.gear?.Relic?.name || "");
const tplBoons = (t) => { const b = (t.roles || []).filter((k) => k === "quick" || k === "alac"); return b.length ? b : ["none"]; };
const FILTER_VALUES = {
  type: (t) => t.roles || [],
  boon: tplBoons,
  armor: (t) => [ARMOR_OF[t.profession]],
  weapon: tplWeapons,
  relic: (t) => (tplRelic(t) ? [tplRelic(t)] : []),
};
const anyFilter = (f) => Object.keys(FILTER_VALUES).some((g) => f[g].length);
function roleMatch(t, skip) {
  const f = state.roleFilter;
  for (const [g, valuesOf] of Object.entries(FILTER_VALUES)) {
    if (g === skip || !f[g].length) continue;
    const vals = valuesOf(t);
    if (!f[g].some((k) => vals.includes(k))) return false;
  }
  return true;
}
const inTab = (t) => state.filter === "All" || t.profession === state.filter;
// How many templates each value of a group matches, given every other filter (armor ignores the tab).
function filterCounts(group) {
  const n = {};
  for (const t of state.templates) {
    if ((group !== "armor" && !inTab(t)) || !roleMatch(t, group)) continue;
    for (const v of FILTER_VALUES[group](t)) n[v] = (n[v] || 0) + 1;
  }
  return n;
}
const stack = (n) => `<span class="stk">${n}</span>`;
function filterTile(group, key, n, iconUrl, tip, fallback = "") {
  const on = state.roleFilter[group].includes(key);
  const img = iconUrl ? `<img src="${esc(iconUrl)}" alt="">` : `<span class="ft-text">${esc(fallback)}</span>`;
  return `<button type="button" class="ftile${on ? " on" : ""}${n ? "" : " zero"}" data-group="${group}" data-key="${esc(key)}" aria-pressed="${on}" aria-label="${esc(tip.name)}" ${tipAttr(tip)}>${img}${stack(n)}</button>`;
}
function renderRoleFilter() {
  const f = state.roleFilter;
  const label = (k) => ROLES.find((r) => r.key === k)?.label;
  const types = filterCounts("type"), armor = filterCounts("armor");
  const chip = (group, k, text, n) => {
    const on = f[group].includes(k);
    return `<button type="button" class="role role-${group === "armor" ? "armor" : k}${on ? " on" : ""}" data-group="${group}" data-key="${k}" aria-pressed="${on}">${text} <span class="cnt">${n || 0}</span></button>`;
  };
  const boons = filterCounts("boon");
  const boonTiles = BOON_KEYS.map((k) => filterTile("boon", k, boons[k] || 0, BOON_ICONS[k],
    { t: "filter", icon: BOON_ICONS[k], name: k === "none" ? "No boon" : label(k), sub: "Boon" }, "—")).join("");
  const weapons = filterCounts("weapon");
  const weaponTiles = LAND_WEAPONS.map((w) => filterTile("weapon", w, weapons[w] || 0, D.weaponIcons?.[w],
    { t: "filter", icon: D.weaponIcons?.[w], name: w, sub: "Weapon" }, w.slice(0, 2))).join("");
  const relics = filterCounts("relic");
  const relicNames = [...new Set([...Object.keys(relics), ...f.relic])].sort();
  const relicTiles = relicNames.map((r) => {
    const d = D.relics.find((x) => x.name.toLowerCase() === r.toLowerCase());
    return filterTile("relic", r, relics[r] || 0, d?.icon, { t: "relic", name: r }, "R");
  }).join("");
  const group = (name, inner, cls = "", g = "") => `<div class="fgroup ${cls}${g && f[g].length ? " has-sel" : ""}"><span class="rf-label">${name}</span><div class="fgroup-items">${inner}</div></div>`;
  $("roleFilter").innerHTML =
    group("Type", TYPE_KEYS.map((k) => chip("type", k, label(k), types[k])).join("")) +
    group("Boon", boonTiles, "", "boon") +
    group("Armor", ARMOR_KEYS.map((k) => chip("armor", k, k, armor[k])).join("")) +
    group("Weapon", weaponTiles, "fg-wide", "weapon") +
    (relicTiles ? group("Relic", relicTiles, "fg-wide", "relic") : "") +
    (anyFilter(f) ? `<button type="button" class="secondary small rf-clear" data-clear="1">Clear filters</button>` : "");
}
function renderTabs() {
  const counts = {};
  for (const t of state.templates) if (roleMatch(t)) counts[t.profession] = (counts[t.profession] || 0) + 1;
  const tabs = ["All", ...PROFESSIONS];
  $("profTabs").classList.toggle("has-sel", state.filter !== "All");
  $("profTabs").innerHTML = tabs.map((p) => {
    const pr = state.professions?.[p];
    const src = pr?.icon_big || pr?.icon;
    const n = p === "All" ? state.templates.filter((t) => roleMatch(t)).length : counts[p] || 0;
    const img = p === "All" ? `<span class="pt-all">All</span>` : src ? `<img src="${esc(src)}" alt="">` : `<span class="pt-all">${esc(p.slice(0, 3))}</span>`;
    return `<button type="button" data-prof="${p}" class="prof-tile prof-${p}${state.filter === p ? " on" : ""}${n ? "" : " zero"}" title="${esc(p)}">${img}${stack(n)}${p === "All" ? "" : `<span class="pt-name">${esc(p)}</span>`}</button>`;
  }).join("");
}
// Sorting: class (tab order, or A–Z / Z–A), then boon (quickness, alacrity, none),
// then role (power, condi, heal, tank, support, hybrid), then name.
const SORTS = { class: "Class · boon · role", az: "Class A–Z", za: "Class Z–A" };
const BOON_ORDER = ["quick", "alac"];
const ROLE_ORDER = ["power", "condi", "heal", "tank", "support", "hybrid"];
const rankIn = (order, roles) => Math.min(...(roles || []).map((r) => order.indexOf(r)).filter((i) => i >= 0), order.length);
function templateOrder(mode) {
  const cls = mode === "az" ? (a, b) => a.profession.localeCompare(b.profession)
    : mode === "za" ? (a, b) => b.profession.localeCompare(a.profession)
    : (a, b) => PROFESSIONS.indexOf(a.profession) - PROFESSIONS.indexOf(b.profession);
  return (a, b) => cls(a, b)
    || rankIn(BOON_ORDER, a.roles) - rankIn(BOON_ORDER, b.roles)
    || rankIn(ROLE_ORDER, a.roles) - rankIn(ROLE_ORDER, b.roles)
    || a.name.localeCompare(b.name);
}
function renderSort() {
  $("sortSel").innerHTML = Object.entries(SORTS).map(([k, v]) => `<option value="${k}"${k === state.sort ? " selected" : ""}>${v}</option>`).join("");
}
function renderList() {
  renderTabs();
  renderSort();
  renderRoleFilter();
  const list = state.templates
    .filter((t) => (state.filter === "All" || t.profession === state.filter) && roleMatch(t))
    .sort(templateOrder(state.sort));
  if (!list.length && anyFilter(state.roleFilter)) {
    $("tplList").innerHTML = `<p class="note">No templates match these filters.</p>`;
    return;
  }
  if (!list.length) {
    $("tplList").innerHTML = `<p class="note">No templates${state.filter === "All" ? "" : " for " + state.filter} yet. Use <em>New template</em> or paste a build code above (Ctrl+V works anywhere on the page).</p>`;
    return;
  }
  for (const t of list) if (!state.profData[t.profession] && !loadingProf.has(t.profession)) {
    loadingProf.add(t.profession);
    loadProfData(t.profession).then(renderList, () => {}).finally(() => loadingProf.delete(t.profession));
  }
  ensureHintSkills();
  $("tplList").innerHTML = list.map(cardHtml).join("");
}
const loadingProf = new Set();

// Skill in build slot idx (0 heal, 2/4/6 utilities, 8 elite). Palette ids the API doesn't list yet fall back
// to the skill ids an import brought along (t.skillHints).
function slotSkill(t, pd, b, idx) {
  if (!b) return null;
  const pal = b.skills[idx];
  if (!pal) return null;
  const sk = pd.skills[pd.palette[pal]];
  if (sk) return sk;
  const hint = t.skillHints?.[idx];
  return (hint && state.hintSkills[hint]) || { unknown: true, name: "Unknown skill (palette " + pal + ")" };
}
const loadingHints = new Set();
function ensureHintSkills() {
  const want = state.templates.flatMap((t) => Object.values(t.skillHints || {}))
    .filter((id) => id && !state.hintSkills[id] && !loadingHints.has(id));
  if (!want.length) return;
  want.forEach((id) => loadingHints.add(id));
  getMany("/skills", want).then((list) => {
    for (const s of list) state.hintSkills[s.id] = s;
    renderList(); if (current()) renderBuild();
  }, () => {});
}

// One weapon set's skills 1–5. Picks the variant for the off-hand (thief), fire attunement (elementalist).
function weaponBar(prof, pd, main, off) {
  const ws = state.professions?.[prof]?.weapons || {};
  const pick = (type, slot, offName) => {
    let list = (ws[type]?.skills || []).filter((s) => s.slot === slot);
    if (list.some((s) => s.attunement)) list = list.filter((s) => !s.attunement || s.attunement === "Fire");
    if (list.some((s) => s.offhand)) list = list.filter((s) => s.offhand === offName).concat(list.filter((s) => !s.offhand));
    const s = list[0];
    return s ? pd.skills[s.id] || { id: s.id } : null;
  };
  const bar = [null, null, null, null, null];
  if (main) {
    const two = isTwoHand(prof, main);
    for (let i = 1; i <= (two ? 5 : 3); i++) bar[i - 1] = pick(main, "Weapon_" + i, off || "Nothing");
  }
  if (off && !(main && isTwoHand(prof, main))) for (let i = 4; i <= 5; i++) bar[i - 1] = pick(off, "Weapon_" + i);
  return bar;
}
function icon(sk, title, cls = "", tipData) {
  if (!sk) return `<span class="sk empty ${cls}"></span>`;
  const t = tipData || (sk.id ? { t: "skill", id: sk.id } : { t: "text", name: title || sk.name || "" });
  const attr = `data-tip="${esc(JSON.stringify(t))}"`;
  return sk.icon ? `<img class="sk ${cls}" src="${esc(sk.icon)}" ${attr} alt="">` : `<span class="sk empty ${cls}" ${attr}></span>`;
}
const tipAttr = (data) => `data-tip="${esc(JSON.stringify(data))}"`;
function cardHtml(t) {
  const prof = t.profession;
  const pd = state.profData[prof];
  const profIcon = state.professions?.[prof]?.icon_big || state.professions?.[prof]?.icon;
  let b = null;
  try { if (t.code) b = decodeBuild(t.code); } catch { /* bad code */ }
  if (b && profByCode(b.prof) !== prof) b = null;
  const specs = pd && b ? b.specs.map((s) => pd.specs[s.id]).filter(Boolean) : [];
  const elite = specs.find((s) => s.elite);
  const big = elite?.profession_icon_big || elite?.profession_icon || profIcon;
  const specLine = specs.length ? specs.map((s) => s.name).join(" · ") : prof + (t.code ? "" : " · no build code");

  let bars = "";
  if (pd) {
    let g = t.gear || {};
    if (b?.weapons.length && !SLOTS.some((x) => g[x.key]?.type)) {
      const tmp = { profession: prof, gear: {} };
      prefillWeapons(tmp, b.weapons.map((w) => WEAPON_CODES[w]).filter(Boolean));
      g = tmp.gear;
    }
    const noSwap = state.professions?.[prof]?.flags?.includes("NoWeaponSwap");
    const sets = [[g.WeaponA1?.type, g.WeaponA2?.type]];
    const inherited = {};
    if (!noSwap) {
      const [m, o] = inheritSetB(prof, g);
      if (m && !g.WeaponB1?.type) inherited.WeaponB1 = true;
      if (o && !g.WeaponB2?.type) inherited.WeaponB2 = true;
      sets.push([m, o]);
    }
    const wicon = (type, key) => {
      if (!type) return `<span class="sk gap wpn"></span>`;
      const src = D.weaponIcons?.[type];
      const e = (inherited[key] ? g[key.replace("B", "A")] : g[key]) || {};
      const attr = tipAttr({ t: "weapon", type, two: isTwoHand(prof, type), stat: e.stat, ups: (e.upgrades || []).filter(Boolean), same: !!inherited[key] });
      return src ? `<img class="sk wpn" src="${esc(src)}" ${attr} alt="">` : `<span class="sk empty wpn" ${attr}></span>`;
    };
    // Column 1: one row per weapon set (weapon icons, skills 1–5).
    const weaponRows = sets.map(([m, o], i) => {
      const two = m && isTwoHand(prof, m);
      const [mk, ok] = i ? ["WeaponB1", "WeaponB2"] : ["WeaponA1", "WeaponA2"];
      const icons = wicon(m, mk) + (two ? `<span class="sk gap wpn"></span>` : wicon(o, ok));
      return `<div class="bar">${icons}<span class="bar-sep"></span>${weaponBar(prof, pd, m, o).map((x) => icon(x)).join("")}</div>`;
    }).join("");
    // Column 2: heal, utilities, elite — centered against the weapon rows. Revenant: one row per legend.
    let utilCol;
    if (prof === "Revenant") {
      const ls = (id) => state.legendSkills?.[id];
      utilCol = [0, 1].slice(0, sets.length).map((i) => {
        const l = b && state.legends?.[b.legends[i]];
        return `<div class="bar">${l ? [icon(l.skill, legendName(l), "legend", { t: "legend", code: l.code }), icon(ls(l.heal)), ...l.utilities.map((u) => icon(ls(u))), icon(ls(l.elite), "", "elite")].join("")
          : `<span class="sk empty legend"></span>` + `<span class="sk empty"></span>`.repeat(5)}</div>`;
      }).join("");
    } else {
      const sk = (idx) => slotSkill(t, pd, b, idx);
      const free = (cls = "") => (b ? `<span class="sk empty ${cls}" ${tipAttr({ t: "text", name: "Free slot — the build leaves this one open" })}></span>` : `<span class="sk empty ${cls}"></span>`);
      const slot = (idx, cls) => { const x = sk(idx); return x ? icon(x, "", cls) : free(cls); };
      utilCol = `<div class="bar">${[slot(0), slot(2), slot(4), slot(6), slot(8, "elite")].join("")}</div>`;
    }
    // Column 3 (ranger): one pet per row.
    let petCol = "";
    if (prof === "Ranger") {
      petCol = `<div class="bcol">${sets.map((_, i) => {
        const pet = b && state.pets?.[b.pets[i]];
        return `<div class="bar">${pet ? `<span class="sk pet petcrop" ${tipAttr({ t: "pet", id: pet.id })}><img src="${esc(pet.icon)}" alt=""></span>` : `<span class="sk empty pet"></span>`}</div>`;
      }).join("")}</div>`;
    }
    // Relic, centered like the utilities.
    const relic = g.Relic?.name || t.gear?.Relic?.name;
    const relicData = relic && D.relics.find((r) => r.name.toLowerCase() === norm(relic));
    const relicCol = relic ? `<div class="bcol"><div class="bar">${relicData?.icon
      ? `<img class="sk relic" src="${esc(relicData.icon)}" ${tipAttr({ t: "relic", name: relicData.name })} alt="">`
      : `<span class="sk empty relic" ${tipAttr({ t: "relic", name: relic })}></span>`}</div></div>` : "";
    bars = `<div class="bars"><div class="bcol">${weaponRows}</div><div class="bcol">${utilCol}</div>${petCol}${relicCol}</div>`;
  } else {
    bars = `<div class="bars note">Loading skills…</div>`;
  }
  const ready = readinessBadge(t);
  return `<div class="tpl-wrap"><button type="button" class="tpl ink prof-${prof}${t.id === state.selected ? " on" : ""}" data-id="${t.id}">
    ${big ? `<img class="tpl-icon" src="${esc(big)}" ${tipAttr({ t: "spec", id: t.id })} alt="">` : ""}
    <span class="tpl-body"><span class="tpl-title"><strong>${esc(t.name)}</strong>${roleBadges(t)}</span><span class="from">${esc(specLine)}</span>${bars}</span>
    ${ready ? `<span class="tpl-ready">${ready}</span>` : ""}
  </button>${craftLinkHtml(t)}</div>`;
}

// ---------- hover tooltips (cards) ----------
function findSkill(id) {
  for (const pd of Object.values(state.profData)) if (pd.skills[id]) return pd.skills[id];
  return state.legendSkills?.[id] || state.hintSkills[id] || SNAP_BY["/skills"]?.[id] || null;
}
function tipHtml(d) {
  const head = (iconUrl, name, sub) => `<div class="tip-head">${iconUrl ? `<img src="${esc(iconUrl)}" alt="">` : ""}<div><strong>${esc(name)}</strong>${sub ? `<span class="tip-sub">${esc(sub)}</span>` : ""}</div></div>`;
  const body = (text) => (text ? `<p>${esc(text)}</p>` : "");
  if (d.t === "skill") {
    const s = findSkill(d.id);
    if (!s) return "";
    const spec = s.specialization && (SNAP_BY["/specializations"]?.[s.specialization]?.name);
    const sub = [s.slot?.replace(/_/g, " ").replace(/^Weapon (\d)$/, "Weapon skill $1"), spec].filter(Boolean).join(" · ");
    return head(s.icon, s.name, sub) + body(s.description);
  }
  if (d.t === "weapon") {
    const lines = [d.stat ? `${d.stat} stats` : "No stats set", ...(d.ups || [])];
    return head(D.weaponIcons?.[d.type], d.type, d.same ? "Same weapon as set 1 — this slot stays empty" : d.two ? "Two-handed" : "") + `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`;
  }
  if (d.t === "pet") {
    const p = state.pets?.[d.id];
    return p ? head(null, p.name, "Pet") + body(p.description) : "";
  }
  if (d.t === "legend") {
    const l = state.legends?.[d.code];
    return l ? head(l.skill?.icon, legendName(l), "Legend") + body(l.skill?.description) : "";
  }
  if (d.t === "filter") return head(d.icon, d.name, d.sub);
  if (d.t === "relic") {
    const r = D.relics.find((x) => x.name.toLowerCase() === norm(d.name));
    return head(r?.icon, d.name, "Relic") + body(SNAP?.relics?.[r?.name || d.name]);
  }
  if (d.t === "ready") {
    const t = state.templates.find((x) => x.id === d.id);
    const r = t && readiness(t);
    if (!r) return "";
    const list = r.sections.length ? r.sections.map(([k, g, h, l]) => `<div class="rd-sec rd-${k}"><p class="rd-h"><span class="rd-g">${g}</span>${esc(h)}</p>${l.map(rdEntry).join("")}</div>`).join("") : `<p class="rd-ok">✓ Every slot is ready.</p>`;
    return head(null, r.char, `${r.ready} / ${r.total} slots ready${r.eqLine ? " · " + r.eqLine : ""}`) + list + (r.tabLine ? `<p class="tip-sub">${esc(r.tabLine)}</p>` : "")
      + (r.asOf ? `<p class="tip-sub">Character data from ${esc(r.asOf.toLocaleString())} (the API updates when you log out or switch characters)</p>` : "");
  }
  if (d.t === "spec") {
    const t = state.templates.find((x) => x.id === d.id);
    const pd = t && state.profData[t.profession];
    let b = null;
    try { b = t?.code ? decodeBuild(t.code) : null; } catch { /* ignore */ }
    if (!t || !pd || !b) return t ? head(null, t.name, t.profession) : "";
    const lines = b.specs.map((s) => {
      const spec = pd.specs[s.id];
      if (!spec) return "";
      const traits = s.traits.map((c, tier) => (c ? pd.traits[spec.major_traits[tier * 3 + c - 1]]?.name : null) || "—");
      return `<li><strong>${esc(spec.name)}</strong>: ${esc(traits.join(" · "))}</li>`;
    }).join("");
    return head(null, t.name, t.profession) + `<ul>${lines}</ul>`;
  }
  return d.name ? head(null, d.name) : "";
}
function wireTips() {
  const tip = document.createElement("div");
  tip.className = "tip";
  tip.hidden = true;
  document.body.appendChild(tip);
  let cur = null;
  const place = (e) => {
    const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
    let x = e.clientX + pad, y = e.clientY + pad;
    if (x + w > innerWidth - 8) x = e.clientX - w - pad;
    if (y + h > innerHeight - 8) y = e.clientY - h - pad;
    tip.style.left = Math.max(8, x) + "px";
    tip.style.top = Math.max(8, y) + "px";
  };
  document.addEventListener("mouseover", (e) => {
    const el = e.target.closest?.("[data-tip]");
    if (el === cur) return;
    cur = el;
    if (!el) { tip.hidden = true; return; }
    let html = "";
    try { html = tipHtml(JSON.parse(el.dataset.tip)); } catch { /* ignore */ }
    tip.innerHTML = html;
    tip.hidden = !html;
    if (html) place(e);
  });
  document.addEventListener("mousemove", (e) => { if (cur && !tip.hidden) place(e); });
  document.addEventListener("scroll", () => { tip.hidden = true; cur = null; }, true);
}

// ---------- rendering: editor ----------
async function renderEditor() {
  const t = current();
  $("editor").hidden = !t;
  if (!t) return;
  $("tplName").value = t.name;
  $("tplProf").value = t.profession;
  $("chatCode").value = t.code || "";
  $("tplNotes").value = t.notes || "";
  renderRoles();
  $("codeMsg").textContent = "";
  $("checkOut").innerHTML = "";
  $("checkStatus").textContent = "";
  try {
    state.build = t.code ? decodeBuild(t.code) : emptyBuild(profCode(t.profession));
    if (profByCode(state.build.prof) !== t.profession) {
      $("codeMsg").innerHTML = `<span class="neg">This build code is for ${esc(profByCode(state.build.prof))}, not ${esc(t.profession)}.</span>`;
    }
  } catch (e) {
    state.build = emptyBuild(profCode(t.profession));
    $("codeMsg").innerHTML = `<span class="neg">${esc(e.message)}</span>`;
  }
  renderGear();
  renderCharSelect();
  $("buildView").innerHTML = `<p class="note">Loading ${esc(t.profession)} skills and traits…</p>`;
  try {
    await loadProfData(t.profession);
    if (current() !== t) return;
    renderBuild();
    renderGear();
  } catch (e) {
    $("buildView").innerHTML = `<p class="status error">Could not load profession data: ${esc(e.message)}</p>`;
  }
}

function renderBuild() {
  const t = current();
  const prof = profByCode(state.build.prof) || t.profession;
  const pd = state.profData[prof];
  if (!pd) return;
  const b = state.build;
  const specList = Object.values(pd.specs).sort((a, c) => (a.elite - c.elite) || a.name.localeCompare(c.name));
  const used = b.specs.map((s) => s.id);
  let html = `<div class="spec-lines">`;
  b.specs.forEach((s, line) => {
    const spec = pd.specs[s.id];
    const opts = specList.filter((x) => line === 2 || !x.elite)
      .map((x) => `<option value="${x.id}"${x.id === s.id ? " selected" : ""}${x.id !== s.id && used.includes(x.id) ? " disabled" : ""}>${esc(x.name)}${x.elite ? " (elite)" : ""}</option>`).join("");
    html += `<div class="spec-line" ${spec?.background ? `style="--bg-img:url('${esc(spec.background)}')"` : ""}>
      <div class="spec-head">${spec?.icon ? `<img src="${esc(spec.icon)}" alt="">` : ""}
        <select data-line="${line}" class="spec-sel"><option value="0">— none —</option>${opts}</select></div>`;
    if (spec) {
      html += `<div class="tiers">`;
      for (let tier = 0; tier < 3; tier++) {
        const minor = pd.traits[spec.minor_traits[tier]];
        html += `<div class="tier">${minor ? `<img class="minor" src="${esc(minor.icon)}" title="${esc(minor.name)}" alt="">` : ""}<div class="majors">`;
        for (let c = 1; c <= 3; c++) {
          const tr = pd.traits[spec.major_traits[tier * 3 + c - 1]];
          const on = s.traits[tier] === c;
          html += `<button type="button" class="trait${on ? " on" : ""}" data-line="${line}" data-tier="${tier}" data-choice="${c}" title="${esc(tr ? tr.name + " — " + stripTags(tr.description) : "")}">
            ${tr ? `<img src="${esc(tr.icon)}" alt="${esc(tr.name)}">` : "?"}</button>`;
        }
        html += `</div></div>`;
      }
      html += `</div><div class="trait-names">${s.traits.map((c, tier) => {
        const tr = c ? pd.traits[spec.major_traits[tier * 3 + c - 1]] : null;
        return `<span>${tr ? esc(tr.name) : "—"}</span>`;
      }).join("")}</div>`;
    }
    html += `</div>`;
  });
  html += `</div>`;

  if (prof === "Revenant") {
    const legends = Object.values(state.legends || {}).sort((a, c) => a.code - c.code);
    html += `<div class="skill-row">` + [0, 1].map((i) => {
      const cur = state.legends?.[b.legends[i]];
      return `<div class="skill">${cur?.skill?.icon ? `<img src="${esc(cur.skill.icon)}" alt="">` : `<span class="noicon"></span>`}
        <label>Legend ${i + 1}<select data-legend="${i}"><option value="0">— none —</option>${legends.map((l) => {
          const specReq = l.skill?.specialization ? pd.specs[l.skill.specialization]?.name : "";
          return `<option value="${l.code}"${l.code === b.legends[i] ? " selected" : ""}>${esc(legendName(l))}${specReq && specReq !== legendName(l) ? ` (${esc(specReq)})` : ""}</option>`;
        }).join("")}</select></label></div>`;
    }).join("") + `</div>`;
    html += `<p class="note">Revenant skills come from the legends; the game fills them in when you paste the code.</p>`;
  } else {
    const bySlot = { Heal: [], Utility: [], Elite: [] };
    for (const [pal, sid] of Object.entries(pd.palette)) {
      const sk = pd.skills[sid];
      if (sk && bySlot[sk.slot]) bySlot[sk.slot].push({ pal: +pal, sk });
    }
    for (const k in bySlot) bySlot[k].sort((a, c) => (a.sk.specialization ? 1 : 0) - (c.sk.specialization ? 1 : 0) || a.sk.name.localeCompare(c.sk.name));
    const slots = [["Heal", 0], ["Utility", 2], ["Utility", 4], ["Utility", 6], ["Elite", 8]];
    html += `<div class="skill-row">` + slots.map(([kind, idx]) => {
      const pal = b.skills[idx];
      const sk = slotSkill(t, pd, b, idx);
      const unknown = pal && !pd.palette[pal] ? `<option value="${pal}" selected>${esc(sk?.unknown ? sk.name : sk.name + " (not in the API's list)")}</option>` : "";
      const opts = unknown + bySlot[kind].map(({ pal: p, sk: s }) => {
        const req = s.specialization ? pd.specs[s.specialization]?.name : "";
        return `<option value="${p}"${p === pal ? " selected" : ""}>${esc(s.name)}${req ? ` (${esc(req)})` : ""}</option>`;
      }).join("");
      return `<div class="skill">${sk?.icon ? `<img src="${esc(sk.icon)}" title="${esc(sk.name)}" alt="">` : `<span class="noicon"${sk ? ` title="${esc(sk.name)}"` : ""}></span>`}
        <label>${kind}<select data-skill="${idx}"><option value="0">— none —</option>${opts}</select></label></div>`;
    }).join("") + `</div>`;
    if (prof === "Ranger" && state.pets) {
      const pets = Object.values(state.pets).sort((a, c) => a.name.localeCompare(c.name));
      html += `<div class="skill-row">` + [0, 1].map((i) => {
        const cur = state.pets[b.pets[i]];
        return `<div class="skill">${cur ? `<span class="noicon petcrop"><img src="${esc(cur.icon)}" alt=""></span>` : `<span class="noicon"></span>`}
          <label>Pet ${i + 1}<select data-pet="${i}"><option value="0">— none —</option>${pets.map((p) => `<option value="${p.id}"${p.id === b.pets[i] ? " selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label></div>`;
      }).join("") + `</div>`;
    }
  }
  const extras = [];
  if (b.weapons.length) extras.push("Weapons in code: " + b.weapons.map((w) => WEAPON_CODES[w] || "#" + w).join(", "));
  if (b.overrides.length) extras.push(b.overrides.length + " skill override" + (b.overrides.length > 1 ? "s" : "") + " kept from the pasted code");
  if (extras.length) html += `<p class="note">${esc(extras.join(" · "))}</p>`;
  $("buildView").innerHTML = html;
}
const stripTags = (s) => String(s || "").replace(/<[^>]*>/g, "");
function legendName(l) {
  const n = l.skill?.name || l.id;
  return n.replace(/^Legendary\s+/, "").replace(/\s+Stance$/, "");
}

// Re-encode after an edit and store it on the template.
function commitBuild() {
  const t = current();
  const prof = profByCode(state.build.prof) || t.profession;
  const pd = state.profData[prof];
  if (prof === "Revenant" && pd && state.legends) {
    // Skill slots follow the legends: active legend's skills, inactive legend's utilities.
    const setLeg = (code, off) => {
      const l = state.legends[code];
      const pal = (id) => pd.rpalette[id] || 0;
      if (!l) return;
      state.build.skills[0 + off] = pal(l.heal);
      l.utilities.forEach((u, i) => { state.build.skills[2 + i * 2 + off] = pal(u); });
      state.build.skills[8 + off] = pal(l.elite);
    };
    setLeg(state.build.legends[0], 0);
    if (!state.build.legends[2]) { state.build.legends[2] = state.build.legends[0]; state.build.legends[3] = state.build.legends[1]; }
    setLeg(state.build.legends[2], 1);
    const l2 = state.legends[state.build.legends[1]], l4 = state.legends[state.build.legends[3]];
    if (l2) l2.utilities.forEach((u, i) => { state.build.inactive[i] = pd.rpalette[u] || 0; });
    if (l4) l4.utilities.forEach((u, i) => { state.build.inactive[3 + i] = pd.rpalette[u] || 0; });
  }
  t.code = encodeBuild(state.build);
  $("chatCode").value = t.code;
  touch(t);
  renderList();
}

// ---------- rendering: gear ----------
function weaponOptions(prof, hand) {
  const ws = state.professions?.[prof]?.weapons || {};
  return Object.entries(ws).filter(([name, w]) => {
    const f = w.flags || [];
    if (hand === "aquatic") return f.includes("Aquatic");
    if (hand === "off") return f.includes("Offhand");
    return f.includes("Mainhand") || (f.includes("TwoHand") && (!f.includes("Aquatic") || name === "Spear"));
  }).map(([name, w]) => ({ name, twoHand: (w.flags || []).includes("TwoHand"), spec: w.specialization }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
function isTwoHand(prof, type) {
  return !!state.professions?.[prof]?.weapons?.[type]?.flags?.includes("TwoHand");
}
function slotVisible(slot, t) {
  const noSwap = state.professions?.[t.profession]?.flags?.includes("NoWeaponSwap");
  if (slot.aquatic && !$("showAquatic").checked) return false;
  if (slot.setB && noSwap && !slot.aquatic) return false;
  return true;
}
function upgradeCount(slot, g, prof) {
  if (slot.kind === "armor") return 1;
  if (slot.kind !== "weapon") return 0;
  if (slot.hand === "aquatic") return 2;
  if (slot.hand === "main" && g?.type && isTwoHand(prof, g.type)) return 2;
  return 1;
}
function renderGear() {
  const t = current();
  if (!t) return;
  const prof = t.profession;
  const pd = state.profData[prof];
  const buildSpecs = state.build?.specs.map((s) => s.id) || [];
  let rows = "";
  let group = "";
  for (const slot of SLOTS) {
    if (!slotVisible(slot, t)) continue;
    const grp = slot.aquatic ? "Underwater" : slot.kind === "armor" ? "Armor" : slot.kind === "weapon" ? "Weapons" : slot.kind === "relic" ? "Relic" : "Trinkets";
    if (grp !== group) { group = grp; rows += `<tr class="grp"><td colspan="4">${grp}</td></tr>`; }
    const g = t.gear[slot.key] || {};
    let disabled = false;
    if (slot.hand === "off") {
      const main = t.gear[slot.pair]?.type;
      if (main && isTwoHand(prof, main)) disabled = true;
    }
    let typeCell = "";
    if (slot.kind === "weapon") {
      const opts = weaponOptions(prof, slot.hand);
      const cur = opts.find((o) => o.name === g.type);
      const warn = cur?.spec && !buildSpecs.includes(cur.spec) ? `<span class="from neg">Needs ${esc(pd?.specs[cur.spec]?.name || "an elite specialization")}</span>` : "";
      typeCell = `<select data-slot="${slot.key}" data-field="type"${disabled ? " disabled" : ""}><option value="">${slot.setB && !g.type && inheritSetB(t.profession, t.gear)[slot.hand === "main" ? 0 : 1] ? "— same as set 1 —" : "—"}</option>${opts.map((o) =>
        `<option value="${o.name}"${o.name === g.type ? " selected" : ""}>${o.name}${o.twoHand && slot.hand !== "aquatic" ? " (2h)" : ""}${o.spec ? ` [${esc(pd?.specs[o.spec]?.name || "elite")}]` : ""}</option>`).join("")}</select>${warn}`;
    } else if (slot.kind === "relic") {
      typeCell = "";
    }
    let statCell = "";
    if (slot.kind === "relic") {
      statCell = `<input type="text" list="relicList" data-slot="${slot.key}" data-field="name" value="${esc(g.name || "")}" placeholder="Relic of …" class="${badName(g.name, D.relics) ? "bad" : ""}">`;
    } else if (!disabled) {
      statCell = statSelect(`data-slot="${slot.key}" data-field="stat"`, g.stat);
    }
    const n = disabled ? 0 : upgradeCount(slot, g, prof);
    const ups = [];
    for (let i = 0; i < n; i++) {
      const list = slot.kind === "armor" ? "runeList" : "sigilList";
      const v = g.upgrades?.[i] || "";
      ups.push(`<input type="text" list="${list}" data-slot="${slot.key}" data-field="up" data-i="${i}" value="${esc(v)}" placeholder="${slot.kind === "armor" ? "Rune" : "Sigil"}" class="${badName(v, slot.kind === "armor" ? D.runes : D.sigils) ? "bad" : ""}">`);
    }
    rows += `<tr><td class="left">${slot.label}</td><td class="left">${typeCell}</td><td class="left">${disabled ? `<span class="note">used by two-handed weapon</span>` : statCell}</td><td class="left ups">${ups.join("")}</td></tr>`;
  }
  $("gear").innerHTML = `<thead><tr><th class="left">Slot</th><th class="left">Weapon</th><th class="left">Stats</th><th class="left">Rune / sigils</th></tr></thead><tbody>${rows}</tbody>`;
}
function badName(v, list) {
  if (!v) return false;
  const n = norm(v);
  return !list.some((e) => e.name.toLowerCase() === n);
}
function canonical(v, list) {
  const n = norm(v);
  return list.find((e) => e.name.toLowerCase() === n)?.name || v.trim();
}

// ---------- account ----------
function rolesFrom(list) {
  return Array.isArray(list) ? list.filter((k) => ROLES.some((r) => r.key === k)) : [];
}
function renderRoles() {
  const t = current();
  if (!t) return;
  const on = new Set(t.roles || []);
  $("tplRoles").innerHTML = ROLES.map((r) =>
    `<button type="button" class="role role-${r.key}${on.has(r.key) ? " on" : ""}" data-role="${r.key}" aria-pressed="${on.has(r.key)}">${r.label}</button>`).join("");
}
function renderAccount() {
  $("apiKey").value = state.apiKey || "";
  const info = $("accountInfo");
  if (!state.apiKey) { info.textContent = "No key set."; return; }
  if (!state.chars) { info.textContent = "Loading characters…"; return; }
  info.textContent = state.chars.length + " characters: " + state.chars.map((c) => `${c.name} (${c.profession})`).join(", ");
}
async function loadCharacters() {
  if (!state.apiKey) { state.chars = null; state.account = null; renderAccount(); renderCharSelect(); renderMainChars(); renderList(); return; }
  renderMainChars();
  setStatus("Checking your templates against your characters…");
  try {
    await loadAccount();
  } catch (e) {
    state.chars = null; state.account = null;
    $("accountInfo").innerHTML = `<span class="status error">${esc(e.message)}</span>`;
    setStatus("Could not load your account: " + e.message, true);
    renderCharSelect(); renderMainChars();
    return;
  }
  setStatus("");
  renderAccount();
  renderCharSelect();
  renderMainChars();
  renderList();
}
function renderCharSelect() {
  const t = current();
  const sel = $("charSel");
  if (!t) return;
  if (!state.apiKey) { sel.innerHTML = `<option value="">Add an API key below</option>`; $("runCheck").disabled = true; return; }
  if (!state.chars) { sel.innerHTML = `<option value="">Loading…</option>`; $("runCheck").disabled = true; return; }
  const list = state.chars.filter((c) => c.profession === t.profession);
  const prev = mainCharFor(t.profession)?.name || "";
  sel.innerHTML = list.length
    ? list.map((c) => `<option${c.name === prev ? " selected" : ""}>${esc(c.name)}</option>`).join("")
    : `<option value="">No ${esc(t.profession)} on this account</option>`;
  $("runCheck").disabled = !list.length;
}

// ---------- gear check ----------
const LOC_LABEL = { equipped: "equipped", othertab: "in another equipment tab", bag: "in bags", armory: "legendary armory", shared: "shared inventory slot", bank: "bank", char: "on " };
const LOC_SCORE = { equipped: 50, othertab: 42, armory: 45, bag: 40, shared: 30, bank: 25, char: 10 };
const READY_LOCS = new Set(["equipped", "bag", "armory", "shared"]);

// The item's name, plus its skin when that differs (the game shows the skin name).
function itemLabel(info) {
  const skin = info.inst.skin && state.skins[info.inst.skin];
  return skin && skin !== info.item.name ? `${info.item.name} (${skin})` : info.item.name;
}
function whereText(inst) {
  if (inst.where === "char") return "on " + inst.char;
  if (inst.where === "othertab") return "in equipment tab " + inst.tabs.join(", ");
  return LOC_LABEL[inst.where];
}

// Everything the gear check needs from the account, loaded once (Refresh reloads it).
async function loadAccount() {
  const key = state.apiKey;
  const [chars, bank, shared, armory] = await Promise.all([
    getJSON("/characters?ids=all&v=latest", key),
    getJSON("/account/bank", key),
    getJSON("/account/inventory", key),
    getJSON("/account/legendaryarmory", key).catch(() => []),
  ]);
  const ids = new Set();
  const add = (e) => { if (e) { ids.add(e.id); (e.upgrades || []).forEach((u) => ids.add(u)); } };
  for (const c of chars) {
    (c.equipment || []).forEach(add);
    for (const bag of c.bags || []) (bag?.inventory || []).forEach(add);
  }
  bank.forEach(add); shared.forEach(add); armory.forEach(add);
  for (const it of await getMany("/items", [...ids].filter((id) => !state.items[id]))) state.items[it.id] = it;
  const statIds = new Set();
  const addStats = (e) => {
    const it = e && state.items[e.id];
    if (!it) return;
    if (e.stats?.id) statIds.add(e.stats.id);
    if (it.details?.infix_upgrade?.id && it.type !== "UpgradeComponent") statIds.add(it.details.infix_upgrade.id);
    for (const x of it.details?.stat_choices || []) statIds.add(x);
  };
  for (const c of chars) {
    (c.equipment || []).forEach(addStats);
    for (const bag of c.bags || []) (bag?.inventory || []).forEach(addStats);
  }
  bank.forEach(addStats); shared.forEach(addStats); armory.forEach(addStats);
  for (const x of await getMany("/itemstats", [...statIds].filter((id) => !state.itemstats[id]))) state.itemstats[x.id] = x;
  const skinIds = new Set();
  const addSkin = (e) => { if (e?.skin && !state.skins[e.skin]) skinIds.add(e.skin); };
  for (const c of chars) {
    (c.equipment || []).forEach(addSkin);
    for (const t of c.equipment_tabs || []) t.equipment.forEach(addSkin);
    for (const bag of c.bags || []) (bag?.inventory || []).forEach(addSkin);
  }
  bank.forEach(addSkin); shared.forEach(addSkin);
  try { for (const x of await getMany("/skins", [...skinIds])) state.skins[x.id] = x.name; } catch { /* names only */ }
  state.chars = chars;
  state.account = { chars, bank, shared, armory, loadedAt: Date.now() };
  state.readiness = {};
}
// Every item the account holds, seen from one character (its own gear and bags count as ready).
// Every item the account holds, seen from one character's equipment tab: what that tab wears and the
// character's bags count as ready; its other tabs' gear has to be moved over.
// A character picked as the main for its profession keeps everything it has (worn gear and bags).
function isOtherMain(c) { return mainCharFor(c.profession)?.name === c.name; }
function instancesFor(charName, eqTab) {
  const { chars, bank, shared, armory } = state.account;
  const inst = [];
  const push = (e, where, c, tabs) => {
    if (!e) return;
    inst.push({ id: e.id, count: e.count || 1, statId: e.stats?.id, upgrades: e.upgrades || [], where, char: c?.name, tabs: tabs || e.tabs, binding: e.binding, bound_to: e.bound_to, skin: e.skin, used: 0 });
  };
  const isLeg = (e) => e.location === "LegendaryArmory" || e.location === "EquippedFromLegendaryArmory";
  for (const c of chars) {
    const own = c.name === charName;
    if (own) {
      const tabEq = c.equipment_tabs?.find((x) => x.tab === eqTab)?.equipment;
      // Legendaries keep their own stats and runes/sigils per equipment tab.
      for (const e of tabEq || []) if (isLeg(e)) push(e, "equipped", c);
      for (const e of c.equipment || []) {
        if (isLeg(e)) { if (!tabEq) push(e, "equipped", c); continue; }
        const inTab = !eqTab || !e.tabs || e.tabs.includes(eqTab);
        push(e, inTab ? "equipped" : "othertab", c);
      }
    } else if (isOtherMain(c)) {
      continue; // its worn gear and its bags are its own spares
    } else {
      for (const e of c.equipment || []) if (!isLeg(e)) push(e, "char", c);
    }
    for (const bag of c.bags || []) for (const x of bag?.inventory || []) push(x, own ? "bag" : "char", c);
  }
  for (const x of bank) push(x, "bank");
  for (const x of shared) push(x, "shared");
  for (const x of armory) inst.push({ id: x.id, count: x.count || 1, upgrades: [], where: "armory", used: 0 });
  return inst;
}
function checkTemplate(t, char) {
  let bld;
  try { bld = t.code ? decodeBuild(t.code) : emptyBuild(profCode(t.profession)); } catch { bld = emptyBuild(profCode(t.profession)); }
  // Try every equipment tab and keep the one closest to the template.
  const tabs = char.equipment_tabs?.length ? char.equipment_tabs.map((x) => x.tab) : [0];
  let best = null;
  for (const tab of tabs) {
    const res = checkGear(t, char, instancesFor(char.name, tab), bld);
    const rows = res.rows.filter((r) => r.status !== "skip");
    const n = (st) => rows.filter((r) => r.status === st).length;
    const score = n("missing") * 1000 + n("upmissing") * 100 + (rows.length - n("ok")) * 10 + (tab === char.active_equipment_tab ? 0 : 1);
    if (!best || score < best.score) best = { score, res: Object.assign(res, { eqTab: tab, eqTabName: char.equipment_tabs?.find((x) => x.tab === tab)?.name || "" }) };
  }
  return best.res;
}

async function runCheck() {
  const t = current();
  const charName = $("charSel").value;
  if (!t || !charName) return;
  const status = $("checkStatus");
  status.className = "status"; status.textContent = "Loading account…";
  $("runCheck").disabled = true;
  try {
    await loadAccount();
    const char = state.chars.find((c) => c.name === charName);
    if (!char) throw new Error("Character not found.");
    await loadProfData(t.profession);
    renderCheck(t, char, checkTemplate(t, char));
    status.textContent = "Checked " + new Date().toLocaleTimeString();
    renderList();
    renderMainChars();
  } catch (e) {
    status.className = "status error";
    status.textContent = e.message;
  } finally {
    $("runCheck").disabled = false;
  }
}

// ---------- main character per profession + readiness on the cards ----------
function mainCharFor(prof) {
  if (!state.chars) return null;
  const list = state.chars.filter((c) => c.profession === prof);
  const chosen = state.mainChars[prof];
  if (chosen === "") return null;                    // explicitly "none"
  return list.find((c) => c.name === chosen) || (list.length === 1 ? list[0] : null);
}
function readiness(t) {
  if (!state.account || !state.profData[t.profession]) return null;
  const char = mainCharFor(t.profession);
  if (!char) return null;
  const key = `${JSON.stringify(state.mainChars)}|${t.updated}|${state.account.loadedAt}`;
  const hit = state.readiness[t.id];
  if (hit?.key === key) return hit;
  const res = checkTemplate(t, char);
  const rows = res.rows.filter((r) => r.status !== "skip");
  const n = (st) => rows.filter((r) => r.status === st).length;
  const nm = (x) => familyOf(x).replace(/^(Rune|Sigil|Relic) of (the )?/, "");
  const short = (r) => (r.slot.kind === "armor" ? "Armor" : r.slot.kind === "weapon" ? `${r.need.type} (set ${/^Set 2/.test(r.slot.label) ? 2 : 1})` : /^(Back|Amulet|Ring|Accessory)/.test(r.slot.label) ? "Trinkets" : r.slot.label);
  // Sections: missing gear, wrong runes, wrong sigils, relic, gear to move. Equal entries are merged ("Armor ×6").
  const sec = { gear: new Map(), runes: new Map(), sigils: new Map(), relic: new Map(), move: new Map(), stats: new Map() };
  const add = (where, e) => { const k = JSON.stringify(e); const x = sec[where].get(k); if (x) x.n++; else sec[where].set(k, { ...e, n: 1 }); };
  const what = (r) => (r.slot.kind === "armor" ? { w: "Armor" } : r.slot.kind === "weapon" ? { w: r.need.type, set: /^Set 2/.test(r.slot.label) ? 2 : 1, icon: D.weaponIcons?.[r.need.type] } : /^(Back|Amulet|Ring|Accessory)/.test(r.slot.label) ? { w: "Trinkets" } : { w: r.slot.label });
  let runeCount = 0, sigilCount = 0, noSpare = 0;
  for (const r of rows) {
    if (r.slot.kind === "relic") {
      if (r.status === "ok") continue;
      const eqId = (char.equipment_tabs?.find((x) => x.tab === res.eqTab)?.equipment || char.equipment || []).find((e) => e.slot === "Relic")?.id;
      const has = eqId && state.items[eqId]?.name;
      const base = { w: "Relic" };
      if (r.status === "move") add("relic", { ...base, to: [["relic", r.need.relic]], note: whereText(r.item.inst) });
      else if (r.status === "upgrade") add("relic", { ...base, to: [["relic", r.need.relic]], note: "in bags — equip it" });
      else add("relic", { ...base, from: has ? [["relic", has]] : [], to: [["relic", r.need.relic]], note: "relic collection isn't in the API — check in game" });
      continue;
    }
    if (r.status === "missing" && !r.item) {
      const low = r.lowTier;
      add("gear", { ...what(r), note: low ? `only ${low.item.rarity.toLowerCase()}: ${itemLabel(low)} ${whereText(low.inst)}` : undefined, text: r.slot.kind === "weapon" ? `${r.need.stat ? r.need.stat + " " : ""}${r.need.type}` : r.slot.kind === "armor" ? `${r.need.stat || "any"} ${WEIGHT[t.profession].toLowerCase()} piece` : describeNeed(r.slot, r.need, t.profession) });
      continue;
    }
    if (r.notes?.some((x) => /switch stats|set stats/.test(x))) add("stats", { ...what(r), from: [["stat", state.itemstats[r.item.inst.statId]?.name || "none"]], to: [["stat", r.need.stat]] });
    if (r.status === "move") add("move", { ...what(r), item: itemLabel(r.item), note: whereText(r.item.inst) });
    const ups = r.upFrom || [];
    if (ups.length) {
      const kind = r.slot.kind === "armor" ? "rune" : "sigil";
      const have = (r.item?.inst.upgrades || []).map((id) => state.items[id]?.name).filter(Boolean);
      const lacking = ups.filter((u) => !u.from).map((u) => nm(u.name));
      const wantList = (r.wantUps || r.need.ups || []).filter(Boolean);
      // Only show what changes: drop sigils that stay.
      const keep = have.filter((h) => wantList.some((w) => norm(w) === norm(h)));
      const e = { ...what(r), item: kind === "sigil" && r.item ? itemLabel(r.item) : undefined,
        from: have.filter((h) => !keep.includes(h)).map((h) => [kind, h]),
        to: wantList.filter((w) => !keep.some((h) => norm(h) === norm(w))).map((w) => [kind, w]),
        note: lacking.length ? "none spare" : ups.filter((u) => u.from).map((u) => "spare " + u.from).join(", ") };
      if (kind === "rune") { add("runes", e); runeCount++; } else { add("sigils", e); sigilCount++; }
      noSpare += lacking.length;
    }
  }
  const SEC = [["gear", "✗", "Missing gear"], ["runes", "◐", "Runes"], ["sigils", "◐", "Sigils"], ["relic", "◐", "Relic"], ["move", "→", "Move"], ["stats", "⇄", "Legendary stats to switch (free)"]];
  const sections = SEC.map(([k, g, h]) => [k, g, h, [...sec[k].values()]]).filter(([, , , l]) => l.length);
  const gearMiss = rows.filter((r) => r.slot.kind !== "relic" && r.status === "missing" && !r.item).length;
  const moveCount = rows.filter((r) => r.status === "move" && r.slot.kind !== "relic").length;
  const relicBad = rows.some((r) => r.slot.kind === "relic" && r.status !== "ok");
  const parts = [];
  if (gearMiss) parts.push(`${gearMiss} gear`);
  if (runeCount) parts.push(`${runeCount} rune${runeCount > 1 ? "s" : ""}`);
  if (sigilCount) parts.push(`${sigilCount} sigil${sigilCount > 1 ? "s" : ""}`);
  if (relicBad) parts.push("relic");
  if (moveCount) parts.push(`${moveCount} to move`);
  let level, label;
  if (!rows.length) { level = "none"; label = "No gear set"; }
  else if (!parts.length) { level = "ok"; label = "✓ Ready"; }
  else { level = gearMiss || noSpare ? "bad" : "warn"; label = (level === "bad" ? "✗ " : "→ ") + parts.join(" · "); }
  const lines = sections.flatMap(([, , h, l]) => l.map((e) => `${h}|${e.w}${e.set ? " " + e.set : ""}${e.n > 1 ? " ×" + e.n : ""}: ${e.item || ""} ${e.text || ""}${(e.from || []).map((x) => x[1]).join("+")} -> ${(e.to || []).map((x) => x[1]).join("+")} ${e.note || ""}`));
  const asOf = char.last_modified ? new Date(char.last_modified) : null;
  const tab = res.tabs.find((x) => x.specOk && x.skillOk);
  const tabLine = res.hasBuild ? (tab ? `Build saved in tab ${tab.tab}${tab.name ? ` “${tab.name}”` : ""}` : "Build not saved in a build tab yet") : "";
  const eqLine = res.eqTab ? `Equipment tab ${res.eqTab}${res.eqTabName ? ` “${res.eqTabName}”` : ""}` : "";
  return (state.readiness[t.id] = { key, level, label, craft: craftPayload(t, res, char.name), char: char.name, lines, sections, asOf, tabLine, eqLine, ready: n("ok"), total: rows.length });
}
// ---------- link to the ascended crafting page ----------
// With a character picked for the profession: only what it's missing (from its gear check). Otherwise the whole
// gear setup. Trinkets and relics aren't made there, so they're only named.
function craftPayload(t, res, charName) {
  const gear = [], ups = {}, skipped = new Set();
  const addUps = (kind, names) => { for (const n of names) ups[kind + "|" + n] = (ups[kind + "|" + n] || 0) + 1; };
  const skip = (slot) => skipped.add(slot.kind === "relic" ? "relic" : "trinkets");
  if (res) {
    for (const r of res.rows) {
      const missing = r.status === "missing";
      if (r.slot.kind === "trinket" || r.slot.kind === "relic") { if (missing || r.status === "unknown") skip(r.slot); continue; }
      const lacking = (r.upFrom || []).filter((u) => !u.from).map((u) => u.name);
      if (missing) gear.push([r.slot.kind === "armor" ? r.slot.piece : r.need.type, r.need.stat || "", lacking]);
      else addUps(r.slot.kind === "armor" ? "rune" : "sigil", lacking);
    }
  } else {
    for (const slot of SLOTS) {
      const g = t.gear?.[slot.key] || {};
      if (!slotVisible(slot, t)) continue;
      if (slot.kind === "trinket" || slot.kind === "relic") { if (g.stat || g.name) skip(slot); continue; }
      if (slot.hand === "off" && isTwoHand(t.profession, t.gear[slot.pair]?.type)) continue;
      if (slot.kind === "weapon" ? !g.type : !g.stat && !g.upgrades?.some(Boolean)) continue;
      gear.push([slot.kind === "armor" ? slot.piece : g.type, g.stat || "", (g.upgrades || []).slice(0, upgradeCount(slot, g, t.profession)).filter(Boolean)]);
    }
  }
  return { name: t.name, weight: WEIGHT[t.profession], checked: res ? charName : "", gear,
    ups: Object.entries(ups).map(([k, n]) => [...k.split("|"), n]), skipped: [...skipped] };
}
const craftHref = (p) => "ascended.html#build=" + encodeURIComponent(JSON.stringify(p));
const craftable = (p) => p.gear.length + p.ups.length > 0;
function craftLinkHtml(t) {
  if (!state.professions) return ""; // two-handed weapons aren't known yet
  const p = readiness(t)?.craft || craftPayload(t);
  if (!craftable(p)) return "";
  return `<a class="tpl-craft" href="${esc(craftHref(p))}" title="Open the ascended crafting page with ${p.checked ? `what ${esc(p.checked)} is missing` : "this build's gear"}">${p.checked ? "Craft missing" : "Craft gear"}</a>`;
}
function upIcon(kind, name) {
  const list = kind === "rune" ? D.runes : kind === "sigil" ? D.sigils : kind === "relic" ? D.relics : null;
  return list?.find((x) => norm(x.name) === norm(name))?.icon;
}
function rdChip(kind, name, cls) {
  const ic = upIcon(kind, name);
  const label = kind === "stat" ? name : familyOf(name).replace(/^(Rune|Sigil|Relic) of (the )?/, "");
  return `<span class="rd-chip ${cls}">${ic ? `<img src="${esc(ic)}" alt="">` : ""}${esc(label)}</span>`;
}
function rdEntry(e) {
  const head = `<span class="rd-what">${e.icon ? `<img src="${esc(e.icon)}" alt="">` : ""}${esc(e.w)}${e.set ? `<i>set ${e.set}</i>` : ""}${e.n > 1 ? `<b>×${e.n}</b>` : ""}</span>`;
  const swap = e.from || e.to ? `<span class="rd-swap">${(e.from || []).map(([k, x]) => rdChip(k, x, "old")).join("")}${e.from?.length ? `<span class="rd-arrow">→</span>` : ""}${(e.to || []).map(([k, x]) => rdChip(k, x, "new")).join("")}</span>` : "";
  return `<div class="rd-row">${head}<div class="rd-body">${e.text ? `<span class="rd-text">${esc(e.text)}</span>` : ""}${swap}${e.item ? `<span class="rd-item">${esc(e.item)}</span>` : ""}${e.note ? `<span class="rd-note">${esc(e.note)}</span>` : ""}</div></div>`;
}
function readinessBadge(t) {
  const r = readiness(t);
  if (!r) return "";
  const first = r.char.split(" ")[0];
  return `<span class="ready ready-${r.level}" ${tipAttr({ t: "ready", id: t.id })}>${esc(r.label)} <span class="ready-char">${esc(first)}</span></span>`;
}
function renderMainChars() {
  const box = $("mainChars");
  if (!state.apiKey) { box.innerHTML = `<p class="note">Add an API key (bottom of the page) to check your templates against your characters.</p>`; return; }
  if (!state.chars) { box.innerHTML = `<p class="note">Loading your characters…</p>`; return; }
  box.innerHTML = `<div class="main-chars">${PROFESSIONS.map((p) => {
    const list = state.chars.filter((c) => c.profession === p);
    const cur = mainCharFor(p)?.name || "";
    const icon = state.professions?.[p]?.icon;
    return `<label class="main-char">${icon ? `<img src="${esc(icon)}" alt="">` : ""}<span>${p}</span>
      <select data-mainchar="${p}"${list.length ? "" : " disabled"}>
        <option value="">${list.length ? "— none —" : "no character"}</option>
        ${list.map((c) => `<option${c.name === cur ? " selected" : ""}>${esc(c.name)}</option>`).join("")}
      </select></label>`;
  }).join("")}</div>
  <div class="main-chars-foot"><button id="refreshAccount" type="button" class="secondary small">Refresh from the API</button>
    <span class="note">${state.account ? "Account data from " + new Date(state.account.loadedAt).toLocaleTimeString() : ""}</span></div>`;
}

function describe(inst, profWeight) {
  const it = state.items[inst.id];
  if (!it) return null;
  const d = it.details || {};
  const info = { inst, item: it, legendary: it.rarity === "Legendary", kind: null };
  if (it.type === "Armor") { info.kind = "armor"; info.piece = d.type; info.weight = d.weight_class; }
  else if (it.type === "Back") { info.kind = "trinket"; info.piece = "Back"; }
  else if (it.type === "Trinket") { info.kind = "trinket"; info.piece = d.type; }
  else if (it.type === "Weapon") { info.kind = "weapon"; info.wtype = ITEM_WEAPON[d.type] || d.type; info.harpoon = d.type === "Harpoon"; }
  else if (it.type === "Relic") { info.kind = "relic"; info.family = familyOf(it.name); }
  else if (it.type === "UpgradeComponent" && (d.type === "Rune" || d.type === "Sigil")) { info.kind = "upgrade"; info.family = familyOf(it.name); }
  else return null;
  if (info.kind === "armor" && info.weight !== profWeight && info.weight !== "Clothing") return null;
  if (info.kind === "armor" && info.weight === "Clothing") return null;
  // Stats: legendaries can take any stats; selectable items not yet chosen can take any of their choices.
  const name = (id) => state.itemstats[id]?.name;
  if (info.legendary) info.stats = ["*"];
  else if (inst.statId) info.stats = [name(inst.statId)];
  else if (d.infix_upgrade?.id) info.stats = [name(d.infix_upgrade.id)];
  else if (d.stat_choices?.length) { info.stats = d.stat_choices.map(name); info.choose = true; }
  else info.stats = [];
  info.upgradeNames = inst.upgrades.map((u) => familyOf(state.items[u]?.name || "#" + u));
  // Soulbound to someone else: can't be used.
  info.blocked = inst.binding === "Character" && inst.bound_to && inst.bound_to !== inst.charChecked;
  return info;
}

function checkGear(t, char, inst, bld) {
  const prof = t.profession;
  const weight = WEIGHT[prof];
  for (const i of inst) i.charChecked = char.name;
  const infos = inst.map((i) => describe(i, weight)).filter(Boolean);
  const gearInfos = infos.filter((i) => i.kind !== "upgrade" && !i.blocked);

  // Spare runes/sigils: loose upgrade items, plus legendary runes/sigils in the armory (reusable).
  const pool = {};
  const legendaryUpg = new Set();
  for (const i of infos) {
    if (i.kind !== "upgrade" || i.blocked) continue;
    if (i.inst.where === "armory") { legendaryUpg.add(i.family.toLowerCase()); continue; }
    (pool[i.family.toLowerCase()] ||= []).push({ inst: i.inst, left: i.inst.count });
  }

  const slots = SLOTS.filter((s) => slotVisible(s, t));
  const rows = [];
  for (const slot of slots) {
    const g = t.gear[slot.key] || {};
    const offBlocked = slot.hand === "off" && t.gear[slot.pair]?.type && isTwoHand(prof, t.gear[slot.pair].type);
    if (offBlocked) continue;
    const need = {
      type: slot.kind === "weapon" ? g.type : null,
      stat: slot.kind === "relic" ? null : g.stat || null,
      relic: slot.kind === "relic" ? g.name || null : null,
      ups: (g.upgrades || []).slice(0, upgradeCount(slot, g, prof)).filter(Boolean).map((u) => familyOf(canonical(u, slot.kind === "armor" ? D.runes : D.sigils))),
    };
    if (!need.type && !need.stat && !need.relic && !need.ups.length) continue;
    if (slot.kind === "weapon" && !need.type) { rows.push({ slot, need, status: "skip", text: "Pick a weapon type to check this slot." }); continue; }

    const fitsSlot = (i) => {
      if (slot.kind === "armor") return i.kind === "armor" && i.piece === slot.piece;
      if (slot.kind === "trinket") return i.kind === "trinket" && i.piece === slot.piece;
      // Spears ("Harpoon" items) work on land and underwater since Janthir Wilds.
      if (slot.kind === "weapon") return i.kind === "weapon" && i.wtype === need.type;
      if (slot.kind === "relic") return i.kind === "relic" && i.family.toLowerCase() === norm(need.relic);
      return false;
    };
    const statOk = (i) => !need.stat || i.stats.includes("*") || i.stats.includes(need.stat);
    const upsHave = (i) => {
      const have = i.upgradeNames.map((n) => n.toLowerCase());
      const missing = [];
      for (const u of need.ups) {
        const k = have.indexOf(u.toLowerCase());
        if (k >= 0) have.splice(k, 1); else missing.push(u);
      }
      return missing;
    };
    const free = (i) => i.inst.used < i.inst.count;
    // Gear has to be ascended or legendary; exotics don't count (relics have no such tiers).
    const tierOk = (i) => slot.kind === "relic" || i.item.rarity === "Ascended" || i.item.rarity === "Legendary";
    const lowTier = gearInfos.filter((i) => fitsSlot(i) && free(i) && !tierOk(i) && statOk(i));
    const cands = gearInfos.filter((i) => fitsSlot(i) && free(i) && tierOk(i));
    const good = cands.filter(statOk).map((i) => {
      const miss = upsHave(i);
      // Own character first, then better rarity; a wrong rune/sigil is the cheapest thing to fix.
      const rarity = { Legendary: 2, Ascended: 0 }[i.item.rarity] || 0;
      return { i, miss, score: LOC_SCORE[i.inst.where] + rarity + (i.choose ? 0 : 3) - miss.length * 15 };
    }).sort((a, b) => b.score - a.score);

    const row = { slot, need };
    if (!good.length) {
      if (slot.kind === "relic") {
        row.status = "unknown";
        row.text = "Not in any inventory. Relics unlocked in your relic collection can't be read from the API — check in game.";
      } else {
        row.status = "missing";
        row.lowTier = lowTier.sort((a, b) => LOC_SCORE[b.inst.where] - LOC_SCORE[a.inst.where])[0];
        const near = cands.filter((i) => !statOk(i)).sort((a, b) => LOC_SCORE[b.inst.where] - LOC_SCORE[a.inst.where]).slice(0, 3);
        row.text = "No " + describeNeed(slot, need, prof) + " found." + (near.length
          ? " You have: " + near.map((n) => `${n.stats.filter(Boolean).join("/") || "no stats"} ${n.item.name} (${whereText(n.inst)})`).join("; ")
          : "");
        if (need.ups.length) takeUpgrades(row, need.ups, pool, legendaryUpg);
      }
      rows.push(row);
      continue;
    }
    const best = good[0];
    best.i.inst.used++;
    row.item = best.i;
    row.where = best.i.inst.where;
    row.status = READY_LOCS.has(row.where) ? "ok" : "move";
    const notes = [];
    if (best.i.choose) notes.push("choose " + need.stat + " stats when you first equip it");
    if (best.i.legendary && need.stat && best.i.inst.where !== "armory") {
      const curStat = state.itemstats[best.i.inst.statId]?.name;
      if (curStat !== need.stat) notes.push(curStat ? `legendary: switch stats from ${curStat} to ${need.stat}` : `legendary: set stats to ${need.stat}`);
    }
    row.notes = notes;
    row.miss = best.miss;
    rows.push(row);
  }

  // Sigils on a one-handed pair work for the whole set, so compare them per set: Impact + Force on
  // dagger/mace against a wanted Force + Air only needs Air in place of Impact, on either weapon.
  const byKey = new Map(rows.map((r) => [r.slot.key, r]));
  for (const [m, o] of [["WeaponA1", "WeaponA2"], ["WeaponB1", "WeaponB2"]]) {
    const pair = [byKey.get(m), byKey.get(o)].filter((r) => r?.item);
    if (pair.length !== 2) continue;
    const want = pair.flatMap((r) => r.need.ups.map((u) => u.toLowerCase()));
    const left = [...want];
    const extras = pair.map((r) => r.item.upgradeNames.filter((h) => {
      const k = left.indexOf(h.toLowerCase());
      if (k >= 0) { left.splice(k, 1); return false; }
      return true;
    }));
    const names = Object.fromEntries(pair.flatMap((r) => r.need.ups.map((u) => [u.toLowerCase(), u])));
    const missing = left.map((k) => names[k]);
    pair.forEach((r) => { r.miss = []; r.wantUps = r.item.upgradeNames.filter((h) => !extras[pair.indexOf(r)].includes(h)); });
    for (const u of missing) {
      // Put it where a wrong sigil sits, else into a free sigil slot.
      let i = pair.findIndex((r, j) => extras[j].length > r.miss.length);
      if (i < 0) i = pair.findIndex((r) => r.wantUps.length < r.need.ups.length + 0 || r.item.upgradeNames.length < r.need.ups.length);
      if (i < 0) i = 0;
      pair[i].miss.push(u); pair[i].wantUps.push(u);
    }
  }
  for (const row of rows) {
    if (!row.item || !row.miss?.length) continue;
    takeUpgrades(row, row.miss, pool, legendaryUpg);
    if (row.upMissing) row.status = "upmissing";
    else if (row.status === "ok") row.status = "upgrade";
  }

  // Build tabs that match the template's traits (and skills).
  const pd = state.profData[prof];
  const want = chosenTraits(bld, pd);
  const wantSkills = [0, 2, 4, 6, 8].map((i) => pd.palette[bld.skills[i]] || 0);
  const tabs = (char.build_tabs || []).map((bt) => {
    const b = bt.build || {};
    const specOk = want.every((w, i) => !w.id || (b.specializations?.[i]?.id === w.id &&
      w.traits.every((tr, k) => !tr || b.specializations[i].traits?.[k] === tr)));
    const s = b.skills || {};
    const have = [s.heal, ...(s.utilities || []), s.elite];
    const skillOk = prof === "Revenant"
      ? [0, 1].every((i) => !bld.legends[i] || (b.legends?.[i] === state.legends?.[bld.legends[i]]?.id))
      : wantSkills.every((w, i) => !w || have[i] === w);
    return { tab: bt.tab, name: b.name, active: bt.is_active, specOk, skillOk };
  });
  return { rows, tabs, hasBuild: want.some((w) => w.id) };
}
function takeUpgrades(row, missing, pool, legendaryUpg) {
  row.upFrom = [];
  for (const u of missing) {
    const k = u.toLowerCase();
    if (legendaryUpg.has(k)) { row.upFrom.push({ name: u, from: "legendary armory" }); continue; }
    const src = (pool[k] || []).sort((a, b) => LOC_SCORE[b.inst.where] - LOC_SCORE[a.inst.where]).find((p) => p.left > 0);
    if (src) { src.left--; row.upFrom.push({ name: u, from: whereText(src.inst).replace(/^on /, "") }); }
    else { row.upFrom.push({ name: u, from: null }); row.upMissing = true; }
  }
}
function describeNeed(slot, need, prof) {
  if (slot.kind === "relic") return need.relic;
  const what = slot.kind === "weapon" ? need.type : slot.kind === "armor" ? WEIGHT[prof].toLowerCase() + " " + slot.label.toLowerCase() : slot.label.replace(/ \d$/, "").toLowerCase();
  return (need.stat ? need.stat + " " : "") + what;
}

const STATUS = {
  ok: ["✓", "pos", "Ready"],
  upgrade: ["◐", "warn", "Needs an upgrade slotted"],
  move: ["→", "warn", "Move from storage"],
  missing: ["✗", "neg", "Missing"],
  upmissing: ["◐", "neg", "Have it, rune/sigil missing"],
  unknown: ["?", "note", "Can't tell"],
  skip: ["–", "note", "Skipped"],
};
function renderCheck(t, char, res) {
  const counted = res.rows.filter((r) => r.status !== "skip");
  const n = (s) => counted.filter((r) => r.status === s).length;
  const ready = n("ok"), fix = n("upgrade") + n("move"), miss = n("missing");
  const upNeed = res.rows.flatMap((r) => (r.status === "upmissing" || r.status === "missing" ? (r.upFrom || []).filter((u) => !u.from).map((u) => u.name) : []));
  const upText = upNeed.length ? Object.entries(upNeed.reduce((m, u) => ((m[u] = (m[u] || 0) + 1), m), {})).map(([u, k]) => `${k}× ${u}`).join(", ") : "";
  const verdict = !counted.length ? "Nothing to check: fill in some gear first."
    : miss ? `${char.name} is missing ${miss} piece${miss > 1 ? "s" : ""}${upText ? " and " + upText : ""}.`
    : upText ? `${char.name} has all the gear, but needs ${upText}.`
    : fix ? `${char.name} owns everything; ${fix} slot${fix > 1 ? "s need" : " needs"} moving or an upgrade slotted.`
    : `${char.name} can equip this template right now.`;
  let html = `<div class="cards">
    <div class="card hl"><span class="label">Verdict${res.eqTab ? ` · equipment tab ${res.eqTab}${res.eqTabName ? " “" + esc(res.eqTabName) + "”" : ""}` : ""}</span><strong>${esc(verdict)}</strong></div>
    <div class="card"><span class="label">Ready</span><strong class="pos">${ready} / ${counted.length}</strong></div>
    <div class="card"><span class="label">Move or upgrade</span><strong>${fix}</strong></div>
    <div class="card"><span class="label">Missing</span><strong class="${miss || upNeed.length ? "neg" : ""}">${miss} piece${miss === 1 ? "" : "s"}${upNeed.length ? ` · ${upNeed.length} upgrade${upNeed.length === 1 ? "" : "s"}` : ""}</strong></div>
  </div>`;
  html += `<div class="scroll"><table class="check"><thead><tr><th class="left">Slot</th><th class="left">Wanted</th><th class="left">Status</th><th class="left">Item</th><th class="left">Upgrades</th></tr></thead><tbody>`;
  for (const r of res.rows) {
    const [sym, cls, label] = STATUS[r.status];
    const wanted = [r.slot.kind === "relic" ? r.need.relic : describeNeed(r.slot, r.need, t.profession), ...r.need.ups].filter(Boolean).join(" · ");
    let item = "";
    if (r.item) {
      item = `<span class="mat"><img src="${esc(r.item.item.icon)}" alt=""><span>${esc(itemLabel(r.item))}<span class="from">${esc(whereText(r.item.inst))}${r.notes?.length ? " · " + esc(r.notes.join("; ")) : ""}</span></span></span>`;
    } else if (r.text) {
      item = `<span class="note">${esc(r.text)}</span>`;
    }
    const ups = (r.upFrom || []).map((u) => u.from ? `${esc(u.name)} <span class="from inline">from ${esc(u.from)}</span>` : `<span class="neg">${esc(u.name)} — none spare</span>`).join("<br>")
      || (r.item && r.need.ups.length ? `<span class="pos">slotted</span>` : "");
    html += `<tr><td class="left">${r.slot.label}</td><td class="left">${esc(wanted)}</td><td class="left"><span class="${cls}">${sym} ${label}</span></td><td class="left">${item}</td><td class="left">${ups}</td></tr>`;
  }
  html += `</tbody></table></div>`;
  const craft = craftPayload(t, res, char.name);
  if (craftable(craft)) html += `<p><a class="filebtn" href="${esc(craftHref(craft))}">Craft what's missing</a></p>`;
  if (res.hasBuild && res.tabs.length) {
    const match = res.tabs.filter((x) => x.specOk && x.skillOk);
    html += `<h3 class="sub-head">Build tabs</h3><p class="note">${match.length
      ? "Already saved in build tab " + match.map((x) => x.tab + (x.name ? ` (“${esc(x.name)}”)` : "")).join(", ") + "."
      : "No build tab has this build yet. Copy the build code and paste it into a build tab in game."}</p>`;
    html += `<ul class="plan-list">${res.tabs.map((x) => `<li>Tab ${x.tab}${x.name ? ` “${esc(x.name)}”` : ""}${x.active ? " (active)" : ""}: traits <span class="${x.specOk ? "pos" : "neg"}">${x.specOk ? "match" : "differ"}</span>, skills <span class="${x.skillOk ? "pos" : "neg"}">${x.skillOk ? "match" : "differ"}</span></li>`).join("")}</ul>`;
  }
  $("checkOut").innerHTML = html;
}

// ---------- events ----------
function selectTemplate(id) {
  state.selected = id;
  save("builds.selected", id);
  renderList();
  renderEditor();
}
function addTemplate(t) {
  state.templates.push(t);
  saveTemplates();
  state.filter = t.profession;
  save("builds.filter", state.filter);
  selectTemplate(t.id);
}
function setStatus(msg, error) {
  const s = $("status");
  s.className = "status" + (error ? " error" : "");
  s.textContent = msg;
  if (msg) setTimeout(() => { if (s.textContent === msg) s.textContent = ""; }, 4000);
}
async function copy(text, what) {
  try { await navigator.clipboard.writeText(text); setStatus(what + " copied."); return; }
  catch { /* fall through */ }
  // Clipboard blocked: put the text in a field and select it, so Ctrl+C works.
  const s = $("status");
  s.className = "status";
  s.innerHTML = `${esc(what)}: <input type="text" readonly class="copybox" value="${esc(text)}"> press Ctrl+C`;
  const box = s.querySelector("input");
  box.focus(); box.select();
}
// The Snow Crows bookmarklet and its how-to only show when the page runs locally; SC1 codes and
// #import= links still work everywhere.
const SC_IMPORT = location.protocol === "file:" || /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/.test(location.hostname);
const looksLikeCode = (text) => /^\s*(\[&[A-Za-z0-9+/=]+\]|(GW2BT1|SC1):[A-Za-z0-9+/=%]+)\s*$/.test(text);
async function importText(text) {
  text = text.trim();
  if (!text) return;
  try {
    if (/^https?:\/\/(www\.)?snowcrows\.com\//i.test(text)) {
      throw new Error(SC_IMPORT ? "Snow Crows doesn't let other sites read its pages. Use the Snow Crows bookmarklet (under “Import from Snow Crows”) on that build page." : "Snow Crows pages can't be read from here. Paste a build chat code ([&DQ…]) instead.");
    }
    if (/^SC1:/.test(text)) {
      setStatus("Importing from Snow Crows…");
      addTemplate(await fromSnowCrows(text));
    } else {
      addTemplate(fromShareCode(text));
    }
    $("importText").value = "";
    setStatus("Template imported.");
  } catch (e) { setStatus(e.message, true); }
}

// ---------- Snow Crows import ----------
// The bookmarklet runs on a snowcrows.com build page. It reads the build chat code and the GW2 Armory
// embeds of the equipment section (item id, stat id, upgrade ids, in page order) and hands them over as
// SC1:<base64 JSON>, through this page's #import= hash or the clipboard.
function bookmarkletSource(target) {
  const body = `(()=>{const E=[...document.querySelectorAll('[data-armory-ids]')];let on=0,g=[],k=[];const tw=document.createTreeWalker(document.body,4);let sec=null,tn;while((tn=tw.nextNode()))if(/Secondary Weapon Set/i.test(tn.nodeValue)){sec=tn.parentElement;break}const lab=e=>{let p=e;for(let i=0;i<8&&p;i++){p=p.parentElement;const t=(p&&p.innerText)||'';const m=t.match(/(Main Hand|Off Hand|Two[- ]?Hand|Aquatic)/i);if(m&&t.length<200)return m[1][0].toUpperCase()+(sec&&(sec.compareDocumentPosition(e)&4)?'2':'1')}return ''};for(const e of E){const ids=e.dataset.armoryIds;if(!ids)continue;if(ids.includes(',')){if(on){k=ids.split(',').map(Number);break}continue}const id=+ids;const st=e.getAttribute('data-armory-'+id+'-stat');if(st)on=1;if(!on||e.hasAttribute('data-armory-inline-text')||e.hasAttribute('data-armory-'+id+'-traits'))continue;const up=(e.getAttribute('data-armory-'+id+'-upgrades')||'').split(',').map(Number).filter(n=>n>0);g.push(st?[id,+st,up,lab(e)]:[id])}const m=document.documentElement.innerHTML.match(/\\[&amp;(DQ[A-Za-z0-9+\\/=]+)\\]|\\[&(DQ[A-Za-z0-9+\\/=]+)\\]/);if(!m&&!g.length){alert('No build found on this page.');return}const h=document.querySelector('h1');const sub=h&&h.nextElementSibling;const st=sub&&sub.textContent.trim();const p={v:1,u:location.href,n:(h?h.textContent.trim():document.title)+(st&&st.length<40?' - '+st:''),c:m?'[&'+(m[1]||m[2])+']':'',g,k};const s='SC1:'+btoa(unescape(encodeURIComponent(JSON.stringify(p))));try{navigator.clipboard.writeText(s)}catch(x){}window.open(${JSON.stringify(target)}+'#import='+encodeURIComponent(s),'_blank')})()`;
  return "javascript:" + encodeURIComponent(body);
}
const AQUATIC_TYPES = new Set(["Speargun", "Trident"]);
async function fromSnowCrows(text) {
  const m = text.trim().match(/^SC1:(.+)$/);
  let p;
  try { p = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(decodeURIComponent(m[1])), (c) => c.charCodeAt(0)))); }
  catch { throw new Error("That Snow Crows code is damaged."); }
  if (!p.c) throw new Error("No build code was found on that Snow Crows page.");
  await loadProfessions();
  const build = decodeBuild(p.c);
  const prof = profByCode(build.prof);
  if (!prof) throw new Error("Unknown profession in that build.");
  const gearList = (p.g || []).filter((x) => Array.isArray(x) && x[0] > 0);
  const itemIds = gearList.flatMap(([id, , ups]) => [id, ...(ups || [])]);
  const statIds = gearList.map(([, st]) => st).filter(Boolean);
  const [items, stats] = await Promise.all([getMany("/items", itemIds), getMany("/itemstats", statIds)]);
  const item = Object.fromEntries(items.map((i) => [i.id, i]));
  const stat = Object.fromEntries(stats.map((s) => [s.id, s.name]));

  const t = blankTemplate(prof);
  t.name = String(p.n || "Snow Crows build").slice(0, 80);
  t.code = p.c;
  t.roles = guessRoles(t.name);
  // Snow Crows lists the heal, utility and elite skills by skill id; keep them for palette ids the API lacks.
  if (Array.isArray(p.k) && p.k.length === 5) t.skillHints = { 0: p.k[0], 2: p.k[1], 4: p.k[2], 6: p.k[3], 8: p.k[4] };
  const notes = [], extra = [];
  const put = (key, entry) => { if (!t.gear[key]) { t.gear[key] = entry; return true; } return false; };
  const ws = state.professions[prof].weapons;
  const HAND = { M1: "WeaponA1", O1: "WeaponA2", T1: "WeaponA1", M2: "WeaponB1", O2: "WeaponB2", T2: "WeaponB1" };
  for (const [id, st, ups = [], hand = ""] of gearList) {
    const it = item[id];
    if (!it) continue;
    const d = it.details || {};
    const entry = { stat: st && stat[st] ? stat[st] : undefined, upgrades: ups.map((u) => familyOf(item[u]?.name || "")).filter(Boolean) };
    if (!entry.upgrades.length) delete entry.upgrades;
    if (!entry.stat) delete entry.stat;
    if (it.type === "Armor" && SLOT[d.type]) put(d.type, entry);
    else if (it.type === "Back") put("Backpack", entry);
    else if (it.type === "Trinket" && d.type === "Amulet") put("Amulet", entry);
    else if (it.type === "Trinket" && d.type === "Ring") put("Ring1", entry) || put("Ring2", entry);
    else if (it.type === "Trinket" && d.type === "Accessory") put("Accessory1", entry) || put("Accessory2", entry);
    else if (it.type === "Relic") put("Relic", { name: familyOf(it.name) });
    else if (it.type === "Weapon") {
      const type = ITEM_WEAPON[d.type] || d.type;
      const flags = ws[type]?.flags || [];
      const e = { type, ...entry };
      let placed = false;
      if (HAND[hand] && !AQUATIC_TYPES.has(type) && hand[0] !== "A") placed = put(HAND[hand], e);
      else if (hand[0] === "A" || AQUATIC_TYPES.has(type)) placed = put("WeaponAquaticA", e) || put("WeaponAquaticB", e);
      else for (const [main, off] of [["WeaponA1", "WeaponA2"], ["WeaponB1", "WeaponB2"]]) {
        const mainType = t.gear[main]?.type;
        if (!mainType && (flags.includes("Mainhand") || flags.includes("TwoHand"))) { placed = put(main, e); break; }
        if (mainType && !isTwoHand(prof, mainType) && !t.gear[off] && flags.includes("Offhand")) { placed = put(off, e); break; }
      }
      if (!placed) extra.push(`${entry.stat ? entry.stat + " " : ""}${type}${entry.upgrades ? " (" + entry.upgrades.join(", ") + ")" : ""}`);
    } else if (it.type === "UpgradeComponent" && d.type === "Default" && /Infusion/.test(it.name)) notes.push("Infusions: " + it.name);
    else if (it.type === "Consumable" && d.type === "Food") notes.push("Food: " + it.name);
    else if (it.type === "Consumable" && d.type === "Utility") notes.push("Utility: " + it.name);
    else if (it.type === "UpgradeComponent" && /Infusion/.test(it.name)) notes.push("Infusions: " + it.name);
  }
  if (extra.length) notes.push("Other weapons listed: " + extra.join("; "));
  notes.push("Imported from " + p.u);
  t.notes = notes.join("\n");
  return t;
}
function guessRoles(name) {
  const n = name.toLowerCase();
  const r = [];
  if (/\bpower\b/.test(n)) r.push("power");
  if (/\bcondi(tion)?\b/.test(n)) r.push("condi");
  if (/\bhybrid\b/.test(n)) r.push("hybrid");
  if (/\bheal(ing|er)?\b/.test(n)) r.push("heal");
  if (/\bquick(ness)?\b/.test(n)) r.push("quick");
  if (/\balac(rity)?\b/.test(n)) r.push("alac");
  if (/\btank\b/.test(n)) r.push("tank");
  return ROLES.map((x) => x.key).filter((k) => r.includes(k));
}
async function importFromHash() {
  const m = location.hash.match(/^#import=(.+)$/);
  if (!m) return;
  history.replaceState(null, "", location.pathname + location.search);
  await importText(decodeURIComponent(m[1]));
}

function wire() {
  $("profTabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-prof]");
    if (!b) return;
    state.filter = b.dataset.prof;
    save("builds.filter", state.filter);
    renderList();
  });
  $("roleFilter").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const f = state.roleFilter;
    if (b.dataset.clear) Object.assign(f, normFilter({}));
    else {
      const list = f[b.dataset.group];
      const i = list.indexOf(b.dataset.key);
      i >= 0 ? list.splice(i, 1) : list.push(b.dataset.key);
    }
    // An armor class that leaves out the open profession tab would show nothing: go to All.
    if (f.armor.length && state.filter !== "All" && !f.armor.includes(ARMOR_OF[state.filter])) {
      state.filter = "All";
      save("builds.filter", state.filter);
    }
    save("builds.roleFilter", f);
    renderList();
  });
  $("sortSel").addEventListener("change", (e) => {
    state.sort = SORTS[e.target.value] ? e.target.value : "class";
    save("builds.sort", state.sort);
    renderList();
  });
  $("tplList").addEventListener("click", (e) => {
    const b = e.target.closest("[data-id]");
    if (b) selectTemplate(b.dataset.id);
  });
  $("newTpl").addEventListener("click", () => addTemplate(blankTemplate(state.filter === "All" ? PROFESSIONS[0] : state.filter)));
  $("importBtn").addEventListener("click", () => importText($("importText").value));
  $("importText").addEventListener("keydown", (e) => { if (e.key === "Enter") importText($("importText").value); });
  $("importText").addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text") || "";
    if (looksLikeCode(text)) { e.preventDefault(); importText(text); }
  });
  // Ctrl+V anywhere outside a text field imports a build or share code.
  document.addEventListener("paste", (e) => {
    const el = e.target;
    if (el.closest && el.closest("input, textarea, select, [contenteditable]")) return;
    const text = e.clipboardData?.getData("text") || "";
    if (looksLikeCode(text)) { e.preventDefault(); importText(text); }
  });
  // Pasting into the build code field decodes straight away.
  $("chatCode").addEventListener("paste", () => setTimeout(() => $("decodeCode").click(), 0));
  $("addDefaults").addEventListener("click", () => {
    const have = new Set(state.templates.map((t) => t.id));
    const add = DEFAULTS.filter((t) => !have.has(t.id));
    state.templates.push(...structuredClone(add));
    saveTemplates(); renderList();
    setStatus(add.length ? `Added ${add.length} default build${add.length === 1 ? "" : "s"}.` : "You already have all default builds.");
  });
  $("exportAll").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ version: 1, templates: state.templates }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "gw2-build-templates.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("importFile").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const list = (data.templates || data).filter((t) => t && PROFESSIONS.includes(t.profession));
      const have = new Set(state.templates.map((t) => t.id));
      let added = 0;
      for (const t of list) {
        const copyT = { id: have.has(t.id) ? newId() : t.id || newId(), name: String(t.name || "Imported"), profession: t.profession,
          code: String(t.code || ""), gear: t.gear || {}, notes: String(t.notes || ""), roles: rolesFrom(t.roles), ...(t.skillHints ? { skillHints: t.skillHints } : {}), updated: t.updated || Date.now() };
        if (have.has(t.id) && JSON.stringify(state.templates.find((x) => x.id === t.id)) === JSON.stringify(t)) continue;
        state.templates.push(copyT); added++;
      }
      saveTemplates(); renderList();
      setStatus(added + " template" + (added === 1 ? "" : "s") + " imported.");
    } catch (err) { setStatus("Could not read that file: " + err.message, true); }
  });

  $("tplProf").innerHTML = PROFESSIONS.map((p) => `<option>${p}</option>`).join("");
  $("tplName").addEventListener("input", () => { const t = current(); t.name = $("tplName").value; touch(t); renderList(); });
  $("tplNotes").addEventListener("input", () => { const t = current(); t.notes = $("tplNotes").value; touch(t); });
  $("tplProf").addEventListener("change", () => {
    const t = current();
    const p = $("tplProf").value;
    t.profession = p;
    touch(t);
    state.filter = p; save("builds.filter", p);
    renderList(); renderEditor();
  });
  $("tplRoles").addEventListener("click", (e) => {
    const b = e.target.closest("[data-role]");
    if (!b) return;
    const t = current();
    const set = new Set(t.roles || []);
    set.has(b.dataset.role) ? set.delete(b.dataset.role) : set.add(b.dataset.role);
    t.roles = ROLES.map((r) => r.key).filter((k) => set.has(k));
    touch(t); renderRoles(); renderList();
  });
  $("shareTpl").addEventListener("click", () => copy(shareCode(current()), "Share code"));
  $("dupTpl").addEventListener("click", () => {
    const t = current();
    addTemplate({ ...structuredClone(t), id: newId(), name: t.name + " (copy)", updated: Date.now() });
  });
  $("delTpl").addEventListener("click", () => {
    const t = current();
    const btn = $("delTpl");
    if (btn.dataset.armed !== t.id) {
      btn.dataset.armed = t.id;
      btn.textContent = "Click again to delete";
      setTimeout(() => { if (btn.dataset.armed === t.id) { btn.dataset.armed = ""; btn.textContent = "Delete"; } }, 3000);
      return;
    }
    btn.dataset.armed = ""; btn.textContent = "Delete";
    state.templates = state.templates.filter((x) => x.id !== t.id);
    saveTemplates();
    selectTemplate(null);
  });

  $("decodeCode").addEventListener("click", async () => {
    const t = current();
    const code = $("chatCode").value.trim();
    try {
      const b = decodeBuild(code);
      const prof = profByCode(b.prof);
      if (prof !== t.profession) {
        t.profession = prof;
        for (const s of SLOTS) if (t.gear[s.key]?.type) delete t.gear[s.key].type;
        state.filter = prof; save("builds.filter", prof);
      }
      t.code = code.startsWith("[&") ? code : "[&" + code + "]";
      // Prefill weapon types from the code when the template has none yet.
      const names = b.weapons.map((w) => WEAPON_CODES[w]).filter(Boolean);
      if (names.length && !SLOTS.some((s) => t.gear[s.key]?.type)) prefillWeapons(t, names);
      touch(t);
      await renderEditor();
      renderList();
      $("codeMsg").innerHTML = `<span class="pos">Decoded.</span>`;
    } catch (e) {
      $("codeMsg").innerHTML = `<span class="neg">${esc(e.message)}</span>`;
    }
  });
  $("copyCode").addEventListener("click", () => {
    const t = current();
    if (!t.code) { $("codeMsg").textContent = "Pick specializations and skills first."; return; }
    copy(t.code, "Build code");
  });

  $("buildView").addEventListener("click", (e) => {
    const b = e.target.closest(".trait");
    if (!b) return;
    const s = state.build.specs[+b.dataset.line];
    const tier = +b.dataset.tier, c = +b.dataset.choice;
    s.traits[tier] = s.traits[tier] === c ? 0 : c;
    commitBuild(); renderBuild();
  });
  $("buildView").addEventListener("change", (e) => {
    const el = e.target;
    const b = state.build;
    if (el.classList.contains("spec-sel")) {
      const line = +el.dataset.line;
      b.specs[line] = { id: +el.value, traits: [0, 0, 0] };
    } else if (el.dataset.skill != null) {
      const idx = +el.dataset.skill;
      const old = b.skills[idx];
      b.skills[idx] = +el.value;
      if (!b.skills[idx + 1] || b.skills[idx + 1] === old) b.skills[idx + 1] = +el.value; // mirror underwater
    } else if (el.dataset.pet != null) {
      const i = +el.dataset.pet;
      b.pets[i] = +el.value;
    } else if (el.dataset.legend != null) {
      const i = +el.dataset.legend;
      const old = b.legends[i];
      b.legends[i] = +el.value;
      if (!b.legends[i + 2] || b.legends[i + 2] === old) b.legends[i + 2] = +el.value;
    } else return;
    commitBuild(); renderBuild(); renderGear();
  });

  $("gear").addEventListener("change", (e) => {
    const el = e.target;
    const key = el.dataset.slot;
    if (!key) return;
    const t = current();
    const slot = SLOT[key];
    const g = (t.gear[key] ||= {});
    const v = el.value.trim();
    if (el.dataset.field === "type") {
      g.type = v || undefined;
      if (slot.hand === "main" && isTwoHand(t.profession, v)) delete t.gear[slot.key.replace(/1$/, "2")];
    } else if (el.dataset.field === "stat") {
      g.stat = v ? (D.stats.find((s) => s.toLowerCase() === v.toLowerCase()) || v) : undefined;
    } else if (el.dataset.field === "name") {
      g.name = v ? canonical(v, D.relics) : undefined;
    } else if (el.dataset.field === "up") {
      g.upgrades ||= [];
      g.upgrades[+el.dataset.i] = v ? canonical(v, slot.kind === "armor" ? D.runes : D.sigils) : "";
    }
    touch(t);
    renderGear();
    renderList();
  });
  $("showAquatic").addEventListener("change", () => { save("builds.aquatic", $("showAquatic").checked); renderGear(); });
  $("fillStatBtn").addEventListener("click", () => {
    const t = current();
    const v = $("fillStat").value.trim();
    if (!v) return;
    const stat = D.stats.find((s) => s.toLowerCase() === v.toLowerCase()) || v;
    for (const s of SLOTS) {
      if (s.kind === "relic" || !slotVisible(s, t)) continue;
      if (s.hand === "off" && isTwoHand(t.profession, t.gear[s.pair]?.type)) continue;
      (t.gear[s.key] ||= {}).stat = stat;
    }
    touch(t); renderGear(); renderList();
  });
  $("fillRuneBtn").addEventListener("click", () => {
    const t = current();
    const v = $("fillRune").value.trim();
    if (!v) return;
    const rune = canonical(v, D.runes);
    for (const s of SLOTS) if (s.kind === "armor" && slotVisible(s, t)) (t.gear[s.key] ||= {}).upgrades = [rune];
    touch(t); renderGear(); renderList();
  });

  $("runCheck").addEventListener("click", runCheck);
  $("mainChars").addEventListener("change", (e) => {
    const p = e.target.dataset.mainchar;
    if (!p) return;
    state.mainChars[p] = e.target.value;
    save("builds.mainChars", state.mainChars);
    renderList(); renderCharSelect();
  });
  $("mainChars").addEventListener("click", (e) => {
    if (e.target.id === "refreshAccount") loadCharacters();
  });
  $("saveKey").addEventListener("click", () => {
    state.apiKey = $("apiKey").value.trim();
    save("apiKey", state.apiKey);
    state.chars = null;
    renderAccount(); renderCharSelect();
    loadCharacters();
  });
  $("clearKey").addEventListener("click", () => {
    state.apiKey = ""; state.chars = null;
    save("apiKey", "");
    renderAccount(); renderCharSelect();
  });
}
// An empty slot in weapon set 2 keeps set 1's weapon in game (e.g. Pistol & Torch / Pistol = pistol + pistol).
function inheritSetB(prof, g) {
  let m = g.WeaponB1?.type, o = g.WeaponB2?.type;
  const a1 = g.WeaponA1?.type, a2 = g.WeaponA2?.type;
  if (!m && o && a1 && !isTwoHand(prof, a1)) m = a1;
  if (!o && m && !isTwoHand(prof, m) && a2) o = a2;
  return [m, o];
}
function statSelect(attrs, cur) {
  const list = cur && !D.stats.includes(cur) ? [cur, ...D.stats] : D.stats;
  return `<select ${attrs} class="stat-sel${cur && !D.stats.includes(cur) ? " bad" : ""}"><option value="">— stats —</option>${list.map((x) => `<option${x === cur ? " selected" : ""}>${esc(x)}</option>`).join("")}</select>`;
}
function prefillWeapons(t, names) {
  const prof = t.profession;
  const order = ["WeaponA1", "WeaponA2", "WeaponB1", "WeaponB2"];
  const mains = names.filter((n) => weaponOptions(prof, "main").some((o) => o.name === n));
  const offs = names.filter((n) => !mains.includes(n) && weaponOptions(prof, "off").some((o) => o.name === n));
  const sets = [];
  for (const m of mains) sets.push(isTwoHand(prof, m) ? [m] : [m, offs.shift()]);
  sets.slice(0, 2).forEach((set, i) => {
    (t.gear[order[i * 2]] ||= {}).type = set[0];
    if (set[1]) (t.gear[order[i * 2 + 1]] ||= {}).type = set[1];
  });
}

function fillLists() {
  $("statList").innerHTML = D.stats.map((s) => `<option value="${esc(s)}">`).join("");
  $("fillStat").outerHTML = statSelect(`id="fillStat"`, "");
  $("runeList").innerHTML = D.runes.map((r) => `<option value="${esc(r.name)}">`).join("");
  $("sigilList").innerHTML = D.sigils.map((r) => `<option value="${esc(r.name)}">`).join("");
  $("relicList").innerHTML = D.relics.map((r) => `<option value="${esc(r.name)}">`).join("");
}

async function init() {
  $("showAquatic").checked = !!load("builds.aquatic", false);
  fillLists();
  wire();
  wireTips();
  renderList();
  renderAccount();
  if (state.selected && !current()) state.selected = null;
  try {
    await loadProfessions();
  } catch (e) {
    setStatus("Could not reach the GW2 API: " + e.message, true);
  }
  renderList();
  await renderEditor();
  if (!SC_IMPORT) $("scImportBox").remove();
  else $("scBookmarklet").href = bookmarkletSource(location.origin + location.pathname);
  $("scBookmarklet")?.addEventListener("click", (e) => { e.preventDefault(); setStatus("Drag the link to your bookmarks bar, then click it on a Snow Crows build page."); });
  window.addEventListener("hashchange", importFromHash);
  await importFromHash();
  loadCharacters();
}
init();
