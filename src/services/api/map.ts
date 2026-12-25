import { invoke } from "@tauri-apps/api/core";

export type MapMode = "terrain" | "height" | "visited";

export interface MapDimension {
  id: string;
  /** Con techo de roca, como el Nether. */
  roof: boolean;
  regions: [number, number][];
  sizeBytes: number;
}

export interface MapPerson {
  /** `null`: quien juega a solas, guardado en level.dat. */
  uuid: string | null;
  name: string | null;
  x: number;
  y: number;
  z: number;
  dimension: string;
}

export interface MapInfo {
  dimensions: MapDimension[];
  spawn: [number, number, number] | null;
  /** Texto: no cabe con exactitud en un número de JavaScript. */
  seed: string | null;
  people: MapPerson[];
}

export interface MapStructure {
  id: string;
  x: number;
  z: number;
}

export interface MapBlock {
  name: string;
  y: number;
  biome: string | null;
  water: number;
}

/** Qué se dibuja y cómo. */
export interface MapView {
  world: string;
  dimension: string;
  mode: MapMode;
  /** No mirar por encima de esta altura. */
  top: number | null;
  /** Buscar el suelo debajo del techo. */
  cave: boolean;
}

export interface PruneReport {
  total: number;
  removed: number;
  freedBytes: number;
}

export interface MapTile {
  structures: MapStructure[];
  /** 512×512 píxeles RGBA. */
  pixels: Uint8ClampedArray<ArrayBuffer>;
}

export const TILE = 512;

export function readTile(raw: ArrayBuffer): MapTile {
  const size = new DataView(raw).getUint32(0, true);
  const structures = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, size))) as MapStructure[];
  return { structures, pixels: new Uint8ClampedArray(raw, 4 + size, TILE * TILE * 4) };
}

export const mapInfo = (world: string) => invoke<MapInfo>("map_info", { world });
export const mapTile = async (view: MapView, x: number, z: number) =>
  readTile(await invoke<ArrayBuffer>("map_tile", { request: { ...view, x, z } }));
export const mapBlock = ({ world, dimension, top, cave }: MapView, x: number, z: number) =>
  invoke<MapBlock | null>("map_block", { world, dimension, x, z, top, cave });
export const mapExport = (view: MapView, dest: string) =>
  invoke<[number, number]>("map_export", { request: { ...view, x: 0, z: 0 }, dest });
export const mapPrunePreview = (world: string, dimension: string, minutes: number) =>
  invoke<PruneReport>("map_prune_preview", { world, dimension, minutes });
export const mapPrune = (instancePath: string, folder: string, dimension: string, minutes: number) =>
  invoke<PruneReport>("map_prune", { instancePath, folder, dimension, minutes });
