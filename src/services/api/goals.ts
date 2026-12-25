import { invoke } from "@tauri-apps/api/core";

export type GoalKind =
  | "have" | "use" | "mine" | "craft" | "fish" | "trade" | "kill" | "tame" | "breed"
  | "visit" | "dimension" | "stat" | "sleep" | "raid" | "height" | "depth";
export type GoalFrame = "task" | "goal" | "challenge";

export interface Prize {
  id: string;
  count: number;
}

export interface Goal {
  /** No cambia al editarlo, para no perder lo ya conseguido. */
  id: string;
  title: string;
  text: string;
  icon: string;
  frame: GoalFrame;
  /** Reto del que sale; `null` si sale del principio. */
  after: string | null;
  kind: GoalKind;
  targets: string[];
  /** Basta con uno de ellos. */
  any: boolean;
  amount: number;
  hidden: boolean;
  xp: number;
  prizes: Prize[];
}

export interface Goals {
  title: string;
  icon: string;
  list: Goal[];
}

export interface GoalsView {
  goals: Goals;
  biomes: string[];
  /** Cuántos jugadores han conseguido cada reto. */
  done: Record<string, number>;
}

export const goalsRead = (world: string, version: string) => invoke<GoalsView>("goals_read", { world, version });
export const goalsSave = (world: string, version: string, goals: Goals) => invoke<void>("goals_save", { world, version, goals });
export const goalsExport = (world: string, dest: string) => invoke<void>("goals_export", { world, dest });
