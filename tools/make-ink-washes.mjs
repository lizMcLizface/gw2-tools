// Writes img/ink/<Profession>.svg: the brush-stroke ink wash behind the build cards, one variant per
// profession (stroke shape, roughness, spatter and a small flourish differ; the colour comes from CSS).
// Usage: node tools/make-ink-washes.mjs
import { mkdir, writeFile } from "node:fs/promises";

const VARIANTS = {
  //            seed  freq x / y     rough  band top / bottom  tilt  second stroke   flourish
  Guardian:     { seed: 7,  fx: 0.010, fy: 0.05, rough: 60, top: 26, bot: 104, tilt: 8,   second: 0.7, flourish: "rays" },
  Warrior:      { seed: 21, fx: 0.016, fy: 0.09, rough: 85, top: 34, bot: 120, tilt: -6,  second: 0,   flourish: "slash" },
  Revenant:     { seed: 33, fx: 0.012, fy: 0.07, rough: 75, top: 20, bot: 96,  tilt: 14,  second: 0.6, flourish: "drips" },
  Ranger:       { seed: 4,  fx: 0.008, fy: 0.04, rough: 55, top: 30, bot: 112, tilt: -10, second: 0.5, flourish: "leaves" },
  Thief:        { seed: 58, fx: 0.020, fy: 0.10, rough: 70, top: 40, bot: 100, tilt: 4,   second: 0,   flourish: "flecks" },
  Engineer:     { seed: 12, fx: 0.014, fy: 0.03, rough: 45, top: 28, bot: 108, tilt: 0,   second: 0.8, flourish: "dots" },
  Elementalist: { seed: 90, fx: 0.009, fy: 0.03, rough: 90, top: 22, bot: 118, tilt: 12,  second: 0.5, flourish: "swirl" },
  Mesmer:       { seed: 44, fx: 0.011, fy: 0.06, rough: 65, top: 24, bot: 100, tilt: -14, second: 0.6, flourish: "shards" },
  Necromancer:  { seed: 66, fx: 0.018, fy: 0.08, rough: 80, top: 32, bot: 116, tilt: 6,   second: 0.4, flourish: "drips" },
};

function rng(seed) { // small deterministic PRNG so the files are reproducible
  let s = seed * 9301 + 49297;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
}
const r1 = (n) => Math.round(n * 10) / 10;

function flourish(kind, rand) {
  const c = (x, y, r, o) => `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" opacity="${r1(o)}"/>`;
  switch (kind) {
    case "rays": // faint light rays fanning from the top right
      return [0, 1, 2, 3].map((i) => `<path d="M${520 - i * 26} -10 L${470 - i * 34} 70 L${478 - i * 34} 72 Z" opacity="${r1(0.5 - i * 0.08)}"/>`).join("");
    case "slash": // one hard diagonal cut
      return `<path d="M380 150 L560 6 L572 12 L396 156 Z" opacity=".55"/><path d="M420 150 L590 20 L596 26 L430 156 Z" opacity=".3"/>`;
    case "drips": // ink running down from the stroke
      return Array.from({ length: 5 }, (_, i) => {
        const x = 120 + i * 70 + rand() * 30, y = 90 + rand() * 20, h = 25 + rand() * 40;
        return `<path d="M${r1(x)} ${r1(y)} q2 ${r1(h / 2)} 0 ${r1(h)} a3 3 0 0 0 6 0 q-2 ${r1(-h / 2)} 0 ${r1(-h)} Z" opacity="${r1(0.4 + rand() * 0.3)}"/>`;
      }).join("");
    case "leaves": // a few leaf-shaped strokes
      return Array.from({ length: 4 }, (_, i) => {
        const x = 400 + i * 45 + rand() * 20, y = 20 + rand() * 110, a = rand() * 180;
        return `<path transform="rotate(${r1(a)} ${r1(x)} ${r1(y)})" d="M${r1(x - 14)} ${r1(y)} Q${r1(x)} ${r1(y - 9)} ${r1(x + 14)} ${r1(y)} Q${r1(x)} ${r1(y + 9)} ${r1(x - 14)} ${r1(y)} Z" opacity="${r1(0.35 + rand() * 0.3)}"/>`;
      }).join("");
    case "flecks": // quick dagger-like flicks
      return Array.from({ length: 7 }, () => {
        const x = 380 + rand() * 200, y = 10 + rand() * 140, l = 10 + rand() * 22;
        return `<path d="M${r1(x)} ${r1(y)} l${r1(l)} ${r1(-l / 3)} l-${r1(l - 3)} ${r1(l / 3 + 2)} Z" opacity="${r1(0.4 + rand() * 0.3)}"/>`;
      }).join("");
    case "dots": // tidy rows of rivet dots
      return Array.from({ length: 9 }, (_, i) => c(440 + (i % 3) * 22 + (((i / 3) | 0) % 2) * 11, 22 + ((i / 3) | 0) * 18, 3, 0.45)).join("");
    case "swirl": // a loose spiral
      return `<path d="M470 80 c0 -30 50 -30 50 0 s-70 40 -70 0 s90 -60 100 0 s-80 70 -120 10" fill="none" stroke="#000" stroke-width="7" stroke-linecap="round" opacity=".45"/>`;
    case "shards": // broken glass shards
      return Array.from({ length: 5 }, () => {
        const x = 410 + rand() * 170, y = 15 + rand() * 120, s = 10 + rand() * 16;
        return `<path d="M${r1(x)} ${r1(y - s)} L${r1(x + s * 0.6)} ${r1(y + s * 0.3)} L${r1(x - s * 0.4)} ${r1(y + s * 0.8)} Z" opacity="${r1(0.35 + rand() * 0.35)}"/>`;
      }).join("");
    default:
      return "";
  }
}

function svg(name, v) {
  const rand = rng(v.seed);
  const t = v.tilt;
  const main = `M-40 ${v.top} C 90 ${v.top - 18 + t / 2}, 230 ${v.top - 6 + t}, 380 ${v.top + 10 + t} S 560 ${v.top + 28 + t}, 640 ${v.top + 36 + t} L 640 ${v.bot - 8 + t} C 520 ${v.bot + 4 + t}, 360 ${v.bot + 20}, 220 ${v.bot + 30} S 40 ${v.bot + 40}, -40 ${v.bot + 30} Z`;
  const second = v.second ? `<path d="M-40 ${v.bot + 22} C 80 ${v.bot + 12}, 180 ${v.bot + 16}, 300 ${v.bot + 8} L 300 ${v.bot + 22} C 180 ${v.bot + 32}, 60 ${v.bot + 48}, -40 ${v.bot + 50} Z" fill="url(#fade)" opacity="${v.second}"/>` : "";
  const spat = Array.from({ length: 5 + Math.floor(rand() * 4) }, () =>
    `<circle cx="${r1(380 + rand() * 200)}" cy="${r1(10 + rand() * 140)}" r="${r1(1.5 + rand() * 3.5)}" opacity="${r1(0.4 + rand() * 0.35)}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 160" preserveAspectRatio="none">
  <!-- ${name}: generated by tools/make-ink-washes.mjs. Used as a mask behind the build cards (tinted in CSS). -->
  <defs>
    <filter id="rough" x="-20%" y="-30%" width="140%" height="160%">
      <feTurbulence type="fractalNoise" baseFrequency="${v.fx} ${v.fy}" numOctaves="4" seed="${v.seed}" result="n"/>
      <feDisplacementMap in="SourceGraphic" in2="n" scale="${v.rough}" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
    <filter id="spat" x="-50%" y="-50%" width="200%" height="200%">
      <feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="2" seed="${v.seed + 1}" result="n"/>
      <feDisplacementMap in="SourceGraphic" in2="n" scale="9" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
    <linearGradient id="fade" x1="0" x2="1">
      <stop offset="0" stop-color="#000" stop-opacity="1"/>
      <stop offset=".35" stop-color="#000" stop-opacity=".8"/>
      <stop offset=".7" stop-color="#000" stop-opacity=".3"/>
      <stop offset="1" stop-color="#000" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <g filter="url(#rough)">
    <path d="${main}" fill="url(#fade)"/>
    ${second}
  </g>
  <g filter="url(#spat)" fill="#000">${spat}${flourish(v.flourish, rand)}</g>
</svg>
`;
}

const dir = new URL("../img/ink/", import.meta.url);
await mkdir(dir, { recursive: true });
for (const [name, v] of Object.entries(VARIANTS)) await writeFile(new URL(`${name}.svg`, dir), svg(name, v));
console.log("wrote", Object.keys(VARIANTS).length, "ink washes to img/ink/");
