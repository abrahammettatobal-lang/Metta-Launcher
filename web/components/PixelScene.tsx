"use client";

import { useEffect, useRef } from "react";
import { paintClouds, paintLand, paintSky, SCALE } from "@/lib/landscape";

/** El mismo paisaje que pinta la app en Inicio, de noche. */
export function PixelScene({ id, className }: { id: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const paint = () => {
      const w = Math.ceil(canvas.offsetWidth / SCALE);
      const h = Math.ceil(canvas.offsetHeight / SCALE);
      const g = canvas.getContext("2d");
      if (!w || !h || !g) return;
      canvas.width = w;
      canvas.height = h;
      paintSky(g, w, h, "night", 22);
      paintClouds(g, w, h, "night");
      paintLand(g, w, h, id, "night");
    };
    paint();
    const watch = new ResizeObserver(paint);
    watch.observe(canvas);
    return () => watch.disconnect();
  }, [id]);
  return <canvas ref={ref} className={className} style={{ imageRendering: "pixelated" }} aria-hidden />;
}
