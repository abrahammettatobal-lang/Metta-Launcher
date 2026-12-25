/** Qué se puede cambiar en una instancia para que vaya más fluida, y por qué. */
import type { OptionsMap } from "../api/library";
import type { InstanceRow } from "../bridge";
import { STARTER_MODS } from "../create/starterMods";
import { applyPreset, JVM_PRESETS, matchPreset } from "../minecraft/jvmPresets";
import { suggestedMemory } from "../minecraft/memory";
import { gigas } from "./signs";
import type { Signs } from "./signs";

/** Hasta dónde se quiere llegar. */
export type Goal = "nice" | "balanced" | "fast";

export interface InstalledMod {
  id: string;
  fileName: string;
  enabled: boolean;
}

export interface Facts {
  row: Pick<InstanceRow, "loaderType" | "minecraftVersion" | "minRamMb" | "maxRamMb" | "jvmArgs">;
  /** Vacío si el juego no se ha abierto nunca. */
  options: OptionsMap;
  mods: InstalledMod[];
  memoryMb: number | null;
  cores: number | null;
  java: number | null;
  /** Lo que contó el juego la última vez. */
  signs: Signs | null;
  shaders: boolean;
}

export type Change =
  | { kind: "options"; values: [string, string][] }
  | { kind: "row"; patch: Partial<Pick<InstanceRow, "minRamMb" | "maxRamMb" | "jvmArgs">> }
  | { kind: "install"; slug: string }
  | { kind: "disable"; fileName: string }
  | { kind: "shaders" };

export interface Improvement {
  id: string;
  title: string;
  why: string;
  /** 3, mucho; 1, algo. */
  gain: 1 | 2 | 3;
  /** Lo que se pierde a cambio. */
  cost?: string;
  /** Marcada de entrada. */
  on: boolean;
  change: Change;
}

export const GOALS: { id: Goal; label: string; description: string }[] = [
  { id: "nice", label: "Que se vea bien", description: "Solo quita lo que apenas se nota" },
  { id: "balanced", label: "Equilibrado", description: "Más fluido sin que parezca otro juego" },
  { id: "fast", label: "Lo más fluido", description: "Todo lo que se pueda quitar, fuera" },
];

/** Lo que suele aguantar un equipo así. La gráfica no se conoce, así que no se promete de más. */
export function suggestedGoal(memoryMb: number | null, cores: number | null): Goal {
  if ((memoryMb !== null && memoryMb < 7000) || (cores !== null && cores <= 4)) return "fast";
  if ((memoryMb ?? 0) >= 15000 && (cores ?? 0) >= 12) return "nice";
  return "balanced";
}

interface OptionRule {
  key: string;
  title: (from: string, to: string) => string;
  why: string | ((from: string) => string);
  cost?: string;
  gain: 1 | 2 | 3;
  /** De más ligero a más pesado; los números se comparan solos. */
  order?: string[];
  /** Mayor número, más ligero. */
  reverse?: boolean;
  target: Record<Goal, string | null>;
}

const OPTIONS: OptionRule[] = [
  {
    key: "renderDistance",
    title: (from, to) => `Ver ${to} chunks de lejos en vez de ${from}`,
    why: "Es lo que más pesa: el doble de distancia son cuatro veces más mundo que dibujar.",
    cost: "La niebla empieza más cerca.",
    gain: 3,
    target: { nice: "16", balanced: "12", fast: "7" },
  },
  {
    key: "simulationDistance",
    title: (from, to) => `Mover el mundo hasta ${to} chunks en vez de ${from}`,
    why: "Los animales, los cultivos y las máquinas de más lejos se quedan quietos y el procesador descansa.",
    cost: "Las granjas lejanas se paran.",
    gain: 2,
    target: { nice: "10", balanced: "8", fast: "5" },
  },
  {
    key: "graphicsMode",
    title: (_, to) => (to === "0" ? "Gráficos rápidos" : "Gráficos detallados en vez de fabulosos"),
    why: (from) =>
      from === "2"
        ? "El modo fabuloso dibuja cada escena varias veces para mezclar agua, cristales y nubes."
        : "Las hojas dejan de ser transparentes: muchas menos caras que dibujar en los bosques.",
    gain: 2,
    target: { nice: "1", balanced: "1", fast: "0" },
  },
  {
    key: "fancyGraphics",
    title: () => "Gráficos rápidos",
    why: "Las hojas dejan de ser transparentes: muchas menos caras que dibujar en los bosques.",
    cost: "Los árboles se ven más macizos.",
    gain: 2,
    order: ["false", "true"],
    target: { nice: null, balanced: null, fast: "false" },
  },
  {
    key: "renderClouds",
    title: (_, to) => (to === '"false"' ? "Quitar las nubes" : "Nubes planas"),
    why: "Las nubes con volumen se redibujan en cada fotograma.",
    gain: 1,
    order: ['"false"', '"fast"', '"true"'],
    target: { nice: null, balanced: '"fast"', fast: '"false"' },
  },
  {
    key: "particles",
    title: (_, to) => (to === "2" ? "Partículas al mínimo" : "Menos partículas"),
    why: "Explosiones, lluvia y pociones dejan de dar tirones.",
    gain: 1,
    reverse: true,
    target: { nice: null, balanced: "1", fast: "2" },
  },
  {
    key: "entityShadows",
    title: () => "Quitar la sombra de las criaturas",
    why: "Se nota en granjas y sitios con muchos animales.",
    gain: 1,
    order: ["false", "true"],
    target: { nice: null, balanced: null, fast: "false" },
  },
  {
    key: "entityDistanceScaling",
    title: () => "Dibujar menos criaturas a lo lejos",
    why: "Las criaturas cuestan más que los bloques, sobre todo si hay muchas.",
    cost: "Aparecen cuando ya estás más cerca.",
    gain: 1,
    target: { nice: null, balanced: "1.0", fast: "0.5" },
  },
  {
    key: "biomeBlendRadius",
    title: () => "Mezclar menos los colores de los biomas",
    why: "Cada chunk nuevo se prepara antes, así que hay menos tirones al volar o ir en barca.",
    gain: 1,
    target: { nice: "3", balanced: "2", fast: "0" },
  },
  {
    key: "enableVsync",
    title: () => "Quitar la sincronización vertical",
    why: "El juego deja de esperar a la pantalla: el ratón responde antes y los FPS no caen a la mitad de golpe.",
    cost: "La imagen puede cortarse al girar deprisa.",
    gain: 1,
    order: ["false", "true"],
    target: { nice: null, balanced: null, fast: "false" },
  },
];

/** El valor actual pesa más que el que se propone. */
function heavier(rule: OptionRule, now: string, target: string): boolean {
  if (rule.order) return rule.order.indexOf(now) > rule.order.indexOf(target) && rule.order.includes(now);
  const [a, b] = [Number(now), Number(target)];
  if (!Number.isFinite(a) || now === "") return false;
  return rule.reverse ? a < b : a > b;
}

function optionPlan(facts: Facts, goal: Goal): Improvement[] {
  const out: Improvement[] = [];
  for (const rule of OPTIONS) {
    const [now, target] = [facts.options[rule.key], rule.target[goal]];
    if (now === undefined || target === null || !heavier(rule, now, target)) continue;
    out.push({
      id: `option:${rule.key}`,
      title: rule.title(now, target),
      why: typeof rule.why === "string" ? rule.why : rule.why(now),
      cost: rule.cost,
      gain: rule.gain,
      on: true,
      change: { kind: "options", values: [[rule.key, target]] },
    });
  }
  return out;
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Otros nombres con los que un mod se llama a sí mismo. */
const ALIASES: Record<string, string[]> = { "ferrite-core": ["ferritecore"], embeddium: ["rubidium", "sodium"], sodium: ["embeddium", "rubidium"] };
const has = (mods: InstalledMod[], ...ids: string[]) =>
  mods.find((m) => ids.some((id) => plain(m.id) === plain(id) || (!m.id && plain(m.fileName).startsWith(plain(id)))));

function modPlan(facts: Facts): Improvement[] {
  const loader = facts.row.loaderType;
  const optifine = facts.mods.find((m) => m.enabled && plain(m.id || m.fileName).includes("optifine"));
  return STARTER_MODS.filter((m) => m.group === "rendimiento" && m.loaders.includes(loader))
    .filter((m) => !has(facts.mods, m.slug, ...(ALIASES[m.slug] ?? [])))
    // OptiFine y Sodium tocan lo mismo: juntos, el juego no arranca.
    .filter((m) => !(optifine && ["sodium", "embeddium", "immediatelyfast"].includes(m.slug)))
    .map((m) => ({
      id: `mod:${m.slug}`,
      title: `Instalar ${m.name}`,
      why: m.what,
      gain: ["sodium", "embeddium"].includes(m.slug) ? 3 : ["lithium", "ferrite-core", "entityculling"].includes(m.slug) ? 2 : 1,
      on: !!m.recommended,
      change: { kind: "install", slug: m.slug },
    }));
}

function memoryPlan({ row, memoryMb, signs, mods, java }: Facts): Improvement[] {
  const out: Improvement[] = [];
  const modded = mods.length > 0;
  const good = suggestedMemory(memoryMb, modded);
  const room = memoryMb ? Math.floor((memoryMb * 0.6) / 512) * 512 : 8192;
  if (signs?.outOfMemory && row.maxRamMb < room) {
    const more = Math.min(room, Math.max(good, row.maxRamMb + 2048));
    out.push({ id: "memory", title: `Dar ${gigas(more)} de memoria al juego`, why: `La última vez se quedó sin memoria con ${gigas(row.maxRamMb)}.`, gain: 3, on: true, change: { kind: "row", patch: { maxRamMb: more, minRamMb: Math.min(row.minRamMb, more) } } });
  } else if (row.maxRamMb < Math.min(good, modded ? 4096 : 2048)) {
    out.push({ id: "memory", title: `Dar ${gigas(good)} de memoria al juego`, why: `Con ${gigas(row.maxRamMb)} tiene que parar a limpiar cada poco, y eso son tirones.`, gain: 3, on: true, change: { kind: "row", patch: { maxRamMb: good, minRamMb: Math.min(row.minRamMb, good) } } });
  } else if (memoryMb && row.maxRamMb > memoryMb * 0.75) {
    out.push({ id: "memory", title: `Bajar la memoria del juego a ${gigas(good)}`, why: `Tiene ${gigas(row.maxRamMb)} de los ${gigas(memoryMb)} del equipo. Al sistema no le queda sitio y empieza a usar el disco.`, gain: 3, on: true, change: { kind: "row", patch: { maxRamMb: good, minRamMb: Math.min(row.minRamMb, good) } } });
  }
  const current = matchPreset(row.jvmArgs);
  const small = memoryMb !== null && memoryMb <= 4200;
  const wanted = JVM_PRESETS.find((p) => p.id === (small ? "low" : "g1"))!;
  // Un preset elegido a mano no se toca: puede tener su motivo.
  if (current?.id === "none" && (modded || small) && (java === null || java >= wanted.minJava))
    out.push({
      id: "java",
      title: small ? "Java en modo de poca memoria" : "Pausas de limpieza más cortas",
      why: small ? "Java gasta menos y deja más para el sistema." : "Con mods, Java limpia la memoria a menudo. Así lo hace en ratos más cortos, que se notan menos.",
      gain: small ? 2 : 1,
      on: true,
      change: { kind: "row", patch: { jvmArgs: applyPreset(row.jvmArgs, wanted) } },
    });
  return out;
}

export interface Plan {
  improvements: Improvement[];
  /** Cosas que conviene saber y no se arreglan con un clic. */
  notes: string[];
}

export function makePlan(facts: Facts, goal: Goal): Plan {
  const { mods, signs, row } = facts;
  const notes: string[] = [];
  const list = [...optionPlan(facts, goal), ...memoryPlan(facts), ...modPlan(facts)];
  const optifine = mods.find((m) => m.enabled && plain(m.id || m.fileName).includes("optifine"));
  const sodium = has(mods.filter((m) => m.enabled), "sodium", "embeddium", "rubidium");
  if (optifine && sodium)
    list.push({ id: "optifine", title: "Desactivar OptiFine", why: "Hace lo mismo que Sodium y chocan: juntos el juego falla o va peor.", gain: 3, on: true, change: { kind: "disable", fileName: optifine.fileName } });
  if (facts.shaders)
    list.push({ id: "shaders", title: "Apagar los shaders", why: "Suelen quitar más de la mitad de los FPS. Los puedes volver a encender cuando quieras.", cost: "Se pierden sus luces y sombras.", gain: 3, on: goal === "fast", change: { kind: "shaders" } });
  if (!("renderDistance" in facts.options)) notes.push("Abre el juego una vez: hasta entonces no hay ajustes de imagen que revisar.");
  if (row.loaderType === "vanilla") notes.push("Esta instancia no admite mods. Con una de Fabric podrías instalar Sodium, que es lo que más FPS da.");
  if (signs && signs.behind >= 5 && !list.some((i) => i.id === "option:simulationDistance"))
    notes.push(`En la última partida el mundo se atrasó ${signs.behind} veces. Suele ser por granjas con muchas criaturas o tolvas: divídelas o aléjalas.`);
  list.sort((a, b) => Number(b.on) - Number(a.on) || b.gain - a.gain);
  return { improvements: list, notes };
}
