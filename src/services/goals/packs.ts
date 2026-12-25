import type { Goal, GoalFrame, GoalKind, Prize } from "../api/goals";
import type { GameNames } from "../game/gameFiles";
import { choices, describe, kindInfo, markOf, nextId, pictureOf, toRaw } from "./goals";

/** Un reto de los preparados: `after` es la posición del anterior dentro de su colección. */
interface Ready {
  title: string;
  kind: GoalKind;
  targets?: string[];
  amount?: number;
  any?: boolean;
  after?: number;
  frame?: GoalFrame;
  icon?: string;
  xp?: number;
  prizes?: Prize[];
  hidden?: boolean;
}

export interface Pack {
  id: string;
  title: string;
  what: string;
  goals: Ready[];
}

const ids = (list: string) => list.split(" ").map((id) => (id.startsWith("#") ? `#minecraft:${id.slice(1)}` : `minecraft:${id}`));
const give = (list: string): Prize[] => list.split(" ").map((p) => ({ id: `minecraft:${p.split("*")[0]}`, count: Number(p.split("*")[1] ?? 1) }));
/** Marcas escritas en su unidad: kilómetros, horas, veces… */
const far = (id: string, shown: number) => ({ kind: "stat" as const, targets: ids(id), amount: toRaw(markOf(`minecraft:${id}`), shown) });

export const PACKS: Pack[] = [
  {
    id: "primeros",
    title: "Primeros pasos",
    what: "Para quien empieza: una guía desde el primer árbol hasta el diamante.",
    goals: [
      { title: "A puñetazos", kind: "have", targets: ids("#logs"), amount: 5, icon: "minecraft:oak_log" },
      { title: "Un sitio donde trabajar", kind: "have", targets: ids("crafting_table"), after: 0 },
      { title: "De madera, pero es tuyo", kind: "have", targets: ids("wooden_pickaxe"), after: 1 },
      { title: "Mejor de piedra", kind: "have", targets: ids("stone_pickaxe"), after: 2 },
      { title: "Que se haga la luz", kind: "craft", targets: ids("torch"), amount: 16, after: 3, prizes: give("coal*8") },
      { title: "Nada de cenar crudo", kind: "have", targets: ids("furnace"), after: 3 },
      { title: "Algo caliente", kind: "use", targets: ids("cooked_beef cooked_porkchop cooked_chicken cooked_mutton bread"), any: true, after: 5, prizes: give("cooked_beef*5") },
      { title: "Buenas noches", kind: "sleep", after: 1, xp: 20 },
      { title: "La edad de hierro", kind: "have", targets: ids("iron_ingot"), amount: 10, after: 5, xp: 30 },
      { title: "Vestido para la ocasión", kind: "have", targets: ids("iron_helmet iron_chestplate iron_leggings iron_boots"), after: 8, frame: "goal", prizes: give("shield") },
      { title: "Cubo para todo", kind: "have", targets: ids("water_bucket"), after: 8 },
      { title: "¡Diamantes!", kind: "have", targets: ids("diamond"), amount: 3, after: 8, frame: "goal", xp: 100 },
      { title: "Lo has conseguido", kind: "have", targets: ids("diamond_pickaxe"), after: 11, frame: "challenge", xp: 200, prizes: give("golden_apple*2") },
    ],
  },
  {
    id: "explorador",
    title: "Gran explorador",
    what: "Biomas, distancias y lugares altos y hondos.",
    goals: [
      { title: "El primer paseo", ...far("walk_one_cm", 1), prizes: give("bread*5") },
      { title: "Buenas botas", ...far("walk_one_cm", 25), after: 0, xp: 100 },
      { title: "Vuelta al mundo", ...far("walk_one_cm", 100), after: 1, frame: "challenge", xp: 500, prizes: give("diamond*5") },
      { title: "Rumbo al mar", ...far("boat_one_cm", 5), after: 0, prizes: give("map compass") },
      { title: "Calor y frío", kind: "visit", targets: ids("desert snowy_plains"), after: 0 },
      { title: "Entre la selva", kind: "visit", targets: ids("jungle bamboo_jungle sparse_jungle"), any: true, after: 4 },
      { title: "Tierras raras", kind: "visit", targets: ids("badlands mushroom_fields ice_spikes"), after: 5, frame: "goal", xp: 150 },
      { title: "Flores de cerezo", kind: "visit", targets: ids("cherry_grove"), after: 4 },
      { title: "Donde no canta nadie", kind: "visit", targets: ids("deep_dark"), after: 5, hidden: true, xp: 50 },
      { title: "Por encima de las nubes", kind: "height", amount: 200, after: 0 },
      { title: "El techo del mundo", kind: "height", amount: 319, after: 9, frame: "goal", prizes: give("feather*16") },
      { title: "La última piedra", kind: "depth", amount: -58, after: 0 },
      { title: "Con alas prestadas", ...far("aviate_one_cm", 50), after: 10, frame: "challenge", xp: 300, prizes: give("firework_rocket*64") },
    ],
  },
  {
    id: "cazador",
    title: "Cazador de monstruos",
    what: "De los zombis de la primera noche al Wither.",
    goals: [
      { title: "La primera noche", kind: "kill", targets: ids("zombie skeleton spider"), any: true, prizes: give("arrow*16") },
      { title: "Limpieza a fondo", kind: "kill", targets: ids("zombie"), amount: 50, after: 0, prizes: give("iron_ingot*8") },
      { title: "Saco de huesos", kind: "kill", targets: ids("skeleton"), amount: 50, after: 0, prizes: give("bone_meal*32") },
      { title: "Sin explotar", kind: "kill", targets: ids("creeper"), amount: 25, after: 0, prizes: give("gunpowder*16") },
      { title: "No lo mires a los ojos", kind: "kill", targets: ids("enderman"), amount: 10, after: 3, xp: 50 },
      { title: "Bajo el agua", kind: "kill", targets: ids("drowned guardian"), after: 1 },
      { title: "Fuego contra fuego", kind: "kill", targets: ids("blaze"), amount: 20, after: 4, frame: "goal", xp: 100 },
      { title: "Del esqueleto, la calavera", kind: "kill", targets: ids("wither_skeleton"), amount: 30, after: 6, xp: 150 },
      { title: "Tres cabezas", kind: "kill", targets: ids("wither"), after: 7, frame: "challenge", xp: 500, prizes: give("diamond_block*2") },
      { title: "Se acabó el dragón", kind: "kill", targets: ids("ender_dragon"), after: 6, frame: "challenge", xp: 1000 },
      { title: "Mil y contando", ...far("mob_kills", 1000), after: 0, frame: "challenge", xp: 500, prizes: give("golden_apple*5") },
    ],
  },
  {
    id: "granjero",
    title: "Vida en la granja",
    what: "Cultivos, animales y buena comida, sin prisa.",
    goals: [
      { title: "La primera cosecha", kind: "have", targets: ids("wheat"), amount: 16, prizes: give("bone_meal*16") },
      { title: "De todo un poco", kind: "have", targets: ids("carrot potato beetroot wheat"), amount: 32, after: 0, xp: 50 },
      { title: "Huerto de verano", kind: "have", targets: ids("pumpkin melon_slice sugar_cane"), amount: 16, after: 1 },
      { title: "Una familia más grande", kind: "breed", targets: ids("cow sheep pig chicken"), after: 0, frame: "goal", xp: 80 },
      { title: "Cien nacimientos", ...far("animals_bred", 100), after: 3, frame: "challenge", xp: 300, prizes: give("golden_carrot*32") },
      { title: "El mejor amigo", kind: "tame", targets: ids("wolf cat"), any: true, after: 3 },
      { title: "A caballo", kind: "tame", targets: ids("horse"), after: 5, prizes: give("saddle") },
      { title: "Dulce hogar", kind: "have", targets: ids("honey_bottle honeycomb"), after: 1 },
      { title: "Repostería", kind: "craft", targets: ids("cake cookie pumpkin_pie"), after: 2, frame: "goal", xp: 100 },
      { title: "Día de pesca", ...far("fish_caught", 25), after: 0, prizes: give("name_tag") },
      { title: "Cliente habitual", ...far("traded_with_villager", 100), after: 1, xp: 150, prizes: give("emerald*32") },
    ],
  },
  {
    id: "constructor",
    title: "Gran constructor",
    what: "Muchos bloques, y de muchos tipos.",
    goals: [
      { title: "Buena cantera", kind: "mine", targets: ids("stone"), amount: 500, prizes: give("torch*64") },
      { title: "La montaña cabe en un cofre", kind: "mine", targets: ids("stone"), amount: 5000, after: 0, frame: "challenge", xp: 500, prizes: give("diamond*10") },
      { title: "Leñador", kind: "mine", targets: ids("oak_log birch_log spruce_log"), amount: 64, after: 0 },
      { title: "Ladrillo a ladrillo", kind: "craft", targets: ids("stone_bricks bricks"), amount: 128, after: 0 },
      { title: "Que entre la luz", kind: "have", targets: ids("glass"), amount: 64, after: 3 },
      { title: "Todos los colores", kind: "have", targets: ids("red_wool yellow_wool blue_wool lime_wool orange_wool purple_wool"), after: 3, frame: "goal", xp: 60 },
      { title: "Con mucho mármol", kind: "craft", targets: ids("quartz_block"), amount: 128, after: 4, xp: 100 },
      { title: "Hasta el fondo", kind: "mine", targets: ids("deepslate"), amount: 1000, after: 0, xp: 150 },
      { title: "Hilos rojos", kind: "craft", targets: ids("piston repeater comparator observer hopper"), after: 3, frame: "goal", xp: 120 },
      { title: "Un faro en la noche", kind: "have", targets: ids("beacon"), after: 6, frame: "challenge", xp: 500 },
    ],
  },
  {
    id: "carrera",
    title: "Carrera al dragón",
    what: "El camino más corto hasta el final, para jugar contra el reloj.",
    goals: [
      { title: "Herramientas", kind: "have", targets: ids("stone_pickaxe stone_axe"), any: true },
      { title: "Hierro", kind: "have", targets: ids("iron_ingot"), amount: 7, after: 0 },
      { title: "Cubo de lava", kind: "have", targets: ids("lava_bucket"), after: 1 },
      { title: "Al Nether", kind: "dimension", targets: ids("the_nether"), after: 2, frame: "goal" },
      { title: "Varas de blaze", kind: "have", targets: ids("blaze_rod"), amount: 6, after: 3 },
      { title: "Perlas", kind: "have", targets: ids("ender_pearl"), amount: 12, after: 3 },
      { title: "Los ojos", kind: "have", targets: ids("ender_eye"), amount: 12, after: 4 },
      { title: "Al End", kind: "dimension", targets: ids("the_end"), after: 6, frame: "goal" },
      { title: "¡Meta!", kind: "kill", targets: ids("ender_dragon"), after: 7, frame: "challenge", xp: 1000 },
    ],
  },
];

/** Los retos de una colección que valen en esta versión, listos para añadirse a los que ya hay. */
export function fromPack(pack: Pack, list: Goal[], items: string[], biomes: string[], names: GameNames): Goal[] {
  const known = new Set(items);
  const has = (id: string) => known.has(id);
  const start = Number(nextId(list).slice(1));
  const made = pack.goals.map((r) => {
    const wants = kindInfo(r.kind).wants;
    const allowed = wants && wants !== "stat" ? new Set(choices(wants, items, biomes, names).map((c) => c.id)) : null;
    // Los nombres pueden no estar cargados: lo que manda es que exista el objeto.
    const targets = (r.targets ?? []).filter((t) => t.startsWith("#") || !allowed || allowed.has(t) || (["item", "food", "block"].includes(wants ?? "") && has(t)));
    // Si falta algo, el reto cambiaría de sentido, salvo que baste con uno.
    return wants && (!targets.length || (!r.any && targets.length < (r.targets ?? []).length)) ? null : { r, targets };
  });
  /** El anterior que sí exista. */
  const before = (i: number | undefined): string | null => (i === undefined ? null : made[i] ? `r${start + i}` : before(pack.goals[i].after));
  return made.flatMap((m, i) => {
    if (!m) return [];
    const { r, targets } = m;
    const core = { kind: r.kind, targets, any: r.any ?? false, amount: r.amount ?? 1 };
    const text = targets[0] === "#minecraft:logs" ? `Consigue: tronco de cualquier árbol × ${core.amount}` : describe(core, names);
    return [
      {
        ...core, id: `r${start + i}`, title: r.title, text, frame: r.frame ?? "task", after: before(r.after), hidden: r.hidden ?? false, xp: r.xp ?? 0,
        icon: r.icon && has(r.icon) ? r.icon : pictureOf(r.kind, targets[0], has),
        prizes: (r.prizes ?? []).filter((p) => has(p.id)),
      },
    ];
  });
}
