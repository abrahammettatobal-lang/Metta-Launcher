import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { MapView } from "../../services/api/map";
import { SMALL, TileStore } from "../../services/map/tiles";
import { slimeRegion } from "../../services/map/slime";
import { structureKind, structureName } from "../../services/map/places";
import { fit, REGION, ruler, toScreen, toWorld, visibleRegions, zoomAt, type Size, type Viewport } from "../../services/map/viewport";
import { locale, t } from "../../i18n";

export interface Pin {
  key: string;
  name: string;
  x: number;
  z: number;
  color: string;
  shape: "person" | "home" | "mark" | "structure";
}

export interface MapHandle {
  goTo: (x: number, z: number, scale?: number) => void;
  zoom: (factor: number) => void;
  showAll: () => void;
}

interface Props {
  view: MapView;
  regions: [number, number][];
  start: { x: number; z: number };
  pins: Pin[];
  selected: { x: number; z: number } | null;
  /** Esquinas de la zona que se está eligiendo. */
  area?: [{ x: number; z: number }, { x: number; z: number }] | null;
  hidden: ReadonlySet<string>;
  grid: boolean;
  /** Semilla para señalar los chunks de slime, o `null`. */
  slime: string | null;
  onHover: (at: { x: number; z: number } | null) => void;
  onPick: (at: { x: number; z: number; pin: Pin | null }) => void;
  onFound: (structures: Pin[], pending: number) => void;
}

const FONT = '12px "Geist Variable", system-ui, sans-serif';

function drawPin(g: CanvasRenderingContext2D, p: Pin, x: number, y: number, active: boolean) {
  const r = active ? 8 : p.shape === "structure" ? 5 : 6.5;
  g.beginPath();
  if (p.shape === "structure") {
    g.moveTo(x, y - r);
    g.lineTo(x + r, y);
    g.lineTo(x, y + r);
    g.lineTo(x - r, y);
    g.closePath();
  } else if (p.shape === "home") {
    g.moveTo(x, y - r - 1);
    g.lineTo(x + r, y);
    g.lineTo(x + r - 1.5, y + r);
    g.lineTo(x - r + 1.5, y + r);
    g.lineTo(x - r, y);
    g.closePath();
  } else if (p.shape === "mark") {
    // La punta señala el sitio exacto.
    g.arc(x, y - 11, r, Math.PI * 0.8, Math.PI * 0.2);
    g.lineTo(x, y);
    g.closePath();
  } else g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = p.color;
  g.strokeStyle = "#0e1433";
  g.lineWidth = 2;
  g.stroke();
  g.fill();
}

function drawLabel(g: CanvasRenderingContext2D, text: string, x: number, y: number) {
  g.font = FONT;
  const w = g.measureText(text).width;
  g.fillStyle = "rgba(14, 20, 51, 0.82)";
  g.beginPath();
  g.roundRect(x - w / 2 - 6, y, w + 12, 19, 5);
  g.fill();
  g.fillStyle = "#f1f4ff";
  g.fillText(text, x - w / 2, y + 13.5);
}

export const WorldMap = forwardRef<MapHandle, Props>(function WorldMap(props, handle) {
  const { view, regions, start, onFound } = props;
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useRef<Size>({ width: 0, height: 0 });
  const port = useRef<Viewport>({ ...start, scale: 1.5 });
  const latest = useRef(props);
  const frame = useRef(0);
  const store = useRef<TileStore | null>(null);
  const shown = useRef<(Pin & { px: number; py: number })[]>([]);
  const over = useRef<string | null>(null);
  /** Encuadrando todo: se reajusta según se descubre qué zonas están vacías. */
  const fitting = useRef(false);
  const known = useMemo(() => new Set(regions.map(([x, z]) => `${x},${z}`)), [regions]);

  const fitAll = useCallback(() => {
    const full = regions.filter(([x, z]) => !store.current?.get(x, z)?.empty);
    port.current = fit(full.length ? full : regions, size.current);
  }, [regions]);

  const paint = useCallback(() => {
    frame.current = 0;
    const el = canvas.current;
    const g = el?.getContext("2d");
    const tiles = store.current;
    const { width, height } = size.current;
    if (!el || !g || !tiles || !width) return;
    const v = port.current;
    const p = latest.current;
    const dpr = window.devicePixelRatio || 1;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, height);
    const visible = visibleRegions(v, size.current, known);
    // Con la vista muy alejada basta la miniatura.
    const sharp = v.scale * dpr > SMALL / REGION;
    tiles.want(visible, sharp);
    const side = REGION * v.scale;
    g.imageSmoothingEnabled = v.scale * dpr < 1;
    for (const [x, z] of visible) {
      const at = toScreen(v, size.current, x * REGION, z * REGION);
      const tile = tiles.get(x, z);
      const picture = (sharp && tile?.full) || tile?.small;
      // Medio píxel de más tapa la rendija entre dos zonas.
      if (picture) g.drawImage(picture, at.px, at.py, side + 0.5, side + 0.5);
      else {
        g.fillStyle = tile?.state === "failed" ? "rgba(208, 87, 76, 0.12)" : "rgba(255, 255, 255, 0.03)";
        g.fillRect(at.px, at.py, side - 1, side - 1);
      }
      if (p.slime && v.scale >= 0.25) {
        const cells = slimeRegion(p.slime, x, z);
        g.fillStyle = "rgba(108, 214, 92, 0.32)";
        for (let i = 0; i < 1024; i++)
          if (cells[i]) g.fillRect(at.px + (i % 32) * 16 * v.scale, at.py + (i >> 5) * 16 * v.scale, 16 * v.scale, 16 * v.scale);
      }
    }
    if (p.grid) {
      const step = (v.scale >= 0.75 ? 16 : REGION) * v.scale;
      const origin = toScreen(v, size.current, 0, 0);
      g.strokeStyle = "rgba(255, 255, 255, 0.16)";
      g.lineWidth = 1;
      g.beginPath();
      for (let x = ((origin.px % step) + step) % step; x < width; x += step) {
        g.moveTo(Math.round(x) + 0.5, 0);
        g.lineTo(Math.round(x) + 0.5, height);
      }
      for (let y = ((origin.py % step) + step) % step; y < height; y += step) {
        g.moveTo(0, Math.round(y) + 0.5);
        g.lineTo(width, Math.round(y) + 0.5);
      }
      g.stroke();
    }

    const list: typeof shown.current = [];
    const place = (pin: Pin) => {
      const { px, py } = toScreen(v, size.current, pin.x, pin.z);
      if (px > -20 && py > -20 && px < width + 20 && py < height + 30) list.push({ ...pin, px, py });
    };
    for (const [x, z] of visible)
      for (const s of tiles.get(x, z)?.structures ?? []) {
        const kind = structureKind(s.id);
        if (!p.hidden.has(kind.key))
          place({ key: `${s.id}|${s.x}|${s.z}`, name: structureName(s.id), x: s.x, z: s.z, color: kind.color, shape: "structure" });
      }
    p.pins.forEach(place);
    shown.current = list;
    for (const pin of list) drawPin(g, pin, pin.px, pin.py, pin.key === over.current);
    for (const pin of list)
      if (pin.key === over.current || pin.shape !== "structure") drawLabel(g, pin.name, pin.px, pin.py + (pin.shape === "mark" ? 4 : 11));
    if (p.selected) {
      const { px, py } = toScreen(v, size.current, p.selected.x + 0.5, p.selected.z + 0.5);
      const half = Math.max(5, v.scale / 2 + 1);
      g.lineWidth = 3;
      g.strokeStyle = "#0e1433";
      g.strokeRect(px - half, py - half, half * 2, half * 2);
      g.lineWidth = 1.5;
      g.strokeStyle = "#ffffff";
      g.strokeRect(px - half, py - half, half * 2, half * 2);
    }
    if (p.area) {
      const [a, b] = p.area;
      const from = toScreen(v, size.current, Math.min(a.x, b.x), Math.min(a.z, b.z));
      const to = toScreen(v, size.current, Math.max(a.x, b.x) + 1, Math.max(a.z, b.z) + 1);
      g.fillStyle = "rgba(255, 197, 38, 0.24)";
      g.fillRect(from.px, from.py, to.px - from.px, to.py - from.py);
      g.lineWidth = 2;
      g.strokeStyle = "#ffc526";
      g.strokeRect(from.px, from.py, to.px - from.px, to.py - from.py);
      drawLabel(g, `${Math.abs(a.x - b.x) + 1} × ${Math.abs(a.z - b.z) + 1}`, (from.px + to.px) / 2, to.py + 6);
    }
    const r = ruler(v.scale);
    g.fillStyle = "rgba(14, 20, 51, 0.7)";
    g.beginPath();
    g.roundRect(12, height - 42, r.px + 20, 30, 7);
    g.fill();
    g.fillStyle = "#f1f4ff";
    g.font = FONT;
    g.fillText(t(`${r.blocks.toLocaleString(locale())} ${r.blocks === 1 ? "bloque" : "bloques"}`), 22, height - 25);
    g.fillRect(22, height - 19, r.px, 2);
  }, [known]);

  const redraw = useCallback(() => {
    frame.current ||= requestAnimationFrame(paint);
  }, [paint]);

  useEffect(() => {
    latest.current = props;
    redraw();
  });

  useEffect(() => {
    const found = () => {
      redraw();
      const tiles = store.current;
      if (!tiles) return;
      if (fitting.current && !tiles.pending) {
        fitting.current = false;
        fitAll();
      }
      const seen = new Map<string, Pin>();
      for (const s of tiles.all().flatMap((t) => t.structures)) {
        const key = `${s.id}|${s.x}|${s.z}`;
        seen.set(key, { key, name: structureName(s.id), x: s.x, z: s.z, color: structureKind(s.id).color, shape: "structure" });
      }
      onFound([...seen.values()], tiles.pending);
    };
    const mine = new TileStore(view, found);
    store.current = mine;
    onFound([], 0);
    redraw();
    return () => mine.close();
  }, [view, redraw, onFound, fitAll]);

  // Cambiar de dimensión lleva a su punto de partida.
  useEffect(() => {
    port.current = { ...port.current, x: start.x, z: start.z };
    redraw();
  }, [start.x, start.z, redraw]);

  useEffect(() => {
    const el = box.current!;
    const watch = new ResizeObserver(() => {
      const c = canvas.current;
      if (!c) return;
      const dpr = window.devicePixelRatio || 1;
      size.current = { width: el.clientWidth, height: el.clientHeight };
      c.width = Math.round(el.clientWidth * dpr);
      c.height = Math.round(el.clientHeight * dpr);
      // Cambiar el tamaño borra el dibujo: se repinta en el mismo fotograma.
      paint();
    });
    watch.observe(el);
    // React registra la rueda como pasiva y no dejaría frenar el desplazamiento de la página.
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const b = el.getBoundingClientRect();
      const lines = e.deltaMode === 1 ? 30 : 1;
      port.current = zoomAt(port.current, size.current, e.clientX - b.left, e.clientY - b.top, Math.exp(-Math.max(-200, Math.min(200, e.deltaY * lines)) * 0.002));
      redraw();
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      watch.disconnect();
      el.removeEventListener("wheel", wheel);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [paint, redraw]);

  const zoom = useCallback(
    (factor: number) => {
      const { width, height } = size.current;
      port.current = zoomAt(port.current, size.current, width / 2, height / 2, factor);
      redraw();
    },
    [redraw],
  );
  useImperativeHandle(
    handle,
    () => ({
      goTo: (x, z, scale) => {
        port.current = { x, z, scale: scale ?? Math.max(port.current.scale, 1.5) };
        redraw();
      },
      zoom,
      showAll: () => {
        fitAll();
        fitting.current = regions.some(([x, z]) => !store.current?.get(x, z));
        redraw();
      },
    }),
    [regions, redraw, zoom, fitAll],
  );

  // ── Ratón y teclado ──
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const local = (e: PointerEvent) => {
    const b = box.current!.getBoundingClientRect();
    return { px: e.clientX - b.left, py: e.clientY - b.top };
  };
  const nearest = (px: number, py: number) => {
    let best: (typeof shown.current)[number] | null = null;
    let distance = 13;
    for (const pin of shown.current) {
      const d = Math.hypot(pin.px - px, pin.py - (pin.shape === "mark" ? 9 : 0) - py);
      if (d < distance) [best, distance] = [pin, d];
    }
    return best;
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    fitting.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, moved: false };
  };
  const move = (e: PointerEvent) => {
    const { px, py } = local(e);
    const d = drag.current;
    if (d) {
      const [dx, dy] = [e.clientX - d.x, e.clientY - d.y];
      // Un clic con el pulso tembloroso sigue siendo un clic.
      if (!d.moved && Math.hypot(dx, dy) < 4) return;
      const v = port.current;
      port.current = { ...v, x: v.x - dx / v.scale, z: v.z - dy / v.scale };
      drag.current = { x: e.clientX, y: e.clientY, moved: true };
      redraw();
    } else {
      const pin = nearest(px, py)?.key ?? null;
      if (pin !== over.current) {
        over.current = pin;
        redraw();
      }
    }
    const at = toWorld(port.current, size.current, px, py);
    props.onHover({ x: Math.floor(at.x), z: Math.floor(at.z) });
  };
  const up = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    const { px, py } = local(e);
    const pin = nearest(px, py);
    const at = pin ?? toWorld(port.current, size.current, px, py);
    props.onPick({ x: Math.floor(at.x), z: Math.floor(at.z), pin });
  };
  const keys = (e: KeyboardEvent) => {
    const step = 90 / port.current.scale;
    const go: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (go[e.key]) {
      const v = port.current;
      port.current = { ...v, x: v.x + go[e.key][0], z: v.z + go[e.key][1] };
      redraw();
    } else if (e.key === "+" || e.key === "=") zoom(1.4);
    else if (e.key === "-") zoom(1 / 1.4);
    else return;
    e.preventDefault();
  };

  return (
    <div
      ref={box}
      className="map-box"
      tabIndex={0}
      role="application"
      aria-label="Mapa del mundo. Flechas para moverte, más y menos para acercar o alejar."
      onKeyDown={keys}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => (drag.current = null)}
      onPointerLeave={() => {
        over.current = null;
        props.onHover(null);
        redraw();
      }}
    >
      <canvas ref={canvas} />
    </div>
  );
});
