import type { NetworkEndpoint, SystemDiagnostic } from "../bridge";
import { formatBytes } from "../../utils/format";

export interface Finding {
  level: "bad" | "warn";
  title: string;
  detail: string;
  /** Pantalla donde se arregla. */
  to?: { path: string; label: string };
}

interface Facts {
  diag: SystemDiagnostic;
  /** `null` mientras se comprueba. */
  net: NetworkEndpoint[] | null;
  memoryMb: number | null;
}

const GB = 1024 ** 3;
/** Qué deja de funcionar si no responde cada servidor. */
const WITHOUT: Record<string, string> = {
  "Versiones de Minecraft": "No podrás instalar versiones nuevas. Lo que ya tienes instalado funciona.",
  "Archivos del juego": "No podrás instalar versiones nuevas. Lo que ya tienes instalado funciona.",
  "Inicio de sesión de Microsoft": "No podrás añadir cuentas ni entrar en servidores oficiales. Puedes jugar a solas.",
  Modrinth: "No podrás buscar ni actualizar mods hasta que vuelva.",
  Fabric: "No podrás crear instancias de Fabric hasta que vuelva.",
  Forge: "No podrás crear instancias de Forge hasta que vuelva.",
  NeoForge: "No podrás crear instancias de NeoForge hasta que vuelva.",
  "Actualizaciones de Metta": "No se puede saber si hay una versión nueva del launcher.",
};

/** Problemas encontrados, primero los que impiden jugar. */
export function findProblems({ diag, net, memoryMb }: Facts): Finding[] {
  const out: Finding[] = [];
  if (!diag.writable)
    out.push({
      level: "bad",
      title: "No se puede guardar en la carpeta del launcher",
      detail: "Sin permiso para escribir ahí no se puede instalar nada. Elige otra carpeta o cambia sus permisos.",
      to: { path: "/settings", label: "Cambiar la carpeta" },
    });
  if (diag.freeBytes !== null && diag.freeBytes < 10 * GB)
    out.push({
      level: diag.freeBytes < 2 * GB ? "bad" : "warn",
      title: `Quedan ${formatBytes(diag.freeBytes)} libres en el disco`,
      detail: diag.freeBytes < 2 * GB ? "Las descargas pueden fallar y los mundos no guardarse bien." : "Una instancia con mods puede ocupar varios GB.",
      to: { path: "/storage", label: "Liberar espacio" },
    });
  if (diag.launcherRoot.includes("!"))
    out.push({
      level: "bad",
      title: "La carpeta del launcher tiene un signo «!»",
      detail: "Java no puede leer archivos en rutas con ese signo y el juego no arrancaría.",
      to: { path: "/settings", label: "Cambiar la carpeta" },
    });
  if (/[\\/]OneDrive/i.test(diag.launcherRoot))
    out.push({
      level: "warn",
      title: "La carpeta del launcher está en OneDrive",
      detail: "Mientras juegas, OneDrive intenta subir los mundos y puede dañarlos.",
      to: { path: "/settings", label: "Cambiar la carpeta" },
    });
  if (memoryMb && memoryMb < 6 * 1024)
    out.push({
      level: "warn",
      title: "Tu equipo tiene poca memoria",
      detail: "Deja el juego en 2 GB y cierra el navegador antes de jugar.",
      to: { path: "/settings", label: "Ajustar la memoria" },
    });
  if (net) {
    const down = net.filter((n) => !n.ok);
    if (net.length && down.length === net.length)
      out.unshift({ level: "bad", title: "No hay conexión a internet", detail: "Puedes jugar a solas con lo que ya tienes instalado." });
    else for (const n of down) out.push({ level: "warn", title: `${n.name}: no responde`, detail: `${n.error ?? "Error"}. ${WITHOUT[n.name] ?? ""}`.trim() });
    const skew = clockSkew(net);
    if (skew !== null && Math.abs(skew) > 180)
      out.unshift({
        level: "bad",
        title: `El reloj del equipo va ${span(Math.abs(skew))} ${skew > 0 ? "adelantado" : "atrasado"}`,
        detail: "Con la hora mal, Microsoft rechaza el inicio de sesión. Activa la hora automática en los ajustes del sistema.",
      });
  }
  return out.sort((a, b) => Number(a.level === "warn") - Number(b.level === "warn"));
}

/** La mediana: un solo servidor con mala hora no cuenta. */
export function clockSkew(net: NetworkEndpoint[]): number | null {
  const all = net.flatMap((n) => (n.clockSkew === null ? [] : [n.clockSkew])).sort((a, b) => a - b);
  return all.length ? all[Math.floor(all.length / 2)] : null;
}

function span(seconds: number): string {
  const [n, unit] = seconds < 7200 ? [seconds / 60, "minutos"] : seconds < 172800 ? [seconds / 3600, "horas"] : [seconds / 86400, "días"];
  return `${Math.round(n)} ${unit}`;
}

/** `openjdk version "21.0.13" 2026-11-17 LTS` → «Java 21.0.13». */
export function javaLabel(version: string | null): string {
  const n = /"([^"]+)"/.exec(version ?? "")?.[1] ?? /\d[\w.+-]*/.exec(version ?? "")?.[0];
  if (!n) return "Java";
  return `Java ${n.replace(/^1\.8/, "8")}`;
}
