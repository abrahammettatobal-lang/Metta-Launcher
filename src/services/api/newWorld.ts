import { invoke } from "@tauri-apps/api/core";

export type Land = "normal" | "large" | "amplified" | "islands" | "flat";

export interface Layer {
  block: string;
  height: number;
}

export interface NewWorld {
  name: string;
  /** Un número o un texto; vacío, al azar. */
  seed: string;
  /** 0 supervivencia, 1 creativo, 2 aventura. */
  mode: number;
  difficulty: number;
  hardcore: boolean;
  cheats: boolean;
  structures: boolean;
  bonusChest: boolean;
  land: Land;
  biome: string | null;
  /** De abajo arriba. */
  layers: Layer[];
  decorated: boolean;
  sea: { level: number; fluid: "water" | "lava" | "air" } | null;
  stone: string | null;
  rules: { legacy: string; modern: string; value: boolean }[];
}

export const newWorldChoices = (version: string) => invoke<{ biomes: string[]; lands: Land[] }>("world_new_choices", { version });
/** Devuelve la carpeta del mundo. */
export const newWorld = (instancePath: string, version: string, world: NewWorld) => invoke<string>("world_new", { instancePath, version, world });
