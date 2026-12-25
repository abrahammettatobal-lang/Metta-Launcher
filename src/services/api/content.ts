import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

/** Contenido que vive en una carpeta de la instancia. */
export type ContentKind = "mod" | "resourcepack" | "shader";
export type ProjectType = ContentKind | "modpack";
export type SortOrder = "relevance" | "downloads" | "follows" | "newest" | "updated";

export interface SearchHit {
  projectId: string;
  slug: string | null;
  title: string;
  description: string;
  author: string;
  iconUrl: string | null;
  downloads: number;
  follows: number;
  displayCategories: string[];
  dateModified: string;
  clientSide: string;
  serverSide: string;
}

export interface SearchPage {
  hits: SearchHit[];
  offset: number;
  limit: number;
  totalHits: number;
}

export interface SearchRequest {
  query: string;
  projectType: ProjectType | "plugin";
  gameVersion?: string;
  loader?: string;
  categories?: string[];
  sort?: SortOrder;
  offset?: number;
  limit?: number;
  /** Solo lo que sirve instalado en un servidor. */
  forServer?: boolean;
}

export interface Project {
  id: string;
  slug: string | null;
  projectType: string;
  title: string;
  description: string;
  body: string;
  iconUrl: string | null;
  downloads: number;
  followers: number;
  categories: string[];
  gameVersions: string[];
  loaders: string[];
  gallery: { url: string; title: string | null }[];
  sourceUrl: string | null;
  issuesUrl: string | null;
  wikiUrl: string | null;
  discordUrl: string | null;
  updated: string;
}

export interface ProjectVersion {
  id: string;
  projectId: string;
  name: string;
  versionNumber: string;
  versionType: "release" | "beta" | "alpha";
  datePublished: string;
  downloads: number;
  changelog: string | null;
  gameVersions: string[];
  loaders: string[];
  dependencies: {
    versionId: string | null;
    projectId: string | null;
    dependencyType: "required" | "optional" | "incompatible" | "embedded";
  }[];
  files: { url: string; filename: string; primary: boolean; size: number; hashes: Record<string, string> }[];
}

export interface InstallReport {
  installed: {
    fileName: string;
    title: string;
    versionNumber: string;
    dependency: boolean;
    replaced: string | null;
  }[];
  skipped: string[];
  warnings: string[];
}

export interface ContentRecord {
  projectId: string;
  versionId: string;
  title: string;
  versionNumber: string;
  iconUrl: string | null;
}

/** Clave: ruta dentro de la instancia, p. ej. `mods/sodium.jar`. */
export type ContentRecords = Record<string, ContentRecord>;

export interface UpdateInfo {
  fileName: string;
  enabled: boolean;
  projectId: string;
  title: string;
  iconUrl: string | null;
  currentVersion: string;
  newVersion: ProjectVersion;
}

export interface PackInfo {
  fileName: string;
  description: string | null;
  packFormat: number | null;
  icon: string | null;
  sizeBytes: number;
  enabled: boolean;
  isFolder: boolean;
}

export interface PackSummary {
  name: string;
  versionId: string;
  summary: string | null;
  minecraftVersion: string;
  loaderType: string;
  loaderVersion: string;
  fileCount: number;
  downloadBytes: number;
}

export interface PackProgress {
  instancePath: string;
  done: number;
  total: number;
  detail: string;
}

export interface ExportRequest {
  name: string;
  version: string;
  summary: string | null;
  minecraftVersion: string;
  loaderType: string;
  loaderVersion: string;
  include: string[];
}

export const modrinthSearch = (request: SearchRequest) => invoke<SearchPage>("modrinth_search", { request });

export const modrinthProject = (id: string) => invoke<Project>("modrinth_project", { id });

export const modrinthVersions = (id: string, loader?: string | null, gameVersion?: string | null) =>
  invoke<ProjectVersion[]>("modrinth_versions", { id, loader: loader ?? null, gameVersion: gameVersion ?? null });

export interface InstallTarget {
  instancePath: string;
  kind: ContentKind;
  versionId: string;
  loader?: string | null;
  gameVersion?: string | null;
  dependencies?: boolean;
}

export const modrinthInstall = (t: InstallTarget) =>
  invoke<InstallReport>("modrinth_install", {
    instancePath: t.instancePath,
    kind: t.kind,
    versionId: t.versionId,
    loader: t.loader ?? null,
    gameVersion: t.gameVersion ?? null,
    dependencies: t.dependencies ?? true,
  });

export const modrinthIdentify = (instancePath: string, kind: ContentKind) =>
  invoke<ContentRecords>("modrinth_identify", { instancePath, kind });

export const contentRecords = (instancePath: string) => invoke<ContentRecords>("content_records", { instancePath });

export const modrinthUpdates = (instancePath: string, kind: ContentKind, loader: string, gameVersion: string) =>
  invoke<UpdateInfo[]>("modrinth_updates", { instancePath, kind, loader, gameVersion });

export const packsList = (instancePath: string, kind: ContentKind) =>
  invoke<PackInfo[]>("packs_list", { instancePath, kind });

export const packAdd = (instancePath: string, kind: ContentKind, source: string) =>
  invoke<string>("pack_add", { instancePath, kind, source });

export const packRemove = (instancePath: string, kind: ContentKind, fileName: string) =>
  invoke<void>("pack_remove", { instancePath, kind, fileName });

export const packSetEnabled = (instancePath: string, kind: ContentKind, fileName: string, enabled: boolean) =>
  invoke<void>("pack_set_enabled", { instancePath, kind, fileName, enabled });

export const mrpackInspect = (path: string) => invoke<PackSummary>("mrpack_inspect", { path });

export const mrpackDownload = (versionId: string) => invoke<string>("mrpack_download", { versionId });

export const mrpackInstall = (path: string, instancePath: string) =>
  invoke<PackSummary>("mrpack_install", { path, instancePath });

export const mrpackExport = (instancePath: string, request: ExportRequest, dest: string) =>
  invoke<PackSummary>("mrpack_export", { instancePath, request, dest });

export const subscribePackProgress = (cb: (p: PackProgress) => void): Promise<UnlistenFn> =>
  listen<PackProgress>("modpack://progress", (ev) => cb(ev.payload));

/** La skin sin cuenta va como paquete de recursos (o de texturas, en versiones muy antiguas). */
export const setSkinPack = (instancePath: string, version: string, enabled: boolean) =>
  invoke<void>("skin_pack_set", { instancePath, version, enabled });
