import { useEffect, useRef, useState } from "react";
import type { Picture, Point } from "../../services/textures/pixels";
import { toCanvas } from "../../services/textures/png";

interface Props {
  picture: Picture;
  /** Lado de cada píxel en la pantalla. */
  zoom: number;
  brush: number;
  mirror: boolean;
  label: string;
  onStart: (p: Point, erase: boolean) => void;
  onMove: (p: Point) => void;
  onEnd: () => void;
}

/** La textura ampliada, con su cuadrícula. */
export function PixelCanvas({ picture: p, zoom, brush, mirror, label, onStart, onMove, onEnd }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<Point | null>(null);
  const drawing = useRef(false);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const [w, h] = [p.width * zoom, p.height * zoom];
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(toCanvas(p), 0, 0, w, h);
    if (zoom >= 7) {
      ctx.fillStyle = "rgba(255,255,255,.07)";
      for (let x = 1; x < p.width; x++) ctx.fillRect(x * zoom, 0, 1, h);
      for (let y = 1; y < p.height; y++) ctx.fillRect(0, y * zoom, w, 1);
    }
    if (hover) {
      const back = Math.floor((brush - 1) / 2);
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 1.5;
      const box = (x: number) => ctx.strokeRect((x - back) * zoom + 0.75, (hover.y - back) * zoom + 0.75, brush * zoom - 1.5, brush * zoom - 1.5);
      box(hover.x);
      if (mirror) box(p.width - 1 - hover.x + 2 * back - brush + 1);
    }
  }, [p, zoom, hover, brush, mirror]);
  const at = (e: React.PointerEvent): Point => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: Math.floor(((e.clientX - r.left) / r.width) * p.width), y: Math.floor(((e.clientY - r.top) / r.height) * p.height) };
  };
  const stop = () => {
    if (!drawing.current) return;
    drawing.current = false;
    onEnd();
  };
  return (
    <canvas
      ref={canvas}
      className="pixels"
      role="img"
      aria-label={label}
      width={p.width * zoom}
      height={p.height * zoom}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.button === 1) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drawing.current = true;
        onStart(at(e), e.button === 2);
      }}
      onPointerMove={(e) => {
        const next = at(e);
        if (next.x !== hover?.x || next.y !== hover?.y) {
          setHover(next);
          if (drawing.current) onMove(next);
        }
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={() => setHover(null)}
    />
  );
}
