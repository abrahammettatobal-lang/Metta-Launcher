import { invoke } from "@tauri-apps/api/core";

export type Perk =
  | "home" | "back" | "spawn" | "hud" | "deathNote" | "magnet" | "xp" | "vision" | "step" | "reach"
  | "hearts" | "deaths" | "heads" | "endermen" | "silence" | "arms" | "kit" | "welcome";

export interface Perks {
  on: Perk[];
  magnet: number;
  kit: { item: string; count: number }[];
  welcome: string;
  /** Las que se quitaron y aún hay que deshacer en cada jugador. */
  undo: Perk[];
}

export const perksRead = (world: string, version: string) => invoke<{ perks: Perks; available: Perk[] }>("perks_read", { world, version });
export const perksSave = (world: string, version: string, perks: Perks) => invoke<Perks>("perks_save", { world, version, perks });
export const perksExport = (world: string, dest: string) => invoke<void>("perks_export", { world, dest });
