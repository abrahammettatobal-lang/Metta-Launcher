/** Cuánta memoria tiene sentido dar al juego en cada equipo. */

const STEP = 512;
const down = (mb: number) => Math.floor(mb / STEP) * STEP;

/** Límites del deslizador: deja algo al sistema y nunca esconde lo ya elegido. */
export function memoryLimits(total: number | null, chosen: number): { min: number; max: number } {
  const room = total ? Math.max(2048, down(total - 1536)) : 16384;
  return { min: Math.min(1024, chosen), max: Math.max(room, chosen) };
}

export function suggestedMemory(total: number | null, modded: boolean): number {
  const wanted = modded ? 6144 : 4096;
  if (!total) return wanted;
  return Math.max(1024, Math.min(wanted, down(total / 2)));
}

export function memoryAdvice(
  chosen: number,
  total: number | null,
  modded: boolean,
): { tone: "warn" | "bad"; text: string } | null {
  if (total && chosen > total) return { tone: "bad", text: "Es más memoria de la que tiene tu equipo: el juego puede no arrancar." };
  if (total && chosen > total * 0.75) return { tone: "warn", text: "Le dejas muy poca memoria al sistema. Si todo va a tirones, baja un poco." };
  if (chosen < 2048) return { tone: "warn", text: "Las versiones modernas necesitan al menos 2 GB." };
  if (modded && chosen < 4096) return { tone: "warn", text: "Con mods suelen hacer falta 4 GB o más." };
  if (chosen > 12288) return { tone: "warn", text: "Más de 12 GB rara vez ayuda y puede causar pausas largas al limpiar la memoria." };
  return null;
}
