/** Mejor orden para juntar libros en el yunque, con las cuentas del juego. */
export interface AnvilBook {
  id: string;
  level: number;
  anvilCost: number;
}

export interface AnvilStep {
  /** Encantamientos ya puestos en lo de la izquierda; vacío: el objeto limpio. */
  left: string[];
  leftIsItem: boolean;
  right: string[];
  cost: number;
}

export interface AnvilPlan {
  steps: AnvilStep[];
  levels: number;
  /** Puntos de experiencia si se paga cada paso desde el nivel justo. */
  points: number;
  /** Usos de yunque acumulados al acabar. */
  uses: number;
}

/** El juego no deja pagar más de 39 niveles de una vez en supervivencia. */
const LIMIT = 39;
const penalty = (uses: number) => 2 ** uses - 1;

/** Puntos para llegar a ese nivel desde cero. */
export function pointsFor(level: number): number {
  if (level <= 16) return level * level + 6 * level;
  if (level <= 31) return 2.5 * level * level - 40.5 * level + 360;
  return 4.5 * level * level - 162.5 * level + 2220;
}

interface Node {
  set: number;
  uses: number;
  cost: number;
  last: number;
  left?: Node;
  right?: Node;
  item: boolean;
}

/**
 * `null` si no hay forma de hacerlo sin pasar de 39 niveles en algún paso.
 * Se prueban todas las agrupaciones, guardando la más barata por cada número
 * de usos: con pocos usos se paga menos después.
 */
export function anvilPlan(books: AnvilBook[], itemUses = 0): AnvilPlan | null {
  const n = books.length;
  if (!n) return { steps: [], levels: 0, points: 0, uses: itemUses };
  const full = (1 << n) - 1;
  const value = new Array<number>(full + 1).fill(0);
  for (let s = 1; s <= full; s++) {
    const low = 31 - Math.clz32(s & -s);
    // Los libros cuestan la mitad que un objeto encantado, y al menos uno.
    value[s] = value[s & (s - 1)] + books[low].level * Math.max(1, Math.floor(books[low].anvilCost / 2));
  }
  const table = (item: boolean) => Array.from({ length: full + 1 }, () => new Map<number, Node>()).map((m, s) => {
    if (item ? s === 0 : (s & (s - 1)) === 0 && s) m.set(item ? itemUses : 0, { set: s, uses: item ? itemUses : 0, cost: 0, last: 0, item });
    return m;
  });
  const [loose, onItem] = [table(false), table(true)];
  const join = (into: Map<number, Node>, left: Node, right: Node, set: number) => {
    const last = value[right.set] + penalty(left.uses) + penalty(right.uses);
    if (last > LIMIT) return;
    const uses = Math.max(left.uses, right.uses) + 1;
    const cost = left.cost + right.cost + last;
    const old = into.get(uses);
    if (!old || cost < old.cost) into.set(uses, { set, uses, cost, last, left, right, item: left.item });
  };
  for (let s = 1; s <= full; s++) {
    for (let right = s; right; right = (right - 1) & s) {
      const left = s ^ right;
      for (const r of loose[right].values()) {
        if (left) for (const l of loose[left].values()) join(loose[s], l, r, s);
      }
    }
    for (let right = s; right; right = (right - 1) & s) {
      for (const r of loose[right].values()) for (const l of onItem[s ^ right].values()) join(onItem[s], l, r, s);
    }
  }
  const best = [...onItem[full].values()].sort((a, b) => a.cost - b.cost || a.uses - b.uses)[0];
  if (!best) return null;
  const steps: AnvilStep[] = [];
  const names = (set: number) => books.filter((_, i) => set & (1 << i)).map((b) => b.id);
  const walk = (x: Node) => {
    if (!x.left || !x.right) return;
    walk(x.left);
    walk(x.right);
    steps.push({ left: names(x.left.set), leftIsItem: x.left.item, right: names(x.right.set), cost: x.last });
  };
  walk(best);
  return { steps, levels: best.cost, points: steps.reduce((sum, s) => sum + pointsFor(s.cost), 0), uses: best.uses };
}
