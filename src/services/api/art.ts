import { invoke } from "@tauri-apps/api/core";

export interface Painting {
  id: string;
  name: string;
  author: string;
  /** En bloques. */
  width: number;
  height: number;
}

export interface Song {
  id: string;
  name: string;
  author: string;
  seconds: number;
  /** El disco del juego que le presta su aspecto. */
  disc: string;
}

export interface Art {
  paintings: Painting[];
  songs: Song[];
  /** Salen también al colocar un cuadro normal. */
  wild: boolean;
}

export interface ArtRead {
  art: Art;
  available: boolean;
  images: Record<string, string>;
  discs: string[];
}

export const artRead = (world: string, version: string) => invoke<ArtRead>("art_read", { world, version });
export const artSave = (world: string, version: string, art: Art) => invoke<void>("art_save", { world, version, art });
export const artAddPainting = (world: string, version: string, painting: Omit<Painting, "id">, image: string) => invoke<Painting>("art_add_painting", { world, version, painting: { id: "", ...painting }, image });
export const artAddSong = (world: string, version: string, file: string, disc: string) => invoke<Song>("art_add_song", { world, version, file, disc });
