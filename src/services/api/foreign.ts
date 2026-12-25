/** Instancias de otros launchers instalados en el equipo. */
import { invoke } from "@tauri-apps/api/core";
import type { InstanceRow } from "../bridge";

export interface ForeignInstance {
  launcher: string;
  name: string;
  gameDir: string;
  minecraftVersion: string;
  loaderType: string;
  loaderVersion: string;
  /** Motivo por el que no se puede importar. */
  warning: string | null;
  worlds: number;
  mods: number;
}

export const foreignDetect = () => invoke<ForeignInstance[]>("foreign_detect");
export const foreignInspect = (path: string) => invoke<ForeignInstance[]>("foreign_inspect", { path });
export const foreignImport = (instance: ForeignInstance, minRamMb: number, maxRamMb: number) =>
  invoke<{ row: InstanceRow; skippedLinks: number }>("foreign_import", { instance, minRamMb, maxRamMb });
