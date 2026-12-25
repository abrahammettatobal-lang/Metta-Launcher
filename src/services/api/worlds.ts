import { invoke } from "@tauri-apps/api/core";

export interface WorldInfo {
  folder: string;
  name: string;
  path: string;
  iconPath: string | null;
  sizeBytes: number;
  lastPlayed: number | null;
  gameMode: string | null;
  difficulty: string | null;
  hardcore: boolean;
  cheats: boolean;
  version: string | null;
  /** Texto: no cabe con exactitud en un número de JavaScript. */
  seed: string | null;
  daysPlayed: number | null;
  datapackCount: number;
  damaged: boolean;
  recoverable: boolean;
}

export interface WorldBackup {
  path: string;
  fileName: string;
  world: string;
  sizeBytes: number;
  createdAt: string;
  /** La hizo Metta sola antes de jugar; se borran las más viejas. */
  auto: boolean;
}

export interface DatapackInfo {
  fileName: string;
  description: string | null;
  packFormat: number | null;
  enabled: boolean;
  sizeBytes: number;
  isFolder: boolean;
}

export const worldsList = (instancePath: string) => invoke<WorldInfo[]>("worlds_list", { instancePath });

export const worldRename = (instancePath: string, folder: string, name: string) =>
  invoke<void>("world_rename", { instancePath, folder, name });

export const worldRecover = (instancePath: string, folder: string) =>
  invoke<void>("world_recover", { instancePath, folder });

export const worldCopy = (instancePath: string, folder: string, targetPath: string) =>
  invoke<string>("world_copy", { instancePath, folder, targetPath });

export const worldDelete = (instancePath: string, folder: string) =>
  invoke<void>("world_delete", { instancePath, folder });

export const worldBackup = (instancePath: string, folder: string) =>
  invoke<WorldBackup>("world_backup", { instancePath, folder });

export const worldBackups = (instancePath: string) => invoke<WorldBackup[]>("world_backups", { instancePath });

export const worldBackupRestore = (instancePath: string, fileName: string) =>
  invoke<string>("world_backup_restore", { instancePath, fileName });

export const worldBackupDelete = (instancePath: string, fileName: string) =>
  invoke<void>("world_backup_delete", { instancePath, fileName });

export const worldImport = (instancePath: string, zipPath: string) =>
  invoke<string>("world_import", { instancePath, zipPath });

export const worldExport = (instancePath: string, folder: string, dest: string) =>
  invoke<void>("world_export", { instancePath, folder, dest });

/** Lleva las copias de una instancia a la otra carpeta, si se ha elegido una. */
export const backupsMirror = (instancePath: string) => invoke<{ enabled: boolean; copied: number }>("backups_mirror", { instancePath });
export const backupsMirrorCheck = (dir: string) => invoke<void>("backups_mirror_check", { dir });

export const worldsAutoBackup = (instancePath: string, keep: number) =>
  invoke<number>("worlds_auto_backup", { instancePath, keep });

export const datapacksList = (instancePath: string, folder: string) =>
  invoke<DatapackInfo[]>("datapacks_list", { instancePath, folder });

export const datapackAdd = (instancePath: string, folder: string, source: string) =>
  invoke<void>("datapack_add", { instancePath, folder, source });

export const datapackRemove = (instancePath: string, folder: string, fileName: string) =>
  invoke<void>("datapack_remove", { instancePath, folder, fileName });

export interface WorldRules {
  /** Nombres nuevos (`minecraft:keep_inventory`) en vez de `keepInventory`. */
  modern: boolean;
  rules: Record<string, string>;
  gameMode: number | null;
  difficulty: number | null;
  hardcore: boolean | null;
  cheats: boolean | null;
}

export interface RuleChanges {
  rules: Record<string, string>;
  gameMode: number | null;
  difficulty: number | null;
  hardcore: boolean | null;
  cheats: boolean | null;
}

export const worldRules = (instancePath: string, folder: string) =>
  invoke<WorldRules>("world_rules", { instancePath, folder });
export const worldRulesSave = (instancePath: string, folder: string, changes: RuleChanges) =>
  invoke<void>("world_rules_save", { instancePath, folder, changes });
