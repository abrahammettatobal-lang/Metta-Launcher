import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { Link, useNavigate } from "react-router-dom";
import {
  accountsList,
  instancesList,
  type AccountRow,
  type InstanceRow,
} from "../services/bridge";
import {
  resetLaunchProgress,
  subscribeLaunchProgress,
  type LaunchProgress,
} from "../services/launchProgress";
import {
  subscribeDownloadProgress,
  onNativeEvent,
} from "../services/downloads/downloadEvents";
import { cancelCurrentLaunch, launchInstance, stopInstance } from "../services/launchInstance";
import { useRunningGames } from "../services/runningGames";
import { instanceMetaList } from "../services/api/library";
import {
  forgetServer,
  parseServerAddress,
  recentServers,
} from "../services/minecraft/serverJoin";
import { IconPlus, IconRefresh, IconSliders, IconX } from "../ui/icons";
import { formatBytes, loaderLabel, relativeTime } from "../utils/format";
import { tap } from "../utils/tap";
import { mineralClass } from "../utils/mineral";
import { cx } from "../ui/cx";
import { PlayGlyph } from "../ui/sprites";
import { Landscape, setPlace } from "../scenery/Scenery";

const selectionKey = "metta.selectedInstance";
/** Los nombres largos bajan de cuerpo para no comerse el paisaje. */
const nameSize = (name: string) => (name.length <= 14 ? "xl" : name.length <= 26 ? "lg" : "md");

export function Dashboard() {
  const nav = useNavigate();
  const [instances, setInstances] = useState<InstanceRow[]>([]);
  const [loaded, setLoaded] = useState(!isTauri());
  const [selected, setSelected] = useState("");
  const [account, setAccount] = useState<AccountRow>();
  const [progress, setProgress] = useState<LaunchProgress | null>(null);
  const [pending, setPending] = useState(false);
  const [download, setDownload] = useState("");
  const [loadError, setLoadError] = useState("");
  const [joinOpen, setJoinOpen] = useState(false);
  const [server, setServer] = useState("");
  const [recents, setRecents] = useState<string[]>([]);
  const serverInput = useRef<HTMLInputElement>(null);
  const cur = instances.find((row) => row.id === selected);
  const running = useRunningGames();

  const reload = useCallback(async () => {
    if (!isTauri()) return;
    try {
      const [list, accounts, servers, metas] = await Promise.all([
        instancesList(),
        accountsList(),
        recentServers(),
        instanceMetaList(),
      ]);
      // Favoritas primero; después, las jugadas más recientemente.
      const favorite = new Set(metas.filter((m) => m.favorite).map((m) => m.instanceId));
      const rows = [...list].sort(
        (a, b) =>
          Number(favorite.has(b.id)) - Number(favorite.has(a.id)) ||
          (b.lastPlayedAt ?? "").localeCompare(a.lastPlayedAt ?? ""),
      );
      setInstances(rows);
      setSelected((previous) => {
        const id = previous || localStorage.getItem(selectionKey);
        return rows.find((row) => row.id === id)?.id ?? rows[0]?.id ?? "";
      });
      setAccount(accounts.find((a) => a.isActive));
      setRecents(servers);
      setLoadError("");
    } catch (e) {
      setLoadError(String(e));
    } finally {
      setLoaded(true);
    }
  }, []);
  useEffect(() => {
    void reload();
    window.addEventListener("metta-session-ended", reload);
    return () => window.removeEventListener("metta-session-ended", reload);
  }, [reload]);
  useEffect(() => {
    if (selected) setPlace(selected);
  }, [selected]);
  useEffect(() => {
    const pick = (e: Event) => setSelected((e as CustomEvent<string>).detail);
    window.addEventListener("metta-select-instance", pick);
    return () => window.removeEventListener("metta-select-instance", pick);
  }, []);
  useEffect(
    () => subscribeLaunchProgress((p) => setProgress(p.phase === "idle" ? null : p)),
    [],
  );
  useEffect(() => {
    if (!isTauri()) return;
    return onNativeEvent(
      subscribeDownloadProgress((p) =>
        setDownload(
          p.state === "downloading"
            ? formatBytes(p.received) + (p.total ? " / " + formatBytes(p.total) : "")
            : "",
        ),
      ),
    );
  }, []);
  useEffect(() => {
    if (joinOpen) serverInput.current?.focus();
  }, [joinOpen]);

  const isOpen = (id: string) => running.some((g) => g.instanceId === id);
  const playing = isOpen(selected);
  // El progreso es de una instancia concreta: las demás siguen disponibles.
  const mine = !!progress && progress.instanceId === selected;
  const preparing = !!progress && !["error", "done", "idle"].includes(progress.phase);
  const failed = mine && progress.phase === "error";
  const busy = playing || pending || (mine && preparing);
  const otherPreparing = preparing && !mine;
  const serverValid = !server.trim() || !!parseServerAddress(server);

  const play = async (joinServer?: string) => {
    if (!cur) return nav("/create");
    if (!account) return nav("/accounts");
    setPending(true);
    try {
      await tap(joinServer ? "Entrar al servidor" : "Iniciar Minecraft", () =>
        launchInstance(cur.id, { joinServer }),
      );
    } finally {
      setPending(false);
      void recentServers().then(setRecents);
    }
  };

  const select = (id: string) => {
    if (pending) return;
    setSelected(id);
    localStorage.setItem(selectionKey, id);
  };

  if (!loaded) return <div className="home" />;

  if (!cur && loadError)
    return (
      <div className="home">
        <Landscape id="" />
        <div className="home-hero">
          <h1 className="home-name lg">No se pudo leer tu biblioteca</h1>
          <p className="home-facts">Tus instancias siguen en el disco. {loadError}</p>
          <div className="home-actions">
            <button type="button" className="play" onClick={() => void reload()}>
              <IconRefresh width={22} height={22} /> Reintentar
            </button>
          </div>
        </div>
      </div>
    );

  if (!cur)
    return (
      <div className="home">
        <Landscape id="" />
        <div className="home-hero">
          <h1 className="home-name lg">Aquí todavía no hay nada construido</h1>
          <p className="home-facts">Elige una versión de Minecraft y, si quieres, mods. Metta descarga lo demás.</p>
          <div className="home-actions">
            <Link to="/create" className="play">
              <IconPlus width={22} height={22} /> Crear instancia
            </Link>
          </div>
        </div>
      </div>
    );

  const percent = progress?.percent != null ? Math.round(progress.percent) : null;
  const detail = failed
    ? progress?.detail || "Revisa los registros para ver la causa."
    : progress?.detail || download || progress?.label || "Preparando…";

  return (
    <div className="home">
      <Landscape id={cur.id} />
      <div className="home-hero">
        <h1 translate="no" className={cx("home-name", nameSize(cur.name))}>{cur.name}</h1>
        <p className="home-facts">
          <span>Minecraft {cur.minecraftVersion}</span>
          {cur.loaderType !== "vanilla" && <span>{loaderLabel(cur.loaderType, cur.loaderVersion)}</span>}
          <span>{cur.lastPlayedAt ? `Jugada ${relativeTime(cur.lastPlayedAt)}` : "Sin estrenar"}</span>
        </p>

        {busy || failed ? (
          <div className={cx("launch", failed && "failed")} aria-live="polite">
            <div className="launch-head">
              <b>{failed ? "No se pudo iniciar" : playing ? "En juego" : "Preparando"}</b>
              {percent != null && busy && !playing && <span>{percent} %</span>}
            </div>
            {!playing && !failed && (
              <div className="launch-bar">
                {percent != null ? <span style={{ width: `${percent}%` }} /> : <span className="indeterminate" />}
              </div>
            )}
            <p className="launch-detail">{playing ? "Puedes abrir otra instancia mientras juegas." : detail}</p>
            <div className="launch-actions">
              {failed && (
                <button type="button" className="btn-gold" onClick={() => void play()}>
                  <IconRefresh width={14} height={14} /> Reintentar
                </button>
              )}
              {busy && (
                <button type="button" className="btn" onClick={() => void tap("Detener", () => (playing ? stopInstance(cur.id) : cancelCurrentLaunch()))}>
                  <IconX width={14} height={14} />
                  {playing ? "Cerrar juego" : "Cancelar"}
                </button>
              )}
              <Link className="btn" to="/logs">
                {failed ? "Ver registros" : "Ver consola"}
              </Link>
              {failed && (
                <button type="button" className="btn-ghost" onClick={resetLaunchProgress}>
                  Cerrar
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="home-actions">
              <button type="button" className="play" disabled={otherPreparing} onClick={() => void play()}>
                <PlayGlyph />
                {!account ? "Elegir perfil" : otherPreparing ? "Preparando otra…" : "Jugar"}
              </button>
              <button type="button" className="btn home-side" aria-expanded={joinOpen} onClick={() => setJoinOpen((v) => !v)}>
                Entrar a un servidor
              </button>
              <Link to={"/instances/" + cur.id + "/edit"} className="btn home-side" aria-label="Editar instancia" title="Editar instancia">
                <IconSliders width={18} height={18} />
              </Link>
            </div>
            {joinOpen && (
              <div className="join">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (server.trim() && serverValid) void play(server.trim());
                  }}
                >
                  <input
                    ref={serverInput}
                    className="field"
                    value={server}
                    onChange={(e) => setServer(e.target.value)}
                    placeholder="servidor.com o 192.168.1.40"
                    aria-label="Dirección del servidor"
                    aria-invalid={!serverValid}
                    spellCheck={false}
                  />
                  <button type="submit" className="btn-gold" disabled={!server.trim() || !serverValid}>
                    Entrar
                  </button>
                </form>
                {recents.length > 0 && (
                  <ul>
                    {recents.map((r) => (
                      <li key={r}>
                        <button type="button" onClick={() => setServer(r)}>
                          {r}
                        </button>
                        <button type="button" aria-label={`Olvidar ${r}`} title="Olvidar" onClick={() => void forgetServer(r).then(() => recentServers().then(setRecents))}>
                          <IconX width={11} height={11} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {account?.kind === "offline" && <p>Con perfil offline puedes entrar a servidores sin verificación y a partidas LAN.</p>}
              </div>
            )}
          </>
        )}
      </div>

      <nav className="yard" aria-label="Tus instancias">
        {instances.map((i) => (
          <button
            type="button"
            key={i.id}
            className={cx("yard-block", i.id === selected && "selected")}
            aria-pressed={i.id === selected}
            disabled={pending && i.id !== selected}
            onClick={() => select(i.id)}
            onDoubleClick={() => {
              select(i.id);
              if (!busy && !otherPreparing) void play();
            }}
            title={`${i.name}, Minecraft ${i.minecraftVersion}`}
          >
            <span className="yard-tag">
              {isOpen(i.id) && <i title="En juego" />}
              {i.name}
            </span>
            <span className={"yard-cube " + mineralClass(i.loaderType)} aria-hidden />
          </button>
        ))}
        <Link to="/create" className="yard-block yard-new" title="Nueva instancia">
          <span className="yard-tag">Nueva</span>
          <span className="yard-cube" aria-hidden>
            <IconPlus width={22} height={22} />
          </span>
        </Link>
      </nav>
    </div>
  );
}
