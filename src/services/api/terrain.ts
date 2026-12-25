import { invoke } from "@tauri-apps/api/core";

export interface Amount {
  /** Cuántas veces más; 1 lo deja igual y 0 lo quita. */
  amount: number;
  size: number;
}

export type Weather = "rain" | "snow" | "dry";
export type ColorPart = "grass" | "foliage" | "water" | "sky" | "fog";
export type Colors = Partial<Record<ColorPart, string>>;

export interface BiomeChange {
  colors: Colors;
  weather: Weather | null;
  /** Lo a menudo que sale cada criatura; 0 la quita. */
  mobs: Record<string, number>;
}

export type BuildPlace = "land" | "seaFloor" | "underground" | "sky";

export interface OwnBuild {
  id: string;
  name: string;
  size: [number, number, number];
  chests: number;
  place: BuildPlace;
  /** Vacío: todos los que encajen. */
  biomes: string[];
  every: number;
  sink: number;
  fit: boolean;
  clear: boolean;
  loot: string | null;
  /** `null`: los de siempre. */
  guards: { id: string; weight: number }[] | null;
}

export interface TerrainPlan {
  amounts: Record<string, Amount>;
  structures: Record<string, number>;
  /** «*» son todos los del mundo normal. */
  biomes: Record<string, BiomeChange>;
  builds: OwnBuild[];
}

export type BiomePlace = "land" | "water" | "cave" | "nether" | "end";

export interface BiomeInfo {
  id: string;
  place: BiomePlace;
  colors: Colors;
  weather: Weather;
  mobs: Record<string, number>;
}

export interface Land {
  things: { id: string; vein: number }[];
  /** `distance`: zonas de 16 bloques entre una y otra; `null` si van en anillos. */
  structures: { id: string; distance: number | null }[];
  biomes: BiomeInfo[];
  /** Criatura → clase. */
  mobs: Record<string, string>;
  loot: string[];
  plan: TerrainPlan;
}

export const terrainRead = (world: string, version: string) => invoke<Land>("terrain_read", { world, version });
export const terrainSave = (world: string, version: string, plan: TerrainPlan) => invoke<void>("terrain_save", { world, version, plan });
export const terrainAddBuild = (world: string, version: string, instancePath: string, file: string) => invoke<OwnBuild>("terrain_add_build", { world, version, instancePath, file });
export const terrainExport = (world: string, dest: string) => invoke<void>("terrain_export", { world, dest });
export const terrainCopy = (from: string, world: string, version: string) => invoke<TerrainPlan>("terrain_copy", { from, world, version });
/** Carpetas de los mundos de esa instancia con el terreno cambiado. */
export const terrainWorlds = (instancePath: string) => invoke<string[]>("terrain_worlds", { instancePath });
