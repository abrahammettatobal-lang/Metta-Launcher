import { invoke } from "@tauri-apps/api/core";

export interface GameText {
  key: string;
  original: string;
  own: string | null;
}

export interface Splashes {
  own: string[];
  /** Sin las de fábrica. */
  only: boolean;
}

export interface TextList {
  lang: string;
  /** «Español (España)» */
  language: string;
  texts: GameText[];
  splashes: Splashes;
  factory: string[];
  active: boolean;
}

export const textList = (instancePath: string, version: string) => invoke<TextList>("text_list", { instancePath, version });
export const textSave = (instancePath: string, version: string, key: string, own: string | null) => invoke<void>("text_save", { instancePath, version, key, own });
export const textSplashes = (instancePath: string, version: string, splashes: Splashes) => invoke<void>("text_splashes", { instancePath, version, splashes });
export const textResetAll = (instancePath: string) => invoke<void>("text_reset_all", { instancePath });
export const textExport = (instancePath: string, dest: string) => invoke<void>("text_pack_export", { instancePath, dest });
