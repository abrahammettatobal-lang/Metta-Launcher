import { invoke } from "@tauri-apps/api/core";

export type FoundKind = "container" | "unopened" | "pet" | "named" | "sign" | "spawner";

export interface StoredItem {
  id: string;
  count: number;
  name: string | null;
  enchantments: [string, number][];
  /** Dentro de otra caja: su identificador. */
  inside: string | null;
}

export interface Found {
  kind: FoundKind;
  id: string;
  at: [number, number, number];
  dimension: string;
  name: string | null;
  text: string | null;
  owner: string | null;
  items: StoredItem[];
}

export interface WorldSearch {
  found: Found[];
  cut: boolean;
  damaged: number;
}

export const worldFind = (world: string) => invoke<WorldSearch>("world_find", { world });
