const KNOWN = ["vanilla", "fabric", "forge", "neoforge", "custom"];

/** Clase del bloque que representa a cada loader. */
export function mineralClass(loader: string): string {
  return "m-" + (KNOWN.includes(loader) ? loader : "custom");
}
