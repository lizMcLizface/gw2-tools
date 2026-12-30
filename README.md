# GW2 Tools

Static Guild Wars 2 calculators; `index.html` links them all.

## Spirit Shard Calculator (`shards.html`)

Mystic Forge T5 → T6 material promotion:

- profit per craft and per spirit shard, using live Trading Post prices from the official API
- a spending plan that splits shards evenly across selected materials, with buy-order quantities in stacks of 250
- a craft target that works out the cost of making X of each T6 material (e.g. 600 for a set), in gold and shards
- optional API key (stored in your browser only) to show your shards and subtract material storage

## Research Note Calculator (`research.html`)

Cost per Research Note for every craftable item that can be researched:

- craft cost (each ingredient bought on the TP, from a vendor, or crafted — whichever is cheaper) vs. buying the finished item on the TP and using a Research Kit
- filters by discipline, recipe-sheet requirement and karma ingredients
- a plan for N notes: number of crafts, crafting steps and a shopping list in stacks of 250, minus storage with an API key

Average yields come from the Guild Wars 2 Wiki table *Research Note/Salvage research*; `node tools/build-research-data.mjs` regenerates `research-data.js` (recipes from the official API).

## Provisioner Token Calculator (`provisioner.html`)

Cheapest way to earn Provisioner Tokens, with one section per expansion (Core Tyria, Heart of Thorns, Secrets of the Obscure, Janthir Wilds):

- every provisioner tab with its cheapest accepted item (crafted or bought on the TP, whichever is cheaper) and cost per token; click a tab for all its options
- per expansion: what doing every tab for a week costs and gives, with the crafting steps and shopping list
- Secrets of the Obscure and Janthir Wilds: all 10 daily-rotation materials compared with the cheapest weapon/armor trade
- time-gated materials (Mithrillium, Elder Spirit Residue, Elonian Cord, Charged Quartz) are listed but not priced
- a weekly plan for N tokens across the selected expansion, minus storage with an API key

Provisioners and tabs come from the Guild Wars 2 Wiki page *Faction Provisioner*; `node tools/build-provisioner-data.mjs` regenerates `provisioner-data.js` (item ids from the wiki, recipes from the official API).

## Mystic Clover Calculator (`clover.html`)

What forging Mystic Clovers costs per clover, and what the misses give:

- coins, ectos, obsidian shards and spirit shards per clover, gross and net of the coins/ectos/obsidian/crystals that misses hand back
- every side result (T6 fine and refined materials, lodestones, Hidden Treasure) with its chance, amount per clover and Trading Post value
- gold per clover after selling side results; obsidian priced in karma, laurels or volatile magic
- a plan for N clovers (1× or 10× recipe) at a chosen confidence (exact binomial), minus storage and wallet with an API key

Drop chances are the combined wiki research tables (*Mystic Clover/Drop rate*), editable on the page.

## Build Templates (`builds.html`)

Build and gear templates per profession, stored in your browser:

- decode an in-game build chat code (`[&DQ…]`) into specializations, traits, skills, pets and legends, or pick them and get the code
- a gear setup per slot: stats, weapon types (with elite-spec requirements), runes, sigils, relic and optional underwater gear
- check a character with an API key (`account`, `characters`, `inventories`, `builds`): every slot is matched against its equipment tabs and bags, the bank,
  shared slots, other characters and the legendary armory, with spare runes/sigils counted, and its build tabs are compared with the template
- share codes (`GW2BT1:…`) for single templates, and JSON export/import of all of them
- role tags (power/condi DPS, heal, quickness, alacrity, …) and a compact card per template with weapon and utility skill bars, pets/legends and relic
- profession tiles and filters by type, boon, armor class, weapon and relic (icon tiles with a count in the corner, like buff stacks); Spear and Focus have no proficiency icon in the API, so `img/` holds matching ones
- cards tinted per profession with an ink-wash brush stroke behind them; each profession has its own variant in `img/ink/` (regenerate with `node tools/make-ink-washes.mjs`), and a sort by class (tab order or A–Z / Z–A), then boon, then role
- Snow Crows import via a bookmarklet (their site blocks cross-site reads): build code, gear, stats, runes, sigils, relic, infusions and food. The bookmarklet link and how-to only show when the page runs locally (localhost); pasted `SC1:` codes work everywhere
- A character per profession: every template is checked against it, and the card shows a readiness badge (hover for the slot list)

45 Snow Crows raid builds ship as defaults (`tools/default-templates.json`, an *Export all* file): new visitors start with them, and *Add default builds* adds missing ones later. Defaults nobody has edited pick up fixes to the bundled copies.
`node tools/build-builds-defaults.mjs` regenerates `builds-defaults.js` from that file, together with a trimmed snapshot of the API data the page needs
(professions, specializations, traits, skills, pets, legends, relic descriptions), so the cards and tooltips render without API calls.

`node tools/build-builds-data.mjs` regenerates `builds-data.js` (rune, sigil and relic names and stat combos from the official API).

Live at https://liz.moe/gw2-tools/

No build step: open `index.html` or serve the folder (`python -m http.server`).
