import type { NetworkEndpoint, SystemDiagnostic } from "../bridge";
import { formatBytes } from "../../utils/format";

/** Cambia la carpeta personal por `~`: el informe se pega en foros y lleva el nombre de usuario. */
export function hideHome(path: string): string {
  return path
    .replace(/^\/(?:home|Users)\/[^/]+/, "~")
    .replace(/^[A-Za-z]:[\\/]Users[\\/][^\\/]+/i, "~")
    .replace(/^\/root(?=\/|$)/, "~");
}

/** Resumen del equipo para pedir ayuda. Sin cuentas ni datos personales. */
export function systemReport(
  diag: SystemDiagnostic,
  net: NetworkEndpoint[],
  memoryMb: number | null,
  instances: number,
): string {
  const java = diag.javaCandidates.map((j) => `  - ${j.version ?? "versión desconocida"} (${hideHome(j.path)})`);
  const down = net.filter((n) => !n.ok);
  return [
    `Metta Launcher ${diag.launcherVersion}`,
    `Sistema: ${diag.os} ${diag.arch}`,
    `Memoria: ${memoryMb ? `${(memoryMb / 1024).toFixed(1)} GB` : "desconocida"}`,
    `Carpeta: ${hideHome(diag.launcherRoot)}${diag.writable ? "" : " (sin permiso para escribir)"}`,
    ...(diag.freeBytes !== null ? [`Espacio libre: ${formatBytes(diag.freeBytes)}`] : []),
    `Instancias: ${instances}`,
    java.length ? "Java:" : "Java: ninguno instalado",
    ...java,
    !net.length
      ? "Red: sin comprobar"
      : down.length
        ? `Red: sin acceso a ${down.map((n) => `${n.name} (${hideHome(n.error ?? "error")})`).join(", ")}`
        : "Red: todo responde",
  ].join("\n");
}
