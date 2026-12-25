/** Datos internos de un mundo (NBT). Los cambios viajan enteros y solo se escriben al guardar. */
import { invoke } from "@tauri-apps/api/core";

export type NbtKind = "byte" | "short" | "int" | "long" | "float" | "double" | "string" | "list" | "compound" | "byteArray" | "intArray" | "longArray";
export type NbtStep = string | number;

export type NbtEdit =
  | { op: "set"; path: NbtStep[]; value: string }
  | { op: "rename"; path: NbtStep[]; name: string }
  | { op: "add"; path: NbtStep[]; name: string; kind: NbtKind; value: string }
  | { op: "duplicate"; path: NbtStep[] }
  | { op: "remove"; path: NbtStep[] };

export interface NbtRow {
  key: NbtStep;
  kind: NbtKind;
  /** Como texto, para no perder cifras en los números largos. */
  value: string | null;
  size: number | null;
}

export interface NbtView {
  kind: NbtKind;
  rows: NbtRow[];
  total: number;
}

export interface NbtHit {
  path: NbtStep[];
  kind: NbtKind;
  value: string | null;
}

export interface NbtFile {
  path: string;
  size: number;
  player: string | null;
}

export interface NbtCopy {
  name: string;
  createdAt: string;
}

export const nbtFiles = (world: string) => invoke<NbtFile[]>("nbt_files", { world });
export const nbtView = (world: string, file: string, edits: NbtEdit[], path: NbtStep[]) => invoke<NbtView>("nbt_view", { world, file, edits, path });
export const nbtFind = (world: string, file: string, edits: NbtEdit[], text: string) => invoke<NbtHit[]>("nbt_find", { world, file, edits, text });
export const nbtSave = (world: string, file: string, edits: NbtEdit[]) => invoke<void>("nbt_save", { world, file, edits });
export const nbtCopies = (world: string, file: string) => invoke<NbtCopy[]>("nbt_copies", { world, file });
export const nbtRestore = (world: string, file: string, copy: string) => invoke<void>("nbt_restore", { world, file, copy });
