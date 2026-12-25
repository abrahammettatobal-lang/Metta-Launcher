import { invoke } from "@tauri-apps/api/core";

export interface TextureList {
  /** `block/stone` */
  all: string[];
  changed: string[];
  active: boolean;
}

export interface TextureData {
  /** PNG en base64. */
  original: string;
  current: string | null;
  animated: boolean;
}

export const textureList = (instancePath: string, version: string) => invoke<TextureList>("texture_list", { instancePath, version });
export const textureOpen = (instancePath: string, version: string, name: string) => invoke<TextureData>("texture_open", { instancePath, version, name });
export const textureThumbs = (instancePath: string, version: string, names: string[]) => invoke<Record<string, string>>("texture_thumbs", { instancePath, version, names });
export const textureSave = (instancePath: string, version: string, name: string, png: string) => invoke<boolean>("texture_save", { instancePath, version, name, png });
export const textureReset = (instancePath: string, name: string) => invoke<void>("texture_reset", { instancePath, name });
export const textureExport = (instancePath: string, dest: string) => invoke<void>("texture_export", { instancePath, dest });
