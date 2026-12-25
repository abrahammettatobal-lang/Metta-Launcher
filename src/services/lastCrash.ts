/**
 * Último cierre inesperado. Se apunta desde que arranca la app: antes solo se
 * explicaba si la pantalla de Registros estaba abierta en ese momento.
 */
import { useSyncExternalStore } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { subscribeGameExit, type GameExit } from "./downloads/downloadEvents";
import { consoleTail } from "./gameConsole";
import { diagnoseLaunchFailure, type LaunchDiagnosis } from "./minecraft/errorDiagnostics";

export interface LastCrash {
  instanceId: string;
  at: number;
  diagnosis: LaunchDiagnosis;
  /** Lo que escribió el juego al final: de aquí salen los mods sospechosos. */
  text: string;
}

let last: LastCrash | null = null;
let started = false;
const listeners = new Set<() => void>();

function set(next: LastCrash | null) {
  last = next;
  listeners.forEach((l) => l());
}

export function crashFrom(e: GameExit, tail: string[]): LastCrash | null {
  if (e.success || e.stoppedByUser) return null;
  const lines = [...tail, ...(e.logTail ?? e.stderrTail ?? [])];
  const diagnosis = diagnoseLaunchFailure(lines, e.code);
  return diagnosis && { instanceId: e.instanceId, at: Date.now(), diagnosis, text: lines.join("\n") };
}

export function startCrashWatch() {
  if (started || !isTauri()) return;
  started = true;
  // La consola agrupa las líneas por fotograma: `consoleTail` incluye las que faltan por dibujar.
  void subscribeGameExit((e) => {
    const crash = crashFrom(e, consoleTail(e.instanceId, 600));
    if (crash || last?.instanceId === e.instanceId) set(crash);
  });
}

export const clearLastCrash = () => set(null);

export function useLastCrash(): LastCrash | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => last,
  );
}
