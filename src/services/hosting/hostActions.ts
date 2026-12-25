import type { InstanceRow } from "../bridge";
import { hostStart, type HostInfo, type HostKind, type ModKind, type ModsCopied } from "../api/hosting";
import { ensureJava } from "../minecraft/javaManager";

export async function powerOn(host: HostInfo, onStep: (text: string) => void): Promise<void> {
  const java = await ensureJava(null, host.version, onStep);
  await hostStart(host.id, java.javaPath);
}

export const KIND_NAMES: Record<HostKind, string> = { vanilla: "Normal", paper: "Paper", fabric: "Fabric", forge: "Forge", neoforge: "NeoForge" };

export const usesMods = (kind: string): kind is ModKind => kind === "fabric" || kind === "forge" || kind === "neoforge";

/** Java para montar el servidor: solo Forge y NeoForge traen un instalador que ejecutar. */
export async function installerJava(kind: HostKind, version: string, onStep: (text: string) => void): Promise<string | null> {
  if (kind !== "forge" && kind !== "neoforge") return null;
  return (await ensureJava(null, version, onStep)).javaPath;
}

/** Qué pasó al copiar los mods de una instancia. */
export function modsSummary({ copied, skipped, unsure }: ModsCopied): { title: string; detail?: string } {
  const title = copied.length === 1 ? "1 mod copiado" : `${copied.length} mods copiados`;
  const left = skipped.length ? `Se quedan fuera los que solo sirven en el juego: ${skipped.slice(0, 4).join(", ")}${skipped.length > 4 ? ` y ${skipped.length - 4} más` : ""}.` : "";
  const doubt = unsure ? "Sin conexión con Modrinth no se pudo comprobar cuáles sirven en un servidor. Si no enciende, la consola dirá cuál sobra." : "";
  return { title, detail: [left, doubt].filter(Boolean).join(" ") || undefined };
}

/** Instancias que pueden entrar: misma versión, y mejor las que comparten el cargador. */
export function joinable(host: Pick<HostInfo, "version" | "kind">, rows: InstanceRow[]): InstanceRow[] {
  // Sin el mismo Forge o NeoForge, el servidor no deja entrar.
  if (host.kind === "forge" || host.kind === "neoforge") {
    return rows.filter((r) => r.minecraftVersion === host.version && r.loaderType === host.kind);
  }
  const wanted = host.kind === "fabric" ? "fabric" : "vanilla";
  const score = (r: InstanceRow) => (r.loaderType === wanted ? 0 : r.loaderType === "vanilla" || r.loaderType === "fabric" ? 1 : 2);
  return rows.filter((r) => r.minecraftVersion === host.version).sort((a, b) => score(a) - score(b));
}

/** Dirección para compartir: el puerto normal no hace falta escribirlo. */
export const shareAddress = (ip: string, port: number) => (port === 25565 ? ip : `${ip}:${port}`);

/** Direcciones de casa, que no funcionan desde fuera. */
export const isPrivateAddress = (ip: string) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip);

/** Redes privadas tipo Tailscale o Hamachi: se puede invitar sin abrir puertos. */
export const isVpnAddress = (ip: string) => /^(100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|25\.|26\.)/.test(ip);
