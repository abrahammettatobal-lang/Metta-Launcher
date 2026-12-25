import { atLeast } from "../tools/give";
import { attributeId, effectNumber } from "./attributes";
import { CREATURES } from "./base";
import { type Effect, type OwnItem, type Stack, stackNbt, textValue } from "./items";
import { byte, double, float, snbt, type Nbt } from "./snbt";

export interface Trade {
  buy: Stack;
  /** Segundo pago, si lo hay. */
  extra: Stack | null;
  sell: Stack;
  /** Veces que se puede hacer; `null` si no se acaba. */
  limit: number | null;
}

export interface Merchant {
  id: string;
  name: string;
  profession: string;
  biome: string;
  /** No se mueve de su sitio. */
  still: boolean;
  /** No se le puede hacer daño. */
  safe: boolean;
  quiet: boolean;
  trades: Trade[];
}

export const GEAR = ["mainhand", "offhand", "head", "chest", "legs", "feet"] as const;
export type GearSlot = (typeof GEAR)[number];

export interface Creature {
  id: string;
  name: string;
  entity: string;
  /** `null`: lo suyo de siempre. */
  health: number | null;
  damage: number | null;
  /** 1 es lo normal. */
  speed: number;
  scale: number;
  baby: boolean;
  glowing: boolean;
  still: boolean;
  safe: boolean;
  quiet: boolean;
  gear: Partial<Record<GearSlot, Stack>>;
  /** Suelta siempre lo que lleva puesto. */
  drops: boolean;
  effects: Effect[];
}

const e = (count = 1): Stack => ({ item: "minecraft:emerald", count });
export const emptyTrade = (): Trade => ({ buy: e(), extra: null, sell: { item: "minecraft:diamond", count: 1 }, limit: null });
export const emptyMerchant = (id: string): Merchant => ({ id, name: "", profession: "weaponsmith", biome: "plains", still: true, safe: true, quiet: false, trades: [emptyTrade()] });
export const emptyCreature = (id: string): Creature => ({
  id, name: "", entity: "minecraft:zombie", health: null, damage: null, speed: 1, scale: 1, baby: false, glowing: false, still: false, safe: false, quiet: false, gear: {}, drops: false, effects: [],
});

export const PROFESSIONS: { id: string; label: string }[] = [
  { id: "none", label: "Sin oficio" }, { id: "armorer", label: "Armero" }, { id: "butcher", label: "Carnicero" }, { id: "cartographer", label: "Cartógrafo" }, { id: "cleric", label: "Clérigo" },
  { id: "farmer", label: "Granjero" }, { id: "fisherman", label: "Pescador" }, { id: "fletcher", label: "Flechero" }, { id: "leatherworker", label: "Peletero" }, { id: "librarian", label: "Bibliotecario" },
  { id: "mason", label: "Albañil" }, { id: "nitwit", label: "Simplón" }, { id: "shepherd", label: "Pastor" }, { id: "toolsmith", label: "Herrero de herramientas" }, { id: "weaponsmith", label: "Herrero de armas" },
];
export const VILLAGE_BIOMES: { id: string; label: string }[] = [
  { id: "plains", label: "Llanura" }, { id: "desert", label: "Desierto" }, { id: "jungle", label: "Jungla" }, { id: "savanna", label: "Sabana" }, { id: "snow", label: "Nieve" }, { id: "swamp", label: "Pantano" }, { id: "taiga", label: "Taiga" },
];

type Tags = { [key: string]: Nbt | undefined };

const common = (version: string, b: { name: string; still: boolean; safe: boolean; quiet: boolean }): Tags => ({
  CustomName: b.name.trim() ? textValue(version, b.name) : undefined,
  CustomNameVisible: b.name.trim() ? byte(1) : undefined,
  // Con nombre o sin él, no desaparece al alejarse.
  PersistenceRequired: byte(1),
  NoAI: b.still ? byte(1) : undefined,
  Invulnerable: b.safe ? byte(1) : undefined,
  Silent: b.quiet ? byte(1) : undefined,
});

/** El juego no guarda más: es como si no se acabara nunca. */
const FOREVER = 2_000_000_000;

export function merchantNbt(version: string, m: Merchant, own: OwnItem[]): Tags {
  return {
    ...common(version, m),
    // Con nivel 5 no pierde el oficio ni aprende otros intercambios.
    VillagerData: { profession: `minecraft:${m.profession}`, level: 5, type: `minecraft:${m.biome}` },
    Offers: {
      Recipes: m.trades.map((t) => ({
        buy: stackNbt(version, t.buy, own),
        buyB: t.extra ? stackNbt(version, t.extra, own) : undefined,
        sell: stackNbt(version, t.sell, own),
        maxUses: t.limit ?? FOREVER,
        xp: 0,
        rewardExp: byte(0),
        // Sin esto subiría de precio al comprar mucho.
        priceMultiplier: float(0),
      })),
    },
  };
}

export function creatureNbt(version: string, c: Creature, own: OwnItem[]): Tags {
  const base = CREATURES[c.entity.replace(/^minecraft:/, "")];
  const attributes: [string, number][] = [];
  if (c.health !== null) attributes.push(["max_health", c.health]);
  if (c.damage !== null) attributes.push(["attack_damage", c.damage]);
  if (c.speed !== 1 && base) attributes.push(["movement_speed", base.speed * c.speed]);
  if (c.scale !== 1 && atLeast(version, "1.20.5")) attributes.push(["scale", c.scale]);
  const lower = atLeast(version, "1.21");
  const named = atLeast(version, "1.20.2");
  const has = GEAR.some((g) => c.gear[g]);
  const stack = (g: GearSlot): Nbt => (c.gear[g] ? stackNbt(version, { ...c.gear[g], count: 1 }, own) : {});
  const chance = float(c.drops ? 1 : 0);
  const gear: Tags = !has
    ? {}
    : atLeast(version, "1.21.5")
      ? { equipment: Object.fromEntries(GEAR.filter((g) => c.gear[g]).map((g) => [g, stack(g)])), drop_chances: Object.fromEntries(GEAR.filter((g) => c.gear[g]).map((g) => [g, chance])) }
      : { HandItems: [stack("mainhand"), stack("offhand")], ArmorItems: [stack("feet"), stack("legs"), stack("chest"), stack("head")], HandDropChances: [chance, chance], ArmorDropChances: [chance, chance, chance, chance] };
  return {
    ...common(version, c),
    [lower ? "attributes" : "Attributes"]: attributes.length ? attributes.map(([id, n]) => (lower ? { id: attributeId(version, id), base: double(n) } : { Name: attributeId(version, id), Base: double(n) })) : undefined,
    Health: c.health !== null ? float(c.health) : undefined,
    Glowing: c.glowing ? byte(1) : undefined,
    // Los monstruos lo llevan de una forma y los animales de otra.
    IsBaby: c.baby ? byte(1) : undefined,
    Age: c.baby ? -2_000_000_000 : undefined,
    ...gear,
    [named ? "active_effects" : "ActiveEffects"]: c.effects.length
      ? c.effects.map((x) =>
          named
            ? { id: `minecraft:${x.id}`, amplifier: byte(x.level - 1), duration: -1, show_particles: byte(0) }
            : { Id: byte(effectNumber(x.id)), Amplifier: byte(x.level - 1), Duration: FOREVER, ShowParticles: byte(0) },
        )
      : undefined,
  };
}

export const summon = (entity: string, tags: Tags) => `summon ${entity} ~ ~ ~ ${snbt(tags)}`;

/** Un huevo que lo hace aparecer donde se use. */
export function eggFor(version: string, entity: string, name: string, tags: Tags): string {
  const egg = `${entity}_spawn_egg`;
  if (!atLeast(version, "1.20.5")) return `give @s ${egg}${snbt({ display: { Name: textValue(version, name) }, EntityTag: { id: entity, ...tags } })}`;
  return `give @s ${egg}[minecraft:custom_name=${snbt(textValue(version, name))},minecraft:entity_data=${snbt({ id: entity, ...tags })}]`;
}
