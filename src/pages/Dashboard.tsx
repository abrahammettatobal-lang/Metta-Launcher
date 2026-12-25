import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isTauri } from "@tauri-apps/api/core";
import { Link, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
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
import { IconPlay, IconPlus, IconRefresh, IconSliders, IconX } from "../ui/icons";
import { formatBytes, loaderLabel } from "../utils/format";
import { tap } from "../utils/tap";
import { mineralClass } from "../utils/mineral";

const selectionKey = "metta.selectedInstance";
const ease = [0.22, 1, 0.36, 1] as const;

/** Paisaje de fondo del Inicio; va al body para no depender de transforms. */
function Backdrop() {
  return createPortal(<div className="stage-backdrop" aria-hidden />, document.body);
}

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

  if (!loaded) return <div className="stage" />;

  if (!cur && loadError)
    return (
      <div className="stage">
        <Backdrop />
        <div className="stage-center">
          <h1 className="stage-title">No se pudo leer tu biblioteca</h1>
          <p className="stage-meta">Tus instancias siguen en el disco. {loadError}</p>
          <button type="button" className="play-pill" onClick={() => void reload()}>
            Reintentar
          </button>
        </div>
      </div>
    );

  if (!cur) {
    return (
      <div className="stage">
        <Backdrop />
        <motion.div
          className="stage-center"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease }}
        >
          <div className="stage-block m-custom float" />
          <h1 className="stage-title">Empieza tu primera instancia</h1>
          <p className="stage-meta">Elige una versión y un loader. Lo demás lo hace Metta.</p>
          <Link to="/create" className="play-pill">
            <IconPlus width={18} height={18} /> Crear instancia
          </Link>
        </motion.div>
      </div>
    );
  }

  const percent = progress?.percent != null ? Math.round(progress.percent) : null;
  const detail = failed
    ? progress?.detail || "Revisa los registros para ver la causa."
    : progress?.detail || download || progress?.label || "Preparando…";

  return (
    <div className="stage">
      <Backdrop />
      <div className="stage-center">
        <AnimatePresence mode="wait">
          <motion.div
            key={cur.id}
            className="stage-hero"
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.98 }}
            transition={{ duration: 0.35, ease }}
          >
            <div className={"stage-block float " + mineralClass(cur.loaderType)} />
            <h1 className="stage-title">{cur.name}</h1>
            <p className="stage-meta">
              {loaderLabel(cur.loaderType, cur.loaderVersion)} · {cur.minecraftVersion}
              <Link
                to={"/instances/" + cur.id + "/edit"}
                className="stage-edit"
                aria-label="Editar instancia"
                title="Editar instancia"
              >
                <IconSliders width={14} height={14} />
              </Link>
            </p>
          </motion.div>
        </AnimatePresence>

        <AnimatePresence mode="wait" initial={false}>
          {busy || failed ? (
            <motion.div
              key="progress"
              className={"launch" + (failed ? " failed" : "")}
              aria-live="polite"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.3, ease }}
            >
              <div className="launch-head">
                <b>{failed ? "No se pudo iniciar" : playing ? "En juego" : "Preparando"}</b>
                {percent != null && busy && !playing && <span>{percent} %</span>}
              </div>
              {!playing && !failed && (
                <div className="launch-bar">
                  {percent != null ? (
                    <motion.span
                      animate={{ width: `${percent}%` }}
                      transition={{ duration: 0.4, ease }}
                    />
                  ) : (
                    <span className="indeterminate" />
                  )}
                </div>
              )}
              <p className="launch-detail">{playing ? "Puedes abrir otra instancia mientras juegas." : detail}</p>
              <div className="launch-actions">
                {busy && (
                  <button type="button" onClick={() => void tap("Detener", () => (playing ? stopInstance(cur.id) : cancelCurrentLaunch()))}>
                    <IconX width={13} height={13} />
                    {playing ? "Cerrar juego" : "Cancelar"}
                  </button>
                )}
                {failed && (
                  <button type="button" className="retry" onClick={() => void play()}>
                    <IconRefresh width={13} height={13} /> Reintentar
                  </button>
                )}
                <Link to="/logs">{failed ? "Ver registros" : "Ver consola"}</Link>
                {failed && (
                  <button type="button" onClick={resetLaunchProgress}>
                    Cerrar
                  </button>
                )}
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="play"
              className="stage-actions"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.3, ease }}
            >
              <motion.button
                className="play-pill"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                disabled={otherPreparing}
                onClick={() => void play()}
              >
                <IconPlay width={18} height={18} />
                {!account ? "Elegir perfil" : otherPreparing ? "Preparando otra…" : "Jugar"}
              </motion.button>
              <button
                className="stage-link"
                aria-expanded={joinOpen}
                onClick={() => setJoinOpen((v) => !v)}
              >
                {joinOpen ? "Cerrar" : "Entrar a un servidor"}
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence initial={false}>
          {joinOpen && !busy && !failed && (
            <motion.div
              className="join-panel"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.3, ease }}
            >
              <form
                className="join-field"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (server.trim() && serverValid) void play(server.trim());
                }}
              >
                <input
                  ref={serverInput}
                  value={server}
                  onChange={(e) => setServer(e.target.value)}
                  placeholder="servidor.com o 192.168.1.40"
                  aria-label="Dirección del servidor"
                  aria-invalid={!serverValid}
                  spellCheck={false}
                />
                <button type="submit" disabled={!server.trim() || !serverValid}>
                  Entrar
                </button>
              </form>
              {recents.length > 0 && (
                <div className="join-recent">
                  {recents.map((r) => (
                    <span key={r}>
                      <button type="button" onClick={() => setServer(r)}>
                        {r}
                      </button>
                      <button type="button" aria-label={`Olvidar ${r}`} title="Olvidar" onClick={() => void forgetServer(r).then(() => recentServers().then(setRecents))}>
                        <IconX width={11} height={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {account?.kind === "offline" && (
                <p className="join-note">
                  Con perfil offline: servidores sin verificación y LAN.
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <nav className="shelf" aria-label="Tus instancias">
        {instances.map((i, idx) => (
          <motion.button
            key={i.id}
            className={"shelf-item" + (i.id === selected ? " selected" : "")}
            aria-pressed={i.id === selected}
            disabled={pending && i.id !== selected}
            onClick={() => select(i.id)}
            onDoubleClick={() => {
              select(i.id);
              if (!busy && !otherPreparing) void play();
            }}
            title={`${i.name} · ${i.minecraftVersion}`}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.1 + Math.min(idx, 10) * 0.04, ease }}
            whileHover={{ y: -4 }}
          >
            <span className={"shelf-block " + mineralClass(i.loaderType)} aria-hidden />
            {isOpen(i.id) && <span className="shelf-live" title="En juego" />}
            <span className="shelf-name">{i.name}</span>
            {i.id === selected && (
              <motion.span layoutId="shelf-dot" className="shelf-dot" />
            )}
          </motion.button>
        ))}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.1 + Math.min(instances.length, 10) * 0.04, ease }}
          whileHover={{ y: -4 }}
        >
          <Link to="/create" className="shelf-item shelf-new" title="Nueva instancia">
            <span className="shelf-plus" aria-hidden>
              <IconPlus width={20} height={20} />
            </span>
            <span className="shelf-name">Nueva</span>
          </Link>
        </motion.div>
      </nav>
    </div>
  );
}
