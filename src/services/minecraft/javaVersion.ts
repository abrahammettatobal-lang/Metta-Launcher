/** Reglas de versión de Java, sin acceso a disco. */
import type { JavaCandidate } from "../bridge";

/** `openjdk version "21.0.4"`, `java version "1.8.0_392"` o solo `17.0.9`. */
export function parseJavaMajor(version: string | null | undefined): number | null {
  if (!version) return null;
  const m = version.match(/version "([^"]+)"/)?.[1] ?? version.trim();
  const n = m.match(/^(\d+)(?:\.(\d+))?/);
  if (!n) return null;
  // Hasta Java 8 la numeración era «1.N».
  return n[1] === "1" && n[2] ? Number(n[2]) : Number(n[1]);
}

/** `jdk-21.0.4`, `java-17-openjdk-amd64`, `temurin-21`, `jdk1.8.0_392`, `zulu8.74`… */
export function parseJavaMajorFromPath(path: string): number | null {
  const p = path.replace(/\\/g, "/");
  const old = p.match(/(?:jdk|jre|java)-?1\.(\d)(?:\D|$)/i);
  if (old) return Number(old[1]);
  const m = p.match(/(?:jdk|jre|java|temurin|corretto|zulu|graalvm|openjdk)-?(\d{1,2})(?:\D|$)/i);
  return m ? Number(m[1]) : null;
}

const samePath = (a: string, b: string) =>
  a.replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();

export function javaMajorForPath(path: string, candidates: JavaCandidate[]): number | null {
  const found = candidates.find((c) => samePath(c.path, path));
  return parseJavaMajor(found?.version) ?? parseJavaMajorFromPath(path);
}

/** Vale la recomendada y la siguiente; Minecraft antiguo exige Java 8 exacto. */
export function isJavaMajorSuitable(major: number | null, recommended: number): boolean {
  if (major === null) return false;
  if (recommended <= 8) return major === 8;
  return major === recommended || major === recommended + 1;
}

export function pickBestJava(candidates: JavaCandidate[], recommended: number): JavaCandidate | null {
  const usable = candidates
    .map((c) => ({ c, major: parseJavaMajor(c.version) ?? parseJavaMajorFromPath(c.path) }))
    .filter((x) => isJavaMajorSuitable(x.major, recommended));
  return (usable.find((x) => x.major === recommended) ?? usable[0])?.c ?? null;
}

/** Una instancia traída de otro sistema puede guardar una ruta que aquí no existe. */
export function isForeignPath(path: string, os: "windows" | "osx" | "linux"): boolean {
  const drive = /^[a-z]:[\\/]/i.test(path.trim());
  return os === "windows" ? path.trim().startsWith("/") : drive;
}
