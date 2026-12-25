import { invoke } from "@tauri-apps/api/core";

export type RecipeKind = "shaped" | "shapeless" | "smelting" | "blasting" | "smoking" | "campfire" | "stonecutting" | "smithing" | "machine";

export interface Made {
  id: string;
  count: number;
  /** De 0 a 1; sin ella, sale siempre. */
  chance?: number;
}

export interface Recipe {
  kind: RecipeKind;
  result: string;
  count: number;
  width: number;
  /** Cada casilla, con lo que admite: identificadores o `#etiquetas`. */
  cells: string[][];
  time: number | null;
  /** Máquina de un mod: `create:mixing`. */
  station?: string;
  chance?: number;
  /** Lo demás que da una máquina. */
  also?: Made[];
  /** Líquidos que gasta: identificador o `#etiqueta`, y milicubos. */
  fluids?: { id: string; amount: number }[];
  /** Máquinas por las que pasa, en orden, y cuántas veces se repiten. */
  steps?: string[];
  loops?: number;
}

export interface EnchantmentInfo {
  id: string;
  maxLevel: number;
  anvilCost: number;
  excludes: string[];
  items: string[];
  treasure: boolean;
  curse: boolean;
}

export interface OreInfo {
  block: string;
  nether: boolean;
  /** `null` en cualquier bioma. */
  place: string | null;
  from: number;
  /** Bloques esperados por chunk en cada altura, desde `from`. */
  amount: number[];
}

export interface GameData {
  version: string;
  versions: string[];
  /** Objetos que existen en esta versión. */
  items: string[];
  recipes: Recipe[];
  tags: Record<string, string[]>;
  enchantments: EnchantmentInfo[];
  ores: OreInfo[];
}

export const gameData = (version: string | null) => invoke<GameData | null>("game_data", { version });
export const gameItems = (version: string | null, at: string | null = null) => invoke<string[]>("game_items", { version, at });

/** Lo del juego y lo que añaden los mods de una instancia. */
export interface ModGame {
  data: GameData;
  names: Record<string, string>;
  stations: Record<string, string>;
  /** Espacio de nombres → nombre del mod. */
  origins: Record<string, string>;
  mods: number;
}

/**
 * Con los mods de una instancia (por su identificador) o de un mundo (por su
 * carpeta). `null` si falta descargar esa versión del juego.
 */
export const modGameData = (at: string, version: string | null = null) => invoke<ModGame | null>("mod_game_data", { at, version });
