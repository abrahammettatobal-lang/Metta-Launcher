import { useSyncExternalStore } from "react";
import { isLight, phaseFor, type SkyMode } from "./sky.pure";

export type { Phase, SkyMode } from "./sky.pure";

const KEY = "metta.sky";

function readMode(): SkyMode {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === "day" || saved === "night" ? saved : "auto";
  } catch {
    return "auto";
  }
}

let mode = readMode();
let phase = phaseFor(mode, new Date().getHours());
const listeners = new Set<() => void>();

function refresh() {
  phase = phaseFor(mode, new Date().getHours());
  document.documentElement.dataset.sky = isLight(phase) ? "day" : "night";
  listeners.forEach((fn) => fn());
}

export function setSkyMode(next: SkyMode) {
  mode = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* sin almacenamiento, dura hasta cerrar */
  }
  refresh();
}

/** Se llama una vez al arrancar: pone el cielo que toca y lo revisa cada minuto. */
export function startSky() {
  refresh();
  window.setInterval(() => {
    if (phaseFor(mode, new Date().getHours()) !== phase) refresh();
  }, 60_000);
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export const usePhase = () => useSyncExternalStore(subscribe, () => phase);
export const useSkyMode = () => useSyncExternalStore(subscribe, () => mode);
