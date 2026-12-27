import { locale } from "../../i18n";

/** Lo que el registro del juego cuenta sobre cómo fue la partida. */
export interface Signs {
  /** Veces que el mundo no llegó a tiempo. */
  behind: number;
  /** El peor atraso, en milisegundos. */
  worstMs: number;
  outOfMemory: boolean;
}

const LATE = /Can't keep up!.*?(?:Running (\d+)ms|(\d+)ms behind)/;

export function readSigns(log: string): Signs {
  const out: Signs = { behind: 0, worstMs: 0, outOfMemory: false };
  for (const line of log.split("\n")) {
    if (line.includes("Can't keep up!")) {
      const m = LATE.exec(line);
      out.behind++;
      out.worstMs = Math.max(out.worstMs, Number(m?.[1] ?? m?.[2] ?? 0));
    } else if (line.includes("java.lang.OutOfMemoryError")) out.outOfMemory = true;
  }
  return out;
}

export const gigas = (mb: number) => `${(mb / 1024).toLocaleString(locale(), { maximumFractionDigits: 1 })} GB`;

export function signsText(s: Signs): string {
  if (s.outOfMemory) return "Se quedó sin memoria.";
  if (!s.behind) return "El mundo no se atrasó ninguna vez.";
  const worst = s.worstMs >= 1000 ? `, la peor de ${(s.worstMs / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 })} segundos` : "";
  return s.behind === 1 ? `El mundo se atrasó una vez${worst.replace("la peor de", "de")}.` : `El mundo se atrasó ${s.behind} veces${worst}.`;
}
