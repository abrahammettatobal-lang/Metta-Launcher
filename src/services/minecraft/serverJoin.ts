import { settingGet, settingSet } from "../bridge";

/**
 * Entrar directamente a un servidor al lanzar el juego.
 *
 * - 1.20+ (y el esquema nuevo 26.x): `--quickPlayMultiplayer host:puerto`.
 * - Versiones anteriores: `--server host --port puerto`.
 *
 * Con cuenta offline solo funcionan servidores en `online-mode=false` (o con un
 * plugin de login tipo AuthMe) y mundos LAN de un host que use un mod como
 * "Offline LAN"; los servidores Premium verifican la cuenta con Mojang.
 */

export interface ServerAddress {
  host: string;
  port: number;
}

const RECENT_KEY = "recentServers";
const MAX_RECENT = 6;

export function parseServerAddress(input: string): ServerAddress | null {
  const raw = input.trim();
  if (!raw) return null;
  // IPv6 entre corchetes: [::1]:25565
  const v6 = raw.match(/^\[([0-9a-fA-F:]+)\](?::(\d{1,5}))?$/);
  if (v6) {
    const port = v6[2] ? Number(v6[2]) : 25565;
    return port > 0 && port < 65536 ? { host: v6[1], port } : null;
  }
  const m = raw.match(/^([A-Za-z0-9.-]+)(?::(\d{1,5}))?$/);
  if (!m) return null;
  const port = m[2] ? Number(m[2]) : 25565;
  if (!(port > 0 && port < 65536)) return null;
  return { host: m[1], port };
}

export function formatServerAddress(a: ServerAddress): string {
  const host = a.host.includes(":") ? `[${a.host}]` : a.host;
  return a.port === 25565 ? host : `${host}:${a.port}`;
}

/** `--quickPlayMultiplayer` existe desde 23w14a (1.20). */
export function supportsQuickPlay(mcVersion: string): boolean {
  const v = mcVersion.trim();
  const rel = v.match(/^(\d+)\.(\d+)/);
  if (rel) {
    const major = Number(rel[1]);
    const minor = Number(rel[2]);
    if (major > 1) return true; // 26.x en adelante
    return minor >= 20;
  }
  const snap = v.match(/^(\d{2})w(\d{2})[a-z]$/);
  if (snap) {
    const year = Number(snap[1]);
    const week = Number(snap[2]);
    return year > 23 || (year === 23 && week >= 14);
  }
  return true;
}

export function joinServerArgs(mcVersion: string, address: ServerAddress): string[] {
  if (supportsQuickPlay(mcVersion)) {
    return ["--quickPlayMultiplayer", formatServerAddress(address)];
  }
  return ["--server", address.host, "--port", String(address.port)];
}

export async function recentServers(): Promise<string[]> {
  const raw = await settingGet(RECENT_KEY);
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export async function rememberServer(address: ServerAddress): Promise<void> {
  const label = formatServerAddress(address);
  const list = (await recentServers()).filter((s) => s !== label);
  list.unshift(label);
  await settingSet(RECENT_KEY, JSON.stringify(list.slice(0, MAX_RECENT)));
}

export async function forgetServer(label: string): Promise<void> {
  const list = (await recentServers()).filter((s) => s !== label);
  await settingSet(RECENT_KEY, JSON.stringify(list));
}
