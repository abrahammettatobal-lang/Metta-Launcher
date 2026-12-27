/**
 * Consola del juego en tiempo real (como la de SKLauncher).
 *
 * Escucha la salida de Java desde que arranca el launcher, no solo mientras la
 * pantalla de Registros está abierta, así que nunca se pierde una línea. Las
 * líneas llegan muy rápido al arrancar Minecraft: se agrupan y se notifican una
 * vez por fotograma para que la interfaz no se trabe.
 */
import { useSyncExternalStore } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { subscribeGameExit, subscribeGameLog } from "./downloads/downloadEvents";
import { subscribeLaunchProgress, type LaunchPhase } from "./launchProgress";
import { getRunningGames, subscribeRunningGames } from "./runningGames";
import { locale } from "../i18n";

export type ConsoleLevel = "info" | "warn" | "error" | "debug" | "launcher";

export interface ConsoleLine {
  id: number;
  time: string;
  level: ConsoleLevel;
  text: string;
  /** Separador de sesión: se dibuja como una regla con título. */
  divider?: boolean;
  /** Partida que la escribió; el launcher no lleva ninguna. */
  instanceId?: string;
}

const MAX_LINES = 20000;

let lines: ConsoleLine[] = [];
let pending: ConsoleLine[] = [];
let nextId = 1;
let scheduled = false;
let started = false;
let live = false;
const listeners = new Set<() => void>();

interface Snapshot {
  lines: ConsoleLine[];
  live: boolean;
}
let snapshot: Snapshot = { lines, live };

function emit() {
  snapshot = { lines, live };
  for (const l of listeners) l();
}

function flush() {
  scheduled = false;
  if (!pending.length) return;
  const merged = lines.concat(pending);
  pending = [];
  lines = merged.length > MAX_LINES ? merged.slice(merged.length - MAX_LINES) : merged;
  emit();
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(flush);
  else setTimeout(flush, 16);
}

function clock(date = new Date()) {
  return date.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/** Nivel según el formato de Minecraft: "[12:00:01] [Render thread/WARN]: …". */
function levelOf(text: string, stream: string): ConsoleLevel {
  const m = /\/(INFO|WARN|ERROR|FATAL|DEBUG|TRACE)\]/.exec(text);
  if (m) {
    const l = m[1];
    if (l === "WARN") return "warn";
    if (l === "ERROR" || l === "FATAL") return "error";
    if (l === "DEBUG" || l === "TRACE") return "debug";
    return "info";
  }
  if (/^\s+at |exception|^caused by/i.test(text)) return "error";
  return stream === "stderr" ? "warn" : "info";
}

function push(line: Omit<ConsoleLine, "id">) {
  pending.push({ id: nextId++, ...line });
  // Con la ventana minimizada no se dibuja: sin límite, una partida larga llenaría la memoria.
  if (pending.length > MAX_LINES * 2) pending = pending.slice(-MAX_LINES);
  schedule();
}

/** Mensaje del propio launcher en la consola. */
export function consoleNote(text: string) {
  push({ time: clock(), level: "launcher", text });
}

const phaseText: Partial<Record<LaunchPhase, string>> = {
  preparing: "Preparando la instancia",
  java: "Comprobando Java",
  libraries: "Descargando librerías",
  natives: "Extrayendo nativos",
  assets: "Comprobando assets",
  loader: "Preparando el loader",
  starting: "Abriendo Minecraft",
  running: "Minecraft se está ejecutando",
};

/** Se llama una vez al arrancar la app. */
export function startGameConsole() {
  if (started || !isTauri()) return;
  started = true;
  let lastPhase: LaunchPhase | null = null;

  subscribeLaunchProgress((p) => {
    if (p.phase === lastPhase) return;
    if (p.phase === "preparing" && (lastPhase === null || lastPhase === "idle" || lastPhase === "done" || lastPhase === "error")) {
      push({ time: clock(), level: "launcher", text: "Nueva sesión · " + clock(), divider: true });
    }
    lastPhase = p.phase;
    const t = phaseText[p.phase];
    if (t) consoleNote(t + (p.detail && p.phase !== "assets" ? " · " + p.detail : ""));
    if (p.phase === "error") consoleNote("No se pudo iniciar: " + (p.detail || p.label));
  });
  subscribeRunningGames(() => {
    live = getRunningGames().length > 0;
    emit();
  });

  void subscribeGameLog((l) => {
    const time = /^\[(\d{2}:\d{2}:\d{2})\]/.exec(l.line)?.[1] ?? clock(new Date(l.timestamp));
    push({ time, level: levelOf(l.line, l.stream), text: l.line, instanceId: l.instanceId });
  });

  void subscribeGameExit((e) => {
    consoleNote(
      e.stoppedByUser
        ? "Cerraste Minecraft desde el launcher."
        : e.success
        ? "Minecraft se cerró correctamente."
        : "Minecraft se cerró con código " + (e.code ?? "desconocido") + ".",
    );
  });
}

/** Últimas líneas de una partida, también las que aún no se han dibujado. */
export function consoleTail(instanceId: string, count: number): string[] {
  return [...lines.slice(-count * 2), ...pending]
    .filter((l) => l.instanceId === instanceId)
    .slice(-count)
    .map((l) => l.text);
}

export function clearGameConsole() {
  lines = [];
  pending = [];
  emit();
}

export function gameConsoleText(list: ConsoleLine[] = lines) {
  return list.map((l) => (l.divider ? `--- ${l.text} ---` : l.text)).join("\n");
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useGameConsole(): Snapshot {
  return useSyncExternalStore(subscribe, () => snapshot);
}
