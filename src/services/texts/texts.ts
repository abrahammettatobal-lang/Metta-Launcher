/** Textos del juego: grupos, búsqueda, huecos y colores. */
import type { GameText } from "../api/texts";
import { plainText } from "../game/gameFiles";

export const TEXT_GROUPS = [
  { id: "menu", label: "Menús", keys: ["menu", "gui", "title", "selectWorld", "createWorld", "multiplayer", "connect", "disconnect", "mco", "pack", "resourcePack", "dataPack", "addServer", "lanServer", "deathScreen", "sleep", "container", "tutorial"] },
  { id: "block", label: "Bloques", keys: ["block"] },
  { id: "item", label: "Objetos", keys: ["item", "itemGroup", "filled_map", "potion", "jukebox_song", "painting", "trim_material", "trim_pattern", "upgrade", "color"] },
  { id: "entity", label: "Criaturas", keys: ["entity", "merchant"] },
  { id: "death", label: "Muertes", keys: ["death"] },
  { id: "advancements", label: "Logros", keys: ["advancements", "advancement"] },
  { id: "magic", label: "Encantamientos y efectos", keys: ["enchantment", "effect", "attribute"] },
  { id: "world", label: "Biomas y mundo", keys: ["biome", "gamerule", "generator", "stat", "flat_world_preset", "structure_block"] },
  { id: "options", label: "Opciones y teclas", keys: ["options", "key", "controls", "soundCategory", "language", "accessibility", "narrator"] },
  { id: "chat", label: "Chat y comandos", keys: ["chat", "commands", "command", "argument", "arguments", "gameMode", "spectatorMenu"] },
  { id: "subtitles", label: "Subtítulos", keys: ["subtitles"] },
  { id: "other", label: "Otros", keys: [] },
] as const;

export type TextGroup = (typeof TEXT_GROUPS)[number]["id"];

const BY_KEY = new Map<string, TextGroup>(TEXT_GROUPS.flatMap((g) => g.keys.map((k) => [k as string, g.id] as const)));

export const textGroup = (key: string): TextGroup => BY_KEY.get(key.split(".")[0]!) ?? "other";

export interface FindableText extends GameText {
  group: TextGroup;
  find: string;
}

export const prepareTexts = (texts: GameText[]): FindableText[] =>
  texts.map((t) => ({ ...t, group: textGroup(t.key), find: plainText(`${t.original} ${t.own ?? ""}`) }));

/** Primero los textos que son justo lo buscado; después, los más cortos. */
export function findTexts(texts: FindableText[], text: string): FindableText[] {
  const query = plainText(text).trim();
  if (!query) return texts;
  const key = text.trim().toLowerCase();
  const score = (t: FindableText) => (t.find.trim() === query ? 0 : t.find.startsWith(query) ? 1 : 2);
  return texts
    .filter((t) => t.find.includes(query) || t.key.toLowerCase().includes(key))
    .sort((a, b) => score(a) - score(b) || a.original.length - b.original.length);
}

/** Los huecos que rellena el juego: `%s`, `%1$s`… */
export function slotsOf(text: string): string[] {
  return [...new Set([...text.matchAll(/%%|%(?:\d+\$)?[sd]/g)].map((m) => m[0]).filter((m) => m !== "%%"))];
}

/** Qué pone el juego en los huecos de los textos más habituales. */
export function slotHelp(key: string): string {
  if (key.startsWith("death.")) return "El primero es quien muere; el segundo, quien lo mata; el tercero, el arma.";
  if (key.startsWith("chat.type.advancement")) return "El primero es el jugador; el segundo, el logro.";
  if (key.startsWith("multiplayer.player.")) return "Es el nombre del jugador.";
  return "El juego pone ahí un nombre o un número.";
}

export const COLORS: { code: string; name: string; hex: string }[] = [
  { code: "0", name: "Negro", hex: "#000000" },
  { code: "1", name: "Azul oscuro", hex: "#0000aa" },
  { code: "2", name: "Verde oscuro", hex: "#00aa00" },
  { code: "3", name: "Turquesa", hex: "#00aaaa" },
  { code: "4", name: "Rojo oscuro", hex: "#aa0000" },
  { code: "5", name: "Morado", hex: "#aa00aa" },
  { code: "6", name: "Dorado", hex: "#ffaa00" },
  { code: "7", name: "Gris", hex: "#aaaaaa" },
  { code: "8", name: "Gris oscuro", hex: "#555555" },
  { code: "9", name: "Azul", hex: "#5555ff" },
  { code: "a", name: "Verde", hex: "#55ff55" },
  { code: "b", name: "Celeste", hex: "#55ffff" },
  { code: "c", name: "Rojo", hex: "#ff5555" },
  { code: "d", name: "Rosa", hex: "#ff55ff" },
  { code: "e", name: "Amarillo", hex: "#ffff55" },
  { code: "f", name: "Blanco", hex: "#ffffff" },
];

export const STYLES: { code: string; name: string }[] = [
  { code: "l", name: "Negrita" },
  { code: "o", name: "Cursiva" },
  { code: "n", name: "Subrayado" },
  { code: "m", name: "Tachado" },
  { code: "r", name: "Normal" },
];

export interface Piece {
  text: string;
  color: string | null;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
}

/** Separa un texto con códigos `§` en trozos con su estilo, como lo pinta el juego. */
export function pieces(text: string): Piece[] {
  const plain = { color: null as string | null, bold: false, italic: false, underline: false, strike: false };
  let style = { ...plain };
  const out: Piece[] = [];
  for (const [i, part] of text.split("§").entries()) {
    let body = part;
    if (i > 0) {
      const code = part[0]?.toLowerCase() ?? "";
      body = part.slice(1);
      const color = COLORS.find((c) => c.code === code);
      // Un color quita la negrita y lo demás.
      if (color) style = { ...plain, color: color.hex };
      else if (code === "r") style = { ...plain };
      else if (code === "l") style = { ...style, bold: true };
      else if (code === "o") style = { ...style, italic: true };
      else if (code === "n") style = { ...style, underline: true };
      else if (code === "m") style = { ...style, strike: true };
    }
    if (body) out.push({ ...style, text: body });
  }
  return out;
}

/** Mete un código donde está el cursor; si hay algo elegido, solo afecta a eso. */
export function insertCode(text: string, start: number, end: number, code: string): { text: string; cursor: number } {
  const chosen = text.slice(start, end);
  const inside = `§${code}${chosen}${chosen && code !== "r" ? "§r" : ""}`;
  return { text: text.slice(0, start) + inside + text.slice(end), cursor: start + 2 + chosen.length };
}
