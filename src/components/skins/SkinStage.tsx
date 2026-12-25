import { useEffect, useMemo, useRef } from "react";
import { faces, LAYERS, pick, type Face, type Hit, type Layer, type PartId, type SkinModel, type View } from "../../services/skins/model";
import { copy, type Picture } from "../../services/textures/pixels";
import { toCanvas } from "../../services/textures/png";

/** La misma skin con cada luz: así pintar una cara es solo copiar su trozo. */
function lit(p: Picture) {
  const made = new Map<number, HTMLCanvasElement>();
  return (light: number) => {
    let canvas = made.get(light);
    if (!canvas) {
      const dim = copy(p);
      for (let i = 0; i < dim.data.length; i += 4) for (let k = 0; k < 3; k++) dim.data[i + k]! *= light;
      made.set(light, (canvas = toCanvas(dim)));
    }
    return canvas;
  };
}

function draw(ctx: CanvasRenderingContext2D, list: Face[], sheet: (light: number) => HTMLCanvasElement, grid: Layer | null, over: Hit[]) {
  const ratio = devicePixelRatio;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.imageSmoothingEnabled = false;
  for (const f of list) {
    const [a, b, c, d, e, g] = f.matrix;
    ctx.setTransform(a * ratio, b * ratio, c * ratio, d * ratio, e * ratio, g * ratio);
    const [u, v, w, h] = f.rect;
    // Un pelo más grande para que no se vean rendijas entre caras.
    ctx.drawImage(sheet(f.light), u, v, w, h, -0.02, -0.02, w + 0.04, h + 0.04);
    if (grid === f.layer) {
      ctx.beginPath();
      for (let x = 0; x <= w; x++) ctx.rect(x - 0.02, 0, 0.04, h);
      for (let y = 0; y <= h; y++) ctx.rect(0, y - 0.02, w, 0.04);
      ctx.fillStyle = f.layer === "outer" ? "rgba(255,255,255,.3)" : "rgba(128,128,128,.4)";
      ctx.fill();
    }
    for (const o of over)
      if (o.part === f.part && o.side === f.side && o.layer === f.layer) {
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 0.14;
        ctx.strokeRect(o.x - u + 0.07, o.y - v + 0.07, 0.86, 0.86);
      }
  }
}

interface Props {
  picture: Picture;
  model: SkinModel;
  width: number;
  height: number;
  yaw?: number;
  pitch?: number;
  /** Anda y gira solo. */
  walk?: boolean;
  label: string;
}

const fit = (height: number) => height / 36;

/** La skin puesta, para mirarla. Se gira arrastrando. */
export function SkinStage({ picture, model, width, height, yaw = 28, pitch = 12, walk = false, label }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const sheet = useMemo(() => lit(picture), [picture]);
  const turn = useRef({ yaw, pitch, held: false });
  const paint = useRef<(swing: number) => void>(() => {});
  paint.current = (swing) => {
    const ctx = canvas.current?.getContext("2d");
    if (ctx) draw(ctx, faces(model, { yaw: turn.current.yaw, pitch: turn.current.pitch, swing, scale: fit(height), x: width / 2, y: height / 2 }), sheet, null, []);
  };
  useEffect(() => {
    if (!walk || matchMedia("(prefers-reduced-motion: reduce)").matches) return paint.current(walk ? 0 : 6);
    let frame = 0;
    let before = 0;
    const loop = (t: number) => {
      if (before && !turn.current.held) turn.current.yaw += Math.min(60, t - before) * 0.018;
      before = t;
      paint.current(Math.sin(t / 260) * 26);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [walk, sheet, model, width, height]);
  return (
    <canvas
      ref={canvas}
      className={walk ? "skin-stage turns" : "skin-stage"}
      role="img"
      aria-label={label}
      width={width * devicePixelRatio}
      height={height * devicePixelRatio}
      style={{ width, height }}
      onPointerDown={(e) => {
        if (!walk) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        turn.current.held = true;
      }}
      onPointerMove={(e) => {
        if (!turn.current.held) return;
        turn.current.yaw += e.movementX * 0.7;
        turn.current.pitch = Math.max(-60, Math.min(80, turn.current.pitch + e.movementY * 0.5));
        paint.current(0);
      }}
      onPointerUp={() => (turn.current.held = false)}
      onPointerCancel={() => (turn.current.held = false)}
    />
  );
}

interface EaselProps {
  picture: Picture;
  model: SkinModel;
  layer: Layer;
  hidden: ReadonlySet<PartId>;
  view: Pick<View, "yaw" | "pitch"> & { zoom: number };
  width: number;
  height: number;
  /** Los píxeles que tocaría el pincel. */
  touches: (hit: Hit) => Hit[];
  onView: (v: EaselProps["view"]) => void;
  onStart: (hit: Hit, erase: boolean) => void;
  onMove: (hits: Hit[]) => void;
  onEnd: () => void;
}

/** El muñeco sobre el que se pinta. Fuera de él, o con el botón derecho, se gira. */
export function SkinEasel({ picture, model, layer, hidden, view, width, height, touches, onView, onStart, onMove, onEnd }: EaselProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const sheet = useMemo(() => lit(picture), [picture]);
  // Al pintar la piel, lo de encima estorba.
  const list = useMemo(
    () => faces(model, { yaw: view.yaw, pitch: view.pitch, swing: 0, scale: fit(height) * view.zoom, x: width / 2, y: height / 2 }, hidden, layer === "base" ? ["base"] : LAYERS),
    [model, view, hidden, layer, width, height],
  );
  const drag = useRef<{ kind: "paint" | "turn"; x: number; y: number } | null>(null);
  const over = useRef<Hit | null>(null);
  const paint = () => {
    const ctx = canvas.current?.getContext("2d");
    if (ctx) draw(ctx, list, sheet, layer, over.current && drag.current?.kind !== "turn" ? touches(over.current) : []);
  };
  useEffect(paint);
  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  wheel.current = (e) => {
    e.preventDefault();
    onView({ ...view, zoom: Math.max(0.7, Math.min(5, view.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12))) });
  };
  useEffect(() => {
    const el = canvas.current;
    const on = (e: WheelEvent) => wheel.current(e);
    el?.addEventListener("wheel", on, { passive: false });
    return () => el?.removeEventListener("wheel", on);
  }, []);
  const at = (e: React.PointerEvent) => {
    const box = canvas.current!.getBoundingClientRect();
    return { x: ((e.clientX - box.left) / box.width) * width, y: ((e.clientY - box.top) / box.height) * height };
  };
  const stop = () => {
    if (drag.current?.kind === "paint") onEnd();
    drag.current = null;
  };
  return (
    <canvas
      ref={canvas}
      className="skin-easel"
      tabIndex={0}
      aria-label="Skin en 3D. Pinta sobre ella; las flechas la giran."
      width={width * devicePixelRatio}
      height={height * devicePixelRatio}
      style={{ width, height }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        const step = { ArrowLeft: [-15, 0], ArrowRight: [15, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key];
        if (!step) return;
        e.preventDefault();
        onView({ ...view, yaw: view.yaw + step[0]!, pitch: Math.max(-85, Math.min(85, view.pitch + step[1]!)) });
      }}
      onPointerDown={(e) => {
        if (drag.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const p = at(e);
        const hit = e.button === 0 ? pick(list, p.x, p.y, layer) : null;
        drag.current = { kind: hit ? "paint" : "turn", ...p };
        if (hit) onStart(hit, e.shiftKey);
      }}
      onPointerMove={(e) => {
        const p = at(e);
        const d = drag.current;
        over.current = pick(list, p.x, p.y, layer);
        if (!d) return paint();
        if (d.kind === "turn") onView({ ...view, yaw: view.yaw + (p.x - d.x) * 0.6, pitch: Math.max(-85, Math.min(85, view.pitch + (p.y - d.y) * 0.5)) });
        else {
          // Un trazo rápido no debe dejar huecos.
          const steps = Math.max(1, Math.ceil(Math.hypot(p.x - d.x, p.y - d.y) / 3));
          const hits: Hit[] = [];
          for (let i = 1; i <= steps; i++) {
            const h = pick(list, d.x + ((p.x - d.x) * i) / steps, d.y + ((p.y - d.y) * i) / steps, layer);
            const last = hits.at(-1);
            if (h && !(last && last.x === h.x && last.y === h.y)) hits.push(h);
          }
          if (hits.length) onMove(hits);
        }
        drag.current = { ...d, ...p };
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={() => {
        over.current = null;
        paint();
      }}
    />
  );
}
