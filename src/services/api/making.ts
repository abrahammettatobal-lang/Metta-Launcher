import { invoke } from "@tauri-apps/api/core";
import type { Making } from "../making/making";

export const makingRead = (world: string) => invoke<Making | null>("making_read", { world });
/** Guarda lo creado y las órdenes que lo ponen en el juego: `nombre` → sus líneas. */
export const makingSave = (world: string, version: string, source: Making, functions: Record<string, string[]>) => invoke<void>("making_save", { world, version, source, functions });
export const makingExport = (world: string, dest: string) => invoke<void>("making_export", { world, dest });
