import type { Goal, GoalFrame, GoalKind, Goals } from "../api/goals";
import { allItems, gameName, pretty, type Findable, type GameNames } from "../game/gameFiles";
import { locale } from "../../i18n";

export type Wants = "item" | "food" | "block" | "entity" | "tamable" | "breedable" | "biome" | "dimension" | "stat";

interface KindInfo {
  id: GoalKind;
  label: string;
  what: string;
  /** Qué hay que elegir; sin ello, el reto no necesita nada más. */
  wants?: Wants;
  /** Cuántos o cuánto. */
  amount?: string;
  icon: string;
}

export const KINDS: KindInfo[] = [
  { id: "have", label: "Conseguir objetos", what: "Tenerlos encima, vengan de donde vengan.", wants: "item", amount: "Cuántos de cada uno", icon: "minecraft:chest" },
  { id: "craft", label: "Fabricar", what: "Hacerlos en la mesa de trabajo o en el inventario.", wants: "item", amount: "Cuántos de cada uno", icon: "minecraft:crafting_table" },
  { id: "mine", label: "Romper bloques", what: "Cuenta los que haya roto desde que empezó el mundo.", wants: "block", amount: "Cuántos de cada uno", icon: "minecraft:iron_pickaxe" },
  { id: "kill", label: "Derrotar criaturas", what: "Tiene que dar el jugador el último golpe.", wants: "entity", amount: "Cuántas de cada una", icon: "minecraft:iron_sword" },
  { id: "use", label: "Comer o beber", what: "Terminarse una comida o una poción.", wants: "food", icon: "minecraft:bread" },
  { id: "fish", label: "Pescar", what: "Sacarlo del agua con la caña.", wants: "item", icon: "minecraft:fishing_rod" },
  { id: "trade", label: "Comprar a un aldeano", what: "Conseguirlo con un intercambio.", wants: "item", icon: "minecraft:emerald" },
  { id: "tame", label: "Domesticar", what: "Ganarse a un animal.", wants: "tamable", icon: "minecraft:bone" },
  { id: "breed", label: "Criar", what: "Que nazca una cría.", wants: "breedable", icon: "minecraft:wheat" },
  { id: "visit", label: "Visitar un bioma", what: "Basta con pisarlo.", wants: "biome", icon: "minecraft:map" },
  { id: "dimension", label: "Viajar a una dimensión", what: "Cruzar el portal.", wants: "dimension", icon: "minecraft:obsidian" },
  { id: "stat", label: "Llegar a una marca", what: "Distancia, tiempo jugado, saltos, daño…", wants: "stat", amount: "Marca", icon: "minecraft:clock" },
  { id: "height", label: "Subir muy alto", what: "Llegar a una altura.", amount: "Altura (Y)", icon: "minecraft:feather" },
  { id: "depth", label: "Bajar muy hondo", what: "Llegar a una profundidad.", amount: "Altura (Y)", icon: "minecraft:deepslate" },
  { id: "sleep", label: "Dormir en una cama", what: "Pasar la noche a cubierto.", icon: "minecraft:red_bed" },
  { id: "raid", label: "Salvar una aldea", what: "Ganar una invasión.", icon: "minecraft:bell" },
];

export const kindInfo = (kind: GoalKind) => KINDS.find((k) => k.id === kind) ?? KINDS[0];

export const FRAMES: { id: GoalFrame; label: string; what: string }[] = [
  { id: "task", label: "Normal", what: "Marco cuadrado." },
  { id: "goal", label: "Meta", what: "Marco redondeado." },
  { id: "challenge", label: "Desafío", what: "Marco especial, aviso morado y música." },
];

export const DIMENSIONS: Findable[] = [
  { id: "minecraft:the_nether", name: "Nether" },
  { id: "minecraft:the_end", name: "End" },
  { id: "minecraft:overworld", name: "Volver al mundo normal" },
];

const mc = (list: string) => list.split(" ").map((id) => `minecraft:${id}`);
const TAMABLE = mc("wolf cat parrot horse donkey mule llama trader_llama skeleton_horse zombie_horse nautilus zombie_nautilus");
const BREEDABLE = mc(
  "cow mooshroom sheep pig chicken rabbit horse donkey mule llama wolf cat ocelot fox bee panda turtle frog axolotl goat camel sniffer armadillo strider hoglin nautilus happy_ghast",
);
const FOOD = mc(
  "apple baked_potato beef beetroot beetroot_soup bread carrot chicken chorus_fruit cod cooked_beef cooked_chicken cooked_cod cooked_mutton cooked_porkchop cooked_rabbit cooked_salmon cookie dried_kelp enchanted_golden_apple glow_berries golden_apple golden_carrot honey_bottle melon_slice milk_bucket mushroom_stew mutton ominous_bottle poisonous_potato porkchop potato potion pufferfish pumpkin_pie rabbit rabbit_stew rotten_flesh salmon spider_eye suspicious_stew sweet_berries tropical_fish",
);
/** Sin huevo que los invoque, pero se pueden derrotar. */
const BOSSES = mc("ender_dragon wither");

/** Una estadística, con la unidad en la que se escribe y cuánto vale cada una. */
interface Mark {
  id: string;
  name: string;
  unit: string;
  each: number;
  icon: string;
  /** Una cifra razonable para empezar. */
  start: number;
}

const mark = (id: string, name: string, unit: string, each: number, icon: string, start: number): Mark => ({ id: `minecraft:${id}`, name, unit, each, icon: `minecraft:${icon}`, start });
const KM = 100_000;
const HOUR = 72_000;

export const MARKS: Mark[] = [
  mark("walk_one_cm", "Caminar", "km", KM, "leather_boots", 10),
  mark("sprint_one_cm", "Correr", "km", KM, "golden_boots", 10),
  mark("swim_one_cm", "Nadar", "km", KM, "tropical_fish", 2),
  mark("boat_one_cm", "Navegar en barca", "km", KM, "oak_boat", 5),
  mark("horse_one_cm", "Montar a caballo", "km", KM, "saddle", 5),
  mark("minecart_one_cm", "Viajar en vagoneta", "km", KM, "minecart", 2),
  mark("aviate_one_cm", "Volar con élitros", "km", KM, "elytra", 20),
  mark("climb_one_cm", "Trepar", "km", KM, "ladder", 1),
  mark("pig_one_cm", "Montar en cerdo", "km", KM, "carrot_on_a_stick", 1),
  mark("strider_one_cm", "Montar en strider", "km", KM, "warped_fungus_on_a_stick", 1),
  mark("play_time", "Jugar", "horas", HOUR, "clock", 10),
  mark("time_since_death", "Sobrevivir sin morir", "horas", HOUR, "totem_of_undying", 5),
  mark("sneak_time", "Ir agachado", "horas", HOUR, "leather_leggings", 1),
  mark("jump", "Saltar", "veces", 1, "rabbit_foot", 1000),
  mark("mob_kills", "Derrotar criaturas de cualquier tipo", "veces", 1, "diamond_sword", 500),
  mark("player_kills", "Derrotar jugadores", "veces", 1, "netherite_sword", 5),
  mark("damage_dealt", "Hacer daño", "corazones", 20, "iron_axe", 1000),
  mark("damage_blocked_by_shield", "Parar daño con el escudo", "corazones", 20, "shield", 50),
  mark("animals_bred", "Criar animales de cualquier tipo", "veces", 1, "wheat", 50),
  mark("fish_caught", "Pescar lo que sea", "veces", 1, "cod", 50),
  mark("traded_with_villager", "Comerciar con aldeanos", "veces", 1, "emerald", 50),
  mark("enchant_item", "Encantar objetos", "veces", 1, "enchanting_table", 10),
  mark("raid_win", "Ganar invasiones", "veces", 1, "ominous_bottle", 3),
  mark("target_hit", "Acertar en dianas", "veces", 1, "target", 50),
  mark("bell_ring", "Tocar la campana", "veces", 1, "bell", 100),
  mark("eat_cake_slice", "Comer trozos de tarta", "veces", 1, "cake", 7),
  mark("sleep_in_bed", "Dormir", "veces", 1, "white_bed", 20),
  mark("play_noteblock", "Tocar bloques de notas", "veces", 1, "note_block", 100),
  mark("play_record", "Poner discos", "veces", 1, "jukebox", 5),
];

export const markOf = (id: string | undefined) => MARKS.find((m) => m.id === id) ?? MARKS[0];

/** El número que se guarda, a partir del que se ve. */
export const toRaw = (m: Mark, shown: number) => Math.max(1, Math.round(shown * m.each));
export const fromRaw = (m: Mark, raw: number) => Math.round((raw / m.each) * 100) / 100;

const local = (id: string) => id.slice(id.indexOf(":") + 1);
const eggOf = (entity: string) => `${entity}_spawn_egg`;

export function entityName(names: GameNames, id: string): string {
  return names[`entity.${id.replace(/[:/]/g, ".")}`] ?? pretty(id);
}

export function targetName(names: GameNames, kind: GoalKind, id: string): string {
  switch (kindInfo(kind).wants) {
    case "entity":
    case "tamable":
    case "breedable":
      return entityName(names, id);
    case "biome":
      return gameName(names, "biome", id);
    case "dimension":
      return DIMENSIONS.find((d) => d.id === id)?.name ?? pretty(id);
    case "stat":
      return markOf(id).name;
    default:
      return gameName(names, "item", id.replace("#", ""));
  }
}

/** Todo lo que se puede elegir para un tipo de reto en esa versión. */
export function choices(wants: Wants, items: string[], biomes: string[], names: GameNames): Findable[] {
  const known = new Set(items);
  const byName = (list: Findable[]) => list.sort((a, b) => a.name.localeCompare(b.name, locale()));
  const entities = () => {
    const eggs = items.filter((i) => i.endsWith("_spawn_egg")).map((i) => i.slice(0, -"_spawn_egg".length));
    return [...eggs, ...BOSSES].map((id) => ({ id, name: entityName(names, id) }));
  };
  // De los animales de los mods no se sabe: se dejan elegir.
  const only = (list: string[]) => entities().filter((e) => !BOSSES.includes(e.id) && (!e.id.startsWith("minecraft:") || list.includes(e.id)));
  switch (wants) {
    case "entity":
      return byName(entities());
    case "tamable":
      return byName(only(TAMABLE));
    case "breedable":
      return byName(only(BREEDABLE));
    case "biome":
      return byName(biomes.map((id) => ({ id, name: gameName(names, "biome", id) })));
    case "dimension":
      return DIMENSIONS;
    case "stat":
      return MARKS;
    case "block":
      return allItems(names, items).filter((i) => names[`block.${i.id.replace(/[:/]/g, ".")}`]);
    case "food":
      return allItems(names, items.filter((i) => FOOD.includes(i) || !i.startsWith("minecraft:"))).filter((i) => known.has(i.id));
    default:
      return allItems(names, items);
  }
}

/** El objeto que mejor dibuja lo que se pide. */
export function pictureOf(kind: GoalKind, target: string | undefined, has: (id: string) => boolean): string {
  const info = kindInfo(kind);
  const tries: string[] = [];
  if (target) {
    if (info.wants === "stat") tries.push(markOf(target).icon);
    else if (info.wants === "dimension") tries.push(...mc({ the_nether: "netherrack", the_end: "end_stone" }[local(target)] ?? "grass_block"));
    else if (["entity", "tamable", "breedable"].includes(info.wants ?? "")) tries.push(...(target === "minecraft:ender_dragon" ? mc("dragon_head") : target === "minecraft:wither" ? mc("nether_star") : [eggOf(target)]));
    else if (info.wants !== "biome") tries.push(target);
  }
  return [...tries, info.icon, "minecraft:stone"].find((id) => !id.startsWith("#") && has(id)) ?? "minecraft:stone";
}

const number = (n: number) => n.toLocaleString(locale());
const join = (list: string[], word: string) => (list.length < 2 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} ${word} ${list[list.length - 1]}`);

/** Lo que hay que hacer, en una frase. */
export function describe(g: Pick<Goal, "kind" | "targets" | "any" | "amount">, names: GameNames): string {
  const all = g.targets.map((t) => targetName(names, g.kind, t));
  // Con muchos, la frase no cabe en el recuadro del juego.
  const long = all.length > 4;
  const what = long ? `${all.slice(0, 3).join(", ")} ${g.any ? "o" : "y"} ${all.length - 3} más` : join(all, g.any ? "o" : "y");
  const count = !kindInfo(g.kind).amount || g.amount <= 1 ? "" : all.length > 1 ? ` (${number(g.amount)}${g.any ? "" : " de cada"})` : ` × ${number(g.amount)}`;
  const DO: Partial<Record<GoalKind, string>> = {
    have: "Consigue", craft: "Fabrica", mine: "Rompe", kill: "Derrota", use: "Come o bebe", fish: "Pesca", trade: "Compra a un aldeano", tame: "Domestica", breed: "Cría", visit: "Visita",
  };
  switch (g.kind) {
    case "dimension":
      return g.targets[0] === "minecraft:overworld" && g.targets.length === 1 ? "Vuelve al mundo normal" : `Viaja al ${what}`;
    case "stat": {
      const m = markOf(g.targets[0]);
      return `${m.name}: ${number(fromRaw(m, g.amount))} ${m.unit}`;
    }
    case "height":
      return `Sube hasta la altura ${g.amount}`;
    case "depth":
      return `Baja hasta la altura ${g.amount}`;
    case "sleep":
      return "Duerme en una cama";
    case "raid":
      return "Salva una aldea de una invasión";
    // Con dos puntos: los nombres del juego no dicen si son «un», «una» o «unos».
    default:
      return `${DO[g.kind]}: ${what}${count}`;
  }
}

/** Primer identificador libre: `r1`, `r2`… */
export function nextId(list: Pick<Goal, "id">[]): string {
  return `r${Math.max(0, ...list.map((g) => Number(g.id.slice(1)) || 0)) + 1}`;
}

export const emptyGoal = (list: Goal[], after: string | null = null): Goal => ({
  id: nextId(list), title: "", text: "", icon: "", frame: "task", after, kind: "have", targets: [], any: false, amount: 1, hidden: false, xp: 0, prizes: [],
});

/** Al cambiar de tipo, lo elegido solo sirve si se elige de lo mismo. */
export function changeKind(g: Goal, kind: GoalKind): Goal {
  const [from, to] = [kindInfo(g.kind), kindInfo(kind)];
  const same = from.wants === to.wants;
  const targets = same ? g.targets : to.wants === "stat" ? [MARKS[0].id] : [];
  const amount = kind === "height" ? 250 : kind === "depth" ? -50 : kind === "stat" ? toRaw(MARKS[0], MARKS[0].start) : same ? g.amount : 1;
  return { ...g, kind, targets, amount };
}

export function goalProblem(g: Goal): string | null {
  const info = kindInfo(g.kind);
  if (info.wants && !g.targets.length) return "Elige qué hay que conseguir.";
  if (g.kind === "have" && (g.amount < 1 || g.amount > 64)) return "Pide entre 1 y 64 de cada uno.";
  if (["craft", "mine", "kill", "stat"].includes(g.kind) && g.amount < 1) return "Pide al menos 1.";
  if (g.prizes.some((p) => p.count < 1 || p.count > 6400)) return "La cantidad de cada premio va de 1 a 6400.";
  return null;
}

/** Quita un reto; los que salían de él pasan a salir de su anterior. */
export function removeGoal(list: Goal[], id: string): Goal[] {
  const gone = list.find((g) => g.id === id);
  return list.filter((g) => g.id !== id).map((g) => (g.after === id ? { ...g, after: gone?.after ?? null } : g));
}

/** Los retos que salen de este, directa o indirectamente: no puede salir de ellos. */
export function under(list: Goal[], id: string): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const g of list) {
      if (g.after && out.has(g.after) && !out.has(g.id)) {
        out.add(g.id);
        grew = true;
      }
    }
  }
  return out;
}

export interface Placed {
  goal: Goal;
  /** Columna y fila; las filas pueden caer a medias, entre dos ramas. */
  x: number;
  y: number;
}

/** Coloca los retos como el juego: de izquierda a derecha, cada uno centrado con lo que sale de él. */
export function layout(list: Goal[]): { placed: Placed[]; rows: number; columns: number; root: number } {
  const placed: Placed[] = [];
  let rows = 0;
  let columns = 1;
  const seen = new Set<string>();
  const put = (parent: string | null, x: number): number => {
    const ys: number[] = [];
    for (const goal of list) {
      if ((goal.after ?? null) !== parent || seen.has(goal.id)) continue;
      seen.add(goal.id);
      columns = Math.max(columns, x + 1);
      const inside = put(goal.id, x + 1);
      const y = inside < 0 ? rows++ : inside;
      placed.push({ goal, x, y });
      ys.push(y);
    }
    return ys.length ? (ys[0] + ys[ys.length - 1]) / 2 : -1;
  };
  const root = Math.max(0, put(null, 1));
  return { placed, rows: Math.max(1, rows), columns, root };
}

export const EMPTY: Goals = { title: "Mis retos", icon: "minecraft:filled_map", list: [] };
export const goalsLink = (p: { world: string; name: string; version: string }) => `/goals?${new URLSearchParams(p)}`;
