/** Crear y retocar skins de 64 × 64. */
import { blank, copy, pixel, sameColor, type Color, type Picture } from "../textures/pixels";
import { LAYERS, mirrored, PARTS, rectOf, SIDES, type Hit, type Layer, type PartId, type Rect, type Side, type SkinModel } from "./model";

export const SIZE = 64;

/** Los píxeles que toca el pincel, sin salirse de la cara. */
export function reach(hit: Hit, size: number, model: SkinModel): Hit[] {
  const back = Math.floor((size - 1) / 2);
  const [u, v, w, h] = rectOf(hit.part, hit.side, hit.layer, model);
  const out: Hit[] = [];
  for (let y = Math.max(v, hit.y - back); y < Math.min(v + h, hit.y - back + size); y++) for (let x = Math.max(u, hit.x - back); x < Math.min(u + w, hit.x - back + size); x++) out.push({ ...hit, x, y });
  return out;
}

export function dab(p: Picture, hit: Hit, color: Color, size: number, mirror: boolean, model: SkinModel): Picture {
  const out = copy(p);
  for (const h of reach(hit, size, model))
    for (const at of mirror ? [h, mirrored(h, model)] : [h]) out.data.set(color, (at.y * p.width + at.x) * 4);
  return out;
}

/** Rellena la zona del mismo color dentro de una cara. */
export function fillFace(p: Picture, hit: Hit, color: Color, mirror: boolean, model: SkinModel): Picture {
  const from = pixel(p, hit.x, hit.y);
  if (sameColor(from, color)) return p;
  const [u, v, w, h] = rectOf(hit.part, hit.side, hit.layer, model);
  const out = copy(p);
  const seen = new Set<number>();
  const todo: [number, number][] = [[hit.x, hit.y]];
  while (todo.length) {
    const [x, y] = todo.pop()!;
    const key = y * p.width + x;
    if (x < u || y < v || x >= u + w || y >= v + h || seen.has(key) || !sameColor(pixel(p, x, y), from)) continue;
    seen.add(key);
    out.data.set(color, key * 4);
    if (mirror) {
      const m = mirrored({ ...hit, x, y }, model);
      out.data.set(color, (m.y * p.width + m.x) * 4);
    }
    todo.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return out;
}

export interface Outfit {
  skin: Color;
  hair: Color;
  eyes: Color;
  shirt: Color;
  trousers: Color;
  shoes: Color;
  /** Mangas hasta la muñeca. */
  sleeves: boolean;
  /** Pelo hasta los hombros. */
  longHair: boolean;
}

const hex = (h: string): Color => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 255];
export const SKIN_TONES = ["f6d3b3", "e8b88f", "c98d62", "a0693f", "754a2c", "4b2e1c"].map(hex);
export const HAIR_TONES = ["1c1613", "4a2e1b", "8a5a2b", "d9b25f", "a5411f", "b9b9b9"].map(hex);
export const CLOTHES = ["b3393c", "d9702c", "d9b23a", "4c8c4a", "2f8f8b", "3564a8", "6c4a9c", "c4628f", "e4e2dc", "7d7f85", "2b2c30"].map(hex);
export const EYE_TONES = ["3b2a1e", "3b6ea5", "4c8c4a", "6b6f76"].map(hex);

export const BASIC: Outfit = { skin: SKIN_TONES[1]!, hair: HAIR_TONES[1]!, eyes: EYE_TONES[1]!, shirt: CLOTHES[4]!, trousers: CLOTHES[5]!, shoes: CLOTHES[10]!, sleeves: false, longHair: false };

/** Un tono algo distinto en cada píxel, siempre el mismo: da relieve sin parecer ruido. */
const grain = (c: Color, x: number, y: number, amount = 7): Color => {
  const n = ((((x * 73856093) ^ (y * 19349663)) >>> 0) % 5) - 2;
  const by = 1 + (n * amount) / 200;
  return [Math.round(Math.min(255, c[0] * by)), Math.round(Math.min(255, c[1] * by)), Math.round(Math.min(255, c[2] * by)), c[3]];
};
const shade = (c: Color, by: number): Color => [Math.round(c[0] * by), Math.round(c[1] * by), Math.round(c[2] * by), c[3]];

/** Una persona sencilla con esos colores, para empezar a dibujar encima. */
export function dress(o: Outfit, model: SkinModel): Picture {
  const p = blank(SIZE, SIZE);
  const put = (x: number, y: number, c: Color) => p.data.set(c, (y * SIZE + x) * 4);
  const cover = (part: PartId, side: Side, color: (row: number, col: number, r: Rect) => Color | null, layer: Layer = "base") => {
    const r = rectOf(part, side, layer, model);
    for (let row = 0; row < r[3]; row++)
      for (let col = 0; col < r[2]; col++) {
        const c = color(row, col, r);
        if (c) put(r[0] + col, r[1] + row, grain(c, r[0] + col, r[1] + row));
      }
  };
  const wall = (s: Side) => s !== "top" && s !== "bottom";
  for (const side of SIDES) {
    cover("head", side, (row, col) => {
      if (side === "top" || side === "back") return o.hair;
      if (side === "bottom") return shade(o.skin, 0.9);
      if (side === "front") return row < 2 || (row === 2 && (col < 1 || col > 6)) ? o.hair : o.skin;
      // A los lados el pelo baja más por detrás; las orejas quedan a la vista.
      const behind = side === "right" ? col : 7 - col;
      return row < 3 || behind < 3 ? o.hair : o.skin;
    });
    cover("body", side, (row) => {
      if (side === "bottom") return o.trousers;
      if (side === "front" && row === 0) return o.shirt;
      return row === 11 && wall(side) ? shade(o.trousers, 0.7) : o.shirt;
    });
    for (const arm of ["rightArm", "leftArm"] as const) cover(arm, side, (row) => (side === "top" ? o.shirt : side === "bottom" ? o.skin : row < (o.sleeves ? 10 : 4) ? shade(o.shirt, 0.96) : o.skin));
    for (const leg of ["rightLeg", "leftLeg"] as const) cover(leg, side, (row) => (side === "top" ? o.trousers : side === "bottom" ? shade(o.shoes, 0.8) : row < 10 ? o.trousers : o.shoes));
  }
  if (o.longHair) {
    for (const side of ["right", "left", "back"] as const) cover("head", side, () => o.hair, "outer");
    cover("body", "back", (row) => (row < 3 ? o.hair : null), "outer");
  }
  // Cara: ojos, nariz y boca.
  const [fx, fy] = rectOf("head", "front", "base", model);
  for (const [x, c] of [[1, [245, 245, 245, 255]], [2, o.eyes], [5, o.eyes], [6, [245, 245, 245, 255]]] as [number, Color][]) put(fx + x, fy + 4, c);
  for (const x of [3, 4]) {
    put(fx + x, fy + 5, shade(o.skin, 0.88));
    put(fx + x, fy + 6, shade(o.skin, 0.72));
  }
  // Cuello de la camiseta.
  const [bx, by] = rectOf("body", "front", "base", model);
  for (const x of [3, 4]) put(bx + x, by, o.skin);
  return p;
}

/** La capa de dentro no puede tener huecos: el juego los pinta de negro. */
function gaps(p: Picture, model: SkinModel): number[] {
  const out: number[] = [];
  for (const { id } of PARTS)
    for (const side of SIDES) {
      const [u, v, w, h] = rectOf(id, side, "base", model);
      for (let y = v; y < v + h; y++) for (let x = u; x < u + w; x++) if (pixel(p, x, y)[3] < 255) out.push(y * p.width + x);
    }
  return out;
}
export const holes = (p: Picture, model: SkinModel) => gaps(p, model).length;
export function plug(p: Picture, color: Color, model: SkinModel): Picture {
  const out = copy(p);
  for (const i of gaps(p, model)) out.data.set([color[0], color[1], color[2], 255], i * 4);
  return out;
}

/** Pasa los brazos de 4 píxeles a 3 o al revés, sin dejar huecos. */
export function changeModel(p: Picture, from: SkinModel, to: SkinModel): Picture {
  if (from === to) return p;
  const out = copy(p);
  for (const part of ["rightArm", "leftArm"] as const)
    for (const layer of LAYERS) {
      // Todas las caras se leen antes de escribir: los trozos se solapan.
      for (const side of SIDES) {
        const [u, v, w, h] = rectOf(part, side, layer, from);
        for (let y = v; y < v + h; y++) for (let x = u; x < u + w; x++) out.data.set([0, 0, 0, 0], (y * SIZE + x) * 4);
      }
      for (const side of SIDES) {
        const [a, b] = [rectOf(part, side, layer, from), rectOf(part, side, layer, to)];
        for (let y = 0; y < b[3]; y++)
          for (let x = 0; x < b[2]; x++) {
            // Se quita o se repite la segunda columna, no el borde.
            const sx = a[2] === b[2] ? x : a[2] > b[2] ? (x === 0 ? 0 : x + 1) : x === 0 ? 0 : x - 1 || 1;
            out.data.set(pixel(p, a[0] + Math.min(sx, a[2] - 1), a[1] + y), ((b[1] + y) * SIZE + b[0] + x) * 4);
          }
      }
    }
  return out;
}

/** Con brazos anchos se usa una columna que en los finos queda vacía. */
export function guessModel(p: Picture): SkinModel {
  let used = 0;
  for (let y = 20; y < 32; y++) for (const x of [54, 55]) if (pixel(p, x, y)[3] > 0) used++;
  return used ? "classic" : "slim";
}

/** Los colores que más usa, sin repetir los que casi no se distinguen, y otros para empezar. */
export function inks(p: Picture, max = 24): Color[] {
  const count = new Map<string, [Color, number]>();
  for (let i = 0; i < p.data.length; i += 4) {
    if (p.data[i + 3]! < 255) continue;
    const c: Color = [p.data[i]!, p.data[i + 1]!, p.data[i + 2]!, 255];
    const seen = count.get(c.join());
    if (seen) seen[1]++;
    else count.set(c.join(), [c, 1]);
  }
  const used = [...count.values()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const out: Color[] = [];
  for (const c of [...used, ...CLOTHES, ...HAIR_TONES]) {
    if (out.length >= max) break;
    if (!out.some((o) => Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) + Math.abs(o[2] - c[2]) < 36)) out.push(c);
  }
  return out;
}
