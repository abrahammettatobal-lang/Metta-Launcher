import type { BlueprintInfo, FlatView, PaletteEntry } from "../api/blueprints";

/** Columnas y filas de una vista plana. */
export function flatSize(size: BlueprintInfo["size"], view: FlatView): [number, number] {
  const [w, h, d] = size;
  return view === "layer" ? [w, d] : view === "front" ? [w, h] : [d, h];
}

/** Un píxel por casilla. `under` es la capa de debajo, que se ve atenuada. */
export function flatPixels(cells: Uint16Array, palette: PaletteEntry[], under?: Uint16Array | null): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(cells.length * 4);
  cells.forEach((c, i) => {
    const color = palette[c]?.color;
    const below = !color && under ? palette[under[i]]?.color : null;
    const shown = color ?? below;
    if (shown) out.set([...shown, color ? 255 : 60], i * 4);
  });
  return out;
}

/** Cuántos bloques de cada tipo hay en una capa, de más a menos. */
export function countCells(cells: Uint16Array, palette: PaletteEntry[]): [string, number][] {
  const n = new Map<string, number>();
  for (const c of cells) {
    const p = palette[c];
    if (p?.color) n.set(p.id, (n.get(p.id) ?? 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** Objeto con el que se dibuja un bloque: el de pared es el mismo que el de suelo. */
export const handheld = (id: string) => (id.endsWith(":wall_torch") ? id.replace("wall_", "") : id.replace(/_wall_(?=torch|sign|hanging_sign|banner|head|skull|fan)/, "_"));

/** Posición dentro del plano de una casilla de una vista, contando desde 1. */
export function flatPlace(size: BlueprintInfo["size"], view: FlatView, x: number, y: number, layer: number): string {
  const [, h, d] = size;
  if (view === "layer") return `${x + 1} · ${y + 1}, capa ${layer + 1}`;
  return view === "front" ? `columna ${x + 1}, capa ${h - y}` : `fondo ${d - x}, capa ${h - y}`;
}

const FOLDERS: [RegExp, string][] = [
  [/^saves\/([^/]+)\//, "Mundo"],
  [/^config\/worldedit\//, "WorldEdit"],
  [/^schematics\//, "Litematica"],
];

/** De dónde sale el archivo y en qué formato está. */
export function origin(file: string): string {
  const kind = file.split(".").pop()!.toUpperCase();
  const world = /^saves\/([^/]+)\//.exec(file)?.[1];
  if (world) return `Bloque de estructura en «${world}» · ${kind}`;
  return `${FOLDERS.find(([r]) => r.test(file))?.[1] ?? "Plano"} · ${kind}`;
}

/** Esquinas ordenadas y medidas de la zona elegida en el mapa. */
export function area(a: { x: number; z: number }, b: { x: number; z: number }) {
  const [x0, x1, z0, z1] = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.z, b.z), Math.max(a.z, b.z)];
  return { x0, x1, z0, z1, width: x1 - x0 + 1, depth: z1 - z0 + 1 };
}
