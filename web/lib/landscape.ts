// Copia de src/scenery/landscape.ts de la app, para que la web tenga el mismo paisaje.
/**
 * Paisaje pixelado de cada instancia. Sale entero de su identificador: la misma
 * instancia tiene siempre las mismas montañas, árboles y clima.
 */
import type { Phase } from "./sky";

/** Píxeles de pantalla que ocupa cada píxel del dibujo. */
export const SCALE = 4;

export const BIOMES = ["meadow", "desert", "snow", "cherry", "mesa"] as const;
export type Biome = (typeof BIOMES)[number];

interface Palette {
  far: string;
  mid: string;
  near: string;
  top: string;
  topDark: string;
  soil: string;
  soilDark: string;
  soilLight: string;
  leaf: string;
  leafDark: string;
  trunk: string;
  plant: "oak" | "spruce" | "cactus";
}

const PALETTES: Record<Biome, Palette> = {
  meadow: { far: "#86aee0", mid: "#5aa877", near: "#479648", top: "#62bd4c", topDark: "#45983a", soil: "#8a5a3a", soilDark: "#714628", soilLight: "#a06d48", leaf: "#3d8a3f", leafDark: "#2d6f35", trunk: "#6b4428", plant: "oak" },
  desert: { far: "#dcb98f", mid: "#e0bd74", near: "#ecce86", top: "#f5dc9b", topDark: "#dfbd72", soil: "#cfa55c", soilDark: "#b78c46", soilLight: "#deb974", leaf: "#4f9a4a", leafDark: "#3a7c3b", trunk: "#4f9a4a", plant: "cactus" },
  snow: { far: "#a7c0e8", mid: "#c9dbf3", near: "#e6effb", top: "#fbfdff", topDark: "#cfdff2", soil: "#7d5a47", soilDark: "#654636", soilLight: "#936c56", leaf: "#2f6d58", leafDark: "#245646", trunk: "#5a3d2a", plant: "spruce" },
  cherry: { far: "#9db3e6", mid: "#84c27f", near: "#68b05f", top: "#7ccb62", topDark: "#58a749", soil: "#8d5c45", soilDark: "#744732", soilLight: "#a47055", leaf: "#f3a5ca", leafDark: "#e283b2", trunk: "#5a3740", plant: "oak" },
  mesa: { far: "#d59a78", mid: "#c8703f", near: "#b65a32", top: "#dd8445", topDark: "#b9632f", soil: "#a9502c", soilDark: "#8d3f24", soilLight: "#d3a47c", leaf: "#7f8f3e", leafDark: "#66752f", trunk: "#66452c", plant: "cactus" },
};

/** Del cielo alto al horizonte. */
const SKIES: Record<Phase, string[]> = {
  dawn: ["#8fb8f5", "#a9c6f6", "#c6d2f3", "#e3d6e6", "#f7d6cd", "#ffdfb8"],
  day: ["#6ea9fb", "#7db4fc", "#8dbffd", "#9fcbfd", "#b3d7fe", "#c9e4ff"],
  dusk: ["#2f2c6b", "#4a3780", "#73438c", "#a85489", "#dc6f73", "#f79a5e"],
  night: ["#0d1233", "#11173e", "#161d4a", "#1b2456", "#212c63", "#283571"],
};

/** Hacia qué color y cuánto se tiñe el terreno a cada hora. */
const TINT: Record<Phase, [string, number]> = {
  dawn: ["#ffc7b0", 0.14],
  day: ["#ffffff", 0],
  dusk: ["#41246b", 0.42],
  night: ["#0c1238", 0.62],
};

export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
}

export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Sin instancia todavía, pradera: el mismo suelo que pinta la barra. */
export const biomeOf = (id: string): Biome => (id ? BIOMES[hash(id) % BIOMES.length]! : "meadow");

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function mix(a: string, b: string, t: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return `rgb(${x.map((v, i) => Math.round(v + (y[i]! - v) * t)).join(" ")})`;
}

const tinted = (p: Palette, phase: Phase): Palette => {
  const [to, t] = TINT[phase];
  return Object.fromEntries(Object.entries(p).map(([k, v]) => [k, k === "plant" ? v : mix(v, to, t)])) as unknown as Palette;
};

/** Perfil de una cordillera: alturas escalonadas, en columnas de `step` píxeles. */
function ridge(rnd: () => number, width: number, base: number, swing: number, step: number, stretch: number): number[] {
  const waves = [1, 2.3, 4.7].map((f, i) => ({ f: f / stretch, phase: rnd() * 6.28, amp: 1 / (i + 1) }));
  const total = waves.reduce((n, w) => n + w.amp, 0);
  return Array.from({ length: width }, (_, x) => {
    const at = Math.floor(x / step) * step;
    const v = waves.reduce((n, w) => n + Math.sin(at * w.f + w.phase) * w.amp, 0) / total;
    return Math.round((base + v * swing) / step) * step;
  });
}

function plant(g: CanvasRenderingContext2D, p: Palette, rnd: () => number, x: number, y: number, size: number, snow: string | null) {
  const box = (c: string, dx: number, dy: number, w: number, h: number) => {
    g.fillStyle = c;
    g.fillRect(x + dx, y - dy - h, w, h);
  };
  if (p.plant === "cactus") {
    const h = 6 + Math.floor(rnd() * 5) * size;
    box(p.leaf, 0, 0, 3, h);
    box(p.leafDark, 2, 0, 1, h);
    if (rnd() > 0.4) {
      box(p.leaf, -3, h - 6, 3, 2);
      box(p.leaf, -3, h - 6, 2, 4);
    }
    return;
  }
  if (p.plant === "spruce") {
    const tiers = 3 + size;
    box(p.trunk, -1, 0, 2, 4);
    for (let i = 0; i < tiers; i++) {
      const w = (tiers - i) * 3 + 1;
      box(p.leaf, -Math.floor(w / 2) - 1, 3 + i * 4, w + 1, 4);
      box(p.leafDark, 0, 3 + i * 4, Math.ceil(w / 2), 4);
      if (snow) box(snow, -Math.floor(w / 2) - 1, 6 + i * 4, w + 1, 1);
    }
    return;
  }
  const trunk = 4 + Math.floor(rnd() * 3);
  const w = 10 + size * 4;
  const h = 6 + size * 2;
  box(p.trunk, -1, 0, 2 + size, trunk);
  box(p.leaf, -w / 2, trunk, w, h);
  box(p.leaf, -w / 2 + 2, trunk + h, w - 4, 3);
  box(p.leafDark, -w / 2, trunk, w, 2);
  for (let i = 0; i < w; i++) box(p.leafDark, -w / 2 + Math.floor(rnd() * (w - 2)), trunk + Math.floor(rnd() * h), 2, 1);
}

/** Refugio con la luz encendida: siempre hay alguien en casa. */
function cabin(g: CanvasRenderingContext2D, x: number, y: number, phase: Phase) {
  const [to, t] = TINT[phase];
  const box = (c: string, dx: number, dy: number, w: number, h: number, lit = false) => {
    g.fillStyle = lit ? c : mix(c, to, t);
    g.fillRect(x + dx, y - dy - h, w, h);
  };
  box("#b98850", 0, 0, 22, 11);
  for (let r = 2; r < 11; r += 3) box("#9a6d3d", 0, r, 22, 1);
  box("#6f4a29", 0, 0, 2, 11);
  box("#6f4a29", 20, 0, 2, 11);
  for (let i = 0; i < 4; i++) box(i % 2 ? "#a63f3a" : "#8e322f", -2 + i * 3, 11 + i * 2, 26 - i * 6, 2);
  box("#5a3a20", 4, 0, 5, 8);
  const lit = phase === "night" || phase === "dusk";
  box(lit ? "#ffd35c" : "#cfe9f7", 13, 4, 5, 4, lit);
  box("#6f4a29", 15, 4, 1, 4);
}

/** Cielo, astro y estrellas. */
export function paintSky(g: CanvasRenderingContext2D, w: number, h: number, phase: Phase, hour: number) {
  const bands = SKIES[phase];
  const reach = h * 0.8;
  bands.forEach((c, i) => {
    g.fillStyle = c;
    const y = Math.floor((reach / bands.length) * i);
    g.fillRect(0, y, w, h - y);
  });
  const rnd = random(7);
  if (phase === "night" || phase === "dusk") {
    for (let i = 0; i < w * 0.5; i++) {
      g.fillStyle = `rgb(255 255 255 / ${(0.25 + rnd() * 0.6) * (phase === "dusk" ? 0.5 : 1)})`;
      g.fillRect(Math.floor(rnd() * w), Math.floor(rnd() * h * 0.6), 1, 1);
    }
  }
  // Siempre en la mitad derecha: a la izquierda va el nombre de la instancia.
  const dark = phase === "night" || phase === "dusk";
  const along = dark ? ((hour + 6) % 24) / 12 : (hour - 6) / 12;
  const x = Math.round(w * (0.62 + 0.28 * Math.min(1, Math.max(0, along))));
  // En pantallas estrechas el título ocupa todo el ancho: el astro va por encima.
  const y = w < 256 ? 1 : Math.round(h * (phase === "day" || phase === "night" ? 0.12 : 0.3));
  if (dark) {
    g.fillStyle = "#e4eaff";
    g.fillRect(x, y, 14, 14);
    g.fillStyle = "#c3cdf0";
    for (const [a, b, c, d] of [[2, 3, 4, 3], [9, 2, 3, 2], [7, 8, 4, 4], [2, 10, 2, 2]] as const) g.fillRect(x + a, y + b, c, d);
  } else {
    g.fillStyle = "#fff1a8";
    g.fillRect(x - 2, y - 2, 20, 20);
    g.fillStyle = "#fffbe0";
    g.fillRect(x, y, 16, 16);
  }
}

/** Nubes planas. El dibujo se repite a los `w` píxeles para poder desplazarlo sin saltos. */
export function paintClouds(g: CanvasRenderingContext2D, w: number, h: number, phase: Phase) {
  const rnd = random(21);
  const color = { dawn: "#fff4ee", day: "#ffffff", dusk: "#c8789a", night: "#39488c" }[phase];
  g.fillStyle = color;
  g.globalAlpha = phase === "night" ? 0.55 : 0.85;
  const cells: [number, number, number, number][] = [];
  for (let i = 0; i < Math.max(4, w / 55); i++) {
    const x = Math.floor(rnd() * w);
    const y = Math.floor((h * (0.05 + rnd() * 0.42)) / 4) * 4;
    const long = 5 + Math.floor(rnd() * 8);
    cells.push([x, y, long * 4, 4]);
    cells.push([x + 4 * (1 + Math.floor(rnd() * 2)), y - 4, (long - 3) * 4, 4]);
    if (rnd() > 0.5) cells.push([x - 8, y + 4, (long - 2) * 4, 4]);
  }
  // Un solo trazado: donde dos nubes se pisan no se suma la transparencia.
  g.beginPath();
  for (const [x, y, cw, ch] of cells) for (const shift of [-w, 0, w]) g.rect(x + shift, y, cw, ch);
  g.fill();
  g.globalAlpha = 1;
}

/** Montañas, árboles y refugio; `h` es la línea del suelo. */
export function paintLand(g: CanvasRenderingContext2D, w: number, h: number, id: string, phase: Phase) {
  const biome = biomeOf(id);
  const p = tinted(PALETTES[biome], phase);
  const rnd = random(hash(id) ^ 0x5bd1e995);
  const horizon = SKIES[phase][5]!;
  const fill = (heights: number[], color: string, edge: string) => {
    heights.forEach((top, x) => {
      g.fillStyle = color;
      g.fillRect(x, h - top, 1, top);
      g.fillStyle = edge;
      g.fillRect(x, h - top, 1, 2);
    });
  };
  const raw = PALETTES[biome];
  const [to, t] = TINT[phase];
  const haze = (c: string, amount: number) => mix(rgbHex(mix(c, to, t)), horizon, amount);

  const far = ridge(rnd, w, h * 0.34, h * 0.15, 4, 42);
  fill(far, haze(raw.far, 0.35), haze(raw.far, 0.15));
  if (biome === "snow" || biome === "meadow" || biome === "cherry") {
    // Nieve en las cumbres.
    g.fillStyle = haze("#ffffff", 0.15);
    far.forEach((top, x) => {
      const deep = top - h * 0.4 + ((x >> 2) % 2) * 2;
      if (deep > 0) g.fillRect(x, h - top, 1, Math.ceil(deep));
    });
  }
  const mid = ridge(rnd, w, h * 0.21, h * 0.08, 3, 30);
  fill(mid, haze(raw.mid, 0.12), haze(raw.top, 0.2));
  if (biome === "mesa") {
    // Franjas de arcilla.
    for (const [from, tall, c] of [[8, 2, raw.soilLight], [15, 3, "#e3b98d"], [23, 2, "#8d3f24"]] as const) {
      g.fillStyle = haze(c, 0.12);
      mid.forEach((top, x) => top > from + tall && g.fillRect(x, h - from - tall, 1, tall));
    }
  }
  const snow = biome === "snow" ? p.top : null;
  for (let x = 6 + rnd() * 20; x < w - 6; x += 14 + rnd() * 46) plant(g, p, rnd, Math.floor(x), h - mid[Math.floor(x)]! + 1, 0, snow);

  const near = ridge(rnd, w, h * 0.1, h * 0.045, 2, 24);
  fill(near, p.near, p.top);
  const home = Math.floor(w * (0.7 + rnd() * 0.16));
  for (let x = w * 0.42 + rnd() * 20; x < w - 8; x += 24 + rnd() * 50)
    if (Math.abs(x - home - 10) > 26) plant(g, p, rnd, Math.floor(x), h - near[Math.floor(x)]! + 1, 1, snow);
  const floor = Math.min(...near.slice(home, home + 22).filter(Number.isFinite));
  if (Number.isFinite(floor)) cabin(g, home, h - floor + 1, phase);
}

const rgbHex = (c: string) => "#" + c.match(/\d+/g)!.map((n) => Number(n).toString(16).padStart(2, "0")).join("");

/** Suelo sobre el que se apoya la barra: hierba arriba, tierra y alguna piedra. */
export function paintGround(g: CanvasRenderingContext2D, w: number, h: number, biome: Biome, phase: Phase) {
  const p = tinted(PALETTES[biome], phase);
  const rnd = random(99);
  g.fillStyle = p.soil;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < w * 0.5; i++) {
    g.fillStyle = rnd() > 0.5 ? p.soilDark : p.soilLight;
    g.fillRect(Math.floor(rnd() * w), 3 + Math.floor(rnd() * h), 1 + Math.floor(rnd() * 3), 1 + Math.floor(rnd() * 2));
  }
  for (let x = 0; x < w; x++) {
    g.fillStyle = p.top;
    g.fillRect(x, 0, 1, 3);
    g.fillStyle = p.topDark;
    g.fillRect(x, 3, 1, 1 + ((x * 7 + (x >> 2) * 3) % 5 > 2 ? 1 : 0) + (x % 11 === 0 ? 1 : 0));
  }
}
