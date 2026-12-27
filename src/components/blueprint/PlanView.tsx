import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { blueprintRender, blueprintView, type BlueprintInfo, type FlatView } from "../../services/api/blueprints";
import { countCells, flatPixels, flatPlace, flatSize, handheld } from "../../services/blueprint/plan";
import { GameSource, gameName, useGameNames, useItemIcons } from "../../services/game/gameFiles";
import { stacks } from "../../services/tools/recipes";
import { errorText } from "../../hooks/useAsync";
import { useStored } from "../../hooks/useStored";
import { IconRefresh } from "../../ui/icons";
import { Tabs } from "../../ui/Tabs";
import { Toggle } from "../../ui/Toggle";
import { copyText } from "../../utils/copy";
import { toastOk } from "../../utils/tap";
import { ItemPicture } from "../game/ItemSearch";
import { PlanCanvas, type PlanHandle } from "./PlanCanvas";
import { locale } from "../../i18n";

type Mode = "3d" | FlatView;
const MODES: { value: Mode; label: string }[] = [
  { value: "3d", label: "3D" },
  { value: "layer", label: "Por capas" },
  { value: "front", label: "De frente" },
  { value: "side", label: "De lado" },
];
const TARGETS = "metta.guide.materials";
/** Más materiales que estos se piden desplegar. */
const FIRST = 40;

type Picture = { image: ImageData; cells: Uint16Array | null };

interface Props {
  instancePath: string;
  file: string;
  info: BlueprintInfo;
}

export function PlanView(props: Props) {
  return (
    <GameSource.Provider value={props.instancePath}>
      <Plan {...props} />
    </GameSource.Provider>
  );
}

function Plan({ instancePath, file, info }: Props) {
  const nav = useNavigate();
  const names = useGameNames();
  const stage = useRef<PlanHandle>(null);
  const [width, height, depth] = info.size;
  const [mode, setMode] = useState<Mode>("3d");
  const [layer, setLayer] = useState(height - 1);
  const [turn, setTurn] = useState(0);
  const [focus, setFocus] = useState(false);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [have, setHave] = useStored<string[]>(`metta.plan.${instancePath}/${file}`, []);
  const [, setTargets] = useStored<{ id: string; count: number }[]>(TARGETS, []);
  const [all, setAll] = useState(false);
  const layered = mode === "3d" || mode === "layer";

  // Al arrastrar el control se dibuja la última capa pedida, sin encolar las intermedias.
  const wanted = useRef<(() => Promise<Picture>) | null>(null);
  const drawing = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    wanted.current = async () => {
      if (mode === "3d") return { image: await blueprintRender(instancePath, file, turn, layer, focus), cells: null };
      const [cells, under] = await Promise.all([
        blueprintView(instancePath, file, mode, layer),
        mode === "layer" && layer > 0 ? blueprintView(instancePath, file, mode, layer - 1) : null,
      ]);
      return { image: new ImageData(flatPixels(cells, info.palette, under), ...flatSize(info.size, mode)), cells };
    };
    if (drawing.current) return;
    drawing.current = true;
    void (async () => {
      while (wanted.current && alive.current) {
        const draw = wanted.current;
        wanted.current = null;
        try {
          const next = await draw();
          if (!alive.current) break;
          setPicture(next);
          setError(null);
        } catch (e) {
          setPicture(null);
          setError(errorText(e));
        }
      }
      drawing.current = false;
    })();
  }, [instancePath, file, info, mode, turn, layer, focus]);

  const cells = mode === "3d" ? null : (picture?.cells ?? null);
  const inLayer = useMemo(() => (mode === "layer" && cells ? countCells(cells, info.palette) : []), [mode, cells, info]);
  const flat = mode !== "3d" && cells && picture ? { cells, columns: picture.image.width } : null;
  const under = flat && hover ? info.palette[flat.cells[hover.y * flat.columns + hover.x]] : null;

  const shown = all ? info.materials : info.materials.slice(0, FIRST);
  const icon = useItemIcons([...shown.map(([id]) => id), ...inLayer.map(([id]) => handheld(id))]);
  const name = (id: string) => gameName(names, "item", id);
  const done = new Set(have);
  const ready = info.materials.filter(([id]) => done.has(id)).length;
  const toggle = (id: string) => setHave(done.has(id) ? have.filter((x) => x !== id) : [...have, id]);
  const craft = () => {
    setTargets((old) => {
      // Se suma a lo que ya hubiera apuntado; repetirlo no lo duplica.
      const list = new Map(old.map((t) => [t.id, t.count]));
      for (const [id, n] of info.materials) if (!done.has(id)) list.set(id, Math.max(n, list.get(id) ?? 0));
      return [...list].map(([id, count]) => ({ id, count }));
    });
    nav("/guide?t=materials");
    toastOk("Añadido a tu lista", "Aquí tienes qué reunir y en qué orden fabricarlo.");
  };
  const step = (by: number) => setLayer((n) => Math.min(height - 1, Math.max(0, n + by)));

  return (
    <div className="plan-grid">
      <div className="plan-main">
        <div className="toolbar">
          <Tabs
            label="Vista"
            items={MODES}
            value={mode}
            onChange={(m) => {
              setMode(m);
              setHover(null);
              // Por capas se empieza por el suelo, que es por donde se construye.
              if (m === "layer" && layer === height - 1) setLayer(0);
              if (m === "3d" && mode === "layer" && layer === 0) setLayer(height - 1);
            }}
          />
          {mode === "3d" && (
            <>
              <button type="button" className="btn-ghost" onClick={() => setTurn((t) => (t + 1) % 4)}>
                <IconRefresh width={14} height={14} /> Girar
              </button>
              {layer < height - 1 && (
                <label className="plan-focus">
                  <Toggle label="Destacar la última capa" checked={focus} onChange={setFocus} />
                  <span>Destacar la última capa</span>
                </label>
              )}
            </>
          )}
        </div>
        <div className="map-stage plan-stage">
          <PlanCanvas ref={stage} image={picture?.image ?? null} cells={mode !== "3d"} frame={mode} label={`Plano de ${info.name}`} onHover={mode === "3d" ? undefined : setHover} />
          {error && <p className="plan-error">{error}</p>}
          <div className="map-zoom">
            <button type="button" aria-label="Acercar" onClick={() => stage.current?.zoom(1.5)}>
              +
            </button>
            <button type="button" aria-label="Alejar" onClick={() => stage.current?.zoom(1 / 1.5)}>
              −
            </button>
          </div>
          {under && hover && mode !== "3d" && (
            <div className="map-status">
              <span>
                {under.color ? gameName(names, "block", under.id) : "Nada"} · {flatPlace(info.size, mode, hover.x, hover.y, layer)}
              </span>
            </div>
          )}
        </div>
        {layered && height > 1 && (
          <div className="plan-layer">
            <button type="button" className="btn-ghost" aria-label="Capa anterior" disabled={layer === 0} onClick={() => step(-1)}>
              −
            </button>
            <input
              type="range"
              className="slider"
              style={{ "--fill": `${(layer / (height - 1)) * 100}%` } as CSSProperties}
              min={0}
              max={height - 1}
              value={layer}
              aria-label="Capa"
              onChange={(e) => setLayer(Number(e.target.value))}
            />
            <button type="button" className="btn-ghost" aria-label="Capa siguiente" disabled={layer === height - 1} onClick={() => step(1)}>
              +
            </button>
            <span className="num">
              Capa {layer + 1} de {height}
            </span>
          </div>
        )}
        {mode === "layer" && (
          <div className="plan-here">
            {inLayer.length ? (
              inLayer.map(([id, n]) => (
                <span key={id}>
                  <ItemPicture src={icon(handheld(id))} name={gameName(names, "block", id)} />
                  {n} × {gameName(names, "block", id)}
                </span>
              ))
            ) : (
              <p>En esta capa no hay nada.</p>
            )}
          </div>
        )}
      </div>
      <aside className="plan-side">
        <p className="plan-facts">
          {width} × {height} × {depth} · {info.blocks.toLocaleString(locale())} bloques
          {info.author && ` · de ${info.author}`}
        </p>
        <div className="plan-head">
          <h2>Materiales</h2>
          <span className="num">
            {ready} de {info.materials.length}
          </span>
        </div>
        <div className="flex flex-wrap gap-1">
          <button type="button" className="btn" disabled={ready === info.materials.length} onClick={craft}>
            Cómo conseguirlos
          </button>
          <button type="button" className="btn-ghost" onClick={() => void copyText(info.materials.map(([id, n]) => `${n} × ${name(id)}`).join("\n"), "Lista copiada")}>
            Copiar
          </button>
          {ready > 0 && (
            <button type="button" className="btn-ghost" onClick={() => setHave([])}>
              Desmarcar
            </button>
          )}
        </div>
        <ul className="plan-items">
          {shown.map(([id, n]) => (
            <li key={id}>
              <label className={done.has(id) ? "done" : undefined}>
                <input type="checkbox" checked={done.has(id)} onChange={() => toggle(id)} />
                <ItemPicture src={icon(id)} name={name(id)} />
                <span>
                  <b>{name(id)}</b>
                  <small>{n >= 64 ? `${n.toLocaleString(locale())} · ${stacks(n)}` : n}</small>
                </span>
              </label>
            </li>
          ))}
        </ul>
        {!all && info.materials.length > FIRST && (
          <button type="button" className="btn-ghost" onClick={() => setAll(true)}>
            Ver los otros {info.materials.length - FIRST}
          </button>
        )}
      </aside>
    </div>
  );
}
