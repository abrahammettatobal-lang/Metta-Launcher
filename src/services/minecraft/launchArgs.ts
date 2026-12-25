/** `1920x1080`, `1920 × 1080`… `null` si no es una resolución usable. */
export function parseResolution(raw: string | null | undefined): { width: number; height: number } | null {
  const m = raw?.trim().match(/^(\d{2,5})\s*[x×*]\s*(\d{2,5})$/i);
  if (!m) return null;
  const width = Number(m[1]);
  const height = Number(m[2]);
  return width >= 320 && height >= 240 ? { width, height } : null;
}

/** Opciones de Java que llevan su valor en el argumento siguiente. */
const WITH_VALUE = /^(--(add-(opens|exports|modules|reads)|module-path|patch-module|limit-modules|upgrade-module-path|enable-native-access|class-path)|-(cp|classpath|p|jar))$/;
const isOption = (word: string) => /^--?[A-Za-z]/.test(word);

/** Palabras de una línea; lo que va entre comillas es una sola, sin las comillas. */
function words(line: string): string[] {
  const out = line.match(/(?:"[^"]*"|'[^']*'|[^\s"']|["'])+/g) ?? [];
  return out.map((w) => w.replace(/"([^"]*)"|'([^']*)'/g, (_, a?: string, b?: string) => a ?? b ?? ""));
}

function parse(text: string, separate: (option: string) => boolean): string[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const out: string[] = [];
    let last: string | null = null;
    for (const word of words(line)) {
      if (isOption(word)) {
        out.push((last = word));
      } else if (last === null || (separate(last) && out[out.length - 1] === last)) {
        out.push(word);
        last ??= "";
      } else {
        // Una ruta con espacios sin comillas: sigue siendo el mismo valor.
        out[out.length - 1] += ` ${word}`;
      }
    }
    return out;
  });
}

/** Argumentos de Java escritos uno por línea o todos seguidos, como se copian de cualquier guía. */
export const parseJvmArgs = (text: string) => parse(text, (o) => WITH_VALUE.test(o));
/** Los del juego: `--server mi.host --port 25565`. */
export const parseGameArgs = (text: string) => parse(text, () => true);
