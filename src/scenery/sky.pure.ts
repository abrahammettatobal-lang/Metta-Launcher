/** Qué hora se ve en la app. `auto` sigue el reloj del equipo. */
export type SkyMode = "auto" | "day" | "night";
export type Phase = "dawn" | "day" | "dusk" | "night";

export function phaseAt(hour: number): Phase {
  if (hour >= 6 && hour < 8) return "dawn";
  if (hour >= 8 && hour < 18) return "day";
  if (hour >= 18 && hour < 20) return "dusk";
  return "night";
}

export const phaseFor = (mode: SkyMode, hour: number): Phase => (mode === "auto" ? phaseAt(hour) : mode);

/** La interfaz solo tiene dos caras: el amanecer es de día y el atardecer, de noche. */
export const isLight = (phase: Phase) => phase === "day" || phase === "dawn";
