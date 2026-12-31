"use strict";
// Shared by the ascended and legendary pages: works out what to craft and buy, and shows it as a tree.

// opts: owned {id: count}, raw (craft even when buying is cheaper), recipes {id: [out, [[id, n]], station, rating, sheet]},
//   alts {id: [recipe, ...]} where there are several, cooldown Set, price(id) -> copper or Infinity, isBound(id),
//   special(ledger) (needs bound items that shouldn't count as free), learned Set or null,
//   force {id: "buy" | "craft"}, version {id: index into alts}, rates {id: average output of a chance-based recipe}
function createPlanner(opts) {
  const { recipes, alts = {}, cooldown, price, isBound, special, learned, raw, force = {}, version = {}, rates = {} } = opts;
  const have = { ...opts.owned }, spare = {}; // spare: left over from recipes that make more than one
  const journal = [];
  const change = (map, id, by) => { journal.push([map, id, map[id]]); map[id] = (map[id] || 0) + by; };
  const rollback = (mark) => { while (journal.length > mark) { const [m, id, old] = journal.pop(); if (old === undefined) delete m[id]; else m[id] = old; } };

  // buy: id -> qty, craft: id -> crafts, used: id -> taken from the account, bound/cooldown/noPrice: id -> still missing.
  // nodes: the same as a tree, one node per ingredient.
  const MAPS = ["buy", "craft", "used", "bound", "cooldown", "noPrice"];
  const empty = () => ({ cost: 0, short: 0, buy: {}, craft: {}, used: {}, bound: {}, cooldown: {}, noPrice: {}, nodes: [] });
  function merge(a, b) {
    a.cost += b.cost; a.short += b.short;
    for (const m of MAPS) for (const id in b[m]) a[m][id] = (a[m][id] || 0) + b[m][id];
    a.nodes.push(...b.nodes);
    return a;
  }

  function buy(id, n) {
    const l = empty(), unit = price(id);
    if (isFinite(unit)) { l.cost = unit * n; l.buy[id] = n; } else { l.noPrice[id] = n; l.short = n; }
    return l;
  }
  function craftWith(r, id, n, path) {
    const out = rates[id] || r[0];
    const times = Math.ceil(n / out);
    const l = ingredients(r[1], times, path);
    l.craft[id] = (l.craft[id] || 0) + times;
    l.recipe = r;
    if (!rates[id] && times * out > n) change(spare, id, times * out - n);
    return l;
  }
  const versionScore = (_, l) => [l.short, special(l) ? 1 : 0, l.cost];
  function craft(id, n, path) {
    const list = alts[id];
    if (!list) return craftWith(recipes[id], id, n, path);
    if (list[version[id]]) return craftWith(list[version[id]], id, n, path);
    return choose(list, (r) => craftWith(r, id, n, path), versionScore).ledger;
  }
  function ingredients(ings, times, path = []) {
    const l = empty();
    for (const [id, n] of ings) merge(l, solve(id, n * times, path));
    return l;
  }
  // Run both ways and keep the better: fewer things that can't be had, then cheaper.
  function better(id, n, path) {
    const sheet = recipes[id][4], unit = price(id), sold = isFinite(unit);
    if (sold && force[id] === "buy") return buy(id, n);
    if (force[id] === "craft") return craft(id, n, path);
    if (sheet && learned && !learned.has(sheet) && sold) return buy(id, n); // not learned
    const mark = journal.length;
    const c = craft(id, n, path);
    // Missing something bound that isn't an everyday material: not free, so buy.
    if (sold && special(c)) { rollback(mark); return buy(id, n); }
    if (!sold || (raw && !c.short) || (!c.short && c.cost <= unit * n)) return c;
    rollback(mark);
    return buy(id, n);
  }
  function get(id, n, path, ignoreOwned) {
    const l = empty();
    const left = Math.min(n, spare[id] || 0);
    if (left) { change(spare, id, -left); n -= left; }
    const own = ignoreOwned ? 0 : Math.min(n, have[id] || 0);
    if (own) { change(have, id, -own); l.used[id] = own; n -= own; }
    if (!n) return l;
    if (cooldown.has(id)) { l.cooldown[id] = n; l.short += n; return l; }
    const r = path.includes(id) ? null : recipes[id];
    if (!r) {
      if (!isFinite(price(id)) && isBound(id)) { l.bound[id] = n; return l; } // no gold price, listed on its own
      return merge(l, buy(id, n));
    }
    const next = [...path, id];
    const take = (part) => { if (part.recipe) l.recipe = part.recipe; return merge(l, part); };
    // Made with a cooldown material: craft as many as the stock allows, get the rest whole.
    const gates = r[1].filter(([x]) => cooldown.has(x));
    if (gates.length) {
      const can = Math.min(n, r[0] * Math.min(...gates.map(([x, k]) => Math.floor((have[x] || 0) / k))));
      if (can) { take(better(id, can, next)); n -= can; }
      if (!n) return l;
      return take(isFinite(price(id)) ? buy(id, n) : craft(id, n, next));
    }
    return take(better(id, n, next));
  }
  const node = (id, n, l) => ({
    id, n, cost: l.cost, recipe: l.recipe, crafts: l.craft[id] || 0, buy: l.buy[id] || 0, used: l.used[id] || 0,
    missing: (l.bound[id] || 0) + (l.cooldown[id] || 0) + (l.noPrice[id] || 0), daily: !!l.cooldown[id],
    partial: l.short > 0 || Object.keys(l.bound).length > 0, kids: l.nodes,
  });
  const wrap = (id, n, l) => { l.nodes = [node(id, n, l)]; delete l.recipe; return l; };
  const solve = (id, n, path = [], ignoreOwned = false) => wrap(id, n, get(id, n, path, ignoreOwned));
  // Craft it, whatever it would cost to buy and however many are on the account.
  const make = (id, n = 1) => wrap(id, n, craft(id, n, [id]));

  // Run each option from the same stock and keep the best one's changes.
  function choose(options, run, score) {
    const mark = journal.length;
    const tried = options.map((o) => { const l = run(o); rollback(mark); return { o, l, s: score(o, l) }; });
    const cmp = (a, b) => { const i = a.s.findIndex((x, k) => x !== b.s[k]); return i < 0 ? 0 : a.s[i] - b.s[i]; };
    tried.sort(cmp);
    return { best: tried[0].o, ledger: run(tried[0].o), tried };
  }
  return { solve, make, ingredients, merge, empty, choose };
}

// All crafts of a tree added up, ingredients before what they go into: [{id, crafts, recipe}]
function craftOrder(nodes) {
  const sum = new Map(), deps = new Map();
  (function walk(list) {
    for (const x of list) {
      if (x.crafts) {
        const s = sum.get(x.id) || { id: x.id, crafts: 0, recipe: x.recipe };
        s.crafts += x.crafts; sum.set(x.id, s);
        const d = deps.get(x.id) || deps.set(x.id, new Set()).get(x.id);
        for (const k of x.kids) d.add(k.id);
      }
      walk(x.kids);
    }
  })(nodes);
  const out = [], seen = new Set();
  const visit = (id) => { if (seen.has(id) || !sum.has(id)) return; seen.add(id); deps.get(id).forEach(visit); out.push(sum.get(id)); };
  [...sum.keys()].forEach(visit);
  return out;
}

// The tree view. draw(roots) shows plan nodes; a node may carry its own name, icon and station.
// opts: key (storage), name(id), icon(id), price(id), coins(copper), station(recipe) -> html, hint(id), estimate(id) -> note,
//   choice(id) -> {canBuy, canCraft, canHave}, onChoice(id, "buy"|"craft"|"have", count), versions(id) -> [label], versionOf(node), onVersion(id, index)
function createCraftTree(el, opts) {
  const E = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem("ssc." + opts.key + k)) ?? d; } catch { return d; } };
  const write = (k, v) => { try { localStorage.setItem("ssc." + opts.key + k, JSON.stringify(v)); } catch { /* ignore */ } };
  let mode = read(".mode", "cost") === "steps" ? "steps" : "cost";
  const done = new Set(read(".done", []));
  const toggled = new Map(); // path -> open, where it differs from the start state
  let roots = [];

  const nameOf = (x) => x.name || opts.name(x.id);
  const num = (n) => (Number.isInteger(n) ? n : +n.toFixed(1)).toLocaleString();
  const visible = (x) => (mode === "steps" ? x.kids.filter((k) => k.crafts) : x.kids);
  const isOpen = (path, depth) => toggled.get(path) ?? (depth < 1 || (mode === "steps" && depth < 2));

  function how(x) {
    const t = [];
    if (x.used) t.push(`<span class="tag ok">${x.used === x.n ? "owned" : num(x.used) + " owned"}</span>`);
    if (x.crafts) t.push(`<span class="tag">${x.station || opts.station(x.recipe)}</span>`);
    if (x.buy) t.push(`<span class="tag buy">buy${x.buy !== x.n ? " " + num(x.buy) : ""}</span>`);
    if (x.missing) t.push(`<span class="tag warn">${x.missing !== x.n ? num(x.missing) + " " : ""}${x.daily ? "daily craft" : "to earn"}</span>`);
    return t.join("");
  }
  function choice(x) {
    const c = x.fixed ? {} : opts.choice(x.id), lack = x.n - x.used - x.buy;
    let out = "";
    if (c.canHave && lack > 0) out += `<button type="button" class="secondary small ct-switch" data-id="${x.id}" data-to="have" data-n="${lack}" title="Count ${E(nameOf(x))} as owned">have it</button>`;
    if (c.canBuy && c.canCraft && (x.crafts || x.buy)) {
      const to = x.crafts ? "buy" : "craft";
      out += `<button type="button" class="secondary small ct-switch" data-id="${x.id}" data-to="${to}" title="${to === "buy" ? "Buy" : "Craft"} ${E(nameOf(x))} instead">${to} instead</button>`;
    }
    const vs = x.crafts ? opts.versions?.(x.id) : null;
    if (vs) out += `<select class="ct-version" data-id="${x.id}" aria-label="Recipe for ${E(nameOf(x))}">${vs.map((v, i) => `<option value="${i}"${opts.versionOf(x) === i ? " selected" : ""}>${E(v)}</option>`).join("")}</select>`;
    return out;
  }
  function money(x) {
    if (x.used === x.n) return "—";
    if (!x.cost) return x.partial ? `<span class="from inline">no gold cost</span>` : opts.coins(0);
    return opts.coins(x.cost) + (x.partial && x.kids.length ? `<span class="ct-plus" title="Plus materials that can't be bought with gold">+</span>` : "");
  }
  function row(x, path, depth, hasKids) {
    const icon = x.icon || opts.icon(x.id);
    const count = mode === "steps" && x.crafts && x.recipe && x.recipe[0] > 1 ? x.crafts * x.recipe[0] : x.n;
    const hint = x.missing ? opts.hint(x.id) : "", est = x.crafts ? opts.estimate?.(x) || "" : "";
    let sub = [hint, est].filter(Boolean).map(E).join(" · ");
    if (mode === "steps") sub = x.kids.map((k) => `${num(k.n)} ${E(nameOf(k))}`).join(" + ") + (est ? ` · ${E(est)}` : "");
    const unit = mode === "cost" && x.buy ? opts.price(x.id) : NaN;
    return `${mode === "steps" ? `<input type="checkbox" class="ct-done" data-path="${E(path)}"${done.has(path) ? " checked" : ""} aria-label="${E(nameOf(x))} done">` : ""}
      ${icon ? `<img src="${E(icon)}" alt="" loading="lazy">` : ""}<span class="ct-name"><strong>${num(count)}</strong> ${E(nameOf(x))}${how(x)}${choice(x)}${sub ? `<span class="from">${sub}</span>` : ""}</span>
      ${mode === "cost" ? `<span class="ct-unit">${isFinite(unit) ? opts.coins(unit) + " each" : ""}</span><span class="ct-cost">${money(x)}</span>` : ""}`;
  }
  function branch(x, path, depth) {
    const kids = visible(x), cls = done.has(path) && mode === "steps" ? " ct-isdone" : "";
    if (!kids.length) return `<li class="ct-leaf${cls}"><div class="ct-row">${row(x, path, depth)}</div></li>`;
    const open = isOpen(path, depth);
    return `<li class="${cls}"><details data-path="${E(path)}"${open ? " open" : ""}><summary class="ct-row">${row(x, path, depth, true)}</summary><ul>${list(kids, path, depth + 1)}</ul></details></li>`;
  }
  const list = (nodes, path, depth) => {
    const seen = {};
    return nodes.map((x) => { const k = x.key || x.id, i = (seen[k] = (seen[k] || 0) + 1); return branch(x, `${path}/${k}${i > 1 ? "." + i : ""}`, depth); }).join("");
  };

  function draw(next) {
    if (next) roots = next;
    const shown = mode === "steps" ? roots.filter((x) => x.crafts) : roots;
    el.innerHTML = `<div class="table-head"><h2>Crafting tree</h2>
      <span class="bt-actions"><span class="fgroup-items" role="group" aria-label="Show">${[["cost", "Cost"], ["steps", "Crafting steps"]].map(([m, t]) => `<button type="button" class="role role-armor${mode === m ? " on" : ""}" data-mode="${m}" aria-pressed="${mode === m}">${t}</button>`).join("")}</span>
      <button type="button" class="secondary small" data-all="1">Expand all</button><button type="button" class="secondary small" data-all="0">Collapse all</button>${mode === "steps" && done.size ? `<button type="button" class="secondary small" data-undone="1">Clear ticks</button>` : ""}</span></div>
      <p class="note">${mode === "cost" ? "Everything that goes into each item and what it costs. A + means it also needs things gold can't buy. Point at an item to switch between buying and crafting it" + (opts.canHave ? ", or to count it as owned." : ".") : "What to craft, innermost first. Ticks are only a reminder and don't change the cost."}</p>
      <div class="scroll"><ul class="ct">${list(shown, "", 0)}</ul></div>`;
  }

  el.addEventListener("toggle", (ev) => { if (ev.target.dataset?.path != null) toggled.set(ev.target.dataset.path, ev.target.open); }, true);
  el.addEventListener("click", (ev) => {
    const b = ev.target.closest("button");
    if (!b || !el.contains(b)) return;
    if (b.dataset.mode) { mode = b.dataset.mode; write(".mode", mode); toggled.clear(); draw(); }
    else if (b.dataset.all) for (const d of el.querySelectorAll("details[data-path]")) d.open = b.dataset.all === "1";
    else if (b.dataset.undone) { done.clear(); write(".done", []); draw(); }
    else if (b.dataset.to) { ev.preventDefault(); opts.onChoice(Number(b.dataset.id), b.dataset.to, Number(b.dataset.n) || 0); }
  });
  el.addEventListener("change", (ev) => {
    const t = ev.target;
    if (t.classList.contains("ct-version")) opts.onVersion(Number(t.dataset.id), Number(t.value));
    else if (t.classList.contains("ct-done")) {
      if (t.checked) done.add(t.dataset.path); else done.delete(t.dataset.path);
      write(".done", [...done]);
      t.closest("li").classList.toggle("ct-isdone", t.checked);
    }
  });
  return { draw };
}
