/**
 * Servidores propios en memoria: estado y consola de cada uno. Escucha desde que
 * arranca la app para no perder líneas aunque la pantalla esté cerrada.
 */
import { useSyncExternalStore } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { hostConsole, hostList, hostQuit, onHostClosing, onHostLine, onHostState, type HostInfo, type HostLine, type HostState } from "../api/hosting";
import { ask } from "../../ui/dialogs/ask";
import { toastInfo } from "../../utils/tap";

const KEEP = 2000;
/** Un servidor con mods escribe cientos de líneas por segundo al abrirse. */
const FLUSH_MS = 120;

let hosts: HostInfo[] | null = null;
let started = false;
const consoles = new Map<string, HostLine[]>();
const waiting = new Map<string, HostLine[]>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

/** Une líneas por número: las que llegan a la vez por evento y por consulta no se repiten. */
export function mergeLines(a: HostLine[], b: HostLine[]): HostLine[] {
  if (!b.length) return a;
  // La numeración vuelve a empezar solo si se reinició la app entera.
  const last = a[a.length - 1]?.seq ?? 0;
  const next = b.every((l) => l.seq > last)
    ? [...a, ...b]
    : [...new Map([...a, ...b].map((l) => [l.seq, l])).values()].sort((x, y) => x.seq - y.seq);
  return next.length > KEEP ? next.slice(-KEEP) : next;
}

let timer = 0;
function flush() {
  timer = 0;
  waiting.forEach((lines, id) => consoles.set(id, mergeLines(consoles.get(id) ?? [], lines)));
  waiting.clear();
  notify();
}

function setState(id: string, state: HostState) {
  if (!hosts) return;
  hosts = hosts.map((h) => (h.id === id ? { ...h, state } : h));
  notify();
}

export async function refreshHosts(): Promise<HostInfo[]> {
  hosts = await hostList();
  notify();
  return hosts;
}

export async function loadConsole(id: string): Promise<void> {
  consoles.set(id, mergeLines(consoles.get(id) ?? [], await hostConsole(id)));
  notify();
}

export function clearConsole(id: string) {
  consoles.set(id, []);
  notify();
}

export function startHostStore() {
  if (started || !isTauri()) return;
  started = true;
  void onHostState(({ id, state }) => {
    setState(id, state);
    // Al encender o apagar cambian cosas del disco (mundo creado, ajustes nuevos…).
    if (state.phase === "running" || state.phase === "off") void refreshHosts().catch(console.warn);
  }).catch(console.warn);
  void onHostLine(({ id, line }) => {
    const list = waiting.get(id);
    if (list) list.push(line);
    else waiting.set(id, [line]);
    timer ||= window.setTimeout(flush, FLUSH_MS);
  }).catch(console.warn);
  void onHostClosing(() => void askToQuit()).catch(console.warn);
  void refreshHosts().catch(console.warn);
}

let asking = false;
async function askToQuit() {
  if (asking) return;
  asking = true;
  const people = activeHosts().reduce((n, h) => n + h.state.players.length, 0);
  const yes = await ask.confirm({
    title: "Tienes un servidor encendido",
    message: `${people ? (people === 1 ? "Hay 1 persona jugando y se desconectará. " : `Hay ${people} personas jugando y se desconectarán. `) : ""}Si cierras el launcher, se guarda el mundo y se apaga.`,
    confirmLabel: "Apagar y salir",
  });
  asking = false;
  if (!yes) return;
  toastInfo("Guardando el mundo…", "El launcher se cerrará solo al terminar.");
  await hostQuit();
}

export const getHosts = () => hosts;
export const activeHosts = () => (hosts ?? []).filter((h) => h.state.phase !== "off");
export const useHosts = () => useSyncExternalStore(subscribe, getHosts);
export const subscribeHosts = subscribe;
const NONE: HostLine[] = [];
export const useConsole = (id: string) => useSyncExternalStore(subscribe, () => consoles.get(id) ?? NONE);
