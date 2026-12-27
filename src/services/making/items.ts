import { gameName, plainText, type GameNames } from "../game/gameFiles";
import { pieces } from "../texts/texts";
import { atLeast } from "../tools/give";
import { attributeId, attributeInfo, effectName, effectNumber, INSTANT } from "./attributes";
import { NATIVE, WORN } from "./base";
import { byte, double, float, ints, short, snbt, type Nbt } from "./snbt";
import { locale } from "../../i18n";

export interface Power {
  id: string;
  amount: number;
  /** Se suma en tanto por ciento. */
  percent: boolean;
  /** Vale se lleve donde se lleve, no solo en su sitio. */
  anywhere: boolean;
}

export interface Effect {
  id: string;
  level: number;
  seconds: number;
}

export interface OwnItem {
  id: string;
  /** Con códigos de color `§`. */
  name: string;
  item: string;
  count: number;
  lore: string[];
  enchantments: { id: string; level: number }[];
  powers: Power[];
  effects: Effect[];
  unbreakable: boolean;
  shiny: boolean;
  fireproof: boolean;
  glide: boolean;
  /** `#rrggbb`, para el cuero y las pociones. */
  color: string | null;
  /** Se puede comer: lo que quita de hambre, en medios muslos. */
  food: number | null;
}

export interface Stack {
  item: string;
  count: number;
  /** Un objeto propio en vez de uno normal. */
  own?: string | null;
}

export const emptyItem = (id: string, item = "minecraft:diamond_sword"): OwnItem => ({
  id, name: "", item, count: 1, lore: [], enchantments: [], powers: [], effects: [], unbreakable: false, shiny: false, fireproof: false, glide: false, color: null, food: null,
});

const local = (id: string) => id.slice(id.indexOf(":") + 1);
export const isPotion = (item: string) => /^(minecraft:)?((splash_|lingering_)?potion|tipped_arrow)$/.test(item);
export const isDyed = (item: string) => /^(minecraft:)?leather_/.test(item) || local(item) === "wolf_armor" || isPotion(item);
export const isFood = (it: Pick<OwnItem, "item" | "food">) => it.food !== null;
/** Dónde tiene efecto lo que da. */
export const slotOf = (item: string): string => WORN[local(item)] ?? "mainhand";

const rgb = (hex: string) => parseInt(hex.slice(1), 16);

/** Un texto con códigos `§` como lo guarda el juego. */
export function component(text: string, base: { color?: string } = {}): Nbt {
  const parts = pieces(text).map((p) => ({
    text: p.text,
    color: p.color ?? base.color,
    bold: p.bold || undefined,
    // Los nombres puestos a mano salen en cursiva si no se dice otra cosa.
    italic: p.italic,
    underlined: p.underline || undefined,
    strikethrough: p.strike || undefined,
  }));
  return parts.length === 1 ? parts[0] : { text: "", italic: false, extra: parts };
}

/** Hasta la 1.21.4 los textos iban como JSON dentro de otro texto. */
export const textValue = (version: string, text: string, base?: { color?: string }): Nbt => {
  const value = component(text, base);
  return atLeast(version, "1.21.5") ? value : JSON.stringify(value);
};

interface Modifier {
  attribute: string;
  id: string;
  amount: number;
  operation: 0 | 1;
  slot: string | null;
}

function modifiers(it: OwnItem): Modifier[] {
  if (!it.powers.length) return [];
  const slot = slotOf(it.item);
  const own = NATIVE[it.item.startsWith("minecraft:") ? local(it.item) : ""] ?? [];
  return [
    ...own.map(([attribute, amount, id]): Modifier => ({ attribute, id: `minecraft:${id}`, amount, operation: 0, slot })),
    ...it.powers.map((p, i): Modifier => ({ attribute: p.id, id: `metta:${it.id}_${i}`, amount: p.percent ? p.amount / 100 : p.amount, operation: p.percent ? 1 : 0, slot: p.anywhere ? null : slot })),
  ];
}

/** Un identificador fijo para cada uno: si no, dos iguales se sumarían mal. */
function uuid(id: string): Nbt {
  let h = 7;
  const next = (n: number) => {
    for (const ch of `${id}${n}`) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
    return h;
  };
  return ints([next(1), next(2), next(3), next(4)]);
}

const effectNbt = (e: Effect) => ({ id: `minecraft:${e.id}`, amplifier: byte(e.level - 1), duration: INSTANT.includes(e.id) ? 1 : e.seconds * 20 });

/** Los componentes del objeto (1.20.5 en adelante). */
export function components(version: string, it: OwnItem): [string, Nbt][] {
  const out: [string, Nbt][] = [];
  const add = (name: string, value: Nbt) => out.push([`minecraft:${name}`, value]);
  const flat = atLeast(version, "1.21.5");
  const eaten = atLeast(version, "1.21.2");
  if (it.name.trim()) add("custom_name", textValue(version, it.name));
  if (it.lore.some((l) => l.trim())) add("lore", it.lore.map((l) => textValue(version, l || " ", { color: "gray" })));
  if (it.enchantments.length) add(local(it.item) === "enchanted_book" ? "stored_enchantments" : "enchantments", Object.fromEntries(it.enchantments.map((e) => [e.id, e.level])));
  const mods = modifiers(it).map((m) => ({
    type: attributeId(version, m.attribute),
    ...(atLeast(version, "1.21") ? { id: m.id } : { name: m.id, uuid: uuid(m.id) }),
    amount: double(m.amount),
    operation: m.operation ? "add_multiplied_base" : "add_value",
    slot: m.slot ?? "any",
  }));
  if (mods.length) add("attribute_modifiers", flat ? mods : { modifiers: mods });
  if (it.unbreakable) add("unbreakable", {});
  if (it.shiny) add("enchantment_glint_override", true);
  if (it.fireproof) {
    if (eaten) add("damage_resistant", { types: "#minecraft:is_fire" });
    else add("fire_resistant", {});
  }
  if (it.glide && eaten) add("glider", {});
  if (isPotion(it.item)) {
    if (it.effects.length || it.color) add("potion_contents", { custom_color: it.color ? rgb(it.color) : undefined, custom_effects: it.effects.map(effectNbt) });
  } else {
    if (it.color && isDyed(it.item)) add("dyed_color", flat ? rgb(it.color) : { rgb: rgb(it.color) });
    const food = it.food ?? 0;
    const eat = { nutrition: food, saturation: float(food * 0.6), can_always_eat: true };
    if (isFood(it)) {
      if (eaten) {
        add("food", eat);
        add("consumable", it.effects.length ? { on_consume_effects: [{ type: "minecraft:apply_effects", effects: it.effects.map(effectNbt) }] } : {});
      } else add("food", { ...eat, effects: it.effects.map((e) => ({ effect: effectNbt(e), probability: float(1) })) });
    }
  }
  return out;
}

const SLOTS: Record<string, string> = { mainhand: "mainhand", offhand: "offhand", head: "head", chest: "chest", legs: "legs", feet: "feet" };

/** La etiqueta del objeto (hasta la 1.20.4). */
export function legacyTag(version: string, it: OwnItem): { [key: string]: Nbt | undefined } {
  const named = atLeast(version, "1.20.2");
  const lore = it.lore.some((l) => l.trim()) ? it.lore.map((l) => textValue(version, l || " ", { color: "gray" })) : undefined;
  const dye = it.color && isDyed(it.item) && !isPotion(it.item) ? rgb(it.color) : undefined;
  const name = it.name.trim() ? textValue(version, it.name) : undefined;
  const ench = it.enchantments.map((e) => ({ id: e.id, lvl: short(e.level) }));
  const mods = modifiers(it).map((m) => ({ AttributeName: attributeId(version, m.attribute), Name: m.id, Amount: double(m.amount), Operation: m.operation, UUID: uuid(m.id), Slot: m.slot ? SLOTS[m.slot] : undefined }));
  const potion = isPotion(it.item) && it.effects.length > 0;
  return {
    display: name || lore || dye !== undefined ? { Name: name, Lore: lore, color: dye } : undefined,
    [local(it.item) === "enchanted_book" ? "StoredEnchantments" : "Enchantments"]: ench.length ? ench : it.shiny ? [{}] : undefined,
    AttributeModifiers: mods.length ? mods : undefined,
    Unbreakable: it.unbreakable ? byte(1) : undefined,
    [named ? "custom_potion_effects" : "CustomPotionEffects"]: potion
      ? it.effects.map((e) => (named ? effectNbt(e) : { Id: byte(effectNumber(e.id)), Amplifier: byte(e.level - 1), Duration: INSTANT.includes(e.id) ? 1 : e.seconds * 20 }))
      : undefined,
    CustomPotionColor: isPotion(it.item) && it.color ? rgb(it.color) : undefined,
  };
}

const modern = (version: string) => atLeast(version, "1.20.5");

/** El objeto como argumento de un comando: `diamond_sword[…]` o `diamond_sword{…}`. */
export function itemArgument(version: string, it: OwnItem): string {
  if (modern(version)) {
    const list = components(version, it).map(([k, v]) => `${k}=${snbt(v)}`);
    return it.item + (list.length ? `[${list.join(",")}]` : "");
  }
  const tag = snbt(legacyTag(version, it));
  return it.item + (tag === "{}" ? "" : tag);
}

export const giveItem = (version: string, it: OwnItem) => `give @s ${itemArgument(version, it)} ${it.count}`;

/** El objeto metido dentro de otros datos: lo que vende un aldeano o lleva una criatura. */
export function stackNbt(version: string, stack: Stack, own: OwnItem[]): Nbt {
  const it = stack.own ? own.find((o) => o.id === stack.own) : undefined;
  const id = it?.item ?? stack.item;
  if (modern(version)) {
    const list = it ? components(version, it) : [];
    return { id, count: stack.count, components: list.length ? Object.fromEntries(list) : undefined };
  }
  const tag = it ? legacyTag(version, it) : {};
  return { id, Count: byte(Math.min(64, stack.count)), tag: Object.values(tag).some((v) => v !== undefined) ? tag : undefined };
}

export const plainName = (text: string) => text.replace(/§./g, "").trim();
export const itemTitle = (it: OwnItem, names: GameNames) => plainName(it.name) || gameName(names, "item", it.item);

/** Lo que hace, en una línea por cosa, como en el recuadro del juego. */
export function powerText(p: Power): string {
  const n = Math.round(p.amount * 100) / 100;
  return `${n < 0 ? "−" : "+"}${Math.abs(n).toLocaleString(locale())}${p.percent ? " %" : ""} ${attributeInfo(p.id).label}`;
}
export function effectText(e: Effect): string {
  const level = e.level > 1 ? ` ${e.level}` : "";
  const time = INSTANT.includes(e.id) ? "" : ` (${Math.floor(e.seconds / 60)}:${String(e.seconds % 60).padStart(2, "0")})`;
  return `${effectName(e.id)}${level}${time}`;
}

/** `Espada del rey` → `espada_del_rey`, sin repetir ninguno. */
export function slug(text: string, taken: Set<string>): string {
  const base = plainText(plainName(text)).replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "cosa";
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base}_${i}`;
  taken.add(name);
  return name;
}
