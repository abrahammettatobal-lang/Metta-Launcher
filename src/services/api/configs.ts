import { invoke } from "@tauri-apps/api/core";

export type SettingKind = "bool" | "int" | "float" | "text" | "list";

export interface Setting {
  section: string[];
  key: string;
  kind: SettingKind;
  value: string;
  list: string[];
  comment: string;
  default: string | null;
  min: number | null;
  max: number | null;
  options: string[];
  secret: boolean;
}

export interface ConfigFile {
  /** Desde la carpeta de la instancia. */
  path: string;
  world: string | null;
  /** Hay una copia de cómo estaba antes de tocarlo. */
  changed: boolean;
}

export interface ConfigContent {
  settings: Setting[];
  stamp: string;
}

export interface ConfigHit {
  path: string;
  index: number;
  section: string[];
  key: string;
  comment: string;
}

export const configFiles = (instancePath: string) => invoke<ConfigFile[]>("config_files", { instancePath });
export const configRead = (instancePath: string, file: string) => invoke<ConfigContent>("config_read", { instancePath, file });
export const configSave = (instancePath: string, file: string, stamp: string, changes: [number, string | string[]][]) =>
  invoke<ConfigContent>("config_save", { instancePath, file, stamp, changes });
export const configUndo = (instancePath: string, file: string) => invoke<void>("config_undo", { instancePath, file });
export const configSearch = (instancePath: string, text: string) => invoke<ConfigHit[]>("config_search", { instancePath, text });
