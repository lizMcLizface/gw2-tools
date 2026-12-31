// Regenerates ascended-data.js: every craftable ascended weapon and armor piece by stats and slot, every
// craftable superior rune and sigil, and all recipes needed to make them, from the official API.
//
// Usage: node tools/build-ascended-data.mjs   (under a minute; run build-builds-data.mjs first for new runes/sigils)
import { readFile, writeFile } from "node:fs/promises";

const API = "https://api.guildwars2.com/v2";
const SCHEMA = "2022-03-09T02:00:00.000Z"; // ingredients carry a type, so currencies (Research Notes) are included
const ITEM_WEAPON = { LongBow: "Longbow", ShortBow: "Shortbow", Harpoon: "Spear" };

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

const recipes = await getMany("/recipes", await getJSON("/recipes"), "&v=" + SCHEMA);
const items = new Map((await getMany("/items", [...new Set(recipes.map((r) => r.output_item_id))])).map((i) => [i.id, i]));
const statName = new Map((await getJSON("/itemstats?ids=all")).map((s) => [s.id, s.name]));
console.log(recipes.length, "recipes,", items.size, "crafted items");

const byOut = new Map();
for (const r of recipes) byOut.set(r.output_item_id, [...(byOut.get(r.output_item_id) || []), r]);
const ings = (r) => r.ingredients.map((x) => [x.type === "Currency" ? "c" + x.id : x.id ?? x.item_id, x.count]);
const sheet = (r) => (r.flags.includes("LearnedFromItem") ? r.id : 0);

// ---- gear: stats -> slot -> [name, ingredients, disciplines, recipe id if it needs a sheet] ----
const slotOf = (it) => (it.type === "Armor" ? `${it.details.weight_class}.${it.details.type}` : ITEM_WEAPON[it.details.type] || it.details.type);
const PARTS = /^(Deldrimor|Spiritwood|Elonian|Damask|Small Spiritwood|Large Spiritwood) /;
const partsKey = (r) => ings(r).map(([id]) => id).filter((id) => PARTS.test(items.get(id)?.name || "")).sort().join("+");
const cands = [];
for (const r of recipes) {
  const it = items.get(r.output_item_id);
  if (it?.rarity !== "Ascended" || !/^(Weapon|Armor)$/.test(it.type)) continue;
  const stat = statName.get(it.details.infix_upgrade?.id);
  const names = ings(r).map(([id]) => items.get(id)?.name || "");
  // The regular recipe: parts, a stat inscription/insignia and a (Lesser) Vision Crystal.
  if (!stat || !names.some((n) => /^(Lesser )?Vision Crystal$/.test(n)) || !names.some((n) => /Inscription|Insignia/.test(n))) continue;
  cands.push({ r, it, stat, slot: slotOf(it), parts: partsKey(r) });
}
// A few recipes point at the wrong output item (a chest recipe that "makes" boots). The parts tell the real slot.
const votes = {};
for (const c of cands) ((votes[c.parts] ||= {})[c.slot] = (votes[c.parts][c.slot] || 0) + 1);
for (const c of cands) {
  const real = Object.entries(votes[c.parts]).sort((a, b) => b[1] - a[1])[0][0];
  if (real === c.slot) continue;
  console.log(`API slip: recipe ${c.r.id} makes "${c.it.name}" (${c.slot}) but uses ${real} parts`);
  c.slot = real;
  c.renamed = true;
}
const familyOf = (name) => name.match(/^(.+?['’]s?|\S+) /)?.[1] || name;
const gear = {}, families = {};
for (const stat of [...new Set(cands.map((c) => c.stat))].sort()) {
  const mine = cands.filter((c) => c.stat === stat);
  const count = {};
  for (const c of mine) count[familyOf(c.it.name)] = (count[familyOf(c.it.name)] || 0) + 1;
  const fam = families[stat] = Object.entries(count).sort((a, b) => b[1] - a[1])[0][0];
  gear[stat] = {};
  for (const slot of [...new Set(mine.map((c) => c.slot))].sort()) {
    // Same stats twice (themed skins like Jade Punk): take the crafter's own set.
    const best = mine.filter((c) => c.slot === slot).sort((a, b) => !!a.renamed - !!b.renamed || (familyOf(b.it.name) === fam) - (familyOf(a.it.name) === fam))[0];
    gear[stat][slot] = [best.renamed ? `${fam} ${slot.split(".").pop()}` : best.it.name, ings(best.r), best.r.disciplines.join("/"), sheet(best.r)];
  }
}
const slots = [...new Set(cands.map((c) => c.slot))].filter((s) => !/Aquatic/.test(s));
for (const [stat, g] of Object.entries(gear)) for (const s of slots) if (!g[s]) console.log("no recipe:", stat, s);

// ---- stat swap: the exotic inscription (weapons) and insignia (armor) of each stat set ----
// Taken from the recipes of exotic gear with those stats, and checked against what the ascended one is made from.
const swap = {};
{
  const inputs = [...new Set(recipes.flatMap((r) => ings(r).map(([id]) => id)))].filter((id) => typeof id === "number" && !items.has(id));
  const all = new Map([...items, ...(await getMany("/items", inputs)).map((i) => [i.id, i])]);
  const isPart = (id) => all.get(id)?.rarity === "Exotic" && /Inscription|Insignia/.test(all.get(id).name);
  const tally = {};
  for (const r of recipes) {
    const it = items.get(r.output_item_id), stat = statName.get(it?.details?.infix_upgrade?.id);
    if (it?.rarity !== "Exotic" || !/^(Weapon|Armor)$/.test(it.type) || !gear[stat]) continue;
    for (const [id] of ings(r)) if (isPart(id)) { const t = ((tally[stat] ||= {})[it.type] ||= {}); t[id] = (t[id] || 0) + 1; }
  }
  for (const stat of Object.keys(gear)) {
    swap[stat] = {};
    for (const [type, slot] of [["Weapon", "Axe"], ["Armor", "Heavy.Coat"]]) {
      // More than one recipe has to agree: single exotics have the wrong stats in the API.
      const top = Object.entries(tally[stat]?.[type] || {}).filter(([, n]) => n > 2).sort((a, b) => b[1] - a[1])[0]?.[0];
      const asc = gear[stat][slot][1].map(([id]) => id).find((id) => /Inscription|Insignia/.test(items.get(id)?.name));
      const inAsc = ings(byOut.get(asc)[0]).map(([id]) => id).find(isPart);
      const id = inAsc || Number(top) || 0;
      if (!id) { console.log("no swap part:", stat, type); continue; }
      if (inAsc && top && inAsc !== Number(top)) console.log(`swap part differs: ${stat} ${type}: ${all.get(inAsc).name} / exotic gear uses ${all.get(Number(top)).name}`);
      if (!inAsc) console.log(`swap part from exotic gear: ${stat} ${type}: ${all.get(id).name}`);
      swap[stat][type.toLowerCase()] = id;
    }
  }
}

// ---- armor slot icons: Berserker's pieces of each weight ----
const armorIcons = {};
for (const c of cands) if (c.stat === "Berserker's" && c.it.type === "Armor" && !c.renamed) armorIcons[c.slot] = c.it.icon;

// ---- every recipe below the gear and the runes/sigils ----
const { runes, sigils } = new Function(await readFile(new URL("../builds-data.js", import.meta.url), "utf8") + "; return BUILDS_DATA;")();
const out = {};
function walk(id) {
  if (typeof id !== "number" || out[id] || !byOut.has(id)) return;
  const list = byOut.get(id);
  const r = list.find((x) => !/^(Chef|Jeweler|Scribe)$/.test(x.disciplines.join("/"))) || list[0];
  out[id] = [r.output_item_count, ings(r), r.disciplines.join("/"), r.min_rating, sheet(r)];
  for (const [x] of out[id][1]) walk(x);
}
for (const g of Object.values(gear)) for (const [, list] of Object.values(g)) for (const [id] of list) walk(id);
for (const s of Object.values(swap)) for (const id of Object.values(s)) walk(id);
for (const u of [...runes, ...sigils]) for (const id of u.ids) if (id !== u.legendary) walk(id);

const line = (name, v) => `const ${name} = ${JSON.stringify(v)};\n`;
await writeFile(new URL("../ascended-data.js", import.meta.url),
  "// Generated by tools/build-ascended-data.mjs — do not edit.\n" +
  "// AC_GEAR: stats -> slot -> [name, [[ingredient, count]], disciplines, recipe id when it needs a recipe sheet]\n" + line("AC_GEAR", gear) +
  "// AC_FAMILY: stats -> crafter the set is named after\n" + line("AC_FAMILY", families) + line("AC_ARMOR_ICONS", armorIcons) +
  "// AC_SWAP: stats -> the exotic inscription / insignia that changes an ascended piece to them in the Mystic Forge\n" + line("AC_SWAP", swap) +
  "// AC_RECIPES: item -> [output count, [[ingredient, count]], disciplines, rating, recipe id when it needs a recipe sheet]\n" + line("AC_RECIPES", out));
console.log(Object.keys(gear).length, "stats,", Object.keys(out).length, "recipes");
