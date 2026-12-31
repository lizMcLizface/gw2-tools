// Regenerates legendary-data.js: every legendary item in the legendary armory with all recipes below it.
//
// Crafting recipes come from the official API. Mystic Forge recipes aren't in it: they come from the data file of
// GW2 Visualizer (https://github.com/BrettWhitson/gw2-visualizer), which is derived from the Guild Wars 2 Wiki and
// licensed under the GNU Free Documentation License 1.3 (LICENSE-GFDL-1.3.txt), as is the generated file.
//
// Usage: node tools/build-legendary-data.mjs   (about half a minute)
import { writeFile } from "node:fs/promises";

const API = "https://api.guildwars2.com/v2";
const SCHEMA = "2022-03-09T02:00:00.000Z";
const FORGE = "https://raw.githubusercontent.com/BrettWhitson/gw2-visualizer/main/web/data/mystic-forge-recipes.js";
const ITEM_WEAPON = { LongBow: "Longbow", ShortBow: "Shortbow", Harpoon: "Spear" };
const CLOVER = 19675; // chance-based; the page uses the clover calculator's rate
const FORGE_LABEL = "Mystic Forge";

async function getJSON(path, tries = 5) {
  for (let i = 0; ; i++) {
    const res = await fetch(API + path);
    if (res.ok) return res.json();
    if (res.status === 404) return [];
    if (i >= tries) throw new Error(res.status + " " + path);
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
}
async function getMany(endpoint, ids, extra = "") {
  const chunks = [], out = [];
  for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (chunks.length) out.push(...await getJSON(`${endpoint}?lang=en${extra}&ids=${chunks.shift().join(",")}`));
  }));
  return out;
}
async function forgeRecipes() {
  const res = await fetch(FORGE);
  if (!res.ok) throw new Error(res.status + " " + FORGE);
  const text = await res.text();
  // Read as data, never executed.
  const data = JSON.parse(text.slice(text.indexOf("export default ") + 15).trim().replace(/;$/, ""));
  return { generated: data.generated, recipes: data.recipes };
}

const [armory, apiRecipes, forge] = await Promise.all([
  getJSON("/legendaryarmory?ids=all"),
  getJSON("/recipes").then((ids) => getMany("/recipes", ids, "&v=" + SCHEMA)),
  forgeRecipes(),
]);
const group = (list) => { const m = new Map(); for (const r of list) m.set(r.output_item_id, [...(m.get(r.output_item_id) || []), r]); return m; };
const crafts = group(apiRecipes), forges = group(forge.recipes);

// Items named by kind only ("Ascended scepter") get negative ids.
const named = {}, namedIds = {};
const ingId = (x) => {
  if (x.type === "Item") return x.id;
  if (x.type !== "Named") throw new Error("Unexpected ingredient " + JSON.stringify(x));
  if (!namedIds[x.name]) { const id = -(Object.keys(namedIds).length + 1); namedIds[x.name] = id; named[id] = "Any " + x.name.replace(/ \(.*\)$/, "").toLowerCase(); }
  return namedIds[x.name];
};
// The same item in several forge slots is one ingredient.
const ings = (r) => { const m = new Map(); for (const x of r.ingredients) { const id = ingId(x); m.set(id, (m.get(id) || 0) + x.count); } return [...m]; };

// Look at everything reachable first, to know what can be traded.
const reach = new Set();
{
  const stack = armory.map((a) => a.id);
  while (stack.length) {
    const id = stack.pop();
    if (reach.has(id)) continue;
    reach.add(id);
    for (const r of [...(crafts.get(id) || []), ...(forges.get(id) || [])]) for (const x of r.ingredients) if (x.type === "Item") stack.push(x.id);
  }
}
const items = new Map((await getMany("/items", [...reach])).map((i) => [i.id, i]));
const traded = new Set((await getMany("/commerce/prices", [...reach])).map((p) => p.id));
const legendary = new Set(armory.map((a) => a.id));

// Recipes of an item: [output count, [[ingredient, count]], station, rating, recipe id when it needs a sheet]
function recipesOf(id) {
  const c = crafts.get(id);
  if (c) {
    const r = c.find((x) => !/^(Chef|Jeweler|Scribe)$/.test(x.disciplines.join("/"))) || c[0];
    return [[r.output_item_count, ings(r), r.disciplines.join("/"), r.min_rating, r.flags.includes("LearnedFromItem") ? r.id : 0]];
  }
  const f = (forges.get(id) || []).filter((r) =>
    Number.isInteger(r.output_item_count) &&
    !r.ingredients.some((x) => x.id === id) && // refunds and "make more of it" recipes
    !r.ingredients.some((x) => /^Slumbering |Salvage Kit$/.test(items.get(x.id)?.name || ""))); // refund and salvage-back recipes
  // Tradeable materials are bought: their forge recipes are promotions.
  if (traded.has(id) && !legendary.has(id) && items.get(id)?.type === "CraftingMaterial") return [];
  const seen = new Set();
  return f.map((r) => [r.output_item_count, ings(r), FORGE_LABEL, 0, 0])
    .filter((r) => { const k = JSON.stringify(r[1].map((x) => x).sort((a, b) => a[0] - b[0])); return seen.has(k) ? false : seen.add(k); });
}

const recipes = {}, alts = {};
function walk(id, path = []) {
  if (id < 0 || recipes[id] || path.includes(id)) return;
  let list = recipesOf(id);
  if (id === CLOVER) list = list.filter((r) => r[0] === 1).slice(0, 1);
  if (!list.length) return;
  recipes[id] = list[0];
  if (list.length > 1) alts[id] = list;
  for (const r of list) for (const [x] of r[1]) walk(x, [...path, id]);
}
for (const a of armory) walk(a.id);

// ---- what can be picked on the page ----
const LINES = [
  ["Obsidian", /^Obsidian /, "Secrets of the Obscure, open world"], ["Perfected Envoy", /^Perfected Envoy /, "raids"],
  ["Triumphant Hero's", /^Triumphant Hero's /, "WvW"], ["Mistforged Triumphant Hero's", /^(Sublime )?Mistforged Triumphant Hero's /, "WvW"],
  ["Glorious Hero's", /^Glorious Hero's /, "PvP"], ["Mistforged Glorious Hero's", /^Mistforged Glorious Hero's /, "PvP"],
  ["Ardent Glorious", /^Ardent Glorious /, "PvP"],
];
const armor = {}, other = [], skipped = [];
for (const { id, max_count } of armory.sort((a, b) => a.id - b.id)) {
  const it = items.get(id);
  if (!it) continue;
  if (!recipes[id]) { skipped.push(it.name); continue; }
  const line = it.type === "Armor" && LINES.find(([, re]) => re.test(it.name));
  if (line) (armor[line[0]] ||= {})[`${it.details.weight_class}.${it.details.type}`] = id;
  else other.push([id, it.type === "Weapon" ? "Weapons" : it.type === "UpgradeComponent" || it.type === "Relic" ? "Upgrades" : "Trinkets and back", ITEM_WEAPON[it.details?.type] || it.details?.type || it.type, max_count]);
}
for (const [name, set] of Object.entries(armor)) if (Object.keys(set).length !== 18) console.log("incomplete set:", name, Object.keys(set).length);

const line = (name, v) => `const ${name} = ${JSON.stringify(v)};\n`;
await writeFile(new URL("../legendary-data.js", import.meta.url),
  "// Generated by tools/build-legendary-data.mjs — do not edit.\n" +
  "// Mystic Forge recipes derived from the Guild Wars 2 Wiki (https://wiki.guildwars2.com/), via GW2 Visualizer\n" +
  `// (https://github.com/BrettWhitson/gw2-visualizer, data of ${forge.generated.slice(0, 10)}). Wiki contributor content and this file are available\n` +
  "// under the GNU Free Documentation License 1.3, see LICENSE-GFDL-1.3.txt. Game content © ArenaNet LLC.\n" +
  "// LG_ARMOR: line -> weight.piece -> item id; LG_LINES: line -> game mode\n" + line("LG_ARMOR", armor) + line("LG_LINES", Object.fromEntries(LINES.map(([n, , m]) => [n, m]))) +
  "// LG_OTHER: [item id, group, type, how many the legendary armory holds]\n" + line("LG_OTHER", other) +
  "// LG_NAMED: placeholders for \"any item of a kind\"\n" + line("LG_NAMED", named) +
  "// LG_RECIPES: item -> [output count, [[ingredient, count]], station, rating, recipe id when it needs a sheet]; LG_ALTS: all versions where there are several\n" +
  line("LG_RECIPES", recipes) + line("LG_ALTS", alts));
console.log(`${Object.keys(recipes).length} recipes, ${other.length} other legendaries, forge data ${forge.generated}`);
console.log("no recipe (reward or achievement):", [...new Set(skipped)].join(", "));
console.log("alternatives:", Object.entries(alts).map(([id, l]) => `${items.get(+id)?.name} ×${l.length}`).join(", "));
console.log("named:", Object.values(named).join(", "));
