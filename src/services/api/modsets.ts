/** Conjuntos de mods de una instancia: qué mods están encendidos, con un nombre. */
import { invoke } from "@tauri-apps/api/core";

export interface ModSet {
  name: string;
  on: number;
  active: boolean;
  turnOn: string[];
  turnOff: string[];
  missing: string[];
}

export const modsetsList = (instancePath: string) => invoke<ModSet[]>("modsets_list", { instancePath });
export const modsetSave = (instancePath: string, name: string) => invoke<ModSet[]>("modset_save", { instancePath, name });
export const modsetUse = (instancePath: string, name: string) => invoke<ModSet[]>("modset_use", { instancePath, name });
export const modsetDelete = (instancePath: string, name: string) => invoke<ModSet[]>("modset_delete", { instancePath, name });
