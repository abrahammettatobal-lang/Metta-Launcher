import type { Painting, Song } from "../api/art";
import { atLeast } from "../tools/give";

export const artLink = (p: { world: string; name: string; version: string }) => `/art?${new URLSearchParams(p)}`;

/** Lo que pregunta Minecraft al abrir un mundo con cuadros, canciones, biomas o estructuras propias. */
export const EXPERIMENTAL = "Al entrar en el mundo, Minecraft avisará de que usa ajustes experimentales. Es normal: elige «¡Sé lo que estoy haciendo!» para jugar.";

export type Fit = "cover" | "contain" | "stretch";
export const FITS: { value: Fit; label: string }[] = [
  { value: "cover", label: "Llenar el cuadro, recortando lo que sobre" },
  { value: "contain", label: "Que se vea entera, con borde" },
  { value: "stretch", label: "Estirarla" },
];
/** Puntos por bloque. */
export const DETAILS = [
  { value: 16, label: "Pixelada, como el juego" },
  { value: 64, label: "Normal" },
  { value: 128, label: "Muy nítida" },
];
export const MAX_BLOCKS = 16;
const MAX_SIDE = 2048;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Qué trozo de la imagen se usa y dónde cae en el lienzo. `focus` va de 0 a 1 y mueve el recorte. */
export function place(image: { w: number; h: number }, canvas: { w: number; h: number }, fit: Fit, focus = 0.5): { from: Rect; to: Rect } {
  const whole = { x: 0, y: 0, w: image.w, h: image.h };
  const all = { x: 0, y: 0, w: canvas.w, h: canvas.h };
  if (fit === "stretch") return { from: whole, to: all };
  if (fit === "contain") {
    const s = Math.min(canvas.w / image.w, canvas.h / image.h);
    const [w, h] = [Math.max(1, Math.round(image.w * s)), Math.max(1, Math.round(image.h * s))];
    return { from: whole, to: { x: Math.floor((canvas.w - w) / 2), y: Math.floor((canvas.h - h) / 2), w, h } };
  }
  const s = Math.max(canvas.w / image.w, canvas.h / image.h);
  const [w, h] = [Math.min(image.w, canvas.w / s), Math.min(image.h, canvas.h / s)];
  return { from: { x: (image.w - w) * focus, y: (image.h - h) * focus, w, h }, to: all };
}

/** El tamaño del dibujo: siempre múltiplo de 16 y sin pasarse de lo que mueve cualquier gráfica. */
export function pixels(width: number, height: number, detail: number): { w: number; h: number } {
  const per = Math.max(16, Math.min(detail, Math.floor(MAX_SIDE / Math.max(width, height) / 16) * 16));
  return { w: width * per, h: height * per };
}

/** Tamaños en bloques que respetan la forma de la imagen, del más pequeño al más grande. */
export function sizesFor(w: number, h: number): [number, number][] {
  const ratio = w / h;
  const out: [number, number][] = [];
  for (const long of [1, 2, 3, 4, 6, 8]) {
    const short = Math.max(1, Math.round(ratio >= 1 ? long / ratio : long * ratio));
    const size: [number, number] = ratio >= 1 ? [long, short] : [short, long];
    const off = Math.abs(Math.log(size[0] / size[1] / ratio));
    if (off < 0.2 && !out.some((s) => s[0] === size[0] && s[1] === size[1])) out.push(size);
  }
  // Una imagen muy alargada no encaja en ninguno: al menos, el más parecido.
  if (!out.length) out.push(ratio >= 1 ? [8, Math.max(1, Math.round(8 / ratio))] : [Math.max(1, Math.round(8 * ratio)), 8]);
  return out;
}

/** «mi_foto-de.gato.png» → «Mi foto de gato». */
export function titleFrom(file: string): string {
  const name = file.replace(/\.[^.]+$/, "").replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : "Sin nombre";
}

export const lengthText = (s: number) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;

export const givePainting = (version: string, p: Painting) =>
  atLeast(version, "1.21.5") ? `/give @s minecraft:painting[painting/variant="metta_arte:${p.id}"]` : `/give @s minecraft:painting[entity_data={id:"minecraft:painting",variant:"metta_arte:${p.id}"}]`;
export const giveSong = (version: string, s: Song) => `/give @s ${s.disc}[jukebox_playable=${atLeast(version, "1.21.5") ? `"metta_arte:${s.id}"` : `{song:"metta_arte:${s.id}"}`}]`;

/** El disco menos usado, para que no parezcan todos el mismo. */
export function nextDisc(discs: string[], songs: Song[]): string {
  const uses = (d: string) => songs.filter((s) => s.disc === d).length;
  return [...discs].sort((a, b) => uses(a) - uses(b))[0] ?? "minecraft:music_disc_cat";
}
