import type { OreInfo } from "../api/gameData";

export const PLACES: Record<string, string> = {
  badlands: "en las badlands",
  mountains: "en las montañas",
  dripstone_caves: "en cuevas de espeleotemas",
  basalt_deltas: "en deltas de basalto",
};

/** Las capas de abajo son piedra base: ahí no se pica. */
const FLOOR = { overworld: -59, nether: 5 };
/** Por encima, la mayoría del terreno ya es aire. */
const GROUND = 64;

export interface BestHeight {
  y: number;
  /** Mejor altura si el terreno llegara hasta ahí, cuando es otra. */
  peak: number | null;
  /** Da igual a qué altura entre estas dos. */
  flat: [number, number] | null;
}

/** Centro del tramo con más cantidad entre dos alturas. */
function top(ore: OreInfo, min: number, max: number): { y: number; amount: number; flat: BestHeight["flat"] } | null {
  let [best, first, last] = [0, 0, 0];
  ore.amount.forEach((n, i) => {
    const y = ore.from + i;
    if (y < min || y > max || n <= 0) return;
    if (n > best * 1.0001) [best, first, last] = [n, y, y];
    else if (n >= best * 0.9999 && y === last + 1) last = y;
  });
  return best ? { y: Math.round((first + last) / 2), amount: best, flat: last - first >= 60 ? [first, last] : null } : null;
}

export function bestHeight(ore: OreInfo): BestHeight | null {
  if (ore.nether) {
    const t = top(ore, FLOOR.nether, 120);
    return t && { y: t.y, peak: null, flat: t.flat };
  }
  const all = top(ore, FLOOR.overworld, 319);
  if (!all) return null;
  const under = all.flat ? null : top(ore, FLOOR.overworld, GROUND);
  // La esmeralda solo sale en montañas: ahí el terreno sí llega.
  if (!under || all.y <= GROUND || ore.place === "mountains") return { y: all.y, peak: null, flat: all.flat };
  return { y: under.y, peak: all.amount > under.amount * 1.05 ? all.y : null, flat: null };
}

/** Curva suavizada en `steps` puntos entre 0 y 1, para dibujarla. */
export function curve(ore: OreInfo, min: number, max: number, steps: number): number[] {
  const at = (y: number) => ore.amount[y - ore.from] ?? 0;
  const out = Array.from({ length: steps }, (_, i) => {
    const [a, b] = [min + ((max - min) * i) / steps, min + ((max - min) * (i + 1)) / steps].map(Math.round);
    let sum = 0;
    for (let y = a; y < b; y++) sum += at(y);
    return sum / Math.max(1, b - a);
  });
  const high = Math.max(...out);
  return high ? out.map((n) => n / high) : out;
}
