import type { Land, Layer, NewWorld } from "../api/newWorld";

export const LANDS: { id: Land; label: string; what: string }[] = [
  { id: "normal", label: "Normal", what: "El de siempre, con todos sus biomas." },
  { id: "large", label: "Biomas enormes", what: "Cada bioma ocupa mucho más: viajes largos." },
  { id: "amplified", label: "Amplificado", what: "Montañas altísimas. Pide un equipo potente." },
  { id: "islands", label: "Islas flotantes", what: "Trozos de tierra en el aire, sin mar debajo." },
  { id: "flat", label: "Plano por capas", what: "Tú decides de qué está hecho, bloque a bloque." },
];

export const MODES = [
  { id: 0, label: "Supervivencia" },
  { id: 1, label: "Creativo" },
  { id: 2, label: "Aventura" },
];
export const DIFFICULTIES = [
  { id: 0, label: "Pacífico" },
  { id: 1, label: "Fácil" },
  { id: 2, label: "Normal" },
  { id: 3, label: "Difícil" },
];

/** Reglas que casi todo el mundo cambia al empezar. `off`: se activa quitando la regla. */
export const START_RULES: { legacy: string; modern: string; label: string; what: string; off?: boolean }[] = [
  { legacy: "keepInventory", modern: "minecraft:keep_inventory", label: "Conservar tus cosas al morir", what: "Reapareces con todo." },
  { legacy: "mobGriefing", modern: "minecraft:mob_griefing", label: "Las criaturas no rompen nada", what: "Ni creepers ni endermen estropean lo que construyes.", off: true },
  { legacy: "doDaylightCycle", modern: "minecraft:advance_time", label: "Siempre de día", what: "El sol no se mueve.", off: true },
  { legacy: "doMobSpawning", modern: "minecraft:spawn_mobs", label: "Sin criaturas", what: "Ni animales ni monstruos nuevos.", off: true },
  { legacy: "doWeatherCycle", modern: "minecraft:advance_weather", label: "Sin lluvia", what: "El tiempo no cambia.", off: true },
];

const layer = (text: string): Layer => ({ block: `minecraft:${text.split("*")[0]}`, height: Number(text.split("*")[1] ?? 1) });
const layers = (text: string) => text.split(" ").map(layer);
export const CLASSIC = layers("bedrock dirt*2 grass_block");
/** Todo lo que cabe del fondo al cielo. */
export const MAX_HEIGHT = 384;
export const BOTTOM = -64;

export const EMPTY_WORLD: NewWorld = {
  name: "Mundo nuevo", seed: "", mode: 0, difficulty: 2, hardcore: false, cheats: false, structures: true, bonusChest: false,
  land: "normal", biome: null, layers: CLASSIC, decorated: false, sea: null, stone: null, rules: [],
};

export interface WorldIdea {
  title: string;
  what: string;
  /** El objeto que lo dibuja. */
  icon: string;
  set: Partial<NewWorld>;
}

export const IDEAS: WorldIdea[] = [
  { title: "Para construir", what: "Plano, en creativo, de día y sin monstruos.", icon: "bricks", set: { land: "flat", layers: layers("bedrock stone*3 dirt*3 grass_block"), mode: 1, cheats: true, structures: false, rules: rules("Siempre de día", "Sin criaturas", "Sin lluvia") } },
  { title: "Taller de redstone", what: "Suelo liso y claro donde todo se ve bien.", icon: "redstone", set: { land: "flat", biome: "minecraft:desert", layers: layers("bedrock stone*3 sandstone*52"), mode: 1, cheats: true, structures: false, rules: rules("Siempre de día", "Sin criaturas", "Sin lluvia") } },
  { title: "El vacío", what: "Una plataforma y nada más. Para mapas y retos.", icon: "ender_eye", set: { land: "flat", biome: "minecraft:the_void", layers: [], decorated: true, mode: 1, cheats: true, structures: false } },
  { title: "Diluvio", what: "El agua cubre casi todo: solo asoman las montañas.", icon: "water_bucket", set: { land: "normal", sea: { level: 88, fluid: "water" }, bonusChest: true } },
  { title: "Mares de lava", what: "Donde había agua hay lava. Cuidado al nadar.", icon: "lava_bucket", set: { land: "normal", sea: { level: 63, fluid: "lava" }, difficulty: 3, bonusChest: true } },
  { title: "Sin una gota", what: "Los océanos están secos y se puede bajar al fondo.", icon: "dead_bush", set: { land: "normal", sea: { level: -64, fluid: "air" } } },
  { title: "Islas en el cielo", what: "Tierra flotando, con sus árboles y sus minas.", icon: "feather", set: { land: "islands", bonusChest: true } },
  { title: "Primavera eterna", what: "Cerezos en flor hasta donde alcanza la vista.", icon: "cherry_sapling", set: { land: "normal", biome: "minecraft:cherry_grove" } },
  { title: "Glaciación", what: "Nieve y hielo en todas partes, y poca comida.", icon: "ice", set: { land: "normal", biome: "minecraft:ice_spikes", difficulty: 3 } },
  { title: "Bajo la seta", what: "Solo islas de champiñones: sin monstruos de noche.", icon: "red_mushroom", set: { land: "normal", biome: "minecraft:mushroom_fields" } },
  { title: "Planeta de netherrack", what: "La roca es del Nether, y las cuevas arden bien.", icon: "netherrack", set: { land: "amplified", stone: "minecraft:netherrack" } },
  { title: "Un lago infinito", what: "Agua sobre arena, de lado a lado del mundo.", icon: "oak_boat", set: { land: "flat", biome: "minecraft:ocean", layers: layers("bedrock stone*20 sand*5 water*30"), structures: false, bonusChest: false } },
];

function rules(...labels: string[]) {
  return START_RULES.filter((r) => labels.includes(r.label)).map((r) => ({ legacy: r.legacy, modern: r.modern, value: !r.off }));
}

/** Aplica una idea sobre un mundo nuevo, sin arrastrar lo de la anterior. */
export const applyIdea = (now: NewWorld, idea: WorldIdea): NewWorld => ({ ...EMPTY_WORLD, seed: now.seed, ...idea.set, name: idea.title });

export const ideasFor = (lands: Land[], biomes: string[], items: Set<string>) =>
  IDEAS.filter((i) => (!i.set.land || lands.includes(i.set.land)) && (!i.set.biome || biomes.includes(i.set.biome)) && (i.set.layers ?? []).every((l) => items.has(l.block) || l.block === "minecraft:water"));

export const hasRule = (w: NewWorld, legacy: string) => w.rules.some((r) => r.legacy === legacy);
export function toggleRule(w: NewWorld, legacy: string): NewWorld {
  const info = START_RULES.find((r) => r.legacy === legacy);
  if (!info) return w;
  return { ...w, rules: hasRule(w, legacy) ? w.rules.filter((r) => r.legacy !== legacy) : [...w.rules, { legacy, modern: info.modern, value: !info.off }] };
}

export const totalHeight = (list: Layer[]) => list.reduce((n, l) => n + l.height, 0);
/** A qué altura se camina. */
export const surface = (list: Layer[]) => BOTTOM + totalHeight(list);

export function worldProblem(w: NewWorld): string | null {
  if (!w.name.trim()) return "Ponle un nombre.";
  if (w.land === "flat") {
    if (w.layers.some((l) => l.height < 1)) return "Cada capa necesita al menos un bloque de alto.";
    if (totalHeight(w.layers) > MAX_HEIGHT) return `Las capas suman ${totalHeight(w.layers)} bloques y solo caben ${MAX_HEIGHT}.`;
  }
  return null;
}

/** Avisa de lo que puede sorprender, sin impedir nada. */
export function worldWarnings(w: NewWorld): string[] {
  const out: string[] = [];
  const flat = w.land === "flat";
  if (flat && !w.layers.length && w.biome !== "minecraft:the_void") out.push("Sin capas no hay suelo: aparecerás cayendo. Elige el bioma del vacío con «Árboles y minerales» para tener una plataforma.");
  if (flat && w.layers.length > 0 && w.layers[0].block !== "minecraft:bedrock" && w.mode !== 1) out.push("Sin piedra base debajo se puede cavar hasta caer al vacío.");
  if (!flat && (w.sea || w.stone)) out.push("Minecraft avisará de que el terreno es experimental al entrar. Es normal: elige «¡Sé lo que estoy haciendo!».");
  if (!flat && w.sea?.fluid === "lava" && w.sea.level > 90) out.push("Con la lava tan alta casi no queda tierra donde aparecer.");
  if (w.land === "amplified") out.push("El amplificado necesita bastante memoria: 4 GB o más.");
  return out;
}

export function moveLayer(list: Layer[], from: number, by: number): Layer[] {
  const to = from + by;
  if (to < 0 || to >= list.length) return list;
  const out = [...list];
  [out[from], out[to]] = [out[to], out[from]];
  return out;
}
