import { useEffect, useMemo, useRef, useState } from "react";
import { countCells, layer, layersOf, totalBlocks, type ShapeKind, type ShapeSpec } from "../../services/tools/shapes";
import { stacks } from "../../services/tools/recipes";
import { Card } from "../../ui/Card";
import { Field } from "../../ui/Field";
import { Tabs } from "../../ui/Tabs";
import { Toggle } from "../../ui/Toggle";
import { locale } from "../../i18n";

const KINDS: { value: ShapeKind; label: string }[] = [
  { value: "circle", label: "Círculo" },
  { value: "sphere", label: "Esfera" },
  { value: "dome", label: "Cúpula" },
  { value: "cone", label: "Cono" },
];
const MAX = 128;
const clamp = (v: string) => Math.min(MAX, Math.max(1, Math.floor(Number(v)) || 1));

export function ShapesTab() {
  const [kind, setKind] = useState<ShapeKind>("circle");
  const [size, setSize] = useState({ width: "15", depth: "15", height: "15" });
  const [same, setSame] = useState(true);
  const [filled, setFilled] = useState(false);
  const [at, setAt] = useState(0);
  const spec: ShapeSpec = useMemo(
    () => ({ kind, width: clamp(size.width), depth: clamp(same ? size.width : size.depth), height: clamp(size.height), filled }),
    [kind, size, same, filled],
  );
  const layers = layersOf(spec);
  const y = Math.min(at, layers - 1);
  const grid = useMemo(() => layer(spec, y), [spec, y]);
  const total = useMemo(() => totalBlocks(spec), [spec]);
  const here = countCells(grid);
  const set = (key: keyof typeof size) => (e: { target: { value: string } }) => setSize({ ...size, [key]: e.target.value });
  return (
    <div className="space-y-6">
      <Tabs label="Forma" items={KINDS} value={kind} onChange={setKind} />
      <div className="grid items-start gap-6 lg:grid-cols-[300px_1fr]">
        <Card>
          <div className="space-y-4">
            <Field label={same ? "Diámetro" : "Ancho"} type="number" min={1} max={MAX} value={size.width} onChange={set("width")} />
            {!same && <Field label="Fondo" type="number" min={1} max={MAX} value={size.depth} onChange={set("depth")} />}
            {kind !== "circle" && <Field label="Altura" type="number" min={1} max={MAX} value={size.height} onChange={set("height")} />}
            <div className="flex items-center justify-between gap-3 text-[13.5px]">
              Igual de ancho que de fondo
              <Toggle label="Igual de ancho que de fondo" checked={same} onChange={setSame} />
            </div>
            <div className="flex items-center justify-between gap-3 text-[13.5px]">
              Relleno por dentro
              <Toggle label="Relleno por dentro" checked={filled} onChange={setFilled} />
            </div>
          </div>
          <dl className="shape-count">
            <dt>Bloques en total</dt>
            <dd>{total.toLocaleString(locale())}</dd>
            {total >= 64 && <dd>{stacks(total)}</dd>}
          </dl>
        </Card>
        <Card
          title={layers > 1 ? `Capa ${y + 1} de ${layers}` : "Vista desde arriba"}
          action={<span className="text-[13px] text-ink-muted">{here === 1 ? "1 bloque" : `${here.toLocaleString(locale())} bloques`}</span>}
        >
          {layers > 1 && (
            <div className="mb-4 flex items-center gap-3">
              <button type="button" className="btn" disabled={!y} onClick={() => setAt(y - 1)}>
                Abajo
              </button>
              <input
                className="slider flex-1"
                type="range"
                aria-label="Capa"
                min={0}
                max={layers - 1}
                value={y}
                style={{ "--fill": `${(y / (layers - 1)) * 100}%` } as React.CSSProperties}
                onChange={(e) => setAt(Number(e.target.value))}
              />
              <button type="button" className="btn" disabled={y === layers - 1} onClick={() => setAt(y + 1)}>
                Arriba
              </button>
            </div>
          )}
          <Drawing grid={grid} />
        </Card>
      </div>
    </div>
  );
}

function Drawing({ grid }: { grid: boolean[][] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [spot, setSpot] = useState<{ x: number; z: number } | null>(null);
  const [cols, rows] = [grid[0].length, grid.length];
  const cell = Math.max(4, Math.min(28, Math.floor(620 / Math.max(cols, rows))));
  useEffect(() => {
    const c = canvas.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    const k = window.devicePixelRatio || 1;
    c.width = cols * cell * k;
    c.height = rows * cell * k;
    g.scale(k, k);
    const accent = getComputedStyle(c).getPropertyValue("--accent").trim() || "#ffc526";
    const gap = cell > 6 ? 1 : 0;
    // Las filas y columnas del centro van más claras: sirven para situarse.
    const middle = (i: number, n: number) => i === Math.floor(n / 2) || (n % 2 === 0 && i === n / 2 - 1);
    for (let z = 0; z < rows; z++) {
      for (let x = 0; x < cols; x++) {
        g.fillStyle = grid[z][x] ? accent : middle(x, cols) || middle(z, rows) ? "#3a4788" : "#202a5c";
        g.fillRect(x * cell, z * cell, cell - gap, cell - gap);
      }
    }
  }, [grid, cols, rows, cell]);
  const run = spot && grid[spot.z]?.[spot.x] ? rowRun(grid[spot.z], spot.x) : 0;
  return (
    <div>
      <div className="overflow-auto">
        <canvas
          ref={canvas}
          className="always-night mx-auto block"
          style={{ width: cols * cell, height: rows * cell }}
          role="img"
          aria-label={`Plano de ${cols} por ${rows} bloques`}
          onPointerMove={(e) => {
            const b = e.currentTarget.getBoundingClientRect();
            setSpot({ x: Math.floor((e.clientX - b.left) / cell), z: Math.floor((e.clientY - b.top) / cell) });
          }}
          onPointerLeave={() => setSpot(null)}
        />
      </div>
      <p className="mt-3 h-5 text-center text-[13px] text-ink-muted">
        {spot && grid[spot.z]?.[spot.x] !== undefined
          ? `Columna ${spot.x + 1}, fila ${spot.z + 1}${run > 1 ? ` · ${run} bloques seguidos` : ""}`
          : "Pasa el ratón para contar"}
      </p>
    </div>
  );
}

function rowRun(row: boolean[], x: number): number {
  let [a, b] = [x, x];
  while (row[a - 1]) a--;
  while (row[b + 1]) b++;
  return b - a + 1;
}
