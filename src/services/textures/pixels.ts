/** Dibujo píxel a píxel. Ninguna función cambia la imagen que recibe. */
export interface Picture {
  width: number;
  height: number;
  /** Rojo, verde, azul y opacidad de cada píxel. */
  data: Uint8ClampedArray;
}

/** Rojo, verde, azul y opacidad, de 0 a 255. */
export type Color = [number, number, number, number];
export interface Point {
  x: number;
  y: number;
}

export const CLEAR: Color = [0, 0, 0, 0];

export const copy = (p: Picture): Picture => ({ ...p, data: new Uint8ClampedArray(p.data) });
export const blank = (width: number, height: number): Picture => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
const inside = (p: Picture, x: number, y: number) => x >= 0 && y >= 0 && x < p.width && y < p.height;

export function pixel(p: Picture, x: number, y: number): Color {
  const i = (y * p.width + x) * 4;
  return [p.data[i]!, p.data[i + 1]!, p.data[i + 2]!, p.data[i + 3]!];
}

/** Dos transparentes son iguales aunque guarden otro color debajo. */
export const sameColor = (a: Color, b: Color) => (a[3] === 0 && b[3] === 0) || a.every((v, i) => v === b[i]);
export const samePicture = (a: Picture, b: Picture) => a.width === b.width && a.height === b.height && a.data.every((v, i) => v === b.data[i]);

/** Píxeles de una línea recta, para que un trazo rápido no deje huecos. */
export function line(from: Point, to: Point): Point[] {
  const out: Point[] = [];
  let { x, y } = from;
  const [dx, dy] = [Math.abs(to.x - x), -Math.abs(to.y - y)];
  const [sx, sy] = [x < to.x ? 1 : -1, y < to.y ? 1 : -1];
  let err = dx + dy;
  for (;;) {
    out.push({ x, y });
    if (x === to.x && y === to.y) return out;
    const twice = 2 * err;
    if (twice >= dy) {
      err += dy;
      x += sx;
    }
    if (twice <= dx) {
      err += dx;
      y += sy;
    }
  }
}

/** Pinta esos puntos con un pincel cuadrado; con espejo, también al otro lado. */
export function paint(p: Picture, points: Point[], color: Color, size = 1, mirror = false): Picture {
  const out = copy(p);
  const put = (x: number, y: number) => inside(p, x, y) && out.data.set(color, (y * p.width + x) * 4);
  const back = Math.floor((size - 1) / 2);
  for (const { x, y } of points)
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        put(x - back + i, y - back + j);
        if (mirror) put(p.width - 1 - (x - back + i), y - back + j);
      }
  return out;
}

/** Bote de pintura: rellena la zona del mismo color que toca ese punto. */
export function fill(p: Picture, at: Point, color: Color): Picture {
  if (!inside(p, at.x, at.y)) return p;
  const from = pixel(p, at.x, at.y);
  if (sameColor(from, color)) return p;
  const out = copy(p);
  const todo = [at];
  while (todo.length) {
    const { x, y } = todo.pop()!;
    if (!inside(out, x, y) || !sameColor(pixel(out, x, y), from)) continue;
    out.data.set(color, (y * p.width + x) * 4);
    todo.push({ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 });
  }
  return out;
}

/** Cambia un color por otro en toda la imagen. */
export function replaceColor(p: Picture, from: Color, to: Color): Picture {
  const out = copy(p);
  for (let i = 0; i < out.data.length; i += 4) if (sameColor([out.data[i]!, out.data[i + 1]!, out.data[i + 2]!, out.data[i + 3]!], from)) out.data.set(to, i);
  return out;
}

/** Los colores que más se usan, ordenados de oscuro a claro. */
export function palette(p: Picture, max = 24): Color[] {
  const count = new Map<number, number>();
  for (let i = 0; i < p.data.length; i += 4) {
    if (!p.data[i + 3]) continue;
    const key = ((p.data[i]! << 24) | (p.data[i + 1]! << 16) | (p.data[i + 2]! << 8) | p.data[i + 3]!) >>> 0;
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  const light = (c: Color) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  return [...count]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([k]): Color => [k >>> 24, (k >>> 16) & 255, (k >>> 8) & 255, k & 255])
    .sort((a, b) => light(a) - light(b));
}

export interface Tone {
  /** Giro del color, de -180 a 180. */
  hue: number;
  /** Intensidad del color, de -100 a 100. */
  saturation: number;
  /** De -100 a 100. */
  light: number;
}
export const NO_TONE: Tone = { hue: 0, saturation: 0, light: 0 };

function toHsl(r: number, g: number, b: number): [number, number, number] {
  const [max, min] = [Math.max(r, g, b) / 255, Math.min(r, g, b) / 255];
  const [l, d] = [(max + min) / 2, max - min];
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const h = max === R ? ((G - B) / d + 6) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h * 60, s, l];
}

function fromHsl(h: number, s: number, l: number): [number, number, number] {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

/** Cambia el tono de toda la imagen conservando sombras y opacidad. */
export function tone(p: Picture, t: Tone): Picture {
  if (!t.hue && !t.saturation && !t.light) return p;
  const out = copy(p);
  const move = (v: number, by: number) => (by < 0 ? v * (1 + by / 100) : v + (1 - v) * (by / 100));
  for (let i = 0; i < out.data.length; i += 4) {
    if (!out.data[i + 3]) continue;
    const [h, s, l] = toHsl(out.data[i]!, out.data[i + 1]!, out.data[i + 2]!);
    // Un gris no tiene color que avivar.
    const strong = s < 0.02 && t.saturation > 0 && !t.hue ? s : move(s, t.saturation);
    out.data.set(fromHsl((h + t.hue + 360) % 360, strong, move(l, t.light)), i);
  }
  return out;
}

/** Tiñe la imagen de un color, usando su claridad como sombra. */
export function tint(p: Picture, color: Color): Picture {
  const out = copy(p);
  const [h, s] = toHsl(color[0], color[1], color[2]);
  for (let i = 0; i < out.data.length; i += 4) {
    if (!out.data[i + 3]) continue;
    out.data.set(fromHsl(h, s, toHsl(out.data[i]!, out.data[i + 1]!, out.data[i + 2]!)[2]), i);
  }
  return out;
}

/** Cambia el tamaño sin emborronar. */
export function resize(p: Picture, width: number, height: number): Picture {
  const out = blank(width, height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) out.data.set(pixel(p, Math.floor((x * p.width) / width), Math.floor((y * p.height) / height)), (y * width + x) * 4);
  return out;
}

export function flip(p: Picture, vertical = false): Picture {
  const out = blank(p.width, p.height);
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++) out.data.set(pixel(p, vertical ? x : p.width - 1 - x, vertical ? p.height - 1 - y : y), (y * p.width + x) * 4);
  return out;
}

/** Un cuarto de vuelta. Solo para las cuadradas: las demás cambiarían de forma. */
export function rotate(p: Picture): Picture {
  if (p.width !== p.height) return p;
  const out = blank(p.width, p.height);
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) out.data.set(pixel(p, y, p.height - 1 - x), (y * p.width + x) * 4);
  return out;
}

const two = (n: number) => n.toString(16).padStart(2, "0");
export const toHex = (c: Color) => `#${two(c[0])}${two(c[1])}${two(c[2])}`;
export function fromHex(hex: string, alpha = 255): Color | null {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  return m ? [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16), alpha] : null;
}

/** Deshacer y rehacer. */
export interface History {
  past: Picture[];
  now: Picture;
  future: Picture[];
}
export const start = (now: Picture): History => ({ past: [], now, future: [] });
export const push = (h: History, now: Picture): History => (now === h.now || samePicture(now, h.now) ? h : { past: [...h.past.slice(-99), h.now], now, future: [] });
export const undo = (h: History): History => (h.past.length ? { past: h.past.slice(0, -1), now: h.past.at(-1)!, future: [h.now, ...h.future] } : h);
export const redo = (h: History): History => (h.future.length ? { past: [...h.past, h.now], now: h.future[0]!, future: h.future.slice(1) } : h);
