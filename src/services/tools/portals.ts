/** Qué portal del Nether se conecta con cuál, con las reglas de Java. */
export interface Portal {
  id: string;
  name: string;
  nether: boolean;
  x: number;
  y: number;
  z: number;
}

/** Coordenadas donde el juego empieza a buscar al otro lado. */
export function across(p: Pick<Portal, "nether" | "x" | "z">): { x: number; z: number } {
  const k = p.nether ? 8 : 1 / 8;
  return { x: Math.floor(p.x * k), z: Math.floor(p.z * k) };
}

/** Portal al que se sale, o `null` si el juego creará uno nuevo. */
export function exitOf(from: Portal, all: Portal[]): Portal | null {
  const to = across(from);
  // Busca en un cuadrado alrededor: 128 bloques en la superficie, 16 en el Nether.
  const radius = from.nether ? 128 : 16;
  let best: { p: Portal; d: number } | null = null;
  for (const p of all) {
    if (p.nether === from.nether || Math.abs(p.x - to.x) > radius || Math.abs(p.z - to.z) > radius) continue;
    const d = (p.x - to.x) ** 2 + (p.y - from.y) ** 2 + (p.z - to.z) ** 2;
    if (!best || d < best.d || (d === best.d && p.y < best.p.y)) best = { p, d };
  }
  return best?.p ?? null;
}

export type Link = { state: "ok"; to: Portal } | { state: "one-way"; to: Portal } | { state: "new"; x: number; z: number };

/** «one-way»: al volver se saldría por otro sitio. */
export function linkOf(from: Portal, all: Portal[]): Link {
  const to = exitOf(from, all);
  if (!to) return { state: "new", ...across(from) };
  return { state: exitOf(to, all) === from ? "ok" : "one-way", to };
}

export function parseCoords(text: string): [number, number, number] | null {
  const n = (text.match(/-?\d+(?:[.,]\d+)?/g) ?? []).map((v) => Math.floor(Number(v.replace(",", "."))));
  if (n.length === 2) return [n[0], 64, n[1]];
  return n.length >= 3 ? [n[0], n[1], n[2]] : null;
}
