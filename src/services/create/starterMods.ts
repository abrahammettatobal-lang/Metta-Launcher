import { modrinthInstall, modrinthVersions } from "../api/content";
import type { LoaderType } from "../bridge";

/** Mods de Modrinth que casi todo el mundo acaba instalando, con lo que hace cada uno. */
export interface StarterMod {
  slug: string;
  name: string;
  what: string;
  group: "rendimiento" | "comodidad" | "aspecto";
  loaders: LoaderType[];
  /** Marcado de entrada. */
  recommended?: boolean;
}

const ALL: LoaderType[] = ["fabric", "forge", "neoforge"];
const MODERN: LoaderType[] = ["fabric", "neoforge"];

export const STARTER_MODS: StarterMod[] = [
  { slug: "sodium", name: "Sodium", what: "Multiplica los FPS cambiando cómo se dibuja el mundo.", group: "rendimiento", loaders: MODERN, recommended: true },
  { slug: "lithium", name: "Lithium", what: "Acelera criaturas, bloques y física sin cambiar cómo se comportan.", group: "rendimiento", loaders: MODERN, recommended: true },
  { slug: "ferrite-core", name: "FerriteCore", what: "Reduce la memoria que usa el juego.", group: "rendimiento", loaders: ALL, recommended: true },
  { slug: "entityculling", name: "Entity Culling", what: "No dibuja lo que queda escondido detrás de una pared.", group: "rendimiento", loaders: ALL, recommended: true },
  { slug: "immediatelyfast", name: "ImmediatelyFast", what: "Hace más ligeros los menús, los textos y los mapas.", group: "rendimiento", loaders: MODERN, recommended: true },
  { slug: "embeddium", name: "Embeddium", what: "La alternativa a Sodium para Forge.", group: "rendimiento", loaders: ["forge"], recommended: true },
  { slug: "modernfix", name: "ModernFix", what: "Arranca antes y gasta menos memoria con muchos mods.", group: "rendimiento", loaders: ALL },
  { slug: "modmenu", name: "Mod Menu", what: "Añade un botón para ver y configurar tus mods.", group: "comodidad", loaders: ["fabric"], recommended: true },
  { slug: "jei", name: "Just Enough Items", what: "Enseña las recetas de cualquier objeto.", group: "comodidad", loaders: ALL },
  { slug: "jade", name: "Jade", what: "Dice qué bloque o criatura estás mirando.", group: "comodidad", loaders: ALL },
  { slug: "appleskin", name: "AppleSkin", what: "Muestra cuánta hambre y saturación da cada comida.", group: "comodidad", loaders: ALL },
  { slug: "mouse-tweaks", name: "Mouse Tweaks", what: "Mueve objetos arrastrando y con la rueda del ratón.", group: "comodidad", loaders: ALL },
  { slug: "xaeros-minimap", name: "Xaero's Minimap", what: "Minimapa en una esquina, con puntos de referencia.", group: "comodidad", loaders: ALL },
  { slug: "simple-voice-chat", name: "Simple Voice Chat", what: "Habla con quien tengas cerca, si el servidor también lo tiene.", group: "comodidad", loaders: ALL },
  { slug: "iris", name: "Iris", what: "Permite usar shaders junto con Sodium.", group: "aspecto", loaders: MODERN },
  { slug: "continuity", name: "Continuity", what: "Une las texturas de cristales y estanterías contiguas.", group: "aspecto", loaders: ["fabric"] },
  { slug: "lambdynamiclights", name: "LambDynamicLights", what: "La antorcha ilumina en la mano, sin colocarla.", group: "aspecto", loaders: ["fabric"] },
  { slug: "not-enough-animations", name: "Not Enough Animations", what: "Los demás jugadores comen, reman y leen mapas de verdad.", group: "aspecto", loaders: ALL },
];

export const starterModsFor = (loader: LoaderType) => STARTER_MODS.filter((m) => m.loaders.includes(loader));

export interface StarterResult {
  installed: string[];
  /** Sin versión para este Minecraft, o que fallaron al descargar. */
  skipped: string[];
}

/** Instala los elegidos uno a uno: comparten dependencias y no deben pisarse. */
export async function installStarterMods(
  target: { instancePath: string; loader: LoaderType; gameVersion: string },
  slugs: string[],
  onStep: (name: string, done: number, total: number) => void = () => {},
): Promise<StarterResult> {
  const result: StarterResult = { installed: [], skipped: [] };
  const mods = STARTER_MODS.filter((m) => slugs.includes(m.slug) && m.loaders.includes(target.loader));
  for (const [i, mod] of mods.entries()) {
    onStep(mod.name, i, mods.length);
    try {
      const versions = await modrinthVersions(mod.slug, target.loader, target.gameVersion);
      const best = versions.find((v) => v.versionType === "release") ?? versions[0];
      if (!best) {
        result.skipped.push(mod.name);
        continue;
      }
      await modrinthInstall({ ...target, kind: "mod", versionId: best.id });
      result.installed.push(mod.name);
    } catch (e) {
      console.warn(`[Metta] ${mod.name}:`, e);
      result.skipped.push(mod.name);
    }
  }
  return result;
}

/** Nombre para la instancia nueva, sin repetir los que ya hay. */
export function suggestName(loader: LoaderType, version: string, taken: string[]): string {
  const label = { vanilla: "Minecraft", fabric: "Fabric", forge: "Forge", neoforge: "NeoForge", custom: "Modificado" }[loader];
  const base = `${label} ${version}`.trim();
  const used = new Set(taken.map((t) => t.trim().toLowerCase()));
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base} (${n})`;
    if (!used.has(name.toLowerCase())) return name;
  }
}
