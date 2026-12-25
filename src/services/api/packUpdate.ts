import { invoke } from "@tauri-apps/api/core";
import type { PackSummary, ProjectVersion } from "./content";

export interface PackState {
  installed: { name: string; version: string; projectId: string | null; versionId: string | null };
  /** De la más nueva a la más vieja. Vacío si Modrinth no conoce este modpack. */
  versions: ProjectVersion[];
}

export type PackAction = "add" | "replace" | "remove" | "keep" | "skip";

export interface PackPlan {
  pack: PackSummary;
  steps: { path: string; action: PackAction; disabled: boolean }[];
  downloadBytes: number;
}

/** `null` si la instancia no viene de un modpack de Modrinth. */
export const packState = (instancePath: string) => invoke<PackState | null>("pack_state", { instancePath });
/** Relaciona una instancia de antes con el `.mrpack` del que salió. */
export const packLink = (instancePath: string, pack: string) => invoke<void>("pack_link", { instancePath, pack });
export const packPlan = (instancePath: string, pack: string) => invoke<PackPlan>("pack_plan", { instancePath, pack });
export const packUpdate = (instancePath: string, pack: string) => invoke<PackSummary>("pack_update", { instancePath, pack });
