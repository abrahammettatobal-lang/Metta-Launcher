import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBlocker } from "react-router-dom";
import { PARTS, mirrored, type Hit, type Layer, type PartId, type SkinModel } from "../../services/skins/model";
import { changeModel, dab, fillFace, holes, inks, plug, reach } from "../../services/skins/skin";
import { keepSkin, toPng, type SavedSkin } from "../../services/skins/wardrobe";
import { CLEAR, NO_TONE, pixel, push, redo, replaceColor, samePicture, start, tone, undo, type Color, type History, type Picture, type Tone } from "../../services/textures/pixels";
import { ask } from "../../ui/dialogs/ask";
import { cx } from "../../ui/cx";
import { IconArrowLeft, IconBucket, IconDropper, IconEraser, IconPencil, IconRedo, IconRefresh, IconUndo } from "../../ui/icons";
import { Notice } from "../../ui/Status";
import { Tabs } from "../../ui/Tabs";
import { tap, toastOk } from "../../utils/tap";
import { ColorPicker, Slider } from "../textures/controls";
import { SkinEasel } from "./SkinStage";

type Tool = "pencil" | "eraser" | "fill" | "replace" | "picker";
const TOOLS: { value: Tool; label: string; key: string; icon: typeof IconPencil }[] = [
  { value: "pencil", label: "Lápiz", key: "b", icon: IconPencil },
  { value: "eraser", label: "Goma", key: "e", icon: IconEraser },
  { value: "fill", label: "Rellenar una zona", key: "g", icon: IconBucket },
  { value: "replace", label: "Cambiar un color en toda la skin", key: "r", icon: IconRefresh },
  { value: "picker", label: "Coger un color", key: "i", icon: IconDropper },
];
const LOOKS = [
  { label: "De frente", yaw: 0 },
  { label: "De espaldas", yaw: 180 },
  { label: "Su derecha", yaw: 90 },
  { label: "Su izquierda", yaw: -90 },
];

interface Doc {
  picture: Picture;
  model: SkinModel;
}

interface Props {
  skin: SavedSkin;
  initial: Picture;
  /** Todavía no está en el armario. */
  fresh: boolean;
  onBack: () => void;
  onSaved: (s: SavedSkin) => void;
}

export function SkinEditor({ skin, initial, fresh, onBack, onSaved }: Props) {
  const [saved, setSaved] = useState<Doc>({ picture: initial, model: skin.model });
  const [isNew, setNew] = useState(fresh);
  const [model, setModel] = useState(skin.model);
  const [name, setName] = useState(skin.name);
  const [savedName, setSavedName] = useState(skin.name);
  const [history, setHistory] = useState<History>(() => start(initial));
  const [tool, setTool] = useState<Tool>("pencil");
  const [layer, setLayer] = useState<Layer>("base");
  const [color, setColor] = useState<Color>(() => inks(initial)[0]!);
  const [brush, setBrush] = useState(1);
  const [mirror, setMirror] = useState(true);
  const [hidden, setHidden] = useState<ReadonlySet<PartId>>(new Set());
  const [view, setView] = useState({ yaw: 28, pitch: 10, zoom: 1 });
  const [change, setChange] = useState<Tone>(NO_TONE);
  const [busy, setBusy] = useState(false);
  const [stroke, setStroke] = useState<Picture | null>(null);
  const live = useRef<{ picture: Picture; color: Color } | null>(null);
  const toned = !!(change.hue || change.saturation || change.light);
  const shown = useMemo(() => tone(stroke ?? history.now, change), [stroke, history.now, change]);
  const dirty = isNew || toned || model !== saved.model || name.trim() !== savedName || !samePicture(history.now, saved.picture);
  const colors = useMemo(() => inks(history.now), [history.now]);
  const missing = useMemo(() => holes(shown, model), [shown, model]);
  const commit = (p: Picture) => setHistory((h) => push(h, p));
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

  const begin = (hit: Hit, erase: boolean) => {
    const base = settle();
    const here = pixel(base, hit.x, hit.y);
    if (tool === "picker" && !erase) {
      if (here[3]) setColor(here);
      return setTool("pencil");
    }
    if (tool === "fill" && !erase) return commit(fillFace(base, hit, color, mirror, model));
    if (tool === "replace" && !erase) return commit(replaceColor(base, here, color));
    const ink = erase || tool === "eraser" ? CLEAR : color;
    live.current = { picture: dab(base, hit, ink, brush, mirror, model), color: ink };
    setStroke(live.current.picture);
  };
  const move = (hits: Hit[]) => {
    if (!live.current) return;
    for (const h of hits) live.current.picture = dab(live.current.picture, h, live.current.color, brush, mirror, model);
    setStroke(live.current.picture);
  };
  const end = () => {
    if (live.current) commit(live.current.picture);
    live.current = null;
    setStroke(null);
  };
  const touches = useCallback(
    (h: Hit) => {
      const own = tool === "pencil" || tool === "eraser" ? reach(h, brush, model) : [h];
      return mirror && tool !== "picker" && tool !== "replace" ? [...own, ...own.map((x) => mirrored(x, model))] : own;
    },
    [tool, brush, mirror, model],
  );

  const save = () =>
    tap("Guardar skin", async () => {
      const picture = settle();
      setBusy(true);
      try {
        const next = { ...skin, name: name.trim() || "Mi skin", model, png: toPng(picture), at: new Date().toISOString() };
        await keepSkin(next);
        setSaved({ picture, model });
        setName(next.name);
        setSavedName(next.name);
        setNew(false);
        onSaved(next);
        toastOk("Skin guardada", "Está en tu armario.");
      } finally {
        setBusy(false);
      }
    });
  const arms = (to: SkinModel) => {
    if (to === model) return;
    // Los pasos anteriores eran para los otros brazos.
    setHistory(start(changeModel(settle(), model, to)));
    setModel(to);
  };
  const step = (to: (h: History) => History) => (toned ? setChange(NO_TONE) : setHistory(to));

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if ((e.target as HTMLElement).closest("input, select, textarea, dialog")) return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k === "z") step(e.shiftKey ? redo : undo);
      else if (k === "y") step(redo);
      else if (k === "s") dirty && !busy && void save();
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

  const paper = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 480, height: 560 });
  useEffect(() => {
    const el = paper.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  return (
    <div className="studio">
      <header>
        <button type="button" className="btn-ghost !p-2" aria-label="Volver a las skins" onClick={onBack}>
          <IconArrowLeft width={17} height={17} />
        </button>
        <div>
          <input className="skin-name" aria-label="Nombre de la skin" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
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
        </div>
        <div>
          <div className="skin-paper" ref={paper}>
            <SkinEasel picture={shown} {...{ model, layer, hidden, view, touches }} {...size} onView={(v) => setView({ ...v })} onStart={begin} onMove={move} onEnd={end} />
          </div>
          <div className="skin-looks">
            {LOOKS.map((l) => (
              <button key={l.label} type="button" className="chip" onClick={() => setView({ yaw: l.yaw, pitch: 0, zoom: view.zoom })}>
                {l.label}
              </button>
            ))}
          </div>
          <p className="skin-hint">Arrastra fuera del muñeco, o con el botón derecho, para girarlo. La rueda acerca.</p>
        </div>
        <aside>
          <section>
            <h2>Capa</h2>
            <Tabs
              label="Capa"
              value={layer}
              onChange={setLayer}
              items={[
                { value: "base", label: "Piel" },
                { value: "outer", label: "Encima" },
              ]}
            />
            <p className="skin-hint">{layer === "base" ? "El cuerpo y la ropa pegada a él." : "Sobresale un poco: pelo, gorros, chaquetas."}</p>
          </section>
          <section>
            <h2>Color</h2>
            <ColorPicker color={color} colors={colors} onChange={setColor} />
            <Slider label="Pincel" min={1} max={6} value={brush} onChange={setBrush} />
            <label className="studio-check">
              <input type="checkbox" checked={mirror} onChange={(e) => setMirror(e.target.checked)} />
              Pintar los dos lados a la vez
            </label>
          </section>
          {missing > 0 && (
            <Notice tone="warn">
              La piel tiene {missing === 1 ? "un hueco" : `${missing} huecos`}. En el juego se verán negros.
              <button type="button" className="chip mt-2" onClick={() => commit(plug(settle(), color, model))}>
                Rellenar con el color
              </button>
            </Notice>
          )}
          <section>
            <h2>Partes a la vista</h2>
            <div className="skin-parts">
              {PARTS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={cx("chip", !hidden.has(p.id) && "on")}
                  aria-pressed={!hidden.has(p.id)}
                  onClick={() => {
                    const next = new Set(hidden);
                    if (!next.delete(p.id)) next.add(p.id);
                    // Al menos una tiene que verse.
                    setHidden(next.size === PARTS.length ? new Set() : next);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </section>
          <section>
            <h2>Brazos</h2>
            <Tabs
              label="Brazos"
              value={model}
              onChange={arms}
              items={[
                { value: "classic", label: "Anchos" },
                { value: "slim", label: "Finos" },
              ]}
            />
          </section>
          <section>
            <h2>Toda la skin</h2>
            <Slider label="Tono" min={-180} max={180} value={change.hue} onChange={(hue) => setChange({ ...change, hue })} />
            <Slider label="Intensidad" min={-100} max={100} value={change.saturation} onChange={(saturation) => setChange({ ...change, saturation })} />
            <Slider label="Luz" min={-100} max={100} value={change.light} onChange={(light) => setChange({ ...change, light })} />
          </section>
        </aside>
      </div>
    </div>
  );
}
