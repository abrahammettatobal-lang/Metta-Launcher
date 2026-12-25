/**
 * Partidas abiertas. La fuente de la verdad es el proceso nativo: la lista se
 * vuelve a pedir al lanzar y al cerrarse un juego, así que un evento perdido o
 * recargar la ventana no la descuadra.
 */
import { useSyncExternalStore } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { runningGames as fetchRunning, type RunningGame } from "./api/library";
import { subscribeGameExit } from "./downloads/downloadEvents";

let games: RunningGame[] = [];
let started = false;
const listeners = new Set<() => void>();

function set(next: RunningGame[]) {
  const same = next.length === games.length && next.every((g, i) => g.pid === games[i]?.pid);
  if (same) return;
  games = next;
  listeners.forEach((l) => l());
}

export async function refreshRunningGames(): Promise<RunningGame[]> {
  if (!isTauri()) return games;
  set(await fetchRunning());
  return games;
}

/** Se llama una vez al arrancar la app. */
export function startRunningGames() {
  if (started || !isTauri()) return;
  started = true;
  void refreshRunningGames().catch(console.warn);
  void subscribeGameExit((e) => {
    // Quitarla ya: la consulta tarda un instante y la interfaz no debe esperar.
    set(games.filter((g) => g.instanceId !== e.instanceId));
    void refreshRunningGames().catch(console.warn);
  }).catch(console.warn);
}

export const getRunningGames = () => games;
export const isGameRunning = (instanceId: string) => games.some((g) => g.instanceId === instanceId);

export function subscribeRunningGames(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export const useRunningGames = () => useSyncExternalStore(subscribeRunningGames, getRunningGames);
