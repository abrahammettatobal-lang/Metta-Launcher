/** Formas redondas hechas de bloques, capa a capa. */
export type ShapeKind = "circle" | "sphere" | "dome" | "cone";

export interface ShapeSpec {
  kind: ShapeKind;
  width: number;
  depth: number;
  height: number;
  filled: boolean;
}

export const layersOf = (s: ShapeSpec) => (s.kind === "circle" ? 1 : s.height);

/** ¿Hay bloque en el centro de esa casilla si la forma fuera maciza? */
function solid(s: ShapeSpec, x: number, y: number, z: number): boolean {
  if (x < 0 || z < 0 || x >= s.width || z >= s.depth) return false;
  const u = (2 * x + 1) / s.width - 1;
  const w = (2 * z + 1) / s.depth - 1;
  const flat = u * u + w * w;
  if (s.kind === "circle") return flat <= 1;
  if (y < 0 || y >= s.height) return false;
  if (s.kind === "cone") return Math.sqrt(flat) <= 1 - y / s.height;
  // La cúpula es la mitad de arriba de una bola del doble de alta.
  const v = s.kind === "dome" ? (y + 0.5) / s.height : (2 * y + 1) / s.height - 1;
  return flat + v * v <= 1;
}

/** Filas (z) y columnas (x) de una capa. */
export function layer(s: ShapeSpec, y: number): boolean[][] {
  const at = (x: number, z: number) => {
    if (!solid(s, x, y, z)) return false;
    if (s.filled) return true;
    const open = !solid(s, x - 1, y, z) || !solid(s, x + 1, y, z) || !solid(s, x, y, z - 1) || !solid(s, x, y, z + 1);
    if (open || s.kind === "circle") return open;
    // La base de cúpulas y conos se deja abierta: suele ir sobre algo.
    return !solid(s, x, y + 1, z) || (s.kind === "sphere" && !solid(s, x, y - 1, z));
  };
  return Array.from({ length: s.depth }, (_, z) => Array.from({ length: s.width }, (_, x) => at(x, z)));
}

export const countCells = (grid: boolean[][]) => grid.reduce((n, row) => n + row.filter(Boolean).length, 0);

export function totalBlocks(s: ShapeSpec): number {
  let n = 0;
  for (let y = 0; y < layersOf(s); y++) n += countCells(layer(s, y));
  return n;
}
