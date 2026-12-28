/**
 * Listas completas: todos los bloques, objetos, criaturas, atributos… de una
 * versión, con los números que el juego les da al arrancar. Salen del propio
 * código (`catalogue.rs`); aquí solo se les pone nombre y límites.
 */
import type { CodeEdit, CodeValue, Dial, Recipe } from "../api/codelab";
import { gameName, pretty, type GameNames } from "../game/gameFiles";
import { ATTRIBUTES, EFFECTS } from "../making/attributes";
import { RULES } from "../rules/catalog";
import { t } from "../../i18n";
import { parseValue, showValue } from "./explain";
import { samePlace } from "./recipe";

export type SectionId =
  | "attributes"
  | "rules"
  | "categories"
  | "stats"
  | "creatures"
  | "blocks"
  | "items"
  | "foods"
  | "tools"
  | "armor"
  | "effects";

export interface Section {
  id: SectionId;
  label: string;
  what: string;
}

export const SECTIONS: Section[] = [
  {
    id: "attributes",
    label: "Atributos",
    what: "El valor normal, el mínimo y el máximo de todo lo que cambia el comando /attribute: tamaño, vida, velocidad, alcance…",
  },
  {
    id: "rules",
    label: "Reglas",
    what: "Con qué valor empiezan las reglas en los mundos nuevos. Las de un mundo que ya existe se cambian en Mundos.",
  },
  { id: "categories", label: "Cantidad de criaturas", what: "Cuántas criaturas de cada tipo puede haber a la vez y a qué distancia desaparecen." },
  { id: "stats", label: "Fuerza de las criaturas", what: "Vida, daño, velocidad y vista de cada criatura al aparecer. No puede pasar del máximo que marca «Atributos»." },
  { id: "creatures", label: "Medidas de las criaturas", what: "El hueco que ocupa cada criatura y desde dónde se ve. No cambia su dibujo; para eso está el atributo «Tamaño»." },
  { id: "blocks", label: "Bloques", what: "Lo que cuesta romperlos, lo que aguantan las explosiones y cómo se anda sobre ellos. Con dureza −1 no se pueden romper." },
  { id: "items", label: "Objetos", what: "Cuántos caben en un montón, cuánto duran y cuánto daño hacen." },
  { id: "foods", label: "Comidas", what: "Cuánta hambre quita cada comida. Cada 2 puntos son un muslo." },
  { id: "tools", label: "Materiales de herramientas", what: "Lo que duran y lo rápido que pican las herramientas de cada material." },
  { id: "armor", label: "Materiales de armadura", what: "Lo que protege y lo que dura la armadura de cada material." },
  { id: "effects", label: "Efectos", what: "Lo que suma o resta cada nivel de un efecto: velocidad, fuerza, lentitud…" },
];

interface Role {
  label: string;
  min?: number;
  max?: number;
}

const ROLES: Record<string, Role> = {
  base: { label: "Normal" },
  min: { label: "Mínimo" },
  max: { label: "Máximo" },
  value: { label: "Valor" },
  cap: { label: "Cuántas a la vez", min: 0 },
  despawn: { label: "Desaparecen a (bloques)", min: 0 },
  friendly: { label: "Son pacíficas" },
  persistent: { label: "Aparecen con el terreno" },
  width: { label: "Ancho", min: 0 },
  height: { label: "Alto", min: 0 },
  eyes: { label: "Altura de los ojos", min: 0 },
  tracking: { label: "Se ve desde (zonas de 16 bloques)", min: 0, max: 1000 },
  interval: { label: "Instantes entre avisos", min: 1 },
  strength: { label: "Dureza y resistencia", min: -1 },
  hardness: { label: "Dureza", min: -1 },
  resistance: { label: "Resistencia a explosiones", min: 0 },
  friction: { label: "Deslizamiento", min: 0, max: 2 },
  speed: { label: "Velocidad al andar", min: 0 },
  jump: { label: "Salto", min: 0 },
  // Con más de 99 el juego no sabe guardar el inventario.
  stack: { label: "Montón", min: 1, max: 99 },
  durability: { label: "Duración", min: 1 },
  enchantable: { label: "Facilidad para encantar", min: 1 },
  damage: { label: "Daño" },
  attackSpeed: { label: "Velocidad de ataque" },
  nutrition: { label: "Hambre que quita", min: 0 },
  saturation: { label: "Saturación", min: 0 },
  mining: { label: "Velocidad al picar", min: 0 },
  toughness: { label: "Dureza de armadura", min: 0 },
  knockback: { label: "Aguante a empujones", min: 0 },
  feet: { label: "Botas", min: 0 },
  legs: { label: "Pantalones", min: 0 },
  chest: { label: "Peto", min: 0 },
  head: { label: "Casco", min: 0 },
  body: { label: "Armadura de animal", min: 0 },
  perLevel: { label: "Por cada nivel" },
};

/** Los que no se pueden poner a un objeto y no salen en el taller. */
const MORE_ATTRIBUTES: Record<string, string> = {
  follow_range: "Distancia a la que te ven",
  flying_speed: "Velocidad de vuelo",
  spawn_reinforcements: "Llamar refuerzos",
  spawn_reinforcements_chance: "Llamar refuerzos",
  tempt_range: "Distancia a la que siguen la comida",
  camera_distance: "Distancia de la cámara",
  fall_damage_multiplier: "Daño por caída",
  waypoint_transmit_range: "Desde dónde te localizan",
  waypoint_receive_range: "Hasta dónde localizas",
};

const CATEGORIES: Record<string, string> = {
  MONSTER: "Monstruos",
  CREATURE: "Animales",
  AMBIENT: "Murciélagos",
  AXOLOTLS: "Ajolotes",
  UNDERGROUND_WATER_CREATURE: "Calamares brillantes",
  WATER_CREATURE: "Calamares y delfines",
  WATER_AMBIENT: "Peces",
  MISC: "Lo demás",
};

const MATERIALS: Record<string, string> = {
  WOOD: "Madera",
  STONE: "Piedra",
  COPPER: "Cobre",
  IRON: "Hierro",
  DIAMOND: "Diamante",
  GOLD: "Oro",
  NETHERITE: "Netherita",
  LEATHER: "Cuero",
  CHAIN: "Malla",
  CHAINMAIL: "Malla",
  TURTLE: "Tortuga",
  TURTLE_SCUTE: "Tortuga",
  ARMADILLO: "Armadillo",
  ARMADILLO_SCUTE: "Armadillo",
};

const snake = (s: string) =>
  s
    .replace(/([a-z\d])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/^(rule|generic|player)_/, "");

/** `MAX_HEALTH`, `GENERIC_MAX_HEALTH` → «Vida». */
function attributeLabel(field: string): string {
  const id = snake(field);
  const known = ATTRIBUTES.find((a) => a.id === id)?.label ?? MORE_ATTRIBUTES[id];
  return known ? t(known) : pretty(id);
}

/** Nombre para enseñar, ya en el idioma de la app. */
export function entryName(section: SectionId, entry: string, id: string | null, names: GameNames): string {
  // Lo que prepara una función compartida vale para todos los que la usan.
  const shared = /^[a-z]/.test(entry);
  if (shared && section !== "stats") return t(`Varios a la vez: ${entry}`);
  const key = snake(entry);
  const creature = (k: string) =>
    names[`entity.minecraft.${k}`] ??
    // `Enderman` y `EnderMan` son la misma: se compara sin guiones bajos.
    Object.entries(names).find(([n]) => n.startsWith("entity.minecraft.") && n.slice(17).replace(/_/g, "") === k.replace(/_/g, ""))?.[1];
  switch (section) {
    case "attributes":
      return attributeLabel(entry);
    case "rules": {
      const rule = RULES.find((r) => r.modern === (id ?? key) || r.legacy === id || r.modern === key);
      return rule ? t(rule.title) : pretty(snake(id ?? entry));
    }
    case "categories":
      return CATEGORIES[entry] ? t(CATEGORIES[entry]) : pretty(key);
    case "stats":
    case "creatures":
      return creature(id ?? key) ?? creature(key) ?? pretty(key);
    case "blocks":
      return gameName(names, "block", key);
    case "items":
    case "foods":
      return gameName(names, "item", key);
    case "tools":
    case "armor":
      return MATERIALS[entry] ? t(MATERIALS[entry]) : pretty(key);
    case "effects": {
      const known = EFFECTS.find((e) => e.id === (id ?? key))?.label;
      return known ? t(known) : pretty(id ?? key);
    }
  }
}

export const dialLabel = (d: Dial): string => {
  const role = t(ROLES[d.role]?.label ?? d.role);
  if (!d.about) return role;
  return d.role === "stat" ? attributeLabel(d.about) : `${attributeLabel(d.about)}: ${role.toLowerCase()}`;
};

export interface Entry {
  key: string;
  name: string;
  /** Nombre interno, para buscarlo también así. */
  code: string;
  dials: Dial[];
}

/** Junta los números de cada cosa, en el orden en que el juego las registra. */
export function entriesOf(section: SectionId, dials: Dial[], names: GameNames): Entry[] {
  const out = new Map<string, Entry>();
  for (const d of dials) {
    const key = `${d.class}/${d.entry}`;
    let entry = out.get(key);
    if (!entry) out.set(key, (entry = { key, name: entryName(section, d.entry, d.id, names), code: d.id ?? d.entry, dials: [] }));
    entry.dials.push(d);
  }
  return [...out.values()];
}

export const dialEdit = (d: Dial, value: CodeValue, label?: string): CodeEdit => ({
  source: "manual",
  class: d.class,
  method: d.method,
  signature: d.signature,
  label,
  change: { kind: "constant", index: d.index, original: d.value, value },
});

/** El cambio que hay puesto en este número, si lo hay. */
export function changedValue(recipe: Recipe, d: Dial): CodeValue | null {
  const probe = dialEdit(d, d.value);
  const edit = recipe.edits.find((e) => e.source === "manual" && samePlace(e, probe));
  return edit?.change.kind === "constant" ? edit.change.value : null;
}

const num = (v: CodeValue) => Number(v.value);

/**
 * Comprueba lo escrito. El juego no arranca si el valor normal queda fuera del
 * mínimo y el máximo, así que se mira junto a los demás números de lo mismo.
 */
export function parseDial(d: Dial, raw: string, siblings: Dial[], recipe: Recipe): { value: CodeValue } | { error: string } {
  // Un espacio puede separar los miles: «10 000 000 000».
  const parsed = parseValue(d.value.type, raw.replace(/(\d)\s(?=\d)/g, "$1").replace("−", "-"));
  if ("error" in parsed) return parsed;
  const v = num(parsed.value);
  const { min = -Infinity, max = Infinity } = ROLES[d.role] ?? {};
  if (v < min) return { error: `No puede ser menos de ${min}.` };
  if (v > max) return { error: `No puede ser más de ${max}.` };
  const now = (role: string) => {
    const other = siblings.find((s) => s.role === role && s.method === d.method);
    return other && num(changedValue(recipe, other) ?? other.value);
  };
  if (["base", "value", "min", "max"].includes(d.role)) {
    const base = d.role === "base" || d.role === "value" ? v : (now("base") ?? now("value"));
    const low = d.role === "min" ? v : now("min");
    const high = d.role === "max" ? v : now("max");
    if (base !== undefined && low !== undefined && base < low) return { error: `El valor normal (${showNumber(base)}) no puede quedar por debajo del mínimo (${showNumber(low)}).` };
    if (base !== undefined && high !== undefined && base > high) return { error: `El valor normal (${showNumber(base)}) no puede pasar del máximo (${showNumber(high)}).` };
  }
  return parsed;
}

const showNumber = (n: number) => showValue({ type: "double", value: n });

// ─── Quitar los topes de los atributos ───────────────────────────────────────

/** Un millón de millones: de sobra para cualquier comando. */
export const NO_CAP = 1e12;
const TINY = 0.0001;

/** Sube todos los máximos y deja encoger casi hasta desaparecer. */
export const uncapEdits = (entries: Entry[]): CodeEdit[] =>
  entries.flatMap((e) =>
    e.dials.flatMap((d) => {
      const max = d.role === "max" && d.value.type === "double" && num(d.value) < NO_CAP;
      const small = d.role === "min" && snake(d.entry) === "scale" && num(d.value) > TINY;
      return max || small ? [dialEdit(d, { type: "double", value: max ? NO_CAP : TINY }, `${e.name}: ${dialLabel(d).toLowerCase()}`)] : [];
    }),
  );

export const hasEdits = (recipe: Recipe, edits: CodeEdit[]) =>
  edits.length > 0 &&
  edits.every((e) =>
    recipe.edits.some(
      (x) => x.source === "manual" && samePlace(x, e) && x.change.kind === "constant" && e.change.kind === "constant" && num(x.change.value!) === num(e.change.value!),
    ),
  );
