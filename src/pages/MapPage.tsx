import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { save } from "@tauri-apps/plugin-dialog";
import { mapBlock, mapExport, mapInfo, type MapBlock, type MapInfo, type MapMode, type MapView } from "../services/api/map";
import { playerEdit, playersList } from "../services/api/players";
import { readMapLink, type MapTarget } from "../services/map/link";
import { loadMarks, MARK_COLORS, saveMarks, type Mark } from "../services/map/marks";
import { GameSource, gameName, useGameNames } from "../services/game/gameFiles";
import { dimensionName, STRUCTURES, structureKind } from "../services/map/places";
import { placeName, type Hit } from "../services/map/finder";
import { otherSide, parseCoordinates } from "../services/map/viewport";
import { useRunningGames } from "../services/runningGames";
import { useAsync } from "../hooks/useAsync";
import { WorldMap, type MapHandle, type Pin } from "../components/map/WorldMap";
import { playerName } from "../components/player/PlayerDialog";
import { FinderPanel } from "../components/map/FinderPanel";
import { CaptureDialog, type Corner } from "../components/map/CaptureDialog";
import { PruneDialog } from "../components/map/PruneDialog";
import { ask } from "../ui/dialogs/ask";
import { cx } from "../ui/cx";
import { Empty } from "../ui/Empty";
import { IconArrowLeft, IconDownload, IconPlus, IconSearch, IconTrash } from "../ui/icons";
import { LoadError, Skeleton } from "../ui/Status";
import { Tabs } from "../ui/Tabs";
import { Toggle } from "../ui/Toggle";
import { tap, toastOk, toastWarn } from "../utils/tap";
import type { Found } from "../services/api/finder";
import "../styles/player.css";
import "../styles/map.css";
import { locale, t } from "../i18n";

const MODES: { value: MapMode; label: string }[] = [
  { value: "terrain", label: "Terreno" },
  { value: "height", label: "Altura" },
  { value: "visited", label: "Tiempo jugado" },
];
const COMMON = new Set(STRUCTURES.filter((s) => s.common).map((s) => s.key));

export function MapPage() {
  const [query] = useSearchParams();
  const target = useMemo(() => readMapLink(query), [query]);
  const { data, error, reload } = useAsync(async () => (target ? mapInfo(target.world) : null), [target]);
  if (!target) return <Navigate to="/worlds" replace />;
  return (
    <div className="map-page">
      <div className="map-head">
        <Link to={target.from ?? "/worlds"} className="btn-ghost" aria-label="Volver">
          <IconArrowLeft width={16} height={16} />
        </Link>
        <h1 translate="no">{target.name}</h1>
      </div>
      {error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !data ? (
        <Skeleton rows={1} className="map-skeleton" />
      ) : !data.dimensions.length ? (
        <Empty title="Aquí todavía no hay mapa" description="Entra una vez en el mundo para que el juego cree el terreno." />
      ) : (
        <GameSource.Provider value={target.world}>
          <Loaded key={target.world} target={target} info={data} reload={reload} />
        </GameSource.Provider>
      )}
    </div>
  );
}

function Loaded({ target, info, reload }: { target: MapTarget; info: MapInfo; reload: () => Promise<void> }) {
  const map = useRef<MapHandle>(null);
  const [dimension, setDimension] = useState(() => {
    const at = info.people.find((p) => !p.uuid)?.dimension;
    return info.dimensions.find((d) => d.id === at)?.id ?? info.dimensions[0].id;
  });
  const dim = info.dimensions.find((d) => d.id === dimension) ?? info.dimensions[0];
  const [mode, setMode] = useState<MapMode>("terrain");
  const [caves, setCaves] = useState(false);
  const [height, setHeight] = useState(40);
  const [settled, setSettled] = useState(40);
  const [stamp, setStamp] = useState(0);
  const [slime, setSlime] = useState(false);
  const [grid, setGrid] = useState(false);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(COMMON);
  const [found, setFound] = useState<{ list: Pin[]; pending: number }>({ list: [], pending: 0 });
  const [hover, setHover] = useState<{ x: number; z: number } | null>(null);
  const [picked, setPicked] = useState<{ x: number; z: number; name: string | null } | null>(null);
  const [marks, setMarks] = useState(() => loadMarks(target.world));
  const [pruning, setPruning] = useState(false);
  const [exporting, setExporting] = useState(false);
  /** Copiar una zona: primera esquina y, al elegirla, la segunda. */
  const [corner, setCorner] = useState<Corner | null>(null);
  const [finding, setFinding] = useState(false);
  const [hits, setHits] = useState<Hit[]>([]);
  const [chosen, setChosen] = useState<Found | null>(null);
  const [zone, setZone] = useState<[Corner, Corner] | null>(null);
  const running = useRunningGames();
  const names = useGameNames();

  useEffect(() => {
    const t = window.setTimeout(() => setSettled(height), 250);
    return () => window.clearTimeout(t);
  }, [height]);

  const view = useMemo<MapView>(
    () => ({ world: target.world, dimension: dim.id, mode, top: caves ? settled : null, cave: caves || dim.roof }),
    // `stamp` cambia cuando el mundo se ha modificado: hay que dibujarlo de nuevo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [target.world, dim, mode, caves, settled, stamp],
  );
  const overworld = dim.id === "minecraft:overworld";
  const people = useMemo(() => info.people.filter((p) => p.dimension === dim.id), [info, dim]);
  const start = useMemo(() => {
    const me = people.find((p) => !p.uuid) ?? people[0];
    if (me) return { x: me.x, z: me.z };
    if (overworld && info.spawn) return { x: info.spawn[0], z: info.spawn[2] };
    const [x, z] = dim.regions[Math.floor(dim.regions.length / 2)];
    return { x: x * 512 + 256, z: z * 512 + 256 };
  }, [people, overworld, info, dim]);

  const pins = useMemo<Pin[]>(
    () => [
      ...(overworld && info.spawn ? [{ key: "spawn", name: "Punto de inicio", x: info.spawn[0], z: info.spawn[2], color: "#f1f4ff", shape: "home" as const }] : []),
      ...marks.filter((m) => m.dimension === dim.id).map((m) => ({ key: m.id, name: m.name, x: m.x, z: m.z, color: m.color, shape: "mark" as const })),
      ...people.map((p, i) => ({ key: p.uuid ?? "me", name: p.name ?? (p.uuid ? `Jugador ${p.uuid.slice(0, 4)}` : "Tú"), x: p.x, z: p.z, color: p.uuid ? MARK_COLORS[(i + 3) % MARK_COLORS.length] : "#ffc526", shape: "person" as const })),
      // Con cientos de resultados el mapa no se leería: los que más interesan.
      ...hits
        .filter((h) => h.found.dimension === dim.id)
        .slice(0, 250)
        .map((h, i) => ({ key: `hit-${i}`, name: h.count > 1 ? h.count.toLocaleString(locale()) : placeName(names, h.found), x: h.found.at[0] + 0.5, z: h.found.at[2] + 0.5, color: "#f2c14e", shape: "structure" as const })),
    ],
    [overworld, info, marks, dim, people, hits, names],
  );
  /** Va hasta algo encontrado, aunque esté en otra dimensión. */
  const [going, setGoing] = useState<Found | null>(null);
  const goToFound = useCallback((f: Found) => {
    setChosen(f);
    setDimension(f.dimension);
    setGoing(f);
  }, []);
  useEffect(() => {
    // Cambiar de dimensión recoloca el mapa: se va al sitio justo después.
    if (!going || dim.id !== going.dimension) return;
    const t = window.setTimeout(() => {
      map.current?.goTo(going.at[0] + 0.5, going.at[2] + 0.5, 5);
      setPicked({ x: going.at[0], z: going.at[2], name: null });
      setGoing(null);
    }, 60);
    return () => window.clearTimeout(t);
  }, [going, dim]);
  const kinds = useMemo(() => {
    const count = new Map<string, number>();
    for (const s of found.list) {
      const key = structureKind(s.key.split("|")[0]).key;
      count.set(key, (count.get(key) ?? 0) + 1);
    }
    return STRUCTURES.filter((s) => count.has(s.key)).map((s) => ({ ...s, count: count.get(s.key)! }));
  }, [found]);
  const onFound = useCallback((list: Pin[], pending: number) => setFound({ list, pending }), []);

  const updateMarks = (next: Mark[]) => {
    setMarks(next);
    saveMarks(target.world, next);
  };
  const { data: block, loading: reading } = useAsync<MapBlock | null>(
    async () => (picked ? mapBlock(view, picked.x, picked.z).catch(() => null) : null),
    [picked, view],
  );
  const addMark = async () => {
    if (!picked) return;
    const name = await ask.text({ title: "Guardar este sitio", label: "Nombre", initial: picked.name ?? "", placeholder: "Casa, mina, granja…", confirmLabel: "Guardar" });
    if (!name?.trim()) return;
    updateMarks([...marks, { id: crypto.randomUUID(), name: name.trim(), x: picked.x, z: picked.z, y: block?.y ?? null, dimension: dim.id, color: MARK_COLORS[marks.length % MARK_COLORS.length] }]);
  };
  const search = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const at = parseCoordinates(String(new FormData(e.currentTarget).get("at") ?? ""));
    if (!at) return toastWarn("No entiendo esas coordenadas", "Escribe X y Z separados por un espacio: 120 -340");
    map.current?.goTo(at.x, at.z);
    setPicked({ x: Math.floor(at.x), z: Math.floor(at.z), name: null });
  };
  const exportPng = async () => {
    const dest = await save({ defaultPath: `${target.name.replace(/[/\\:*?"<>|]/g, "_")} - ${dimensionName(dim.id)}.png`, filters: [{ name: t("Imagen"), extensions: ["png"] }] });
    if (!dest) return;
    await tap("Guardar el mapa", async () => {
      setExporting(true);
      try {
        const [w, h] = await mapExport(view, dest);
        toastOk("Mapa guardado", `${w} × ${h} píxeles, uno por bloque.`);
      } finally {
        setExporting(false);
      }
    });
  };
  /** Se elige a quién solo si hay varias personas. */
  const bringPlayer = () =>
    tap("Llevar aquí", async () => {
      if (!picked || !block) return;
      const players = await playersList(target.world);
      let who = players[0];
      if (players.length > 1) {
        const id = await ask.choose({ title: "¿A quién llevas?", options: players.map((p, i) => ({ value: String(i), label: playerName(p) })) });
        if (id === null) return;
        who = players[Number(id)];
      }
      if (!who) return toastWarn("Todavía no ha entrado nadie en este mundo");
      await playerEdit(target.world, who.uuid, { place: { x: picked.x + 0.5, y: block.y + 1, z: picked.z + 0.5, dimension: dim.id } });
      toastOk(`${playerName(who)} aparecerá aquí`, block.water ? "Ojo: es agua." : "La próxima vez que entre en el mundo.");
      await reload();
    });
  const copyTp = () =>
    tap("Copiar", async () => {
      if (!picked) return;
      await navigator.clipboard.writeText(`/tp ${picked.x} ${block ? block.y + 1 : "~"} ${picked.z}`);
      toastOk("Copiado", "Pégalo en el chat del juego. Necesitas los comandos activados.");
    });
  const pick = ({ x, z, pin }: { x: number; z: number; pin: Pin | null }) => {
    if (!corner) return setPicked({ x, z, name: pin?.name ?? null });
    void tap("Elegir la zona", async () => {
      const at = await mapBlock(view, x, z);
      if (!at) return toastWarn("Ahí no hay nada explorado", "Elige una esquina dentro del mapa.");
      setZone([corner, { x, z, y: at.y }]);
    });
  };
  const stopArea = useCallback(() => {
    setCorner(null);
    setZone(null);
  }, []);
  useEffect(() => {
    if (!corner || zone) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && stopArea();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [corner, zone, stopArea]);
  const other = picked && otherSide(dim.id, picked.x, picked.z);
  const toggleKind = (key: string) =>
    setHidden((old) => {
      const next = new Set(old);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return (
    <>
      <div className="toolbar map-tools">
        {info.dimensions.length > 1 && (
          <div className="chips">
            {info.dimensions.map((d) => (
              <button
                key={d.id}
                type="button"
                className={cx("chip", d === dim && "on")}
                aria-pressed={d === dim}
                onClick={() => {
                  setDimension(d.id);
                  setPicked(null);
                  stopArea();
                }}
              >
                {dimensionName(d.id)}
              </button>
            ))}
          </div>
        )}
        <Tabs label="Qué muestra el mapa" items={MODES} value={mode} onChange={setMode} />
        <form className="map-search" onSubmit={search}>
          <input name="at" className="field" placeholder="Ir a X Z" aria-label="Ir a unas coordenadas" autoComplete="off" />
        </form>
        <button type="button" className="btn-ghost" disabled={exporting} onClick={() => void exportPng()}>
          <IconDownload width={14} height={14} /> {exporting ? "Guardando…" : "Guardar imagen"}
        </button>
      </div>
      <div className="map-grid">
        <div className="map-stage">
          <WorldMap
            ref={map}
            view={view}
            regions={dim.regions}
            start={start}
            pins={pins}
            selected={corner ? null : picked}
            area={zone ?? (corner && [corner, hover ?? corner])}
            hidden={hidden}
            grid={grid}
            slime={slime && overworld ? info.seed : null}
            onHover={setHover}
            onPick={pick}
            onFound={onFound}
          />
          <div className="map-zoom">
            <button type="button" aria-label="Acercar" onClick={() => map.current?.zoom(1.6)}>
              +
            </button>
            <button type="button" aria-label="Alejar" onClick={() => map.current?.zoom(1 / 1.6)}>
              −
            </button>
          </div>
          <div className="map-status" aria-live="off">
            {found.pending > 0 && <span>Dibujando…</span>}
            {hover && (
              <span className="num">
                {hover.x} · {hover.z}
              </span>
            )}
          </div>
        </div>
        <aside className="map-side">
          {corner ? (
            <section>
              <h2>Copiar como plano</h2>
              <p className="map-note mt-2">Haz clic en la esquina contraria de la zona. Puedes mover y acercar el mapa mientras tanto.</p>
              <div className="map-actions">
                <button type="button" className="btn-ghost" onClick={stopArea}>
                  Cancelar
                </button>
              </div>
            </section>
          ) : finding ? (
            <FinderPanel world={target.world} names={names} dimension={dim.id} from={start} selected={chosen} onSelect={goToFound} onHits={setHits} onClose={() => setFinding(false)} />
          ) : picked ? (
            <section>
              <h2>{picked.name ?? (block ? gameName(names, "block", block.name) : reading ? "Leyendo…" : "Sin explorar")}</h2>
              <dl>
                <div>
                  <dt>Coordenadas</dt>
                  <dd className="num">
                    {picked.x} {block ? block.y : "·"} {picked.z}
                  </dd>
                </div>
                {block?.biome && (
                  <div>
                    <dt>Bioma</dt>
                    <dd>{gameName(names, "biome", block.biome)}</dd>
                  </div>
                )}
                {!!block?.water && (
                  <div>
                    <dt>Profundidad</dt>
                    <dd>{block.water === 1 ? "1 bloque" : `${block.water} bloques`}</dd>
                  </div>
                )}
                {other && (
                  <div>
                    <dt>{other.label}</dt>
                    <dd className="num">
                      {other.x} · {other.z}
                    </dd>
                  </div>
                )}
              </dl>
              <div className="map-actions">
                <button type="button" className="btn" onClick={() => void addMark()}>
                  <IconPlus width={13} height={13} /> Guardar sitio
                </button>
                {block && (
                  <button type="button" className="btn-ghost" onClick={() => void bringPlayer()}>
                    Llevar aquí
                  </button>
                )}
                <button type="button" className="btn-ghost" onClick={() => void copyTp()}>
                  Copiar /tp
                </button>
                {block && (
                  <button type="button" className="btn-ghost" onClick={() => setCorner({ x: picked.x, z: picked.z, y: block.y })}>
                    Copiar como plano
                  </button>
                )}
              </div>
            </section>
          ) : (
            <p className="map-note">Haz clic en el mapa para ver qué hay en un sitio. Arrastra para moverte y usa la rueda para acercarte.</p>
          )}

          {!finding && !corner && (
            <button type="button" className="btn self-start" onClick={() => setFinding(true)}>
              <IconSearch width={14} height={14} /> ¿Dónde lo dejé?
            </button>
          )}
          <section hidden={finding}>
            <h3>Ir a</h3>
            <div className="map-goto">
              {pins.filter((p) => p.shape !== "structure").map((p) => (
                <span key={p.key}>
                  <button type="button" onClick={() => map.current?.goTo(p.x, p.z)}>
                    <i style={{ background: p.color }} />
                    {p.name}
                  </button>
                  {p.shape === "mark" && (
                    <button type="button" className="map-remove" aria-label={`Quitar ${p.name}`} title="Quitar" onClick={() => updateMarks(marks.filter((m) => m.id !== p.key))}>
                      <IconTrash width={13} height={13} />
                    </button>
                  )}
                </span>
              ))}
              <span>
                <button type="button" onClick={() => map.current?.showAll()}>
                  <i className="map-all" />
                  Todo el mapa
                </button>
              </span>
            </div>
          </section>

          {!finding && kinds.length > 0 && (
            <section>
              <h3>Estructuras encontradas</h3>
              <div className="map-kinds">
                {kinds.map((k) => (
                  <button key={k.key} type="button" aria-pressed={!hidden.has(k.key)} onClick={() => toggleKind(k.key)}>
                    <i style={{ background: hidden.has(k.key) ? "transparent" : k.color, borderColor: k.color }} />
                    {k.label}
                    <small>{k.count}</small>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="map-layers" hidden={finding}>
            <h3>Capas</h3>
            <label>
              <span>Bajo tierra</span>
              <Toggle label="Bajo tierra" checked={caves} onChange={setCaves} />
            </label>
            {caves && (
              <div className="map-depth">
                <input type="range" className="slider" style={{ "--fill": `${((height + 60) / 180) * 100}%` } as CSSProperties} min={-60} max={120} step={4} value={height} aria-label="Altura del corte" onChange={(e) => setHeight(Number(e.target.value))} />
                <span className="num">Y {height}</span>
              </div>
            )}
            {overworld && info.seed && (
              <label>
                <span>Chunks de slime</span>
                <Toggle label="Chunks de slime" checked={slime} onChange={setSlime} />
              </label>
            )}
            <label>
              <span>Cuadrícula de chunks</span>
              <Toggle label="Cuadrícula de chunks" checked={grid} onChange={setGrid} />
            </label>
          </section>

          {target.instance && target.folder && (
            <button type="button" className="btn-ghost map-prune-open" onClick={() => setPruning(true)}>
              Liberar espacio…
            </button>
          )}
        </aside>
      </div>
      {zone && <CaptureDialog world={target.world} dimension={dim.id} instance={target.instance} corners={zone} onClose={stopArea} />}
      {pruning && target.instance && target.folder && (
        <PruneDialog
          world={target.world}
          instancePath={target.instance}
          folder={target.folder}
          dimension={dim.id}
          playing={running.length > 0}
          onClose={() => setPruning(false)}
          onDone={() => {
            setStamp((n) => n + 1);
            void reload();
          }}
        />
      )}
    </>
  );
}
