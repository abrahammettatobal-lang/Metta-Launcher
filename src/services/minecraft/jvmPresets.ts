import { parseJvmArgs } from "./launchArgs";

/** Conjuntos de argumentos de Java listos para usar. */

export interface JvmPreset {
  id: string;
  label: string;
  description: string;
  args: string[];
  /** Versión mínima de Java que los admite. */
  minJava: number;
}

export const JVM_PRESETS: JvmPreset[] = [
  {
    id: "none",
    label: "Predeterminado",
    description: "Deja que Java decida. Lo mejor si todo va bien.",
    args: [],
    minJava: 8,
  },
  {
    id: "g1",
    label: "G1 equilibrado",
    description: "Menos tirones con mods, con pausas cortas y predecibles.",
    minJava: 8,
    args: [
      "-XX:+UseG1GC",
      "-XX:+ParallelRefProcEnabled",
      "-XX:MaxGCPauseMillis=50",
      "-XX:+UnlockExperimentalVMOptions",
      "-XX:G1NewSizePercent=20",
      "-XX:G1ReservePercent=20",
      "-XX:G1HeapRegionSize=16M",
      "-XX:+DisableExplicitGC",
    ],
  },
  {
    id: "zgc",
    label: "ZGC generacional",
    description: "Pausas casi nulas. Pide 6 GB o más y varios núcleos.",
    minJava: 21,
    args: ["-XX:+UseZGC", "-XX:+ZGenerational"],
  },
  {
    id: "shenandoah",
    label: "Shenandoah",
    description: "Parecido a ZGC con menos memoria. No está en todos los Java.",
    minJava: 17,
    args: ["-XX:+UseShenandoahGC"],
  },
  {
    id: "low",
    label: "Poca memoria",
    description: "Para equipos con 4 GB: gasta menos, a cambio de algún tirón.",
    minJava: 8,
    args: ["-XX:+UseSerialGC", "-XX:MinHeapFreeRatio=10", "-XX:MaxHeapFreeRatio=25"],
  },
];

const lines = parseJvmArgs;

/** Un argumento sin su valor: `-XX:G1ReservePercent=20` → `G1ReservePercent`. */
const flag = (arg: string) => /^-XX:[+-]?([A-Za-z0-9]+)/.exec(arg)?.[1] ?? null;
const PRESET_FLAGS = new Set(JVM_PRESETS.flatMap((p) => p.args.map(flag)));
const isPresetArg = (arg: string) => {
  const f = flag(arg);
  return f !== null && (PRESET_FLAGS.has(f) || /^Use\w+GC$/.test(f));
};

/** Preset que coincide con el texto; `null` si está personalizado. */
export function matchPreset(text: string): JvmPreset | null {
  const mine = lines(text).filter(isPresetArg).sort().join("\n");
  return JVM_PRESETS.find((p) => [...p.args].sort().join("\n") === mine) ?? null;
}

/** Cambia de preset y conserva los argumentos que añadió la persona. */
export function applyPreset(text: string, preset: JvmPreset): string {
  return [...preset.args, ...lines(text).filter((a) => !isPresetArg(a))].join("\n");
}

/** Problemas que harían que Java no arrancara. */
export function jvmWarnings(text: string, java: number | null): string[] {
  const args = lines(text);
  const out: string[] = [];
  const collectors = args.filter((a) => /^-XX:\+Use\w+GC$/.test(a));
  if (new Set(collectors).size > 1) out.push("Hay más de un recolector de memoria: Java no arrancará.");
  if (args.some((a) => /^-Xm[xs]/i.test(a))) out.push("La memoria se elige arriba: -Xmx y -Xms aquí la contradicen.");
  if (args.some((a) => /^-Xms/.test(a) && !/^-Xms\d+[kKmMgG]?$/.test(a))) out.push("-Xms no tiene un tamaño válido.");
  for (const a of args) if (!a.startsWith("-") && !a.startsWith("@")) out.push(`«${a}» no parece un argumento de Java.`);
  if (java !== null) {
    if (java < 21 && args.includes("-XX:+ZGenerational")) out.push(`ZGC generacional necesita Java 21 y esta versión usa Java ${java}.`);
    if (java < 15 && args.includes("-XX:+UseZGC")) out.push(`ZGC necesita Java 15 y esta versión usa Java ${java}.`);
    if (java >= 14 && args.includes("-XX:+UseConcMarkSweepGC")) out.push("El recolector CMS desapareció en Java 14.");
  }
  return out;
}
