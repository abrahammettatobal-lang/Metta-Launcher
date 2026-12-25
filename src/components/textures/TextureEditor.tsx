import { useEffect, useMemo, useRef, useState } from "react";
import { useBlocker } from "react-router-dom";
import { textureReset, textureSave, type TextureData } from "../../services/api/textures";
import {
  CLEAR, fill, flip, line, NO_TONE, paint, palette, pixel, push, redo, replaceColor, resize, rotate, samePicture, start, tint, tone, undo,
  type Color, type History, type Picture, type Point, type Tone,
} from "../../services/textures/pixels";
import { decode, encode } from "../../services/textures/png";
import { ask } from "../../ui/dialogs/ask";
import { cx } from "../../ui/cx";
import { IconArrowLeft, IconBucket, IconDropper, IconEraser, IconPencil, IconRedo, IconRefresh, IconUndo, IconUpload } from "../../ui/icons";
import { Notice } from "../../ui/Status";
import { tap, toastOk, toastWarn } from "../../utils/tap";
import { ColorPicker, Slider } from "./controls";
import { PixelCanvas } from "./PixelCanvas";

type Tool = "pencil" | "eraser" | "fill" | "picker" | "replace";
const TOOLS: { value: Tool; label: string; key: string; icon: typeof IconPencil }[] = [
  { value: "pencil", label: "Lápiz", key: "b", icon: IconPencil },
  { value: "eraser", label: "Goma", key: "e", icon: IconEraser },
  { value: "fill", label: "Rellenar una zona", key: "g", icon: IconBucket },
  { value: "replace", label: "Cambiar un color en toda la imagen", key: "r", icon: IconRefresh },
  { value: "picker", label: "Coger un color", key: "i", icon: IconDropper },
];

interface Props {
  instance: string;
  version: string;
  texture: string;
  title: string;
  data: TextureData;
  running: boolean;
  onBack: () => void;
  onSaved: () => void;
}

export function TextureEditor({ instance, version, texture, title, data, running, onBack, onSaved }: Props) {
  const [pictures, setPictures] = useState<{ original: Picture; saved: Picture } | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    const url = (b64: string) => `data:image/png;base64,${b64}`;
    Promise.all([decode(url(data.original)), decode(url(data.current ?? data.original))]).then(
      ([original, saved]) => {
        if (!live) return;
        setPictures({ original, saved });
        setHistory(start(saved));
      },
      () => live && setError("Esta imagen no se puede abrir."),
    );
    return () => {
      live = false;
    };
  }, [data]);
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!pictures || !history) return null;
  return <Studio {...{ instance, version, texture, title, data, running, onBack, onSaved, history, setHistory }} original={pictures.original} saved={pictures.saved} setSaved={(saved) => setPictures({ ...pictures, saved })} />;
}

interface StudioProps extends Props {
  original: Picture;
  saved: Picture;
  setSaved: (p: Picture) => void;
  history: History;
  setHistory: React.Dispatch<React.SetStateAction<History | null>>;
}

function Studio({ instance, version, texture, title, data, running, onBack, onSaved, original, saved, setSaved, history, setHistory }: StudioProps) {
  const [tool, setTool] = useState<Tool>("pencil");
  const [color, setColor] = useState<Color>(() => palette(saved, 1)[0] ?? [255, 255, 255, 255]);
  const [brush, setBrush] = useState(1);
  const [mirror, setMirror] = useState(false);
  const [zoom, setZoom] = useState(() => Math.max(1, Math.floor(480 / Math.max(saved.width, Math.min(saved.height, saved.width * 2)))));
  const [change, setChange] = useState<Tone>(NO_TONE);
  const [busy, setBusy] = useState(false);
  // Trazo a medias: se ve ya, pero se deshace de una vez.
  const [stroke, setStroke] = useState<Picture | null>(null);
  const last = useRef<{ point: Point; color: Color } | null>(null);
  const live = useRef<Picture | null>(null);
  const toned = change.hue || change.saturation || change.light;
  const shown = useMemo(() => tone(stroke ?? history.now, change), [stroke, history.now, change]);
  const dirty = !!toned || !samePicture(history.now, saved);
  const custom = !samePicture(saved, original);
  const colors = useMemo(() => palette(history.now), [history.now]);
  const preview = useMemo(() => encode(shown), [shown]);
  const commit = (p: Picture) => setHistory((h) => h && push(h, p));
  /** Deja fijo lo que se estaba probando con los deslizadores. */
  const settle = () => {
    if (!toned) return history.now;
    const next = tone(history.now, change);
    commit(next);
    setChange(NO_TONE);
    return next;
  };

  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !busy && currentLocation.pathname + currentLocation.search !== nextLocation.pathname + nextLocation.search);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    void ask.confirm({ title: "¿Salir sin guardar?", message: "Se pierde lo que has dibujado.", confirmLabel: "Salir sin guardar", danger: true }).then((yes) => (yes ? blocker.proceed() : blocker.reset()));
  }, [blocker]);

  const begin = (at: Point, erase: boolean) => {
    const base = settle();
    if (at.x < 0 || at.y < 0 || at.x >= base.width || at.y >= base.height) return;
    const here = pixel(base, at.x, at.y);
    if (tool === "picker" && !erase) {
      if (here[3]) setColor(here);
      return setTool("pencil");
    }
    if (tool === "fill" && !erase) return commit(fill(base, at, color));
    if (tool === "replace" && !erase) return commit(replaceColor(base, here, color));
    const ink = erase || tool === "eraser" ? CLEAR : color;
    last.current = { point: at, color: ink };
    live.current = paint(base, [at], ink, brush, mirror);
    setStroke(live.current);
  };
  const move = (at: Point) => {
    if (!last.current || !live.current) return;
    live.current = paint(live.current, line(last.current.point, at), last.current.color, brush, mirror);
    last.current.point = at;
    setStroke(live.current);
  };
  const end = () => {
    if (live.current) commit(live.current);
    last.current = live.current = null;
    setStroke(null);
  };

  const save = () =>
    tap("Guardar textura", async () => {
      const now = settle();
      setBusy(true);
      try {
        await textureSave(instance, version, texture, encode(now).split(",")[1]!);
        setSaved(now);
        onSaved();
        toastOk("Textura guardada", running ? "Pulsa F3 + T dentro del juego para verla." : "La verás la próxima vez que juegues.");
      } finally {
        setBusy(false);
      }
    });
  const back = async () => {
    if (!(await ask.confirm({ title: "¿Volver a la textura original?", message: "Se borra tu versión de esta textura.", confirmLabel: "Volver a la original", danger: true }))) return;
    await tap("Volver a la original", async () => {
      await textureReset(instance, texture);
      setChange(NO_TONE);
      setSaved(original);
      setHistory(start(original));
      onSaved();
      toastOk("Textura original");
    });
  };
  const load = async (file: File | undefined) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const p = await decode(url);
      if (p.width * original.height !== p.height * original.width) return toastWarn("Esa imagen no encaja", `Tiene que tener la misma forma que la original: ${original.width} × ${original.height} o un múltiplo.`);
      if (p.width > 1024) return toastWarn("Esa imagen es demasiado grande", "El máximo es 1024 píxeles de ancho.");
      setChange(NO_TONE);
      commit(p);
      setZoom(Math.max(1, Math.floor(480 / p.width)));
    } catch {
      toastWarn("No se pudo abrir la imagen");
    } finally {
      URL.revokeObjectURL(url);
    }
  };
  const step = (to: (h: History) => History) => {
    if (toned) return setChange(NO_TONE);
    setHistory((h) => h && to(h));
  };

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if ((e.target as HTMLElement).closest("input, select, textarea, dialog")) return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k === "z") step(e.shiftKey ? redo : undo);
      else if (k === "y") step(redo);
      else if (k === "s") dirty && void save();
      else return;
      return e.preventDefault();
    }
    const found = TOOLS.find((t) => t.key === k);
    if (found) setTool(found.value);
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const input = useRef<HTMLInputElement>(null);
  const square = original.width === original.height;
  const bigger = history.now.width < 256;
  return (
    <div className="studio">
      <header>
        <button type="button" className="btn-ghost !p-2" aria-label="Volver a las texturas" onClick={onBack}>
          <IconArrowLeft width={17} height={17} />
        </button>
        <div>
          <h1>{title}</h1>
          <p>
            {shown.width} × {shown.height}
            {data.animated && ` · ${original.height / original.width} fotogramas, uno debajo de otro`}
          </p>
        </div>
        {custom && (
          <button type="button" className="btn" onClick={() => void back()}>
            Volver a la original
          </button>
        )}
        <button type="button" className="btn-gold" disabled={!dirty || busy} onClick={() => void save()}>
          Guardar
        </button>
      </header>
      <div className="studio-body">
        <div className="studio-tools" role="toolbar" aria-label="Herramientas">
          {TOOLS.map(({ value, label, key, icon: Icon }) => (
            <button key={value} type="button" className={cx(value === tool && "on")} aria-pressed={value === tool} aria-label={label} title={`${label} (${key.toUpperCase()})`} onClick={() => setTool(value)}>
              <Icon width={18} height={18} />
            </button>
          ))}
          <hr />
          <button type="button" aria-label="Deshacer" title="Deshacer (Ctrl Z)" disabled={!history.past.length && !toned} onClick={() => step(undo)}>
            <IconUndo width={18} height={18} />
          </button>
          <button type="button" aria-label="Rehacer" title="Rehacer (Ctrl Y)" disabled={!history.future.length} onClick={() => step(redo)}>
            <IconRedo width={18} height={18} />
          </button>
          <hr />
          <button type="button" aria-label="Acercar" title="Acercar" disabled={zoom >= 48} onClick={() => setZoom(Math.min(48, Math.ceil(zoom * 1.4)))}>
            +
          </button>
          <button type="button" aria-label="Alejar" title="Alejar" disabled={zoom <= 1} onClick={() => setZoom(Math.max(1, Math.floor(zoom / 1.4)))}>
            −
          </button>
        </div>
        <div className="studio-paper">
          <PixelCanvas picture={shown} zoom={zoom} brush={tool === "pencil" || tool === "eraser" ? brush : 1} mirror={mirror && (tool === "pencil" || tool === "eraser")} label={`Dibujo de ${title}`} onStart={begin} onMove={move} onEnd={end} />
        </div>
        <aside>
          <section>
            <h2>Color</h2>
            <ColorPicker color={color} colors={colors} onChange={setColor} />
            <Slider label="Opacidad" min={1} max={100} value={Math.round((color[3] / 255) * 100)} unit="%" onChange={(v) => setColor([color[0], color[1], color[2], Math.round((v / 100) * 255)])} />
            <Slider label="Pincel" min={1} max={8} value={brush} onChange={setBrush} />
            <label className="studio-check">
              <input type="checkbox" checked={mirror} onChange={(e) => setMirror(e.target.checked)} />
              Dibujar en espejo
            </label>
          </section>
          <section>
            <h2>Toda la imagen</h2>
            <Slider label="Tono" min={-180} max={180} value={change.hue} onChange={(hue) => setChange({ ...change, hue })} />
            <Slider label="Intensidad" min={-100} max={100} value={change.saturation} onChange={(saturation) => setChange({ ...change, saturation })} />
            <Slider label="Luz" min={-100} max={100} value={change.light} onChange={(light) => setChange({ ...change, light })} />
            <div className="studio-actions">
              <button type="button" className="chip" onClick={() => commit(tint(settle(), color))}>
                Teñir con el color
              </button>
              <button type="button" className="chip" onClick={() => commit(flip(settle()))}>
                Voltear
              </button>
              {square && (
                <button type="button" className="chip" onClick={() => commit(rotate(settle()))}>
                  Girar
                </button>
              )}
              {bigger && (
                <button
                  type="button"
                  className="chip"
                  title="El doble de píxeles, para dibujar con más detalle"
                  onClick={() => {
                    const p = settle();
                    commit(resize(p, p.width * 2, p.height * 2));
                    setZoom(Math.max(1, Math.floor(zoom / 2)));
                  }}
                >
                  Más detalle
                </button>
              )}
              <button type="button" className="chip" onClick={() => input.current?.click()}>
                <IconUpload width={12} height={12} /> Traer imagen
              </button>
              <input
                ref={input}
                type="file"
                accept="image/png,image/webp,image/jpeg"
                hidden
                onChange={(e) => {
                  void load(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
          </section>
          {square && (
            <section>
              <h2>{texture.startsWith("block/") ? "Puesta en una pared" : "A su tamaño"}</h2>
              <div
                className={cx("studio-preview", texture.startsWith("block/") && "wall")}
                style={{ backgroundImage: `url(${preview})` }}
              />
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
