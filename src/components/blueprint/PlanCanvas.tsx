import { useCallback, useEffect, useImperativeHandle, useRef, forwardRef, type KeyboardEvent, type PointerEvent } from "react";
import { toScreen, toWorld, zoomAt, type Size, type Viewport } from "../../services/map/viewport";

export interface PlanHandle {
  zoom: (factor: number) => void;
  fit: () => void;
}

interface Props {
  image: ImageData | null;
  /** Cada píxel es un bloque: se ve nítido y con cuadrícula. */
  cells: boolean;
  /** Al cambiar se vuelve a encuadrar. */
  frame: string;
  label: string;
  onHover?: (cell: { x: number; y: number } | null) => void;
}

const MAX = 64;

/** Imagen que se puede mover y acercar. */
export const PlanCanvas = forwardRef<PlanHandle, Props>(function PlanCanvas({ image, cells, frame, label, onHover }, handle) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useRef<Size>({ width: 0, height: 0 });
  const port = useRef<Viewport>({ x: 0, z: 0, scale: 1 });
  const source = useRef<HTMLCanvasElement | null>(null);
  /** Mientras no se toque, sigue encuadrado aunque cambie el tamaño. */
  const touched = useRef(false);
  const pixelated = useRef(cells);
  pixelated.current = cells;

  const paint = useCallback(() => {
    const el = canvas.current;
    const g = el?.getContext("2d");
    if (!el || !g) return;
    const { width, height } = size.current;
    const dpr = window.devicePixelRatio || 1;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, height);
    const from = source.current;
    if (!from) return;
    if (!touched.current) {
      const scale = Math.min((width * 0.92) / from.width, (height * 0.92) / from.height, pixelated.current ? 40 : 1.6);
      port.current = { x: from.width / 2, z: from.height / 2, scale };
    }
    const v = port.current;
    const at = toScreen(v, size.current, 0, 0);
    g.imageSmoothingEnabled = !pixelated.current && v.scale < 2;
    g.drawImage(from, at.px, at.py, from.width * v.scale, from.height * v.scale);
    if (!pixelated.current) return;
    g.lineWidth = 1;
    const [w, h] = [from.width * v.scale, from.height * v.scale];
    g.strokeStyle = "rgba(255, 255, 255, 0.22)";
    g.strokeRect(at.px, at.py, w, h);
    if (v.scale < 7) return;
    // Una línea más marcada cada cinco, para contar sin perderse.
    for (const strong of [false, true]) {
      g.strokeStyle = strong ? "rgba(255, 255, 255, 0.3)" : "rgba(255, 255, 255, 0.09)";
      g.beginPath();
      for (let i = 1; i < from.width; i++)
        if ((i % 5 === 0) === strong) {
          const x = Math.round(at.px + i * v.scale) + 0.5;
          g.moveTo(x, at.py);
          g.lineTo(x, at.py + h);
        }
      for (let i = 1; i < from.height; i++)
        if ((i % 5 === 0) === strong) {
          const y = Math.round(at.py + i * v.scale) + 0.5;
          g.moveTo(at.px, y);
          g.lineTo(at.px + w, y);
        }
      g.stroke();
    }
  }, []);

  useEffect(() => {
    touched.current = false;
  }, [frame]);

  useEffect(() => {
    if (!image) source.current = null;
    else {
      const c = document.createElement("canvas");
      c.width = image.width;
      c.height = image.height;
      c.getContext("2d")!.putImageData(image, 0, 0);
      source.current = c;
    }
    paint();
  }, [image, paint]);

  useEffect(() => {
    const el = box.current!;
    const watch = new ResizeObserver(() => {
      const c = canvas.current;
      if (!c) return;
      const dpr = window.devicePixelRatio || 1;
      size.current = { width: el.clientWidth, height: el.clientHeight };
      c.width = Math.round(el.clientWidth * dpr);
      c.height = Math.round(el.clientHeight * dpr);
      paint();
    });
    watch.observe(el);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const b = el.getBoundingClientRect();
      const lines = e.deltaMode === 1 ? 30 : 1;
      touched.current = true;
      port.current = zoomAt(port.current, size.current, e.clientX - b.left, e.clientY - b.top, Math.exp(-Math.max(-200, Math.min(200, e.deltaY * lines)) * 0.002), MAX);
      paint();
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      watch.disconnect();
      el.removeEventListener("wheel", wheel);
    };
  }, [paint]);

  const zoom = useCallback(
    (factor: number) => {
      touched.current = true;
      port.current = zoomAt(port.current, size.current, size.current.width / 2, size.current.height / 2, factor, MAX);
      paint();
    },
    [paint],
  );
  const fit = useCallback(() => {
    touched.current = false;
    paint();
  }, [paint]);
  useImperativeHandle(handle, () => ({ zoom, fit }), [zoom, fit]);

  const drag = useRef<{ x: number; y: number } | null>(null);
  const pan = (dx: number, dy: number) => {
    touched.current = true;
    const v = port.current;
    port.current = { ...v, x: v.x - dx / v.scale, z: v.z - dy / v.scale };
    paint();
  };
  const move = (e: PointerEvent) => {
    if (drag.current) {
      pan(e.clientX - drag.current.x, e.clientY - drag.current.y);
      drag.current = { x: e.clientX, y: e.clientY };
    }
    if (!onHover) return;
    const b = box.current!.getBoundingClientRect();
    const at = toWorld(port.current, size.current, e.clientX - b.left, e.clientY - b.top);
    const [x, y] = [Math.floor(at.x), Math.floor(at.z)];
    const from = source.current;
    onHover(from && x >= 0 && y >= 0 && x < from.width && y < from.height ? { x, y } : null);
  };
  const keys = (e: KeyboardEvent) => {
    const go: Record<string, [number, number]> = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] };
    if (go[e.key]) pan(...go[e.key]);
    else if (e.key === "+" || e.key === "=") zoom(1.4);
    else if (e.key === "-") zoom(1 / 1.4);
    else if (e.key === "0") fit();
    else return;
    e.preventDefault();
  };
  return (
    <div
      ref={box}
      className="map-box"
      style={{ cursor: cells ? "crosshair" : "grab" }}
      tabIndex={0}
      role="application"
      aria-label={`${label}. Flechas para moverte, más y menos para acercar o alejar.`}
      onKeyDown={keys}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMove={move}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onPointerLeave={() => onHover?.(null)}
    >
      <canvas ref={canvas} />
    </div>
  );
});
