import { hostPlatform as fetchHostPlatform } from "./bridge";
import type { McArch } from "./minecraft/os";

export interface HostPlatformInfo {
  os: string;
  arch: string;
}

let cache: HostPlatformInfo | null = null;

/** Sistema y arquitectura reales, según Rust (en macOS, navigator.platform no es fiable). */
export async function getHostPlatform(): Promise<HostPlatformInfo> {
  if (!cache) {
    cache = await fetchHostPlatform();
  }
  return cache;
}

export function mapHostArch(arch: string): McArch {
  const a = arch.toLowerCase();
  if (a === "aarch64" || a === "arm") return "arm64";
  if (a === "x86") return "x86";
  return "x64";
}

export async function resolveMcArch(): Promise<McArch> {
  const host = await getHostPlatform();
  return mapHostArch(host.arch);
}

export function hostOsLabel(os: string): string {
  if (os === "windows") return "Windows";
  if (os === "macos") return "macOS";
  if (os === "linux") return "Linux";
  return os;
}

export function hostArchLabel(arch: string): string {
  const a = arch.toLowerCase();
  if (a === "aarch64" || a === "arm") return "ARM de 64 bits";
  if (a === "x86_64" || a === "x64") return "64 bits";
  if (a === "x86") return "32 bits";
  return arch;
}

/** Deja lista la caché de plataforma al arrancar (arquitectura de macOS y descargas de Java). */
export function preloadHostPlatform(): void {
  if ("__TAURI_INTERNALS__" in window) void getHostPlatform().catch(console.warn);
}
