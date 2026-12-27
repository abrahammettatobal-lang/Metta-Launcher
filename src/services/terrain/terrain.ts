import type { Amount, BiomeChange, BiomeInfo, BuildPlace, ColorPart, Land, OwnBuild, TerrainPlan, Weather } from "../api/terrain";
import { gameName, pretty, type GameNames } from "../game/gameFiles";
import { locale } from "../../i18n";

export const terrainLink = (p: { world: string; name: string; version: string; instance: string }) => `/terrain?${new URLSearchParams(p)}`;

/** Todos los biomas del mundo normal a la vez. */
export const EVERYWHERE = "*";
export const EMPTY_PLAN: TerrainPlan = { amounts: {}, structures: {}, biomes: {}, builds: [] };
export const NO_CHANGE: BiomeChange = { colors: {}, weather: null, mobs: {} };

/** Lo que se puede elegir en cada cantidad. */
export const STEPS: readonly number[] = [0, 0.25, 0.5, 1, 2, 3, 5, 10, 16];
const STEP_NAMES = ["Nada", "Un cuarto", "La mitad", "Normal", "El doble", "El triple", "×5", "×10", "×16"];
export const stepOf = (n: number) => STEPS.reduce((best, s, i) => (Math.abs(s - n) < Math.abs(STEPS[best]! - n) ? i : best), 0);
export const stepName = (n: number) => STEP_NAMES[stepOf(n)]!;

// ─── Nombres ─────────────────────────────────────────────────────────────────

/** Lo que no es un mineral: cómo se llama y qué objeto lo representa. */
export const GROUPS: Record<string, { label: string; icon: string; what?: string }> = {
  trees: { label: "Árboles", icon: "oak_sapling" },
  flowers: { label: "Flores", icon: "poppy" },
  grass: { label: "Hierba y helechos", icon: "short_grass" },
  sugar_cane: { label: "Caña de azúcar", icon: "sugar_cane" },
  pumpkins: { label: "Calabazas", icon: "pumpkin" },
  melons: { label: "Sandías", icon: "melon" },
  berries: { label: "Bayas dulces", icon: "sweet_berries" },
  mushrooms: { label: "Setas", icon: "red_mushroom" },
  cactus: { label: "Cactus", icon: "cactus" },
  kelp: { label: "Algas y hierba marina", icon: "kelp" },
  coral: { label: "Arrecifes de coral", icon: "brain_coral_block" },
  ice: { label: "Icebergs y picos de hielo", icon: "packed_ice" },
  rocks: { label: "Rocas con musgo", icon: "mossy_cobblestone" },
  lava_lakes: { label: "Lagos de lava", icon: "lava_bucket" },
  water_springs: { label: "Manantiales de agua", icon: "water_bucket" },
  lava_springs: { label: "Manantiales de lava", icon: "magma_block" },
  dungeons: { label: "Mazmorras con generador", icon: "spawner", what: "Las salas pequeñas con dos cofres." },
  geodes: { label: "Geodas de amatista", icon: "amethyst_cluster" },
  wells: { label: "Pozos del desierto", icon: "chiseled_sandstone" },
  fossils: { label: "Fósiles", icon: "bone_block" },
  dripstone: { label: "Espeleotemas", icon: "pointed_dripstone" },
  azalea: { label: "Azaleas", icon: "flowering_azalea", what: "Señalan una cueva frondosa debajo." },
  glowstone: { label: "Piedra luminosa", icon: "glowstone" },
  nether_lava: { label: "Lava que cae en el Nether", icon: "lava_bucket" },
  nether_fire: { label: "Fuego del Nether", icon: "flint_and_steel" },
  nether_forest: { label: "Bosques del Nether", icon: "crimson_fungus" },
  chorus: { label: "Plantas de coro", icon: "chorus_flower" },
};

export type Section = "ores" | "rock" | "plants" | "places";
export const SECTIONS: { id: Section; label: string }[] = [
  { id: "ores", label: "Minerales" },
  { id: "plants", label: "Plantas" },
  { id: "places", label: "Rincones" },
  { id: "rock", label: "Tierra y roca" },
];
const PLANTS = new Set(["trees", "flowers", "grass", "sugar_cane", "pumpkins", "melons", "berries", "mushrooms", "cactus", "kelp", "coral", "azalea", "nether_forest", "chorus"]);

export const sectionOf = (id: string): Section => (/_ore$|ancient_debris$/.test(id) ? "ores" : id.includes(":") ? "rock" : PLANTS.has(id) ? "plants" : "places");
export const thingName = (names: GameNames, id: string) => (id.includes(":") ? gameName(names, "item", id) : (GROUPS[id]?.label ?? pretty(id)));
export const thingIcon = (id: string) => (id.includes(":") ? id : `minecraft:${GROUPS[id]?.icon ?? "grass_block"}`);

const SETS: Record<string, { label: string; icon: string }> = {
  villages: { label: "Aldeas", icon: "bell" },
  pillager_outposts: { label: "Puestos de saqueadores", icon: "crossbow" },
  desert_pyramids: { label: "Templos del desierto", icon: "chiseled_sandstone" },
  jungle_temples: { label: "Templos de la jungla", icon: "mossy_cobblestone" },
  igloos: { label: "Iglús", icon: "snow_block" },
  swamp_huts: { label: "Cabañas de bruja", icon: "cauldron" },
  woodland_mansions: { label: "Mansiones del bosque", icon: "dark_oak_log" },
  ocean_monuments: { label: "Monumentos oceánicos", icon: "prismarine_bricks" },
  ocean_ruins: { label: "Ruinas oceánicas", icon: "cracked_stone_bricks" },
  shipwrecks: { label: "Naufragios", icon: "oak_boat" },
  buried_treasures: { label: "Tesoros enterrados", icon: "heart_of_the_sea" },
  mineshafts: { label: "Minas abandonadas", icon: "rail" },
  strongholds: { label: "Fortalezas del portal", icon: "ender_eye" },
  ruined_portals: { label: "Portales en ruinas", icon: "crying_obsidian" },
  ancient_cities: { label: "Ciudades antiguas", icon: "sculk_shrieker" },
  trail_ruins: { label: "Ruinas del sendero", icon: "brush" },
  trial_chambers: { label: "Cámaras de pruebas", icon: "trial_key" },
  nether_complexes: { label: "Fortalezas y bastiones del Nether", icon: "nether_bricks" },
  nether_fossils: { label: "Fósiles del Nether", icon: "bone_block" },
  end_cities: { label: "Ciudades del End", icon: "purpur_block" },
  abandoned_camp: { label: "Campamentos abandonados", icon: "campfire" },
};
export const setName = (id: string) => SETS[id]?.label ?? pretty(id);
export const setIcon = (id: string) => `minecraft:${SETS[id]?.icon ?? "structure_block"}`;

export const mobName = (names: GameNames, id: string) => names[`entity.${id.replace(/[:/]/g, ".")}`] ?? pretty(id);
export const biomeName = (names: GameNames, id: string) => (id === EVERYWHERE ? "Todos los del mundo normal" : gameName(names, "biome", id));

export const PLACES: Record<BiomeInfo["place"], string> = { land: "En tierra", water: "En el agua", cave: "Bajo tierra", nether: "En el Nether", end: "En el End" };

/** Lo que separa, más o menos, una estructura de la siguiente. */
export function distanceText(zones: number | null, times: number): string {
  if (times <= 0) return "No aparecen";
  if (zones === null) return "En anillos alrededor del centro del mundo";
  const blocks = (zones * 16) / Math.sqrt(times);
  const round = blocks >= 1000 ? Math.round(blocks / 100) * 100 : blocks >= 200 ? Math.round(blocks / 50) * 50 : Math.max(16, Math.round(blocks / 10) * 10);
  return `Una cada ${round.toLocaleString(locale())} bloques, más o menos`;
}

// ─── Cambios ─────────────────────────────────────────────────────────────────

const without = <T>(map: Record<string, T>, key: string) => Object.fromEntries(Object.entries(map).filter(([k]) => k !== key));
const put = <T>(map: Record<string, T>, key: string, value: T, normal: boolean) => (normal ? without(map, key) : { ...map, [key]: value });

export const amountOf = (p: TerrainPlan, id: string): Amount => p.amounts[id] ?? { amount: 1, size: 1 };

/** Lo que vuelve a ser normal no se guarda. */
export function setAmount(p: TerrainPlan, id: string, part: Partial<Amount>): TerrainPlan {
  const next = { ...amountOf(p, id), ...part };
  return { ...p, amounts: put(p.amounts, id, next, next.amount === 1 && next.size === 1) };
}

export const structureId = (id: string) => (id.includes(":") ? id : `minecraft:${id}`);
export const timesOf = (p: TerrainPlan, id: string) => p.structures[structureId(id)] ?? 1;
export const setTimes = (p: TerrainPlan, id: string, times: number): TerrainPlan => ({ ...p, structures: put(p.structures, structureId(id), times, times === 1) });

export const changeOf = (p: TerrainPlan, id: string): BiomeChange => p.biomes[id] ?? NO_CHANGE;
const isPlain = (c: BiomeChange) => !c.weather && !Object.keys(c.colors).length && !Object.keys(c.mobs).length;
export const setBiome = (p: TerrainPlan, id: string, change: BiomeChange): TerrainPlan => ({ ...p, biomes: put(p.biomes, id, change, isPlain(change)) });

export function setColor(p: TerrainPlan, id: string, part: ColorPart, color: string | null): TerrainPlan {
  const c = changeOf(p, id);
  return setBiome(p, id, { ...c, colors: color ? { ...c.colors, [part]: color } : without(c.colors as Record<string, string>, part) });
}

/** Peso de partida de una criatura que no salía ahí. */
const START: Record<string, number> = { monster: 60, creature: 10, ambient: 10 };
export const startWeight = (land: Land, id: string) => START[land.mobs[id] ?? ""] ?? 10;

export interface MobRow {
  id: string;
  /** Peso sin cambios; `null` si no salía en ese bioma. */
  normal: number | null;
  times: number;
}

/** Las criaturas que ya cambian todos los biomas a la vez también cuentan aquí. */
export function mobRows(land: Land, p: TerrainPlan, biome: string): MobRow[] {
  const info = land.biomes.find((b) => b.id === biome);
  const change = changeOf(p, biome).mobs;
  const ids = new Set([...(biome === EVERYWHERE ? commonMobs(land) : Object.keys(info?.mobs ?? {})), ...Object.keys(change)]);
  return [...ids].map((id) => {
    const normal = biome === EVERYWHERE ? usualWeight(land, id) : (info?.mobs[id] ?? null);
    const base = normal ?? startWeight(land, id);
    return { id, normal, times: id in change ? change[id]! / base : 1 };
  });
}

const ordinary = (land: Land) => land.biomes.filter((b) => b.place !== "nether" && b.place !== "end");

/** Las que salen en al menos un tercio de los biomas del mundo normal. */
export function commonMobs(land: Land): string[] {
  const all = ordinary(land);
  const count = new Map<string, number>();
  for (const b of all) for (const id of Object.keys(b.mobs)) count.set(id, (count.get(id) ?? 0) + 1);
  return [...count].filter(([, n]) => n >= all.length / 3).map(([id]) => id);
}

function usualWeight(land: Land, id: string): number | null {
  const all = ordinary(land).flatMap((b) => (id in b.mobs ? [b.mobs[id]!] : []));
  return all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length) : null;
}

export function setMob(land: Land, p: TerrainPlan, biome: string, id: string, times: number | null): TerrainPlan {
  const c = changeOf(p, biome);
  const row = mobRows(land, p, biome).find((r) => r.id === id);
  if (times === null || (times === 1 && row?.normal != null)) return setBiome(p, biome, { ...c, mobs: without(c.mobs, id) });
  const base = row?.normal ?? startWeight(land, id);
  const weight = times <= 0 ? 0 : Math.min(1000, Math.max(1, Math.round(base * times)));
  return setBiome(p, biome, { ...c, mobs: { ...c.mobs, [id]: weight } });
}

// ─── Colores ─────────────────────────────────────────────────────────────────

export const COLOR_PARTS: { id: ColorPart; label: string }[] = [
  { id: "sky", label: "Cielo" },
  { id: "fog", label: "Horizonte" },
  { id: "grass", label: "Hierba" },
  { id: "foliage", label: "Hojas" },
  { id: "water", label: "Agua" },
];
const USUAL: Record<ColorPart, string> = { sky: "#78a7ff", fog: "#c0d8ff", grass: "#79c05a", foliage: "#59ae30", water: "#3f76e4" };

/** Los colores que se verán: los propios, los de todos, los del bioma o los de costumbre. */
export function shownColors(land: Land, p: TerrainPlan, biome: string): Record<ColorPart, string> {
  const info = land.biomes.find((b) => b.id === biome);
  const base = !info || info.place === "nether" || info.place === "end" ? {} : changeOf(p, EVERYWHERE).colors;
  return { ...USUAL, ...info?.colors, ...base, ...changeOf(p, biome).colors };
}

export const WEATHERS: { id: Weather; label: string }[] = [
  { id: "rain", label: "Llueve" },
  { id: "snow", label: "Nieva y se hiela" },
  { id: "dry", label: "Nunca llueve" },
];

// ─── Construcciones ──────────────────────────────────────────────────────────

export const BUILD_PLACES: { id: BuildPlace; label: string; what: string }[] = [
  { id: "land", label: "En la superficie", what: "Sobre el suelo, como una casa." },
  { id: "underground", label: "Bajo tierra", what: "Escondida, como una mazmorra." },
  { id: "seaFloor", label: "En el fondo del mar", what: "Como un naufragio." },
  { id: "sky", label: "En el cielo", what: "Flotando muy arriba." },
];
export const FREQUENCIES: { every: number; label: string }[] = [
  { every: 8, label: "Por todas partes" },
  { every: 16, label: "Muy común" },
  { every: 28, label: "Como las aldeas" },
  { every: 60, label: "Rara" },
  { every: 120, label: "Muy rara" },
];

const FITS: Record<BuildPlace, BiomeInfo["place"][]> = { land: ["land"], seaFloor: ["water"], underground: ["land", "water", "cave"], sky: ["land", "water", "cave"] };
export const biomesFor = (land: Land, place: BuildPlace) => land.biomes.filter((b) => FITS[place].includes(b.place));

export const locateCommand = (b: Pick<OwnBuild, "id">) => `/locate structure metta:${b.id}`;

export function buildWarnings(b: OwnBuild): string[] {
  const [w, h, d] = b.size;
  const out: string[] = [];
  if (b.every * 16 < Math.max(w, d) * 1.5) out.push("Con lo grande que es y lo a menudo que sale, algunas se tocarán.");
  if (b.place === "underground" && h > 60) out.push("Es alta para ir bajo tierra: puede asomar por arriba.");
  if (b.guards?.length === 0 && b.loot) out.push("Sin nadie que lo guarde, el botín será muy fácil de coger.");
  return out;
}

// ─── Resumen e ideas ─────────────────────────────────────────────────────────

export const changesIn = (p: TerrainPlan) => ({
  things: Object.keys(p.amounts).length,
  structures: Object.keys(p.structures).length,
  biomes: Object.keys(p.biomes).length,
  builds: p.builds.length,
});
export const isEmpty = (p: TerrainPlan) => Object.values(changesIn(p)).every((n) => !n);

export interface TerrainIdea {
  title: string;
  what: string;
  icon: string;
  apply: (land: Land, p: TerrainPlan) => TerrainPlan;
}

const amounts = (test: (id: string) => boolean, part: Partial<Amount>) => (land: Land, p: TerrainPlan) =>
  land.things.filter((t) => test(t.id)).reduce((q, t) => setAmount(q, t.id, t.vein ? part : { amount: part.amount ?? 1 }), p);
const isOre = (id: string) => sectionOf(id) === "ores";
const sets = (ids: string[], times: number) => (land: Land, p: TerrainPlan) => land.structures.filter((s) => ids.includes(s.id)).reduce((q, s) => setTimes(q, s.id, times), p);
const everywhere = (change: Partial<BiomeChange>) => (_: Land, p: TerrainPlan) => {
  const c = changeOf(p, EVERYWHERE);
  return setBiome(p, EVERYWHERE, { colors: { ...c.colors, ...change.colors }, weather: change.weather ?? c.weather, mobs: { ...c.mobs, ...change.mobs } });
};
const weights = (land: Land, pick: (id: string, kind: string) => number | null): Record<string, number> => {
  const present = new Set(ordinary(land).flatMap((b) => Object.keys(b.mobs)));
  return Object.fromEntries([...present].flatMap((id) => {
    const w = pick(id, land.mobs[id] ?? "");
    return w === null ? [] : [[id, w]];
  }));
};
const both = (...steps: TerrainIdea["apply"][]): TerrainIdea["apply"] => (land, p) => steps.reduce((q, s) => s(land, q), p);

export const IDEAS: TerrainIdea[] = [
  { title: "Bajo tierra rica", what: "El triple de todos los minerales.", icon: "diamond", apply: amounts(isOre, { amount: 3 }) },
  { title: "Gigavetas", what: "Vetas pocas pero enormes: encontrar una es una fiesta.", icon: "raw_iron_block", apply: amounts(isOre, { amount: 0.5, size: 5 }) },
  { title: "Cuesta arriba", what: "La mitad de minerales y muchas más mazmorras.", icon: "iron_sword", apply: both(amounts(isOre, { amount: 0.5 }), amounts((id) => id === "dungeons", { amount: 5 })) },
  { title: "Mundo de aventuras", what: "Aldeas, templos y ruinas mucho más juntos.", icon: "filled_map", apply: (land, p) => land.structures.filter((s) => !["strongholds", "nether_fossils", "buried_treasures"].includes(s.id)).reduce((q, s) => setTimes(q, s.id, 3), p) },
  { title: "A solas", what: "Sin aldeas ni ruinas. Solo quedan las fortalezas del portal.", icon: "oak_door", apply: (land, p) => land.structures.filter((s) => s.id !== "strongholds" && s.id !== "nether_complexes" && s.id !== "end_cities").reduce((q, s) => setTimes(q, s.id, 0), p) },
  { title: "Cazatesoros", what: "Naufragios, tesoros enterrados y ruinas por todas partes.", icon: "heart_of_the_sea", apply: sets(["buried_treasures", "shipwrecks", "ocean_ruins", "ruined_portals"], 5) },
  { title: "Selva total", what: "Árboles y hierba por cinco.", icon: "jungle_sapling", apply: amounts((id) => ["trees", "grass", "flowers"].includes(id), { amount: 5 }) },
  { title: "Tierra yerma", what: "Ni un árbol, ni hierba, ni lluvia. La madera, en las aldeas.", icon: "dead_bush", apply: both(amounts((id) => PLANTS.has(id) && !["kelp", "coral", "nether_forest", "chorus"].includes(id), { amount: 0 }), everywhere({ weather: "dry", colors: { grass: "#b5a66b", foliage: "#a08a4f", sky: "#d9b98a", fog: "#e6cfa5" } })) },
  { title: "Otoño", what: "Hojas naranjas, hierba dorada y cielo suave.", icon: "pumpkin", apply: everywhere({ colors: { foliage: "#d9772b", grass: "#b89a3c", sky: "#a9bfd6", fog: "#e7d9c3" } }) },
  { title: "Otro planeta", what: "Cielo rosa, hierba turquesa y agua violeta.", icon: "chorus_flower", apply: everywhere({ colors: { sky: "#f08ac0", fog: "#ffc9e3", grass: "#2fb8a6", foliage: "#8a4fd3", water: "#8b3fe0" } }) },
  { title: "Invierno eterno", what: "Nieva en todas partes y el agua se hiela.", icon: "snowball", apply: everywhere({ weather: "snow", colors: { sky: "#b9d3ea", fog: "#e8f1f8" } }) },
  { title: "Apocalipsis zombi", what: "De noche solo salen zombis, y muchos.", icon: "zombie_head", apply: (land, p) => everywhere({ mobs: weights(land, (id, kind) => (/:zombie$|zombie_villager|husk|drowned/.test(id) ? 200 : kind === "monster" ? 0 : null)) })(land, p) },
  { title: "Sin monstruos", what: "De noche no sale nadie por la superficie ni las cuevas.", icon: "white_bed", apply: (land, p) => everywhere({ mobs: weights(land, (_, kind) => (kind === "monster" ? 0 : null)) })(land, p) },
];
