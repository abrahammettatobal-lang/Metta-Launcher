import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { openPath, openUrl } from "@tauri-apps/plugin-opener";
import { Link, useNavigate } from "react-router-dom";
import {
  accountsList,
  instancesList,
  launchHistoryList,
  type AccountRow,
  type InstanceRow,
  type LaunchHistoryRow,
} from "../services/bridge";
import {
  subscribeLaunchProgress,
  type LaunchPhase,
  type LaunchProgress,
} from "../services/launchProgress";
import {
  subscribeDownloadProgress,
  onNativeEvent,
} from "../services/downloads/downloadEvents";
import {
  cancelCurrentLaunch,
  launchInstance,
} from "../services/launchInstance";
import {
  forgetServer,
  parseServerAddress,
  recentServers,
} from "../services/minecraft/serverJoin";
import { fetchMojangNews, type MojangNewsEntry } from "../services/mojangNews";
import { listMods } from "../services/modsService";
import {
  IconCheck,
  IconClock,
  IconFolder,
  IconLink,
  IconPlay,
  IconPlus,
  IconSliders,
  IconX,
} from "../ui/icons";
import { formatBytes, loaderLabel, relativeTime } from "../utils/format";
import { fullPath } from "../utils/full-path";
import { tap } from "../utils/tap";

const selectionKey = "metta.selectedInstance";

/** Pasos de la etiqueta de lanzamiento, en el orden en que ocurren. */
const STEPS: Array<{ label: string; phases: LaunchPhase[] }> = [
  { label: "Preparar instancia", phases: ["preparing"] },
  { label: "Java", phases: ["java"] },
  { label: "Librerías y nativos", phases: ["libraries", "natives"] },
  { label: "Assets", phases: ["assets"] },
  { label: "Loader", phases: ["loader"] },
  { label: "Abrir Minecraft", phases: ["starting"] },
  { label: "En juego", phases: ["running", "done"] },
];
const stepOf = (phase: LaunchPhase) =>
  STEPS.findIndex((s) => s.phases.includes(phase));

export function mineralClass(loader: string): string {
  return "m-" + (["vanilla", "fabric", "forge", "neoforge", "custom"].includes(loader) ? loader : "custom");
}

export function Dashboard() {
  const nav = useNavigate();
  const [instances, setInstances] = useState<InstanceRow[]>([]);
  const [selected, setSelected] = useState("");
  const [account, setAccount] = useState<AccountRow>();
  const [history, setHistory] = useState<LaunchHistoryRow[]>([]);
  const [news, setNews] = useState<MojangNewsEntry[] | null>(null);
  const [progress, setProgress] = useState<LaunchProgress | null>(null);
  const [reached, setReached] = useState(-1);
  const [pending, setPending] = useState(false);
  const [mods, setMods] = useState<number | null>(null);
  const [download, setDownload] = useState("");
  const [loadError, setLoadError] = useState("");
  const [server, setServer] = useState("");
  const [recents, setRecents] = useState<string[]>([]);
  const serverInput = useRef<HTMLInputElement>(null);
  const cur = instances.find((row) => row.id === selected);

  const reload = useCallback(async () => {
    if (!isTauri()) return;
    try {
      const [rows, accounts, sessions, servers] = await Promise.all([
        instancesList(),
        accountsList(),
        launchHistoryList(4),
        recentServers(),
      ]);
      setInstances(rows);
      setSelected((previous) => {
        const id = previous || localStorage.getItem(selectionKey);
        return rows.find((row) => row.id === id)?.id ?? rows[0]?.id ?? "";
      });
      setAccount(accounts.find((a) => a.isActive));
      setHistory(sessions);
      setRecents(servers);
      setLoadError("");
    } catch (e) {
      setLoadError(String(e));
    }
  }, []);
  useEffect(() => {
    void reload();
    window.addEventListener("metta-session-ended", reload);
    return () => window.removeEventListener("metta-session-ended", reload);
  }, [reload]);
  useEffect(
    () =>
      subscribeLaunchProgress((p) => {
        if (p.phase === "idle") {
          setProgress(null);
          setReached(-1);
          return;
        }
        setProgress(p);
        const i = stepOf(p.phase);
        if (p.phase === "preparing" && i === 0) setReached(0);
        else if (i >= 0) setReached((r) => Math.max(r, i));
      }),
    [],
  );
  useEffect(() => {
    if (!isTauri()) return;
    return onNativeEvent(
      subscribeDownloadProgress((p) =>
        setDownload(
          p.state === "downloading"
            ? formatBytes(p.received) +
                (p.total ? " / " + formatBytes(p.total) : "")
            : "",
        ),
      ),
    );
  }, []);
  useEffect(() => {
    let live = true;
    setMods(null);
    if (cur)
      void listMods(cur.instancePath)
        .then((files) => {
          if (live) setMods(files.filter((f) => f.enabled).length);
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [cur?.instancePath]);
  useEffect(() => {
    let live = true;
    void fetchMojangNews().then((items) => {
      if (live) setNews(items);
    });
    return () => {
      live = false;
    };
  }, []);

  const playing = progress?.phase === "running";
  const failed = progress?.phase === "error";
  const busy =
    pending || !!(progress && !["error", "done", "idle"].includes(progress.phase));
  const serverValid = !server.trim() || !!parseServerAddress(server);

  const play = async (joinServer?: string) => {
    if (!cur) {
      nav("/create");
      return;
    }
    if (!account) {
      nav("/accounts");
      return;
    }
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
    if (busy) return;
    setSelected(id);
    localStorage.setItem(selectionKey, id);
  };

  const date = new Intl.DateTimeFormat("es-MX", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());

  return (
    <div className="home">
      <header className="home-head">
        <h1>Inicio</h1>
        <p>{date}</p>
      </header>

      {loadError && (
        <div className="feedback" role="alert">
          No se pudo leer tu biblioteca.{" "}
          <button onClick={() => void reload()}>Reintentar</button>
        </div>
      )}

      <div className="showcase">
        {cur ? (
          <section className="vitrine" aria-label="Instancia seleccionada">
            <div className="vitrine-specimen">
              <div className={"specimen " + mineralClass(cur.loaderType)} />
            </div>
            <div className="vitrine-body">
              <div className="vitrine-title">
                <div className="min-w-0">
                  <h2>{cur.name}</h2>
                  <p>
                    {loaderLabel(cur.loaderType, cur.loaderVersion)} · Minecraft{" "}
                    {cur.minecraftVersion}
                  </p>
                </div>
                <div className="vitrine-tools">
                  <button
                    className="btn-ghost !h-9 !px-2.5"
                    title="Abrir carpeta de la instancia"
                    aria-label="Abrir carpeta de la instancia"
                    onClick={() =>
                      void tap("Abrir carpeta", async () =>
                        openPath(await fullPath(cur.instancePath)),
                      )
                    }
                  >
                    <IconFolder width={16} height={16} />
                  </button>
                  <Link
                    to={"/instances/" + cur.id + "/edit"}
                    className="btn-ghost !h-9 !px-2.5"
                    title="Editar instancia"
                    aria-label="Editar instancia"
                  >
                    <IconSliders width={16} height={16} />
                  </Link>
                </div>
              </div>

              <dl className="facts">
                <div>
                  <dt>Versión</dt>
                  <dd>{cur.minecraftVersion}</dd>
                </div>
                <div>
                  <dt>Mods activos</dt>
                  <dd>{cur.loaderType === "vanilla" ? "—" : (mods ?? "…")}</dd>
                </div>
                <div>
                  <dt>Memoria</dt>
                  <dd>{formatBytes(cur.maxRamMb * 1024 * 1024)}</dd>
                </div>
                <div>
                  <dt>Última partida</dt>
                  <dd>{cur.lastPlayedAt ? relativeTime(cur.lastPlayedAt) : "nunca"}</dd>
                </div>
              </dl>

              <div className="play-row">
                <button
                  className="btn-gold play-btn"
                  disabled={busy}
                  onClick={() => void play()}
                >
                  <IconPlay width={15} height={15} />
                  {playing ? "En juego" : busy ? "Preparando…" : !account ? "Elegir perfil" : "Jugar"}
                </button>
                <form
                  className="join"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (server.trim() && serverValid) void play(server.trim());
                  }}
                >
                  <input
                    ref={serverInput}
                    value={server}
                    onChange={(e) => setServer(e.target.value)}
                    placeholder="Entrar a un servidor: ip o dominio"
                    aria-label="Dirección del servidor"
                    aria-invalid={!serverValid}
                    spellCheck={false}
                    disabled={busy}
                  />
                  <button type="submit" disabled={busy || !server.trim() || !serverValid}>
                    Jugar y entrar
                  </button>
                </form>
              </div>

              {recents.length > 0 && (
                <div className="recent" aria-label="Servidores recientes">
                  <span>Recientes</span>
                  {recents.map((r) => (
                    <button
                      key={r}
                      type="button"
                      title="Usar este servidor (clic derecho para olvidarlo)"
                      onClick={() => {
                        setServer(r);
                        serverInput.current?.focus();
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        void forgetServer(r).then(() => recentServers().then(setRecents));
                      }}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              )}

              {!serverValid ? (
                <p className="hint" role="alert">
                  Escribe la dirección como <span className="font-mono">servidor.com</span> o{" "}
                  <span className="font-mono">192.168.1.40:25565</span>.
                </p>
              ) : account?.kind === "offline" ? (
                <p className="hint">
                  Con tu cuenta offline puedes entrar a servidores sin verificación
                  (online-mode desactivado) y a partidas LAN. Hypixel y otros
                  servidores Premium piden cuenta Microsoft.
                </p>
              ) : null}
            </div>
          </section>
        ) : (
          <section className="vitrine">
            <div className="vitrine-specimen">
              <div className="specimen" />
            </div>
            <div className="vitrine-body">
              <div className="vitrine-title">
                <div>
                  <h2>Tu colección está vacía</h2>
                  <p>Crea una instancia para elegir versión y loader, o importa un modpack.</p>
                </div>
              </div>
              <div className="play-row">
                <Link to="/create" className="btn-gold play-btn">
                  <IconPlus width={16} height={16} /> Crear instancia
                </Link>
                <Link to="/instances" className="btn h-11">
                  Importar modpack
                </Link>
              </div>
            </div>
          </section>
        )}

        <aside
          className={"launch-label" + (failed ? " error" : "")}
          aria-live="polite"
          aria-label="Estado del lanzamiento"
        >
          <header>
            <h3>{failed ? "No se pudo iniciar" : playing ? "En juego" : busy ? "Preparando" : "Listo para jugar"}</h3>
            {progress?.percent != null && busy && <span>{Math.round(progress.percent)} %</span>}
          </header>
          <ol className="steps">
            {STEPS.map((s, i) => {
              const state =
                reached < 0
                  ? ""
                  : failed && i === reached
                    ? "failed"
                    : i < reached || (i === reached && (playing || progress?.phase === "done"))
                      ? "done"
                      : i === reached
                        ? "active"
                        : "";
              return (
                <li key={s.label} className={state}>
                  <i />
                  {s.label}
                  {state === "active" && i === 3 && progress?.detail && (
                    <small>{progress.detail.replace(/^assets\s*/i, "")}</small>
                  )}
                  {state === "done" && <small>listo</small>}
                </li>
              );
            })}
          </ol>
          {(busy || failed) && (
            <>
              {progress?.percent != null && !playing && (
                <div className="bar" aria-hidden>
                  <span style={{ width: `${progress.percent}%` }} />
                </div>
              )}
              <p className="detail">{failed ? progress?.detail : progress?.detail || download || progress?.label}</p>
              <div className="actions">
                {busy && (
                  <button className="btn" onClick={() => void tap("Detener", cancelCurrentLaunch)}>
                    <IconX width={14} height={14} />
                    {playing ? "Cerrar juego" : "Cancelar"}
                  </button>
                )}
                {failed && (
                  <Link to="/logs" className="btn">
                    Ver registros
                  </Link>
                )}
              </div>
            </>
          )}
          {!busy && !failed && (
            <p className="detail">
              {account
                ? `Jugarás como ${account.username}${account.kind === "offline" ? " (offline)" : ""}.`
                : "Elige un perfil antes de jugar."}
            </p>
          )}
        </aside>
      </div>

      {instances.length > 0 && (
        <section aria-label="Colección de instancias">
          <div className="section-heading">
            <h2>
              Colección<small>{instances.length}</small>
            </h2>
            <Link to="/create">
              <IconPlus width={14} height={14} /> Nueva instancia
            </Link>
          </div>
          <div className="collection">
            {instances.map((i) => (
              <button
                key={i.id}
                className={"collection-row" + (i.id === selected ? " selected" : "")}
                aria-pressed={i.id === selected}
                disabled={busy && i.id !== selected}
                onClick={() => select(i.id)}
                onDoubleClick={() => {
                  select(i.id);
                  if (!busy) void play();
                }}
              >
                <span className={"specimen sm " + mineralClass(i.loaderType)} aria-hidden />
                <b>{i.name}</b>
                <span className="meta">{loaderLabel(i.loaderType, i.loaderVersion)}</span>
                <span className="mono">{i.minecraftVersion}</span>
                <span className="mono played">
                  {i.lastPlayedAt ? relativeTime(i.lastPlayedAt) : "sin jugar"}
                </span>
                <span className="check">
                  {i.id === selected && <IconCheck width={16} height={16} />}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="home-bottom">
        <section>
          <div className="section-heading">
            <h2>Actividad reciente</h2>
            <Link to="/history">Ver historial</Link>
          </div>
          <div className="list">
            {history.length ? (
              history.map((h) => (
                <div key={h.id}>
                  <i
                    className={
                      "status-dot " +
                      (!h.finishedAt ? "run" : h.success ? "ok" : "bad")
                    }
                  />
                  <span>
                    <b>{h.instanceName ?? "Instancia"}</b>
                    <small>
                      {h.finishedAt
                        ? h.success
                          ? "Sesión completada"
                          : "Terminó con un error"
                        : "En curso"}
                    </small>
                  </span>
                  <time>{relativeTime(h.startedAt)}</time>
                </div>
              ))
            ) : (
              <div>
                <IconClock width={18} height={18} />
                <span>
                  <b>Aún no hay partidas</b>
                  <small>Aquí verás tus últimas sesiones.</small>
                </span>
              </div>
            )}
          </div>
        </section>
        <section>
          <div className="section-heading">
            <h2>Noticias de Minecraft</h2>
          </div>
          <div className="list">
            {news === null ? (
              <p>Cargando noticias…</p>
            ) : news.length ? (
              news.slice(0, 3).map((item) => (
                <button
                  key={item.id}
                  disabled={!item.link}
                  onClick={() =>
                    void tap("Abrir noticia", async () => {
                      if (item.link && isTauri()) await openUrl(item.link);
                      else if (item.link)
                        window.open(item.link, "_blank", "noopener,noreferrer");
                    })
                  }
                >
                  {item.image && <img alt="" src={item.image} />}
                  <b>{item.title}</b>
                  <IconLink width={14} height={14} className="ml-auto" />
                </button>
              ))
            ) : (
              <p>Las noticias de Mojang no están disponibles ahora.</p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
