# GW2 Spirit Shard Calculator

Static page for Guild Wars 2 Mystic Forge T5 → T6 material promotion:

- profit per craft and per spirit shard, using live Trading Post prices from the official API
- a spending plan that splits shards evenly across selected materials, with buy-order quantities in stacks of 250
- a craft target that works out the cost of making X of each T6 material (e.g. 600 for a set), in gold and shards
- optional API key (stored in your browser only) to show your shards and subtract material storage

Live at https://liz.moe/gw2-shards/

No build step: open `index.html` or serve the folder (`python -m http.server`).
