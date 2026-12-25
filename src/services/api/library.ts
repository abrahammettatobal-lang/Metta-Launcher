/** Biblioteca: organización, servidores, capturas, estadísticas, espacio y papelera. */
import { invoke } from "@tauri-apps/api/core";

export interface InstanceMeta {
  instanceId: string;
  favorite: boolean;
  groupName: string;
  notes: string;
  sortOrder: number;
}

export const emptyMeta = (instanceId: string): InstanceMeta => ({
  instanceId,
  favorite: false,
  groupName: "",
  notes: "",
  sortOrder: 0,
});

export const instanceMetaList = () => invoke<InstanceMeta[]>("instance_meta_list");
export const instanceMetaSave = (meta: InstanceMeta) => invoke<void>("instance_meta_save", { meta });

export interface RunningGame {
  instanceId: string;
  pid: number;
  startedAt: string;
}

export const runningGames = () => invoke<RunningGame[]>("running_games");

export interface SavedServer {
  name: string;
  address: string;
  icon: string | null;
  acceptTextures: boolean | null;
}

export interface ServerStatus {
  address: string;
  online: boolean;
  latencyMs: number | null;
  motd: string | null;
  version: string | null;
  protocol: number | null;
  playersOnline: number | null;
  playersMax: number | null;
  playerSample: string[];
  icon: string | null;
  error: string | null;
}

export const serversRead = (instancePath: string) => invoke<SavedServer[]>("servers_read", { instancePath });
export const serversWrite = (instancePath: string, servers: SavedServer[]) =>
  invoke<void>("servers_write", { instancePath, servers });
export const serverStatus = (address: string) => invoke<ServerStatus>("server_status", { address });

export interface Screenshot {
  instanceId: string;
  instanceName: string;
  instancePath: string;
  fileName: string;
  path: string;
  sizeBytes: number;
  takenAt: number;
  width: number | null;
  height: number | null;
}

export const screenshotsList = () => invoke<Screenshot[]>("screenshots_list");
export const screenshotDelete = (instancePath: string, fileName: string) =>
  invoke<void>("screenshot_delete", { instancePath, fileName });
export const screenshotExport = (instancePath: string, fileName: string, dest: string) =>
  invoke<void>("screenshot_export", { instancePath, fileName, dest });

export interface InstanceStats {
  instanceId: string;
  name: string | null;
  seconds: number;
  sessions: number;
  crashes: number;
  longestSeconds: number;
  lastPlayed: string | null;
}

export interface PlayStats {
  totalSeconds: number;
  weekSeconds: number;
  previousWeekSeconds: number;
  sessions: number;
  crashes: number;
  averageSeconds: number;
  longestSeconds: number;
  currentStreak: number;
  bestStreak: number;
  days: { date: string; seconds: number }[];
  hours: number[];
  weekdays: number[];
  instances: InstanceStats[];
}

export const playStats = (days: number, instanceId?: string) =>
  invoke<PlayStats>("play_stats", { days, instanceId: instanceId ?? null });

export interface StorageReport {
  total: number;
  /** Libre en ese disco, si el sistema lo dice. */
  free: number | null;
  slices: { key: string; label: string; bytes: number }[];
  instances: {
    id: string;
    name: string;
    total: number;
    mods: number;
    saves: number;
    screenshots: number;
    packs: number;
    logs: number;
  }[];
  cleanup: { key: string; label: string; detail: string; bytes: number; count: number }[];
}

export const storageReport = () => invoke<StorageReport>("storage_report");
export const storageClean = (keys: string[]) => invoke<number>("storage_clean", { keys });

export interface TrashItem {
  id: string;
  kind: string;
  name: string;
  original: string;
  deletedAt: string;
  sizeBytes: number;
}

export const trashList = () => invoke<TrashItem[]>("trash_list");
export const trashRestore = (id: string) => invoke<string>("trash_restore", { id });
export const trashPurge = (id: string) => invoke<void>("trash_purge", { id });
export const trashPurgeOld = (days: number) => invoke<number>("trash_purge_old", { days });
export const trashMove = (path: string, kind: string) => invoke<void>("trash_move", { path, kind });

export type OptionsMap = Record<string, string>;

export interface KeyNames {
  /** `key.jei.showRecipe` → «Ver receta». */
  names: Record<string, string>;
  /** Nombre de cada mod por su identificador. */
  mods: Record<string, string>;
}
export const keyNames = (at: string, ids: string[]) => invoke<KeyNames>("key_names", { at, ids });
/** Vuelven a las de fábrica la próxima vez que se abra el juego. */
export const keysReset = (instancePath: string, keys: string[]) => invoke<void>("keys_reset", { instancePath, keys });
export const optionsRead = (instancePath: string) => invoke<OptionsMap>("options_read", { instancePath });
export const optionsWrite = (instancePath: string, changes: [string, string][]) =>
  invoke<void>("options_write", { instancePath, changes });
export const optionsCopy = (fromPath: string, toPath: string, include: string[]) =>
  invoke<string[]>("options_copy", { fromPath, toPath, include });

export interface LogFile {
  fileName: string;
  kind: "log" | "crash" | "jvm";
  sizeBytes: number;
  modifiedAt: string;
}

export interface CrashSummary {
  description: string | null;
  exception: string | null;
  time: string | null;
}

export const logFilesList = (instancePath: string) => invoke<LogFile[]>("log_files_list", { instancePath });
export const logFileRead = (instancePath: string, kind: LogFile["kind"], fileName: string) =>
  invoke<string>("log_file_read", { instancePath, kind, fileName });
export const crashSummarize = (text: string) => invoke<CrashSummary>("crash_summarize", { text });
