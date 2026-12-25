import { invoke } from "@tauri-apps/api/core";

export interface Sound {
  /** `entity.cat.ambient` */
  id: string;
  /** El subtítulo del juego: «Un gato maúlla». */
  text: string | null;
  variants: number;
  /** Hasta dónde se puede subir el volumen, en %. */
  loudest: number;
}

export interface OwnFile {
  id: string;
  name: string;
}

export interface SoundChange {
  /** En % del original. */
  volume: number;
  pitch: number;
  /** Suena este otro del juego en su lugar. */
  from: string | null;
  file: OwnFile | null;
}

export interface SoundList {
  sounds: Sound[];
  changes: Record<string, SoundChange>;
  active: boolean;
}

export interface Clip {
  /** OGG en base64. */
  data: string;
  volume: number;
  pitch: number;
}

export const NO_CHANGE: SoundChange = { volume: 100, pitch: 100, from: null, file: null };

export const soundList = (instancePath: string, version: string) => invoke<SoundList>("sound_list", { instancePath, version });
export const soundClip = (instancePath: string, version: string, id: string, change: SoundChange, pick: number) => invoke<Clip>("sound_clip", { instancePath, version, id, change, pick });
export const soundFile = (instancePath: string, id: string, source: string) => invoke<OwnFile>("sound_file", { instancePath, id, source });
export const soundSave = (instancePath: string, version: string, changes: Record<string, SoundChange | null>) => invoke<void>("sound_save", { instancePath, version, changes });
export const soundResetAll = (instancePath: string) => invoke<void>("sound_reset_all", { instancePath });
export const soundExport = (instancePath: string, dest: string) => invoke<void>("sound_export", { instancePath, dest });
