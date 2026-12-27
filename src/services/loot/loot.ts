/** Botín: nombres, probabilidades y cambios de las tablas del juego. */
import type { AddedDrop, DropEdit, Loot, LootEntry, LootGroup, LootTable, Need, Range, TableEdit } from "../api/loot";
import { gameName, plainText, pretty, type GameNames } from "../game/gameFiles";
import { locale, t as translate } from "../../i18n";

export type LootKind = "entities" | "blocks" | "chests" | "other";
export const LOOT_KINDS: { id: LootKind; label: string }[] = [
  { id: "entities", label: "Criaturas" },
  { id: "blocks", label: "Bloques" },
  { id: "chests", label: "Cofres" },
  { id: "other", label: "Lo demás" },
];

/** `create:blocks/x` → `["create", "blocks/x"]`; las del juego van sin nombre delante. */
export const splitTable = (id: string): [space: string, path: string] => {
  const at = id.indexOf(":");
  return at < 0 ? ["minecraft", id] : [id.slice(0, at), id.slice(at + 1)];
};

export const kindOf = (id: string): LootKind => {
  const first = splitTable(id)[1].split("/")[0];
  return first === "entities" || first === "blocks" || first === "chests" ? first : "other";
};

/** Sitios que el juego no nombra en su idioma. */
const PLACES: Record<string, string> = {
  "chests/abandoned_mineshaft": "Mina abandonada",
  "chests/ancient_city": "Ciudad antigua",
  "chests/ancient_city_ice_box": "Ciudad antigua: nevera",
  "chests/bastion_bridge": "Bastión: puente",
  "chests/bastion_hoglin_stable": "Bastión: establo de hoglins",
  "chests/bastion_other": "Bastión: resto de cofres",
  "chests/bastion_treasure": "Bastión: tesoro",
  "chests/buried_treasure": "Tesoro enterrado",
  "chests/desert_pyramid": "Templo del desierto",
  "chests/end_city_treasure": "Ciudad del End",
  "chests/igloo_chest": "Iglú",
  "chests/jungle_temple": "Templo de la jungla",
  "chests/jungle_temple_dispenser": "Templo de la jungla: dispensador",
  "chests/nether_bridge": "Fortaleza del Nether",
  "chests/pillager_outpost": "Puesto de saqueadores",
  "chests/ruined_portal": "Portal en ruinas",
  "chests/shipwreck_map": "Naufragio: mapas",
  "chests/shipwreck_supply": "Naufragio: provisiones",
  "chests/shipwreck_treasure": "Naufragio: tesoro",
  "chests/simple_dungeon": "Mazmorra",
  "chests/spawn_bonus_chest": "Cofre de bonificación",
  "chests/stronghold_corridor": "Fortaleza del portal: pasillo",
  "chests/stronghold_crossing": "Fortaleza del portal: cruce",
  "chests/stronghold_library": "Fortaleza del portal: biblioteca",
  "chests/trial_chambers/corridor": "Cámara de pruebas: pasillo",
  "chests/trial_chambers/entrance": "Cámara de pruebas: entrada",
  "chests/trial_chambers/intersection": "Cámara de pruebas: cruce",
  "chests/trial_chambers/intersection_barrel": "Cámara de pruebas: barril",
  "chests/trial_chambers/reward": "Cámara de pruebas: bóveda",
  "chests/trial_chambers/reward_common": "Bóveda: premios comunes",
  "chests/trial_chambers/reward_rare": "Bóveda: premios raros",
  "chests/trial_chambers/reward_unique": "Bóveda: premios únicos",
  "chests/trial_chambers/reward_ominous": "Cámara de pruebas: bóveda siniestra",
  "chests/trial_chambers/reward_ominous_common": "Bóveda siniestra: premios comunes",
  "chests/trial_chambers/reward_ominous_rare": "Bóveda siniestra: premios raros",
  "chests/trial_chambers/reward_ominous_unique": "Bóveda siniestra: premios únicos",
  "chests/trial_chambers/supply": "Cámara de pruebas: provisiones",
  "chests/underwater_ruin_big": "Ruina submarina grande",
  "chests/underwater_ruin_small": "Ruina submarina pequeña",
  "chests/village/village_armorer": "Aldea: herrero de armaduras",
  "chests/village/village_butcher": "Aldea: carnicero",
  "chests/village/village_cartographer": "Aldea: cartógrafo",
  "chests/village/village_desert_house": "Aldea: casa del desierto",
  "chests/village/village_fisher": "Aldea: pescador",
  "chests/village/village_fletcher": "Aldea: flechero",
  "chests/village/village_mason": "Aldea: albañil",
  "chests/village/village_plains_house": "Aldea: casa de la llanura",
  "chests/village/village_savanna_house": "Aldea: casa de la sabana",
  "chests/village/village_shepherd": "Aldea: pastor",
  "chests/village/village_snowy_house": "Aldea: casa de la nieve",
  "chests/village/village_taiga_house": "Aldea: casa de la taiga",
  "chests/village/village_tannery": "Aldea: peletero",
  "chests/village/village_temple": "Aldea: iglesia",
  "chests/village/village_toolsmith": "Aldea: herrero de herramientas",
  "chests/village/village_weaponsmith": "Aldea: herrero de armas",
  "chests/woodland_mansion": "Mansión del bosque",
  "archaeology/desert_pyramid": "Arqueología: templo del desierto",
  "archaeology/desert_well": "Arqueología: pozo del desierto",
  "archaeology/ocean_ruin_cold": "Arqueología: ruina de agua fría",
  "archaeology/ocean_ruin_warm": "Arqueología: ruina de agua cálida",
  "archaeology/trail_ruins_common": "Arqueología: ruinas del camino",
  "archaeology/trail_ruins_rare": "Arqueología: ruinas del camino, lo raro",
  "gameplay/cat_morning_gift": "Regalo del gato por la mañana",
  "gameplay/chicken_lay": "Puesta de la gallina",
  "gameplay/armadillo_shed": "Muda del armadillo",
  "gameplay/fishing": "Pesca",
  "gameplay/fishing/fish": "Pesca: peces",
  "gameplay/fishing/junk": "Pesca: basura",
  "gameplay/fishing/treasure": "Pesca: tesoros",
  "gameplay/panda_sneeze": "Estornudo del panda",
  "gameplay/piglin_bartering": "Trueque con piglins",
  "gameplay/sniffer_digging": "Lo que desentierra el sniffer",
  "gameplay/turtle_grow": "Tortuga que crece",
  "harvest/beehive": "Colmena con tijeras",
  "harvest/cave_vine": "Bayas luminosas",
  "harvest/sweet_berry_bush": "Bayas dulces",
  "brush/armadillo": "Cepillar un armadillo",
  "carve/pumpkin": "Tallar una calabaza",
  "charged_creeper/root": "Explosión de un creeper cargado",
  "pots/trial_chambers/corridor": "Cámara de pruebas: vasijas",
  "dispensers/trial_chambers/chamber": "Cámara de pruebas: dispensador",
  "dispensers/trial_chambers/corridor": "Cámara de pruebas: dispensador del pasillo",
  "dispensers/trial_chambers/water": "Cámara de pruebas: dispensador de agua",
  "spawners/trial_chamber/consumables": "Generador de pruebas: provisiones",
  "spawners/trial_chamber/key": "Generador de pruebas: llave",
  "spawners/trial_chamber/items_to_drop_when_ominous": "Generador siniestro: lo que lanza",
  "spawners/ominous/trial_chamber/consumables": "Generador siniestro: provisiones",
  "spawners/ominous/trial_chamber/key": "Generador siniestro: llave",
  "equipment/trial_chamber": "Cámara de pruebas: equipo de las criaturas",
  "equipment/trial_chamber_melee": "Cámara de pruebas: equipo cuerpo a cuerpo",
  "equipment/trial_chamber_ranged": "Cámara de pruebas: equipo a distancia",
};
const JOBS: Record<string, string> = {
  armorer: "del herrero de armaduras", baby: "de un niño", butcher: "del carnicero", cartographer: "del cartógrafo", cleric: "del clérigo", farmer: "del granjero", fisherman: "del pescador",
  fletcher: "del flechero", leatherworker: "del peletero", librarian: "del bibliotecario", mason: "del albañil", shepherd: "del pastor", toolsmith: "del herrero de herramientas",
  unemployed: "de un desempleado", weaponsmith: "del herrero de armas",
};
const COLORS: Record<string, string> = {
  white: "blanca", orange: "naranja", magenta: "magenta", light_blue: "azul claro", yellow: "amarilla", lime: "verde lima", pink: "rosa", gray: "gris", light_gray: "gris claro",
  cyan: "cian", purple: "morada", blue: "azul", brown: "marrón", green: "verde", red: "roja", black: "negra",
};

export function tableName(names: GameNames, id: string): string {
  const place = PLACES[id];
  if (place) return place;
  const [space, path] = splitTable(id);
  const [kind = "", ...rest] = path.split("/");
  const last = rest.at(-1) ?? kind;
  const gift = /^hero_of_the_village\/(\w+)_gift$/.exec(rest.join("/"))?.[1];
  if (gift) return `Regalo ${JOBS[gift] ?? pretty(gift).toLowerCase()} a un héroe`;
  const creature = (c: string) => names[`entity.${space}.${c}`] ?? pretty(c);
  if (kind === "blocks") return names[`block.${space}.${rest.join(".")}`] ?? gameName(names, "item", `${space}:${rest.join("/") || last}`);
  if (kind === "entities" || kind === "shearing" || kind === "charged_creeper") {
    const who = creature(rest[0] ?? last) + (rest.length > 1 ? ` ${COLORS[last] ?? pretty(last).toLowerCase()}` : "");
    return kind === "shearing" ? `Esquilar: ${who.toLowerCase()}` : kind === "charged_creeper" ? `Creeper cargado contra ${who.toLowerCase()}` : who;
  }
  return pretty(rest.join(" ") || kind);
}

const NEEDS: Record<Need, string> = {
  player: "si la mata un jugador",
  silk: "con Toque de seda",
  shears: "con tijeras",
  silkOrShears: "con tijeras o Toque de seda",
  noSilk: "sin tijeras ni Toque de seda",
  tool: "con la herramienta adecuada",
  grown: "si ha crecido del todo",
  fire: "si está ardiendo",
  special: "solo en algunos casos",
};
export const needsText = (needs: Need[]) => needs.map((n) => NEEDS[n]).join(", ");

export const percent = (p: number) => {
  const v = p * 100;
  return `${v.toLocaleString(locale(), { maximumFractionDigits: v < 1 ? 2 : v < 10 ? 1 : 0 })} %`;
};
export const countText = ([min, max]: Range) => (Math.max(0, min) === max ? String(max) : `de ${Math.max(0, min)} a ${max}`);

export const NO_EDIT: TableEdit = { times: 1, drops: {}, added: [] };
export const NO_LOOT: Loot = { mobs: 1, tables: {} };

/** Lo que queda de un valor del juego y su cambio. */
export const value = <K extends "count" | "chance" | "weight">(drop: Pick<LootEntry, K>, edit: DropEdit | undefined, key: K): LootEntry[K] =>
  (edit?.[key] as LootEntry[K] | null | undefined) ?? drop[key];

/** Un grupo en el que se elige una cosa entre varias, según su frecuencia. */
export const isDraw = (g: LootGroup) => g.drops.length > 1 && g.drops.some((d) => !d.ordered);

/** Probabilidad de que una cosa salga al menos una vez en ese grupo. */
export function odds(g: LootGroup, d: LootEntry, edits: TableEdit["drops"], times = 1): number {
  const own = (value(d, edits[d.at], "chance") ?? 1) * (value(g, edits[g.at], "chance") ?? 1);
  if (d.ordered || !isDraw(g)) return own;
  const total = g.drops.reduce((sum, x) => sum + value(x, edits[x.at], "weight"), 0);
  const rolls = ((g.rolls[0] + g.rolls[1]) / 2) * times;
  return (1 - (1 - value(d, edits[d.at], "weight") / total) ** rolls) * own;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Guarda un cambio, y lo olvida si deja las cosas como en el juego. */
export function editDrop(edit: TableEdit, original: { at: string; count?: Range | null; chance: number | null; weight?: number }, change: DropEdit): TableEdit {
  const next: DropEdit = { ...edit.drops[original.at], ...change };
  if (same(next.count, original.count) || next.count == null) delete next.count;
  if (next.chance == null || next.chance === (original.chance ?? 1)) delete next.chance;
  if (next.weight == null || next.weight === original.weight) delete next.weight;
  if (!next.removed) delete next.removed;
  const drops = { ...edit.drops, [original.at]: next };
  if (!Object.keys(next).length) delete drops[original.at];
  return { ...edit, drops };
}

export const isNormal = (e: TableEdit | undefined) => !e || (e.times <= 1 && !e.added.length && !Object.keys(e.drops).length);

export function setTable(loot: Loot, id: string, edit: TableEdit): Loot {
  const tables = { ...loot.tables, [id]: edit };
  if (isNormal(edit)) delete tables[id];
  return { ...loot, tables };
}

/** Un bloque que solo se suelta a sí mismo. */
export const isPlain = (t: LootTable) => {
  const [space, path] = splitTable(t.id);
  const only = t.groups.length === 1 && t.groups[0]!.drops.length === 1 ? t.groups[0]!.drops[0]! : null;
  return !!only && path.startsWith("blocks/") && only.id === `${space}:${path.slice(7)}` && only.count?.[1] === 1;
};

export const dropsOf = (t: LootTable) => [...new Set(t.groups.flatMap((g) => g.drops.filter((d) => d.kind === "item").map((d) => d.id)))];

/** Busca por el nombre o por lo que suelta: «perla» encuentra al enderman. */
export function findTables(all: LootTable[], names: GameNames, kind: LootKind, text: string): LootTable[] {
  const words = plainText(text).split(/\s+/).filter(Boolean);
  if (!words.length)
    return all
      .filter((t) => kindOf(t.id) === kind && !isPlain(t))
      .map((t) => ({ t, name: tableName(names, t.id) }))
      .sort((a, b) => a.name.localeCompare(b.name, locale()))
      .map(({ t }) => t);
  const rows: { t: LootTable; score: number; name: string }[] = [];
  for (const t of all) {
    const name = plainText(translate(tableName(names, t.id)));
    const has = (s: string) => words.every((w) => s.includes(w));
    if (has(name)) rows.push({ t, name, score: (name.startsWith(words[0]!) ? 0 : 1) + (kindOf(t.id) === kind ? 0 : 0.5) });
    else if (dropsOf(t).some((d) => has(plainText(gameName(names, "item", d))))) rows.push({ t, name, score: 3 + (kindOf(t.id) === kind ? 0 : 0.5) });
  }
  return rows.sort((a, b) => a.score - b.score || a.name.length - b.name.length || a.name.localeCompare(b.name)).map((r) => r.t);
}

export interface Idea {
  title: string;
  what: string;
  /** Nada si esta versión no tiene lo que hace falta. */
  apply: (loot: Loot) => Loot;
}

/** Cambia la probabilidad de un objeto allí donde salga en esa tabla. */
function withChance(all: LootTable[], loot: Loot, id: string, item: string, chance: number): Loot {
  const table = all.find((t) => t.id === id);
  if (!table) return loot;
  let edit = loot.tables[id] ?? NO_EDIT;
  for (const g of table.groups)
    for (const d of g.drops) {
      if (d.id !== `minecraft:${item}`) continue;
      // En un grupo de una sola cosa la probabilidad suele estar en el grupo.
      edit = d.chance === null && g.chance !== null && g.drops.length === 1 ? editDrop(edit, g, { chance }) : editDrop(edit, d, { chance });
    }
  return setTable(loot, id, edit);
}
const withCount = (all: LootTable[], loot: Loot, id: string, item: string, count: Range): Loot => {
  const table = all.find((t) => t.id === id);
  let edit = loot.tables[id] ?? NO_EDIT;
  for (const d of table?.groups.flatMap((g) => g.drops) ?? []) if (d.id === `minecraft:${item}` && d.count) edit = editDrop(edit, d, { count });
  return table ? setTable(loot, id, edit) : loot;
};
const withNew = (all: LootTable[], loot: Loot, id: string, drop: AddedDrop): Loot => {
  const edit = loot.tables[id] ?? NO_EDIT;
  if (!all.some((t) => t.id === id) || edit.added.some((a) => a.item === drop.item)) return loot;
  return setTable(loot, id, { ...edit, added: [...edit.added, drop] });
};

/** Ideas que cambian algo en este mundo; las ya puestas no se ofrecen. */
export function lootIdeas(all: LootTable[], loot: Loot): Idea[] {
  const list: Idea[] = [
    { title: "Todas las criaturas sueltan el doble", what: "Carne, cuero, lana, hilo… el doble de todo.", apply: (l) => (l.mobs > 1 ? l : { ...l, mobs: 2 }) },
    { title: "Más cráneos de wither", what: "Uno de cada cuatro esqueletos, en vez de uno de cada cuarenta.", apply: (l) => withChance(all, l, "entities/wither_skeleton", "wither_skeleton_skull", 0.25) },
    { title: "Los endermans siempre sueltan perla", what: "De una a dos perlas cada uno.", apply: (l) => withCount(all, l, "entities/enderman", "ender_pearl", [1, 2]) },
    { title: "Los shulkers sueltan dos caparazones", what: "Justo lo que pide una caja de shulker.", apply: (l) => withCount(all, withChance(all, l, "entities/shulker", "shulker_shell", 1), "entities/shulker", "shulker_shell", [2, 2]) },
    { title: "Más manzanas en los robles", what: "Una de cada veinte hojas, en vez de una de cada doscientas.", apply: (l) => ["oak_leaves", "dark_oak_leaves"].reduce((acc, b) => withChance(all, acc, `blocks/${b}`, "apple", 0.05), l) },
    { title: "Los zombis pueden dar cuero", what: "Uno de cada cuatro.", apply: (l) => withNew(all, l, "entities/zombie", { item: "minecraft:leather", count: [1, 1], chance: 0.25, player: false }) },
    { title: "Los murciélagos sueltan membranas", what: "Para arreglar los élitros sin esperar a los phantoms.", apply: (l) => withNew(all, l, "entities/bat", { item: "minecraft:phantom_membrane", count: [1, 1], chance: 0.5, player: false }) },
    { title: "La hierba da más semillas", what: "Una de cada dos, en vez de una de cada ocho.", apply: (l) => ["short_grass", "grass"].reduce((acc, b) => withChance(all, acc, `blocks/${b}`, "wheat_seeds", 0.5), l) },
    { title: "Los creepers dejan TNT", what: "Uno de cada diez.", apply: (l) => withNew(all, l, "entities/creeper", { item: "minecraft:tnt", count: [1, 1], chance: 0.1, player: true }) },
  ];
  return list.filter((i) => !same(i.apply(loot), loot));
}
