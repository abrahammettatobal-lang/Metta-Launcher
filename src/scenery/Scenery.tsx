import { useEffect, useRef, useSyncExternalStore } from "react";
import { biomeOf, paintClouds, paintGround, paintLand, paintSky, SCALE, type Biome } from "./landscape";
import { usePhase } from "./sky";
import type { Phase } from "./sky.pure";

// La instancia elegida en Inicio decide también el suelo del resto de pantallas.
const KEY = "metta.selectedInstance";
let place = "";
try {
  place = localStorage.getItem(KEY) ?? "";
} catch {
  /* sin almacenamiento, el suelo es el de siempre */
}
const listeners = new Set<() => void>();
export function setPlace(id: string) {
  if (id === place) return;
  place = id;
  listeners.forEach((fn) => fn());
}
const usePlace = () =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    () => place,
  );
const groundOf = (id: string): Biome => (id ? biomeOf(id) : "meadow");

/** Lienzo de baja resolución que se redibuja al cambiar de tamaño. */
function Pixels({ className, draw, deps }: { className: string; draw: (g: CanvasRenderingContext2D, w: number, h: number) => void; deps: unknown[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const box = canvas?.parentElement;
    if (!canvas || !box) return;
    const paint = () => {
      const w = Math.ceil(canvas.offsetWidth / SCALE);
      const h = Math.ceil(canvas.offsetHeight / SCALE);
      if (!w || !h) return;
      canvas.width = w;
      canvas.height = h;
      const g = canvas.getContext("2d");
      if (g) draw(g, w, h);
    };
    paint();
    const watch = new ResizeObserver(paint);
    watch.observe(box);
    return () => watch.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return <canvas ref={ref} className={className} aria-hidden />;
}

/** Paisaje completo del Inicio. Al cambiar de instancia, el terreno nuevo sube desde el suelo. */
export function Landscape({ id }: { id: string }) {
  const phase: Phase = usePhase();
  return (
    <div className="landscape" aria-hidden>
      <Pixels className="landscape-sky" deps={[phase]} draw={(g, w, h) => paintSky(g, w, h, phase, new Date().getHours())} />
      <div className="landscape-clouds">
        <Pixels className="" deps={[phase]} draw={(g, w, h) => {
          // Dos copias iguales: al llegar a la mitad se vuelve al principio sin que se note.
          const half = Math.floor(w / 2);
          const one = document.createElement("canvas");
          one.width = half;
          one.height = h;
          paintClouds(one.getContext("2d")!, half, h, phase);
          g.drawImage(one, 0, 0);
          g.drawImage(one, half, 0);
        }} />
      </div>
      <Pixels key={id} className="landscape-land" deps={[phase, id]} draw={(g, w, h) => paintLand(g, w, h, id, phase)} />
    </div>
  );
}

export function Ground() {
  const phase = usePhase();
  const biome = groundOf(usePlace());
  return <Pixels className="ground" deps={[phase, biome]} draw={(g, w, h) => paintGround(g, w, h, biome, phase)} />;
}
