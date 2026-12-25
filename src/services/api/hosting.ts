import type { InstallReport, UpdateInfo } from "./content";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { WorldRules } from "./worlds";

export type HostKind = "vanilla" | "paper" | ModKind;
/** Los que usan mods: se llaman igual que en las instancias. */
export type ModKind = "fabric" | "forge" | "neoforge";
export type HostPhase = "off" | "starting" | "running" | "stopping";

export interface HostState {
  phase: HostPhase;
  startedAt: number | null;
  players: { name: string; since: number }[];
  problem: string | null;
  restarts: number;
}

export type TaskWhen = { kind: "every"; minutes: number } | { kind: "daily"; at: string; days: number[] } | { kind: "ready" } | { kind: "empty"; minutes: number };
export type TaskAction = { kind: "say" | "commands"; lines: string[] } | { kind: "backup" } | { kind: "restart" | "stop"; warn: number };

export interface HostTask {
  id: string;
  enabled: boolean;
  when: TaskWhen;
  action: TaskAction;
  onlyWithPlayers: boolean;
}

export interface HostConfig {
  id: string;
  name: string;
  kind: HostKind;
  version: string;
  build: string | null;
  memoryMb: number;
  createdAt: string;
  restartOnCrash: boolean;
  backupHours: number;
  backupKeep: number;
  tasks: HostTask[];
}

export interface HostInfo extends HostConfig {
  path: string;
  eula: boolean;
  port: number;
  motd: string;
  onlineMode: boolean;
  hasWorld: boolean;
  worldPath: string;
  state: HostState;
}

export interface HostLine {
  seq: number;
  at: number;
  text: string;
}

export interface HostPlayer {
  name: string;
  uuid: string | null;
  op: boolean;
  whitelisted: boolean;
  banned: boolean;
  banReason: string | null;
}

export interface HostBackup {
  fileName: string;
  createdAt: string;
  sizeBytes: number;
  automatic: boolean;
}

export interface WorldRef {
  instancePath: string;
  folder: string;
}

export interface HostRequest {
  name: string;
  kind: HostKind;
  version: string;
  memoryMb: number;
  world: WorldRef | null;
  properties: Record<string, string>;
  /** Versión exacta del cargador; sin ella, la más nueva. */
  loader?: string;
  /** Instancia de la que se copian mods y ajustes. */
  modsFrom?: string;
}

export interface ModsCopied {
  copied: string[];
  skipped: string[];
  /** No se pudo comprobar en Modrinth cuáles sirven en un servidor. */
  unsure: boolean;
}

export type PlayerList = "op" | "whitelist" | "ban";

export const hostList = () => invoke<HostInfo[]>("host_list");
/** `java` solo hace falta en Forge y NeoForge, que traen instalador. */
export const hostCreate = (id: string, request: HostRequest, java: string | null = null) => invoke<HostInfo>("host_create", { id, request, java });
export const hostConfigure = (id: string, config: HostConfig) => invoke<HostInfo>("host_configure", { id, config });
export const hostUpdate = (id: string, version: string, java: string | null = null) => invoke<HostInfo>("host_update", { id, version, java });
export const hostDelete = (id: string) => invoke<void>("host_delete", { id });
export const hostAcceptEula = (id: string) => invoke<void>("host_accept_eula", { id });
export const hostTasksSave = (id: string, tasks: HostTask[]) => invoke<HostInfo>("host_tasks_save", { id, tasks });
export const hostTaskRun = (id: string, task: string) => invoke<void>("host_task_run", { id, task });
export const hostIcon = (id: string) => invoke<string | null>("host_icon", { id });
export const hostIconSet = (id: string, png: string | null) => invoke<void>("host_icon_set", { id, png });
export const hostStart = (id: string, java: string) => invoke<void>("host_start", { id, java });
export const hostStop = (id: string, force = false) => invoke<void>("host_stop", { id, force });
export const hostSend = (id: string, command: string) => invoke<void>("host_send", { id, command });
export const hostConsole = (id: string) => invoke<HostLine[]>("host_console", { id });
export const hostActive = () => invoke<string[]>("host_active");
export const hostProperties = (id: string) => invoke<Record<string, string>>("host_properties", { id });
export const hostPropertiesSave = (id: string, changes: Record<string, string>) =>
  invoke<void>("host_properties_save", { id, changes });
export const hostPlayers = (id: string) => invoke<HostPlayer[]>("host_players", { id });
export const hostPlayerSet = (id: string, list: PlayerList, name: string, add: boolean, reason?: string) =>
  invoke<void>("host_player_set", { id, list, name, add, reason: reason ?? null });
export const hostRules = (id: string) => invoke<WorldRules>("host_rules", { id });
export const hostRulesSave = (id: string, changes: Record<string, string>) =>
  invoke<void>("host_rules_save", { id, changes });
export const hostBackups = (id: string) => invoke<HostBackup[]>("host_backups", { id });
export const hostBackupCreate = (id: string) => invoke<HostBackup>("host_backup_create", { id });
export const hostBackupRestore = (id: string, fileName: string) => invoke<void>("host_backup_restore", { id, fileName });
export const hostBackupDelete = (id: string, fileName: string) => invoke<void>("host_backup_delete", { id, fileName });
export const hostWorldBring = (id: string, world: WorldRef) => invoke<void>("host_world_bring", { id, world });
export const hostWorldTake = (id: string, instancePath: string) => invoke<string>("host_world_take", { id, instancePath });
export const hostWorldReset = (id: string, seed: string) => invoke<void>("host_world_reset", { id, seed });
export const hostModsCopy = (id: string, instancePath: string) =>
  invoke<ModsCopied>("host_mods_copy", { id, instancePath });
export const hostLocalAddress = () => invoke<string | null>("host_local_address");

export const onHostLine = (cb: (e: { id: string; line: HostLine }) => void): Promise<UnlistenFn> =>
  listen<{ id: string; line: HostLine }>("host://line", (ev) => cb(ev.payload));
export const onHostInstall = (cb: (e: { id: string; text: string }) => void): Promise<UnlistenFn> =>
  listen<{ id: string; text: string }>("host://install", (ev) => cb(ev.payload));
export const onHostMods = (cb: (e: { id: string; result: ModsCopied }) => void): Promise<UnlistenFn> =>
  listen<{ id: string; result: ModsCopied }>("host://mods", (ev) => cb(ev.payload));
export const onHostState = (cb: (e: { id: string; state: HostState }) => void): Promise<UnlistenFn> =>
  listen<{ id: string; state: HostState }>("host://state", (ev) => cb(ev.payload));
export interface Addon {
  fileName: string;
  enabled: boolean;
  title: string;
  version: string | null;
  description: string | null;
  iconUrl: string | null;
  projectId: string | null;
  sizeBytes: number;
}
export const hostAddons = (id: string) => invoke<Addon[]>("host_addons", { id });
/** Sin `versionId` elige la más adecuada para la versión del servidor. */
export const hostAddonInstall = (id: string, projectId: string, versionId: string | null = null) =>
  invoke<InstallReport>("host_addon_install", { id, projectId, versionId });
export const hostAddonUpdates = (id: string) => invoke<UpdateInfo[]>("host_addon_updates", { id });
export const hostAddonAdd = (id: string, source: string) => invoke<string>("host_addon_add", { id, source });
export const hostAddonEnable = (id: string, fileName: string, enabled: boolean) =>
  invoke<void>("host_addon_enable", { id, fileName, enabled });
export const hostAddonRemove = (id: string, fileName: string) => invoke<void>("host_addon_remove", { id, fileName });

/** El usuario quiere cerrar la ventana y hay servidores encendidos. */
export const onHostClosing = (cb: () => void): Promise<UnlistenFn> => listen("host://closing", cb);
export const hostQuit = () => invoke<void>("host_quit");
