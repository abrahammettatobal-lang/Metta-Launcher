import { invoke } from "@tauri-apps/api/core";

export type Range = [min: number, max: number];

/** Condición para que algo salga. */
export type Need = "player" | "silk" | "shears" | "silkOrShears" | "noSilk" | "tool" | "grown" | "fire" | "special";

export interface LootEntry {
  at: string;
  kind: "item" | "tag" | "table" | "empty" | "other";
  id: string;
  /** `null` si depende del bloque y no se puede cambiar. */
  count: Range | null;
  chance: number | null;
  weight: number;
  /** Va por orden: sale lo primero que cumpla sus condiciones. */
  ordered: boolean;
  needs: Need[];
}

export interface LootGroup {
  at: string;
  rolls: Range;
  chance: number | null;
  needs: Need[];
  drops: LootEntry[];
}

export interface LootTable {
  /** `entities/zombie` */
  id: string;
  groups: LootGroup[];
}

export interface DropEdit {
  count?: Range | null;
  chance?: number | null;
  weight?: number | null;
  removed?: boolean;
}

export interface AddedDrop {
  item: string;
  count: Range;
  chance: number;
  player: boolean;
}

export interface TableEdit {
  times: number;
  drops: Record<string, DropEdit>;
  added: AddedDrop[];
}

export interface Loot {
  /** Todas las criaturas sueltan tantas veces lo normal. */
  mobs: number;
  tables: Record<string, TableEdit>;
}

export const lootTables = (world: string, version: string) => invoke<LootTable[]>("loot_tables", { world, version });
export const lootRead = (world: string) => invoke<Loot>("loot_read", { world });
export const lootSave = (world: string, version: string, loot: Loot) => invoke<void>("loot_save", { world, version, loot });
export const lootExport = (world: string, dest: string) => invoke<void>("loot_export", { world, dest });
