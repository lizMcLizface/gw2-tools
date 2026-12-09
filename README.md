# GW2 Spirit Shard Calculator

Static page for Guild Wars 2 Mystic Forge T5 → T6 material promotion:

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

Live at https://liz.moe/gw2-shards/

No build step: open `index.html` or serve the folder (`python -m http.server`).
