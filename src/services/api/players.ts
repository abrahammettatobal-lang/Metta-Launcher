import { invoke } from "@tauri-apps/api/core";

export interface GameItem {
  /** 0–8 barra rápida, 9–35 mochila, 100–103 armadura, -106 mano izquierda. */
  slot: number;
  id: string;
  count: number;
  damage: number;
  name: string | null;
  enchantments: [string, number][];
}

export interface PlayerData {
  /** `null`: quien juega a solas en un mundo antiguo. */
  uuid: string | null;
  name: string | null;
  owner: boolean;
  health: number;
  food: number;
  level: number;
  gameMode: number;
  position: [number, number, number];
  dimension: string;
  death: [[number, number, number], string] | null;
  inventory: GameItem[];
  ender: GameItem[];
  /** `false` en mundos muy antiguos: no se les pueden añadir objetos. */
  editable: boolean;
}

export interface PlayerChanges {
  health?: number;
  food?: number;
  level?: number;
  gameMode?: number;
  place?: { x: number; y: number; z: number; dimension: string };
  clearEffects?: boolean;
  remove?: number[];
  removeEnder?: number[];
  repair?: number[];
  give?: { id: string; count: number }[];
}

export const playersList = (world: string) => invoke<PlayerData[]>("players_list", { world });
export const playerEdit = (world: string, uuid: string | null, changes: PlayerChanges) =>
  invoke<void>("player_edit", { world, uuid, changes });
export const playerInBackup = (instancePath: string, fileName: string, uuid: string | null) =>
  invoke<PlayerData>("player_in_backup", { instancePath, fileName, uuid });
export const playerRestore = (world: string, instancePath: string, fileName: string, uuid: string | null) =>
  invoke<void>("player_restore", { world, instancePath, fileName, uuid });
