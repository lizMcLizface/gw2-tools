// Regenerates provisioner-data.js: every Faction Provisioner, its token exchange
// tabs, the items each tab accepts, and every recipe needed to craft them.
//
// Vendors and tabs are transcribed from
// https://wiki.guildwars2.com/wiki/Faction_Provisioner (edit VENDORS below when
// it changes). Item names are resolved to ids through the wiki's semantic data;
// recipes come from the official API.
//
// Usage: node tools/build-provisioner-data.mjs
import { writeFile } from "node:fs/promises";

const API = "https://api.guildwars2.com/v2";
const WIKI = "https://wiki.guildwars2.com/api.php";

// Trade limits.
//   week: 7 trades per week for each tab (Central Tyria, Heart of Maguuma)
//   day:  1 trade per day for the whole provisioner, any tab (Horn of Maguuma, Janthir)
// Option: [item name or id, quantity, crafter, flags]. flags: "free" = no trade limit (time-gated material).
const WS = "Weaponsmith", AR = "Artificer", HU = "Huntsman", TA = "Tailor", LW = "Leatherworker", AS = "Armorsmith";
const HOT = (name, ids) => ({ name, tokens: 1, options: [[ids[0], 1, WS], [ids[1], 1, AR], [ids[2], 1, HU], [ids[3], 1, TA], [ids[4], 1, LW], [ids[5], 1, AS]] });
const ANY = "";
const DAILY = "daily"; // marker: this provisioner also offers 3 of the daily-rotation materials

const ROTATION = [
  ["Silk Scrap", 500], ["Mithril Ore", 250], ["Elder Wood Log", 250], ["Thick Leather Section", 250],
  ["Research Note", 100], ["Gossamer Scrap", 100], ["Orichalcum Ore", 50], ["Ancient Wood Log", 50],
  ["Hardened Leather Section", 50], ["Glob of Ectoplasm", 5],
];

const stormsEye = (...w) => w.map(([n, c]) => ["Storm's Eye " + n, 1, c]);
const shaman = (...w) => w.map(([n, c]) => ["Shaman's Stormforged " + n, 1, c]);
const saryx = (...w) => w.map(([n, c]) => ["Grieving Consecrated Saryx " + n, 1, c]);
const armor = (prefix, heavy, light, medium) => [
  ...heavy.map((n) => [`${prefix} Heavy ${n}`, 1, AS]),
  ...light.map((n) => [`${prefix} Light ${n}`, 1, TA]),
  ...medium.map((n) => [`${prefix} Medium ${n}`, 1, LW]),
];

const VENDORS = [
  // ---- Core Tyria (major cities) ----
  { region: "Core Tyria", map: "Lion's Arch", npc: "Skritt Trader", wp: "Commodore's Quarter Waypoint", limit: "week",
    tabs: [{ name: "Collector's", tokens: 1, options: [["Mystic Forge Stone", 1, ANY], ["Glob of Ectoplasm", 5, ANY], ["Superior Rune of the Adventurer", 1, LW]] }] },
  { region: "Core Tyria", map: "Black Citadel", npc: "Ash Legion Provisioner", wp: "Diessa Gate Waypoint", limit: "week",
    tabs: [{ name: "Collector's", tokens: 1, options: [["Obsidian Shard", 1, ANY], ["Large Skull", 20, ANY], ["Superior Rune of the Citadel", 12, AS]] }] },
  { region: "Core Tyria", map: "Divinity's Reach", npc: "Temple Quartermaster", wp: "Ministers Waypoint", limit: "week",
    tabs: [{ name: "Collector's", tokens: 1, options: [["Lump of Mithrillium", 1, ANY, "free"], ["Superior Sigil of Justice", 34, ANY], ["Superior Rune of Divinity", 4, AS]] }] },
  { region: "Core Tyria", map: "Hoelbrak", npc: "Aym", wp: "Trade Commons Waypoint", limit: "week",
    tabs: [{ name: "Collector's", tokens: 1, options: [["Spool of Thick Elonian Cord", 1, ANY, "free"], ["Superior Sigil of Icebrood Slaying", 20, HU], ["Superior Rune of Hoelbrak", 14, AS]] }] },
  { region: "Core Tyria", map: "Rata Sum", npc: "Synergetics Intern", wp: "Accountancy Waypoint", limit: "week",
    tabs: [{ name: "Collector's", tokens: 1, options: [["Charged Quartz Crystal", 1, ANY, "free"], ["Crystal Lodestone", 24, ANY], ["Superior Rune of Rata Sum", 14, AS]] }] },
  { region: "Core Tyria", map: "The Grove", npc: "Warden Eve", wp: "Reckoner's Waypoint", limit: "week",
    tabs: [{ name: "Collector's", tokens: 1, options: [["Glob of Elder Spirit Residue", 1, ANY, "free"], ["Sheet of Ambrite", 3, ANY], ["Superior Rune of the Grove", 14, AS]] }] },

  // ---- Heart of Thorns ----
  { region: "Heart of Thorns", map: "Verdant Brink", npc: "Quartermaster Natomi", wp: "Shipwreck Peak Waypoint", limit: "week",
    tabs: [
      { name: "Collector's", tokens: 1, options: [["Reclaimed Metal Plate", 1, ANY]] },
      HOT("Sylvari", [46281, 46040, 46186, 45731, 45765, 45622]),
      HOT("Itzel", [15465, 13924, 14469, 11121, 11876, 10702]),
      HOT("Pact", [15394, 13895, 14517, 11295, 11798, 10722]),
      HOT("Noble", [15508, 13974, 14596, 11248, 11835, 10710]),
      HOT("Quaggan", [36779, 36813, 36750, 36892, 36891, 36746]),
    ] },
  { region: "Heart of Thorns", map: "Auric Basin", npc: "Scavenger Rakatin", wp: "Wanderer's Waypoint", limit: "week",
    tabs: [
      { name: "Collector's", tokens: 1, options: [["Auric Ingot", 1, ANY]] },
      HOT("Priory", [38336, 38415, 38367, 38228, 38264, 38179]),
      HOT("Exalted", [15352, 13895, 14566, 11295, 11798, 10722]),
      HOT("Skritt", [15427, 13928, 14648, 11167, 11754, 10699]),
    ] },
  { region: "Heart of Thorns", map: "Tangled Depths", npc: "Supply Assistant", wp: "Ogre Camp Waypoint", limit: "week",
    tabs: [
      { name: "Collector's", tokens: 1, options: [["Chak Egg", 1, ANY]] },
      HOT("Ogre", [15391, 13976, 14563, 11341, 11921, 10691]),
      HOT("Rata Novus", [15423, 13973, 14428, 11247, 11834, 10709]),
      HOT("Nuhoch", [15512, 13894, 14516, 11126, 11881, 10707]),
      HOT("SCAR Camp", [36779, 36780, 36812, 36844, 36842, 36806]),
    ] },

  // ---- Secrets of the Obscure: Horn of Maguuma (one trade per day per provisioner, weapons give 5 tokens) ----
  { region: "Secrets of the Obscure", map: "Skywatch Archipelago", npc: "Astral Ward Protector", wp: "Beacon of Ages Waypoint", limit: "day", daily: true,
    tabs: [{ name: "Collector's", tokens: 5, options: stormsEye(["Longbow", HU], ["Torch", HU], ["Sword", WS]) }] },
  { region: "Secrets of the Obscure", map: "Skywatch Archipelago", npc: "Zaishen Warrior", wp: "Astral Ward Encampment Waypoint", limit: "day", daily: true,
    tabs: [{ name: "Collector's", tokens: 5, options: stormsEye(["Mace", WS], ["Dagger", WS], ["Greatsword", WS], ["Short Bow", HU]) }] },
  { region: "Secrets of the Obscure", map: "Skywatch Archipelago", npc: "Researcher", wp: "Rata Novus Promenade Waypoint", limit: "day", daily: true,
    tabs: [{ name: "Collector's", tokens: 5, options: stormsEye(["Staff", AR], ["Scepter", AR], ["Focus", AR]) }] },
  { region: "Secrets of the Obscure", map: "Skywatch Archipelago", npc: "Deldrimor Dwarf", wp: "Droknar's Light Waypoint", limit: "day", daily: true,
    tabs: [{ name: "Collector's", tokens: 5, options: stormsEye(["Hammer", WS], ["Axe", WS], ["Shield", WS]) }] },
  { region: "Secrets of the Obscure", map: "Skywatch Archipelago", npc: "Kestrel Watchkeeper", wp: "Kestrel's Vow Waypoint", limit: "day", daily: true,
    tabs: [{ name: "Collector's", tokens: 5, options: stormsEye(["Pistol", HU], ["Rifle", HU], ["Warhorn", HU]) }] },
  { region: "Secrets of the Obscure", map: "The Wizard's Tower", npc: "Rend Scorchmaul", wp: "Tower Courtyard Waypoint", limit: "week",
    tabs: [{ name: "Collector's", tokens: 1, options: [
      ["Lump of Mithrillium", 1, ANY, "free"], ["Glob of Elder Spirit Residue", 1, ANY, "free"],
      ["Spool of Thick Elonian Cord", 1, ANY, "free"], ["Charged Quartz Crystal", 1, ANY, "free"], ["Research Note", 300, ANY, "free"]] }] },
  { region: "Secrets of the Obscure", map: "Amnytas", npc: "Astral Ward Skirmisher (Bastion of Knowledge)", wp: "Bastion of Knowledge Waypoint", limit: "day", daily: true,
    tabs: [{ name: "Collector's", tokens: 5, options: shaman(["Dagger", WS], ["Focus", AR], ["Scepter", AR], ["Staff", AR]) }] },
  { region: "Secrets of the Obscure", map: "Amnytas", npc: "Astral Ward Skirmisher (Bastion of Strength)", wp: "Bastion of Strength Waypoint", limit: "day", daily: true,
    tabs: [{ name: "Collector's", tokens: 5, options: shaman(["Axe", WS], ["Greatsword", WS], ["Hammer", WS], ["Rifle", HU]) }] },
  { region: "Secrets of the Obscure", map: "Amnytas", npc: "Astral Ward Mage (Bastion of Balance)", wp: "Bastion of Balance Waypoint", limit: "day", daily: true,
    tabs: [{ name: "Collector's", tokens: 5, options: shaman(["Mace", WS], ["Pistol", HU], ["Shield", WS], ["Sword", WS]) }] },
  { region: "Secrets of the Obscure", map: "Amnytas", npc: "Astral Ward Protector (Bastion of the Obscure)", wp: "Bastion of the Obscure Waypoint", limit: "day", daily: true,
    tabs: [{ name: "Collector's", tokens: 5, options: shaman(["Axe", WS], ["Mace", WS], ["Rifle", HU], ["Scepter", AR], ["Shield", WS], ["Staff", AR], ["Sword", WS], ["Torch", HU]) }] },
  { region: "Secrets of the Obscure", map: "Amnytas", npc: "Astral Ward Mage (Bastion of the Natural)", wp: "Bastion of the Natural Waypoint", limit: "day", daily: true,
    tabs: [{ name: "Collector's", tokens: 5, options: shaman(["Warhorn", HU], ["Longbow", HU], ["Short Bow", HU], ["Torch", HU]) }] },
  { region: "Secrets of the Obscure", map: "Inner Nayos", npc: "Astral Ward Skirmisher (Memory's Hollow)", wp: "Astral Ward Camp Waypoint", limit: "day", daily: true,
    tabs: [{ name: "Collector's", tokens: 5, options: saryx(["Mace", WS], ["Pistol", HU], ["Shield", WS], ["Sword", WS], ["Warhorn", HU], ["Longbow", HU], ["Short Bow", HU], ["Torch", HU]) }] },
  { region: "Secrets of the Obscure", map: "Inner Nayos", npc: "Astral Ward Mage (The Commons)", wp: "Forward Bivouac Waypoint", limit: "day", daily: true,
    tabs: [{ name: "Collector's", tokens: 5, options: saryx(["Dagger", WS], ["Focus", AR], ["Scepter", AR], ["Staff", AR], ["Axe", WS], ["Greatsword", WS], ["Hammer", WS], ["Rifle", HU]) }] },

  // ---- Janthir Wilds ----
  ...[["Gaerlar Stormrider", "Astral Ward Moon Camp Waypoint"], ["Vignir the Storm", "Autumn's Vale Waypoint"], ["Shining Isle", "Forager's Hunt Waypoint"]].map(([npc, wp]) => (
    { region: "Janthir Wilds", map: "Lowland Shore", npc, wp, limit: "day", daily: true,
      tabs: [{ name: "Collector's", tokens: 5, options: armor("Titanplate",
        ["Greaves", "Breastplate", "Gauntlets", "Helmet", "Cuisses", "Pauldrons"],
        ["Gloves", "Regalia", "Crown", "Pants", "Mantle", "Shoes"],
        ["Mask", "Gloves", "Leggings", "Boots", "Jacket"]) }] })),
  { region: "Janthir Wilds", map: "Mistburned Barrens", npc: "Brath", wp: "Alliance Staging Ground Waypoint", limit: "day", daily: true,
    tabs: [{ name: "Collector's", tokens: 5, options: armor("True Sight",
      ["Mask", "Shoulders", "Coat", "Gloves", "Leggings", "Boots"],
      ["Mask", "Shoulders", "Coat", "Gloves", "Leggings", "Boots"],
      ["Mask", "Shoulders", "Coat", "Gloves", "Leggings", "Boots"]) }] },
  { region: "Janthir Wilds", map: "Bava Nisos", npc: "Ward Member Bones", wp: "Mantle's Arrival Waypoint", limit: "day",
    tabs: [{ name: "Collector's", tokens: 5, options: [
      ["Axe", WS], ["Longbow", HU], ["Short Bow", HU], ["Dagger", WS], ["Focus", AR], ["Greatsword", WS], ["Hammer", WS], ["Mace", WS],
      ["Pistol", HU], ["Rifle", HU], ["Scepter", AR], ["Shield", WS], ["Spear", WS], ["Staff", AR], ["Sword", WS], ["Torch", HU], ["Warhorn", HU],
    ].map(([n, c]) => ["Lightborne " + n, 1, c]) }] },
  { region: "Janthir Wilds", map: "Bava Nisos", npc: "Ward Member Viszay", wp: "Mantle's Arrival Waypoint", limit: "day", daily: true, tabs: [] },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJSON(url) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": "gw2-materials-tools/1.0" } });
    if (res.status === 429) { await sleep(1500 * (attempt + 1)); continue; }
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    return res.json();
  }
  throw new Error("rate limited: " + url);
}
const api = (path) => getJSON(API + path + (path.includes("?") ? "&" : "?") + "v=latest");

async function pool(list, fn, n = 4) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < list.length) await fn(list[i++]);
  }));
}

// ---- resolve item names -> ids via the wiki's semantic properties ----
const names = new Set();
for (const v of VENDORS) for (const t of v.tabs) for (const [x] of t.options) if (typeof x === "string") names.add(x);
for (const [n] of ROTATION) names.add(n);
names.delete("Research Note"); // currency, not an item

const ids = {};
const nameList = [...names];
for (let k = 0; k < nameList.length; k += 15) {
  const chunk = nameList.slice(k, k + 15);
  const q = `[[Has canonical name::${chunk.join("||")}]]|?Has game id|?Has canonical name|limit=500`;
  const res = await getJSON(`${WIKI}?action=ask&format=json&query=${encodeURIComponent(q)}`);
  for (const [title, r] of Object.entries(res.query.results || {})) {
    const name = r.printouts["Has canonical name"][0];
    const id = r.printouts["Has game id"][0];
    if (!id || !chunk.includes(name)) continue;
    // Prefer the page titled exactly like the item (skips "(skin)", "(container)", ...).
    if (title === name || ids[name] == null) ids[name] = id;
  }
}
const missing = nameList.filter((n) => ids[n] == null);
if (missing.length) throw new Error("No item id for: " + missing.join(", "));

const RN = "c61"; // Research Notes (wallet currency)
const resolve = (x) => (x === "Research Note" ? RN : typeof x === "number" ? x : ids[x]);

const OUT_VENDORS = VENDORS.map((v) => ({
  region: v.region, map: v.map, npc: v.npc, wp: v.wp, limit: v.limit, daily: !!v.daily,
  tabs: v.tabs.map((t) => ({
    name: t.name, tokens: t.tokens,
    options: t.options.map(([x, qty, crafter, flag]) => [resolve(x), qty, crafter || "", flag === "free" ? 1 : 0]),
  })),
}));
const OUT_ROTATION = ROTATION.map(([n, qty]) => [resolve(n), qty]);

// ---- recipes, down to raw materials ----
const recipes = {};
const searched = new Set();
let frontier = new Set();
for (const v of OUT_VENDORS) for (const t of v.tabs) for (const [id] of t.options) if (typeof id === "number") frontier.add(id);
for (const [id] of OUT_ROTATION) if (typeof id === "number") frontier.add(id);
frontier = [...frontier];

while (frontier.length) {
  const list0 = frontier.filter((id) => !searched.has(id));
  list0.forEach((id) => searched.add(id));
  const recipeIds = new Set();
  await pool(list0, async (id) => { for (const r of await api("/recipes/search?output=" + id)) recipeIds.add(r); });
  const list = [...recipeIds];
  const next = new Set();
  for (let k = 0; k < list.length; k += 100) {
    for (const r of await api("/recipes?ids=" + list.slice(k, k + 100).join(","))) {
      const prev = recipes[r.output_item_id];
      if (prev && prev.id < r.id) continue;
      recipes[r.output_item_id] = r;
      for (const ing of r.ingredients) if (ing.type === "Item") next.add(ing.id);
    }
  }
  frontier = [...next].filter((id) => !searched.has(id));
  console.log(`recipes: ${Object.keys(recipes).length}, next layer: ${frontier.length}`);
}

const REC = {};
for (const id of Object.keys(recipes).map(Number).sort((a, b) => a - b)) {
  const r = recipes[id];
  REC[id] = [
    r.output_item_count,
    r.ingredients.map((i) => [i.type === "Item" ? i.id : "c" + i.id, i.count]),
    r.disciplines.join("/"),
    r.min_rating,
    r.flags.includes("LearnedFromItem") ? 1 : 0,
  ];
}

const out =
  "// Generated by tools/build-provisioner-data.mjs — do not edit by hand.\n" +
  "// PV_VENDORS: provisioners -> tabs -> options [item id or \"c61\" (Research Notes), qty, crafter, no trade limit].\n" +
  "// PV_ROTATION: daily-rotation materials [id, qty]. PV_RECIPES: output id -> [count, ingredients, disciplines, min rating, needs recipe sheet].\n" +
  `const PV_VENDORS = ${JSON.stringify(OUT_VENDORS)};\n` +
  `const PV_ROTATION = ${JSON.stringify(OUT_ROTATION)};\n` +
  `const PV_RECIPES = ${JSON.stringify(REC)};\n`;
await writeFile(new URL("../provisioner-data.js", import.meta.url), out);
console.log("wrote provisioner-data.js");
