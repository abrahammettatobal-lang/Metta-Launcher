/**
 * Dibujos de la barra y la mochila, en una cuadrícula de 16×16.
 * Cada uno es una lista de rectángulos «color x y ancho alto»; el contorno
 * oscuro se calcula solo, así que hay que dejar libre el borde.
 */
const COLORS: Record<string, string> = {
  w: "#ffffff", W: "#cbd6ee",
  s: "#9fadc4", S: "#6f7f9e",
  b: "#a8703f", B: "#7b4d2a", l: "#d9a566",
  g: "#62bd4c", G: "#3d8a3f",
  y: "#ffc526", Y: "#d99400",
  r: "#e8503f", R: "#b03434",
  c: "#6cc7f2", C: "#3485c9",
  p: "#b583ee", P: "#7c4cc4",
  o: "#f39243", n: "#2b3a7a", k: "#161c3f", f: "#f0bd94",
};
const OUTLINE = "#161c3f";

const DRAWINGS = {
  home: "R 7 1 2 1|r 6 2 4 1|R 5 3 6 1|r 4 4 8 1|R 3 5 10 1|r 2 6 12 1|R 1 7 14 1|l 3 8 10 6|b 3 13 10 1|B 7 9 3 5|c 4 9 2 2|c 11 9 1 2|y 9 11 1 1",
  instances: "g 5 1 6 2|b 5 3 6 4|B 6 4 2 1|B 9 5 1 1|s 1 8 6 6|S 2 10 2 1|S 5 12 1 1|S 4 9 1 1|y 9 8 6 6|Y 10 9 2 1|Y 12 11 2 1|Y 10 12 1 1",
  explore: "s 5 1 6 1|s 3 2 10 2|s 2 4 12 8|s 3 12 10 1|s 5 13 6 1|n 5 3 6 1|n 4 4 8 8|n 5 12 6 0|r 9 5 2 2|r 8 6 2 2|w 7 8 2 1|w 5 9 2 2|w 6 8 2 2|S 3 12 10 1|S 5 13 6 1",
  content: "b 2 3 12 10|l 3 4 10 3|b 2 7 12 1|l 3 9 10 3|B 2 3 12 1|B 2 12 12 1|B 2 3 1 10|B 13 3 1 10|k 2 7 12 1|W 7 6 2 4|s 7 9 2 1",
  worlds: "C 5 1 6 14|C 3 2 10 12|C 1 5 14 6|C 2 3 12 10|c 4 3 4 2|g 6 2 4 3|g 3 5 5 3|g 4 8 3 2|G 5 9 2 2|g 10 6 4 3|g 11 9 2 3|g 8 12 3 2|w 3 3 2 1",
  servers: "g 1 11 2 3|g 4 9 2 5|g 7 6 2 8|g 10 4 2 10|g 13 1 2 13|G 1 13 2 1|G 4 13 2 1|G 7 13 2 1|G 10 13 2 1|G 13 13 2 1",
  hosting: "s 2 1 12 6|s 2 9 12 6|S 2 6 12 1|S 2 14 12 1|n 4 3 5 2|n 4 11 5 2|g 11 3 2 2|y 11 11 2 2|S 4 7 1 2|S 11 7 1 2",
  screenshots: "b 1 2 14 12|l 1 2 14 1|B 1 13 14 1|c 3 4 10 8|y 10 5 2 2|g 3 9 10 3|G 4 8 3 2|G 9 8 2 1|w 4 5 3 1",
  settings: "s 7 1 2 14|s 1 7 14 2|s 3 3 10 10|s 2 4 1 0|S 3 12 10 1|S 7 14 2 1|n 6 6 4 4|s 2 2 3 3|s 11 2 3 3|s 2 11 3 3|s 11 11 3 3|W 4 3 8 1|S 11 13 3 1|S 2 13 3 1",
  backpack: "B 5 1 6 1|B 5 1 1 3|B 10 1 1 3|b 3 3 10 11|l 4 3 8 2|b 1 8 2 5|b 13 8 2 5|B 1 12 2 1|B 13 12 2 1|B 3 13 10 1|l 4 8 8 5|B 4 8 8 1|y 7 7 2 3|B 3 6 10 1",
  bedrock: "S 2 2 12 12|s 3 3 4 2|k 8 3 3 2|s 10 6 3 3|k 3 7 3 2|s 5 10 4 2|k 10 11 3 2|k 7 7 2 2|s 3 12 1 1",
  guide: "r 1 3 7 11|r 8 3 7 11|w 2 2 5 10|w 9 2 5 10|W 6 2 1 10|W 9 2 1 10|S 3 4 3 1|S 3 6 2 1|S 3 8 3 1|C 11 4 2 2|S 11 7 2 1|S 11 9 2 1|R 1 13 14 1",
  blueprints: "C 2 2 12 12|c 2 2 12 1|w 4 5 8 1|w 4 11 8 1|w 4 5 1 7|w 11 5 1 7|w 7 8 1 3|w 8 8 4 1|n 2 13 12 1",
  lab: "W 6 1 4 2|w 6 3 1 3|c 7 3 2 3|W 9 3 1 3|w 5 6 6 1|w 3 7 10 1|p 3 8 10 6|p 4 14 8 0|P 3 12 10 2|w 4 9 1 2|w 8 9 1 1|w 10 10 1 1",
  history: "Y 5 1 6 14|Y 3 2 10 12|Y 1 5 14 6|Y 2 3 12 10|w 5 3 6 10|w 3 5 10 6|w 4 4 8 8|k 7 4 2 5|k 8 7 3 2",
  storage: "b 3 1 10 14|b 2 3 12 10|l 4 2 2 12|B 7 2 1 12|l 9 2 2 12|B 12 3 1 10|S 2 4 12 1|S 2 11 12 1|s 3 4 4 1|s 3 11 4 1",
  logs: "w 3 1 10 14|W 12 1 1 14|W 3 14 10 1|S 5 3 6 1|S 5 5 4 1|r 5 7 6 1|S 5 9 5 1|S 5 11 6 1",
  diagnostics: "r 2 3 5 6|r 9 3 5 6|r 1 4 14 4|r 6 5 4 6|r 3 8 10 2|r 4 9 8 2|r 6 11 4 2|r 7 13 2 1|w 3 4 2 2|R 11 8 2 1|R 10 9 2 1|R 9 11 1 1|R 13 5 1 3",
  accounts: "f 2 2 12 12|B 2 2 12 4|B 2 6 2 1|B 12 6 2 1|w 4 8 2 2|w 10 8 2 2|C 5 8 1 2|C 10 8 1 2|b 7 10 2 1|R 6 12 4 1",
  create: "g 6 2 4 12|g 2 6 12 4|G 6 13 4 1|G 2 9 4 1|G 10 9 4 1",
  diary: "R 3 1 10 14|r 4 2 9 10|w 4 13 9 1|R 3 1 1 14|y 7 4 4 1|y 7 6 3 1|y 11 10 2 2",
  textures: "l 11 1 3 3|b 9 3 3 3|b 8 5 2 3|s 6 7 3 2|S 5 8 3 2|p 3 9 4 3|p 2 11 4 3|P 1 13 4 1|p 1 12 2 2",
  sounds: "p 6 2 8 3|P 6 4 8 1|p 6 2 2 10|p 12 2 2 8|p 3 10 5 4|p 9 8 5 4|P 3 13 5 1|P 9 11 5 1",
  texts: "l 1 2 14 8|b 1 9 14 1|b 1 2 14 1|B 7 10 2 5|B 3 4 10 1|B 4 6 8 1|B 3 8 6 0",
  skins: "c 1 2 4 5|c 11 2 4 5|c 4 2 2 2|c 10 2 2 2|c 4 4 8 10|C 4 12 8 2|C 1 6 3 1|C 12 6 3 1|C 6 4 4 1|w 5 6 1 3|C 11 7 1 7",
  configs: "s 3 11 10 3|S 3 13 10 1|b 7 6 2 5|b 8 4 2 3|r 9 1 4 4|R 9 4 4 1|w 10 2 1 1",
  recording: "S 1 4 10 9|s 2 5 8 5|S 11 7 1 3|s 12 5 2 7|r 4 6 3 3|W 2 5 8 1",
} as const;

export type SpriteName = keyof typeof DRAWINGS;

const N = 16;

/** Junta en tiras las celdas seguidas del mismo color. */
function build(spec: string): { x: number; y: number; w: number; c: string }[] {
  const cells: (string | null)[] = Array(N * N).fill(null);
  for (const part of spec.split("|")) {
    const [c, ...nums] = part.split(" ");
    const [x, y, w, h] = nums.map(Number) as [number, number, number, number];
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) cells[j * N + i] = COLORS[c!]!;
  }
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= N || y >= N ? null : cells[y * N + x]);
  const out = cells.map((c, i) => {
    if (c) return c;
    const x = i % N;
    const y = Math.floor(i / N);
    return at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1) ? OUTLINE : null;
  });
  const runs: { x: number; y: number; w: number; c: string }[] = [];
  out.forEach((c, i) => {
    if (!c) return;
    const last = runs[runs.length - 1];
    const x = i % N;
    const y = Math.floor(i / N);
    if (last && last.c === c && last.y === y && last.x + last.w === x) last.w++;
    else runs.push({ x, y, w: 1, c });
  });
  return runs;
}

const cache = new Map<SpriteName, ReturnType<typeof build>>();

/** Tamaños múltiplos de 16 para que cada píxel del dibujo caiga entero. */
export function Sprite({ name, size = 32, className }: { name: SpriteName; size?: number; className?: string }) {
  let runs = cache.get(name);
  if (!runs) cache.set(name, (runs = build(DRAWINGS[name])));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${N} ${N}`} shapeRendering="crispEdges" className={className} aria-hidden>
      {runs.map((r) => (
        <rect key={`${r.x}-${r.y}`} x={r.x} y={r.y} width={r.w} height={1} fill={r.c} />
      ))}
    </svg>
  );
}

/** Triángulo de «Jugar» en escalones, del color del texto. */
export function PlayGlyph({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 7 7" shapeRendering="crispEdges" fill="currentColor" aria-hidden>
      <path d="M2 0h1v1h1v1h1v1h1v1h-1v1h-1v1h-1v1h-1z" />
    </svg>
  );
}
