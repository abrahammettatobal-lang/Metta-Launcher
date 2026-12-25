/** De un error al mod que lo provocó, y búsqueda guiada cuando no hay pistas. */
import { invoke } from "@tauri-apps/api/core";

export interface Culprit {
  fileName: string;
  name: string;
  modId: string | null;
  /** El propio juego lo señala; si no, solo aparece en el error. */
  sure: boolean;
}

export interface BisectProgress {
  round: number;
  /** Pruebas que quedan, como mucho. */
  left: number;
  total: number;
  on: number;
  suspects: { fileName: string; name: string }[];
  done: boolean;
}

export const crashCulprits = (instancePath: string, text: string) => invoke<Culprit[]>("crash_culprits", { instancePath, text });
export const bisectState = (instancePath: string) => invoke<BisectProgress | null>("bisect_state", { instancePath });
export const bisectStart = (instancePath: string) => invoke<BisectProgress>("bisect_start", { instancePath });
export const bisectAnswer = (instancePath: string, works: boolean) => invoke<BisectProgress>("bisect_answer", { instancePath, works });
export const bisectFinish = (instancePath: string, leaveOff: string[]) => invoke<void>("bisect_finish", { instancePath, leaveOff });
export const textExport = (dest: string, content: string) => invoke<void>("text_export", { dest, content });
