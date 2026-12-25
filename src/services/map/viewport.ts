/** Parte del mundo que se ve: centro en bloques y píxeles por bloque. */
export interface Viewport {
  x: number;
  z: number;
  scale: number;
}

export interface Size {
  width: number;
  height: number;
}

export const MIN_SCALE = 1 / 32;
export const MAX_SCALE = 16;
export const REGION = 512;

export const clampScale = (s: number, max = MAX_SCALE) => Math.min(max, Math.max(MIN_SCALE, s));

export const toWorld = (v: Viewport, size: Size, px: number, py: number) => ({
  x: v.x + (px - size.width / 2) / v.scale,
  z: v.z + (py - size.height / 2) / v.scale,
});

export const toScreen = (v: Viewport, size: Size, x: number, z: number) => ({
  px: (x - v.x) * v.scale + size.width / 2,
  py: (z - v.z) * v.scale + size.height / 2,
});

/** Acerca o aleja dejando quieto el punto que hay bajo el cursor. */
export function zoomAt(v: Viewport, size: Size, px: number, py: number, factor: number, max = MAX_SCALE): Viewport {
  const scale = clampScale(v.scale * factor, max);
  const at = toWorld(v, size, px, py);
  return { scale, x: at.x - (px - size.width / 2) / scale, z: at.z - (py - size.height / 2) / scale };
}

/** Regiones a la vista, primero las del centro: son las que se están mirando. */
export function visibleRegions(v: Viewport, size: Size, known: ReadonlySet<string>): [number, number][] {
  const a = toWorld(v, size, 0, 0);
  const b = toWorld(v, size, size.width, size.height);
  const out: [number, number][] = [];
  for (let z = Math.floor(a.z / REGION); z <= Math.floor(b.z / REGION); z++)
    for (let x = Math.floor(a.x / REGION); x <= Math.floor(b.x / REGION); x++) if (known.has(`${x},${z}`)) out.push([x, z]);
  const far = ([x, z]: [number, number]) => Math.hypot((x + 0.5) * REGION - v.x, (z + 0.5) * REGION - v.z);
  return out.sort((p, q) => far(p) - far(q));
}

/** Encuadra todas esas regiones. */
export function fit(regions: [number, number][], size: Size): Viewport {
  if (!regions.length) return { x: 0, z: 0, scale: 1 };
  const xs = regions.map((r) => r[0]);
  const zs = regions.map((r) => r[1]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs) + 1, Math.min(...zs), Math.max(...zs) + 1];
  const scale = clampScale(Math.min(size.width / ((x1 - x0) * REGION), size.height / ((z1 - z0) * REGION)) * 0.94);
  return { x: ((x0 + x1) / 2) * REGION, z: ((z0 + z1) / 2) * REGION, scale };
}

/** Longitud redonda para la regla de escala: 1, 2 o 5 seguidos de ceros. */
export function ruler(scale: number, maxPx = 130): { blocks: number; px: number } {
  const room = maxPx / scale;
  const ten = 10 ** Math.floor(Math.log10(room));
  const blocks = Math.max(1, [5, 2, 1].map((n) => n * ten).find((n) => n <= room) ?? ten);
  return { blocks, px: blocks * scale };
}

/** «120 -340», «120, 64, -340» o «/tp 120 64 -340»: dos números son x y z; tres incluyen la altura. */
export function parseCoordinates(text: string): { x: number; z: number } | null {
  const n = (text.replace(/[−–]/g, "-").match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  if (n.length < 2 || n.length > 3 || n.some((v) => Math.abs(v) > 30_000_000)) return null;
  return { x: n[0], z: n[n.length - 1] };
}

/** El mismo sitio visto desde la otra dimensión: un bloque del Nether son ocho de fuera. */
export function otherSide(dimension: string, x: number, z: number): { label: string; x: number; z: number } | null {
  if (dimension === "minecraft:overworld") return { label: "En el Nether", x: Math.floor(x / 8), z: Math.floor(z / 8) };
  if (dimension === "minecraft:the_nether") return { label: "En la superficie", x: x * 8, z: z * 8 };
  return null;
}
