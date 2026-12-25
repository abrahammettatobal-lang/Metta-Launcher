import { invoke } from "@tauri-apps/api/core";

export interface Advancement {
  /** `story/mine_diamond` */
  id: string;
  parent: string | null;
  title: string;
  description: string;
  icon: string;
  frame: string;
  hidden: boolean;
  /** Hay que cumplir algo de cada grupo. */
  needs: string[][];
}

export interface Reached {
  done: boolean;
  date: string | null;
  got: string[];
}

export interface PlayerProgress {
  uuid: string;
  name: string | null;
  advancements: Record<string, Reached>;
  stats: Record<string, Record<string, number>>;
}

export interface WorldProgress {
  advancements: Advancement[];
  players: PlayerProgress[];
}

export const worldProgress = (world: string, version: string | null) => invoke<WorldProgress>("world_progress", { world, version });
