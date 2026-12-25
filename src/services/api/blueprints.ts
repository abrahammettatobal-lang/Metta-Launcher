import { invoke } from "@tauri-apps/api/core";

export interface BlueprintFile {
  /** Ruta dentro de la instancia. */
  file: string;
  name: string;
  sizeBytes: number;
  modified: string | null;
}

export interface PaletteEntry {
  id: string;
  props: string;
  /** `null` si no se ve. */
  color: [number, number, number] | null;
}

export interface BlueprintInfo {
  name: string;
  author: string;
  /** Ancho, alto y fondo. */
  size: [number, number, number];
  blocks: number;
  palette: PaletteEntry[];
  /** Objetos que hacen falta, de más a menos. */
  materials: [string, number][];
  convertible: boolean;
}

export type FlatView = "layer" | "front" | "side";
export type BlueprintFormat = "litematic" | "schem";

export interface CaptureRequest {
  world: string;
  dimension: string;
  from: [number, number, number];
  to: [number, number, number];
  name: string;
  instancePath: string;
  format: BlueprintFormat;
}

export const blueprintList = (instancePath: string) => invoke<BlueprintFile[]>("blueprint_list", { instancePath });
export const blueprintOpen = (instancePath: string, file: string) => invoke<BlueprintInfo>("blueprint_open", { instancePath, file });
export const blueprintImport = (instancePath: string, source: string) => invoke<string>("blueprint_import", { instancePath, source });
export const blueprintConvert = (instancePath: string, file: string, format: BlueprintFormat) => invoke<string>("blueprint_convert", { instancePath, file, format });
export const blueprintDelete = (instancePath: string, file: string) => invoke<void>("blueprint_delete", { instancePath, file });
export const blueprintCapture = (request: CaptureRequest) => invoke<string>("blueprint_capture", { request });

/** Casillas de una vista plana: índices en la paleta, fila a fila. */
export async function blueprintView(instancePath: string, file: string, view: FlatView, at: number): Promise<Uint16Array> {
  return new Uint16Array(await invoke<ArrayBuffer>("blueprint_view", { instancePath, file, view, at }));
}

/** Dibujo en perspectiva hasta la capa `until`. */
export async function blueprintRender(instancePath: string, file: string, turn: number, until: number, focus: boolean): Promise<ImageData> {
  const raw = await invoke<ArrayBuffer>("blueprint_render", { instancePath, file, turn, until, focus });
  const head = new DataView(raw);
  return new ImageData(new Uint8ClampedArray(raw, 8), head.getUint32(0, true), head.getUint32(4, true));
}
