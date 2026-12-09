// Regenerates research-data.js: the researchable items (with average Research
// Note yield) and every recipe needed to craft them, down to raw materials.
//
// Yields come from the community table at
// https://wiki.guildwars2.com/wiki/Research_Note/Salvage_research (copy the
// item id + "Average" column into ITEMS below when it changes). Recipes come
// from the official API.
//
// Usage: node tools/build-research-data.mjs
import { writeFile } from "node:fs/promises";

const API = "https://api.guildwars2.com/v2";

// [item id, average research notes per item]
const ITEMS = [[24574,1],[24559,1],[24578,1],[24664,1],[24648,1],[24599,1],[85223,275],[85286,213],[47929,275],[10612,75],[48593,75],[85498,75],[10675,5.05],[10676,5.05],[10674,5.05],[36819,5.05],[45672,9.74],[10672,5.05],[10673,5.05],[10678,5.05],[10677,5.05],[10569,5.5],[45633,5.5],[47046,245],[46963,245],[46868,240],[45985,45],[45975,50],[8880,1],[8892,1.02],[8879,1.1],[8890,1],[8889,1],[8882,1.05],[8881,1],[8883,1.2],[8893,1.1],[67379,1],[77567,1.08],[67367,1],[8864,1],[8868,1.08],[8870,1.08],[8869,1.08],[8871,1.08],[36094,1.07],[8874,1.08],[8873,1],[8878,1],[9472,1],[8851,1],[8852,1.06],[8853,1],[8850,1],[8857,1],[8859,1],[8862,1],[8860,1],[36093,1],[8856,1],[8855,1.08],[8863,1.06],[8837,1.08],[9467,1],[8821,1.12],[8830,1.06],[13849,1.03],[13727,1.09],[13728,1],[30052,1],[38411,1],[13731,1],[13732,1],[30046,1.05],[13730,1],[82541,1.3],[96707,1.33],[12475,1.4],[12472,1.32],[12466,1.36],[12476,1.27],[76603,1.38],[12474,1.3],[12416,1.13],[12438,1.05],[12429,1.1],[12406,1],[12352,1],[12130,1],[12394,1],[96285,1.37],[12403,1],[36079,1],[12281,1],[12306,1],[36077,1],[12322,1],[12370,1],[12320,1],[12739,1],[95847,1.2],[12372,1],[12358,1],[97508,240],[46860,245],[93597,50],[85788,50],[77632,1.03],[92354,40],[84707,45],[14500,5.83],[46131,5],[9460,1.1],[24650,1],[46133,5.1],[14531,6],[14519,6.17],[14523,6],[14521,6.67],[14524,6],[9458,1],[46126,5],[14260,4.16],[46127,5.22],[46111,3.22],[14226,3.14],[9453,1.04],[14394,1],[14174,1],[14175,1],[38375,1],[14324,1],[14178,1],[14179,1],[72686,83.33],[41450,5],[13437,5],[13435,10.5],[13441,5],[13436,5],[45925,5],[13440,5.34],[13438,5],[41448,4],[13393,6],[13413,4],[13477,4],[38146,3],[38153,4],[38159,4],[13555,4],[13432,4],[13430,3],[13433,5],[13428,4],[45923,4],[13431,4],[13429,4],[13531,5],[13326,3.29],[13338,3],[13319,3],[13329,3],[13315,2.17],[13311,3],[13355,3],[13510,2],[13364,1],[13275,1.1],[13286,1.1],[13356,1],[13268,1],[13285,1],[13365,1],[13288,1.1],[13290,1],[13366,1],[38150,1],[13289,1],[13287,1],[13361,1],[13273,1],[13360,1.1],[13354,1],[13359,1],[13267,1],[13363,1],[13283,1.1],[13293,1],[13362,1],[38149,1],[13284,1.1],[13296,1.1],[13367,1],[13277,1],[13271,1],[13353,1],[13269,1.2],[13270,1.09],[13369,1],[13278,1.1],[13280,1.09],[13368,1],[38156,1],[13281,1],[13279,1.09],[85208,467],[95714,450],[85149,475],[47976,475],[48196,450],[48195,425],[48178,500],[47945,425],[47942,500],[47944,450],[47943,500],[48705,100],[48697,77.5],[48696,75],[48672,75],[85497,75],[85463,100],[85449,75],[45830,5.36],[11820,5.07],[11838,5.14],[11710,3.2],[11668,1],[85098,275],[96261,75],[11269,75],[48663,75],[48649,75],[86354,245],[84936,245],[46759,345],[47066,250],[47067,245],[46930,300],[47074,275],[46224,50],[71888,46.75],[93396,45],[93351,50],[93466,50],[93461,40],[67368,1.12],[15471,6],[46359,5.12],[15236,6.14],[46315,6.26],[14889,7.3],[14886,7.28],[46045,10.5],[46053,10.6],[15759,4.98],[15567,1],[14953,1],[14964,1],[15013,1],[14961,1.1],[14945,1.05]];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path) {
  const url = API + path + (path.includes("?") ? "&" : "?") + "v=latest";
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await fetch(url);
    if (res.status === 429) { await sleep(1500 * (attempt + 1)); continue; }
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    return res.json();
  }
  throw new Error("rate limited: " + url);
}

async function pool(list, fn, n = 4) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < list.length) await fn(list[i++]);
  }));
}

const recipes = {};      // output item id -> recipe
const searched = new Set();

let frontier = [...new Set(ITEMS.map(([id]) => id))];
while (frontier.length) {
  const ids = frontier.filter((id) => !searched.has(id));
  ids.forEach((id) => searched.add(id));
  const recipeIds = new Set();
  await pool(ids, async (id) => { for (const r of await get("/recipes/search?output=" + id)) recipeIds.add(r); });
  const list = [...recipeIds];
  const next = new Set();
  for (let k = 0; k < list.length; k += 100) {
    for (const r of await get("/recipes?ids=" + list.slice(k, k + 100).join(","))) {
      // Keep the lowest recipe id per output (duplicates are rare alternates).
      const prev = recipes[r.output_item_id];
      if (prev && prev.id < r.id) continue;
      recipes[r.output_item_id] = r;
      for (const ing of r.ingredients) if (ing.type === "Item") next.add(ing.id);
    }
  }
  frontier = [...next].filter((id) => !searched.has(id));
  console.log(`recipes: ${Object.keys(recipes).length}, next layer: ${frontier.length}`);
}

// Compact form: output -> [outputCount, [[ingredientId, count]...], disciplines, minRating, needsRecipeSheet]
// Currency ingredients use "c<id>" (e.g. "c61" = Research Notes).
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
  "// Generated by tools/build-research-data.mjs — do not edit by hand.\n" +
  "// RN_ITEMS: [item id, average Research Notes]. RN_RECIPES: output id -> [count, ingredients, disciplines, min rating, needs recipe sheet].\n" +
  `const RN_ITEMS = ${JSON.stringify(ITEMS)};\n` +
  `const RN_RECIPES = ${JSON.stringify(REC)};\n`;
await writeFile(new URL("../research-data.js", import.meta.url), out);
console.log("wrote research-data.js");
