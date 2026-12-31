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

## Ascended Crafting Calculator (`ascended.html`)

What it costs to craft ascended weapons and armor, with their runes and sigils:

- pick stats (default Berserker's, i.e. Zojja's), click weapon types and armor pieces per armor class; every line keeps its own stats, rune and sigils
- buy orders or instant buy; each intermediate is crafted or bought, whichever is cheaper, or everything is crafted from raw materials
- daily-cooldown materials (Mithrillium, Silk Weaving Thread, Elonian Cord, Elder Spirit Residue, Charged Quartz) are only used as far as the account already has them; for the rest the refined material (Deldrimor Steel, Damask, …) is bought
- stat swap: craft stats you know, then change them in the Mystic Forge (exotic inscription/insignia, 5 Globs of Ectoplasm, Anthology of Heroes). By default each piece takes the easier way: available materials, then learned recipes (key with `unlocks`), then fewest special account-bound materials, then price
- with an API key, material storage, bank, shared slots and character bags are subtracted; account-bound materials are listed without a price
- *Craft missing* on a build template card opens the page with the pieces, runes and sigils that profession's character lacks (*Craft gear*, the whole setup, without a character)

`node tools/build-ascended-data.mjs` regenerates `ascended-data.js` from the official API. It also corrects a few API recipes that name the wrong output item, going by the parts they use.

## Legendary Crafting Calculator (`legendary.html`)

What legendary armor (all sets, three armor classes), weapons, trinkets, back items, runes, sigils and relics cost to craft:

- crafting tree with two views: *Cost* (every ingredient with amount, price and where it comes from) and *Crafting steps* (only what has to be crafted, with ticks). In the tree, switch an item between buying and crafting, pick another recipe where there are several, or mark something as owned
- gold cost, spirit shards, provisioner tokens and legendary insights, a shopping list, and a list of what gold can't buy
- with an API key, everything on the account is subtracted, worn precursors included; legendaries already in the armory are outlined
- Mystic Clovers use the average chance set on the clover page

The ascended page has the same tree (`craft-tree.js`: the shared planner and tree view).

`node tools/build-legendary-data.mjs` regenerates `legendary-data.js`. Crafting recipes come from the official API. Mystic Forge recipes aren't in it: they are taken from
[GW2 Visualizer](https://github.com/BrettWhitson/gw2-visualizer), which derives them from the [Guild Wars 2 Wiki](https://wiki.guildwars2.com/). That data and `legendary-data.js` are under the GNU Free Documentation License 1.3 (`LICENSE-GFDL-1.3.txt`).

Live at https://liz.moe/gw2-tools/

No build step: open `index.html` or serve the folder (`python -m http.server --bind 127.0.0.1`). On localhost, a key in `api-key.local.txt` (git-ignored) is used when the browser has none saved.
