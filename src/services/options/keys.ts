/** Teclas de `options.txt`: nombres legibles, conflictos y lectura del teclado. */
import type { KeyNames, OptionsMap } from "../api/library";
import { codeOf, fromCode } from "./oldKeys";
import { locale } from "../../i18n";

const ACTIONS: Record<string, string> = {
  "key.forward": "Avanzar",
  "key.back": "Retroceder",
  "key.left": "Izquierda",
  "key.right": "Derecha",
  "key.jump": "Saltar",
  "key.sneak": "Agacharse",
  "key.sprint": "Correr",
  "key.attack": "Atacar o romper",
  "key.use": "Usar o colocar",
  "key.pickItem": "Elegir bloque",
  "key.drop": "Soltar objeto",
  "key.inventory": "Inventario",
  "key.swapOffhand": "Cambiar de mano",
  "key.swapHands": "Cambiar de mano",
  "key.chat": "Chat",
  "key.command": "Comandos",
  "key.playerlist": "Lista de jugadores",
  "key.screenshot": "Captura de pantalla",
  "key.togglePerspective": "Cambiar perspectiva",
  "key.smoothCamera": "Cámara cinemática",
  "key.fullscreen": "Pantalla completa",
  "key.spectatorOutlines": "Resaltar jugadores",
  "key.advancements": "Progresos",
  "key.socialInteractions": "Interacciones sociales",
  "key.saveToolbarActivator": "Guardar barra creativa",
  "key.loadToolbarActivator": "Cargar barra creativa",
  "key.quickActions": "Acciones rápidas",
  "key.toggleGui": "Ocultar la interfaz",
  "key.spectatorHotbar": "Barra de espectador",
  "key.toggleSpectatorShaderEffects": "Efectos de espectador",
};

const KEYS: Record<string, string> = {
  unknown: "Sin asignar",
  space: "Espacio",
  "left.shift": "Mayús izq.",
  "right.shift": "Mayús der.",
  "left.control": "Ctrl izq.",
  "right.control": "Ctrl der.",
  "left.alt": "Alt izq.",
  "right.alt": "Alt der.",
  "left.win": "Súper izq.",
  "right.win": "Súper der.",
  "caps.lock": "Bloq Mayús",
  tab: "Tab",
  enter: "Intro",
  escape: "Esc",
  backspace: "Retroceso",
  delete: "Supr",
  insert: "Insert",
  home: "Inicio",
  end: "Fin",
  "page.up": "Re Pág",
  "page.down": "Av Pág",
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
  comma: ",",
  period: ".",
  slash: "/",
  backslash: "\\",
  minus: "-",
  equal: "=",
  semicolon: ";",
  apostrophe: "'",
  "grave.accent": "`",
  "left.bracket": "[",
  "right.bracket": "]",
};

const MOUSE: Record<string, string> = { left: "Clic izquierdo", right: "Clic derecho", middle: "Clic central" };

/**
 * Cuándo escucha el juego una tecla. Dos acciones solo se estorban si coinciden:
 * las de depuración van con F3 y las de los recetarios, dentro del inventario.
 */
export type KeyContext = "game" | "debug" | "menu" | "spectator";

const MENU_MODS = /^(?:key\.)?(?:jei|rei|emi|roughlyenoughitems|inventoryprofiles(?:next)?|inventorysorter|itemscroller|mousetweaks)\b|^quark\.keybind\.(?:sort|transfer|shift_lock|back)|journeymap\.fullscreen_|world_map|_(?:rei|emi)_/i;

export function contextOf(id: string): KeyContext {
  if (id.startsWith("key.debug.")) return "debug";
  if (/spectator/i.test(id)) return "spectator";
  return MENU_MODS.test(id) ? "menu" : "game";
}

export interface Binding {
  /** Clave completa en el archivo: `key_key.jump`. */
  key: string;
  action: string;
  /** Mod que la añade; «Minecraft» si es del juego. */
  owner: string;
  /** Tal como está en el archivo. */
  value: string;
  /** Con nombre aunque el archivo use números: `key.keyboard.w`. */
  named: string;
  keyLabel: string;
  context: KeyContext;
  /** Otras acciones con la misma tecla. */
  conflicts: string[];
}

export const UNBOUND = "key.keyboard.unknown";
export const VANILLA = "Minecraft";

const isVanilla = (id: string) => id in ACTIONS || /^key\.(?:hotbar\.\d|debug\..+|friends)$/.test(id);

/** De qué mod es, según los trozos de su identificador. */
export function ownerOf(id: string, mods: Record<string, string> = {}): string {
  if (isVanilla(id)) return VANILLA;
  const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const parts = id.replace(/^key\./, "").split(/[.:\s]+/);
  for (const part of parts) if (mods[part]) return mods[part]!;
  const words = parts.flatMap((p) => p.split(/[_-]+/));
  const known = Object.entries(mods).filter(([k, name]) => k.length > 2 && [flat(k), flat(name)].some((n) => flat(parts[0] ?? "").startsWith(n) || words.some((w) => flat(w) === n)));
  known.sort((a, b) => b[0].length - a[0].length);
  return known[0]?.[1] ?? "Otros mods";
}

export function actionLabel(id: string, names: Record<string, string> = {}): string {
  const hotbar = /^key\.hotbar\.(\d)$/.exec(id);
  if (hotbar) return `Casilla ${hotbar[1]}`;
  // Los mods usan `key.mimod.abrir_mapa`: se enseña lo que se pueda leer.
  return ACTIONS[id] ?? names[id]?.replace(/§./g, "") ?? id.replace(/^key\./, "").replace(/[._-]+/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export function keyLabel(value: string): string {
  // Forge añade el modificador al final: `key.keyboard.k:CONTROL`.
  const [name = "", modifier] = value.split(":");
  const prefix = modifier && modifier !== "NONE" ? `${{ CONTROL: "Ctrl", SHIFT: "Mayús", ALT: "Alt" }[modifier] ?? modifier} + ` : "";
  const board = name.replace(/^key\.keyboard\./, "");
  if (board !== name) {
    const pad = /^keypad\.(.+)$/.exec(board);
    return prefix + (KEYS[board] ?? (pad ? `Num ${pad[1]}` : board.toUpperCase()));
  }
  const mouse = name.replace(/^key\.mouse\./, "");
  if (mouse !== name) return prefix + (MOUSE[mouse] ?? `Botón ${mouse}`);
  return `Código ${name}`;
}

/** Hasta la 1.12 las teclas se guardan como números. */
export const usesNamedKeys = (options: OptionsMap) =>
  Object.entries(options).some(([k, v]) => k.startsWith("key_") && v.startsWith("key."));

/** Cómo se escribe una tecla en el archivo de esa versión; `null` si no la admite. */
export const storedKey = (named: string, options: OptionsMap): string | null => (usesNamedKeys(options) ? named : codeOf(named));

export function bindings(options: OptionsMap, info: KeyNames = { names: {}, mods: {} }): Binding[] {
  const list = Object.entries(options)
    .filter(([k]) => k.startsWith("key_"))
    .map(([key, value]) => {
      const id = key.slice(4);
      const named = (fromCode(value) ?? value).replace(/:NONE$/, "");
      return { key, value, named, owner: ownerOf(id, info.mods), context: contextOf(id), action: actionLabel(id, info.names), keyLabel: keyLabel(named) };
    });
  const users = new Map<string, string[]>();
  const slot = (b: (typeof list)[number]) => `${b.context} ${b.named}`;
  for (const b of list) users.set(slot(b), [...(users.get(slot(b)) ?? []), b.key]);
  const named = new Map(list.map((b) => [b.key, b.action]));
  return list
    .map((b) => ({
      ...b,
      // Las de F3 vienen repetidas de fábrica y el juego sabe distinguirlas.
      conflicts: b.named === UNBOUND || b.context === "debug" ? [] : users.get(slot(b))!.filter((k) => k !== b.key).map((k) => named.get(k)!),
    }))
    .sort((a, b) => Number(b.owner === VANILLA) - Number(a.owner === VANILLA) || a.owner.localeCompare(b.owner, locale()) || a.action.localeCompare(b.action, locale(), { numeric: true }));
}

/** Teclas cómodas, de las más cercanas a la mano a las más lejanas. */
const COMFORTABLE = [..."rgvbzxchnjkmuyiop", "f6", "f7", "f8", "f9", "f10", "left.bracket", "right.bracket", "apostrophe", "semicolon", "comma", "period", "minus", "equal", "home", "end", "page.up", "page.down"].map((k) => `key.keyboard.${k}`);

export function freeKeys(list: Binding[]): string[] {
  const used = new Set(list.filter((b) => b.context !== "debug").map((b) => b.named));
  return COMFORTABLE.filter((k) => !used.has(k));
}

export interface Fix {
  key: string;
  action: string;
  owner: string;
  from: string;
  named: string;
}

/**
 * Reparte teclas libres entre las que chocan. Las del juego no se mueven; con
 * `combos` (Forge y NeoForge), cuando faltan teclas se usa Alt + letra.
 */
export function proposeFixes(list: Binding[], combos: boolean): Fix[] {
  const used = new Set(list.map((b) => b.named));
  const free = [...freeKeys(list), ...(combos ? COMFORTABLE.slice(0, 17).map((k) => `${k}:ALT`).filter((k) => !used.has(k)) : [])];
  const seen = new Set<string>();
  const out: Fix[] = [];
  // Las de Minecraft van primero en la lista, así que se quedan con su tecla.
  for (const b of list) {
    if (!b.conflicts.length) continue;
    const slot = `${b.context} ${b.named}`;
    if (!seen.has(slot) || b.owner === VANILLA) {
      seen.add(slot);
      continue;
    }
    const named = free.shift();
    if (!named) break;
    out.push({ key: b.key, action: b.action, owner: b.owner, from: b.keyLabel, named });
  }
  return out;
}

const CODES: Record<string, string> = {
  Space: "space",
  ShiftLeft: "left.shift",
  ShiftRight: "right.shift",
  ControlLeft: "left.control",
  ControlRight: "right.control",
  AltLeft: "left.alt",
  AltRight: "right.alt",
  MetaLeft: "left.win",
  MetaRight: "right.win",
  CapsLock: "caps.lock",
  Tab: "tab",
  Enter: "enter",
  Backspace: "backspace",
  Delete: "delete",
  Insert: "insert",
  Home: "home",
  End: "end",
  PageUp: "page.up",
  PageDown: "page.down",
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Comma: "comma",
  Period: "period",
  Slash: "slash",
  Backslash: "backslash",
  Minus: "minus",
  Equal: "equal",
  Semicolon: "semicolon",
  Quote: "apostrophe",
  Backquote: "grave.accent",
  BracketLeft: "left.bracket",
  BracketRight: "right.bracket",
  NumpadAdd: "keypad.add",
  NumpadSubtract: "keypad.subtract",
  NumpadMultiply: "keypad.multiply",
  NumpadDivide: "keypad.divide",
  NumpadDecimal: "keypad.decimal",
  NumpadEnter: "keypad.enter",
};

/** Nombre de Minecraft para una tecla del navegador (`KeyboardEvent.code`). */
export function minecraftKey(code: string): string | null {
  const plain = /^(?:Key([A-Z])|Digit(\d)|Numpad(\d)|F(\d{1,2}))$/.exec(code);
  const name = plain
    ? (plain[1]?.toLowerCase() ?? plain[2] ?? (plain[3] ? `keypad.${plain[3]}` : `f${plain[4]}`))
    : CODES[code];
  return name ? `key.keyboard.${name}` : null;
}

export function minecraftMouse(button: number): string {
  return `key.mouse.${["left", "middle", "right"][button] ?? button + 1}`;
}
