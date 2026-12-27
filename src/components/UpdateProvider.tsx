import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { motion, AnimatePresence } from "framer-motion";
import { settingGet } from "../services/bridge";
import { subscribeLaunchProgress } from "../services/launchProgress";
import { getRunningGames, subscribeRunningGames } from "../services/runningGames";
import { activeHosts, subscribeHosts } from "../services/hosting/hostStore";
import { launchingInstance } from "../services/launchInstance";
import { toastInfo } from "../utils/tap";
import {
  checkAppUpdate,
  installAppUpdate,
  type AppUpdateStatus,
} from "../services/updateService";
import { MettaMark } from "../ui/icons";

const SEEN = "metta.update.seen";
const CHECK_INTERVAL_MS = 60 * 60 * 1000;
/** Al volver a la ventana solo se comprueba si pasó al menos este tiempo. */
const FOCUS_THROTTLE_MS = 10 * 60 * 1000;

type Phase =
  | "idle"
  | "checking"
  | "downloading"
  | "restarting"
  | "error";

interface UpdateContextValue {
  phase: Phase;
  progress: number;
  latestVersion: string | null;
  error: string | null;
  checkNow: () => Promise<AppUpdateStatus | null>;
  installNow: (update: NonNullable<AppUpdateStatus["native"]>) => Promise<void>;
}

const UpdateContext = createContext<UpdateContextValue | null>(null);

export function useUpdater() {
  const ctx = useContext(UpdateContext);
  if (!ctx) throw new Error("useUpdater requiere UpdateProvider");
  return ctx;
}

export function UpdateProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState(0);
  const [latestVersion, setLatestVersion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const checking = useRef(false);
  const lastCheck = useRef(0);
  /** Hay un juego abriéndose o abierto: no reiniciar el launcher ahora. */
  const gameBusy = useRef(false);
  /** Actualización descargable que espera a que se cierre el juego. */
  const pending = useRef<NonNullable<AppUpdateStatus["native"]> | null>(null);

  const installNow = useCallback(
    async (update: NonNullable<AppUpdateStatus["native"]>) => {
      if (busy.current) return;
      busy.current = true;
      setError(null);
      setPhase("downloading");
      setProgress(0);
      try {
        await installAppUpdate(update, setProgress);
        setPhase("restarting");
      } catch (e) {
        setError(String(e));
        setPhase("error");
        busy.current = false;
      }
    },
    [],
  );

  const runCheck = useCallback(
    async (manual = false) => {
      if (busy.current || checking.current) return null;
      checking.current = true;
      try {
        if (!manual && (await settingGet("autoCheckUpdates")) === "false") return null;
        setPhase("checking");
        lastCheck.current = Date.now();
        const status = await checkAppUpdate();
        setLatestVersion(status.latestVersion);
        // Instalación automática activada por defecto; se desactiva en Ajustes.
        if (status.native && (await settingGet("autoInstallUpdates")) !== "false") {
          if (gameBusy.current) {
            pending.current = status.native;
            setPhase("idle");
          } else {
            await installNow(status.native);
          }
        } else {
          setPhase("idle");
          // No se puede instalar sola: se avisa una vez por versión.
          if (!manual && status.updateAvailable && !status.native && status.latestVersion && localStorage.getItem(SEEN) !== status.latestVersion) {
            localStorage.setItem(SEEN, status.latestVersion);
            toastInfo(`Hay una versión nueva: ${status.latestVersion}`, "Descárgala desde Ajustes, en «Acerca de».");
          }
        }
        return status;
      } catch (e) {
        setError(String(e));
        setPhase(manual ? "error" : "idle");
        return null;
      } finally {
        checking.current = false;
      }
    },
    [installNow],
  );

  const checkNow = useCallback(async () => {
    return runCheck(true);
  }, [runCheck]);

  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    const bootTimer = window.setTimeout(() => void runCheck(), 3000);
    const timer = window.setInterval(() => void runCheck(), CHECK_INTERVAL_MS);
    const onFocus = () => {
      if (Date.now() - lastCheck.current >= FOCUS_THROTTLE_MS) void runCheck();
    };
    window.addEventListener("focus", onFocus);

    // Nunca reiniciar con un juego abriéndose o abierto: la actualización espera
    // a que se cierre Minecraft y entonces se instala sola.
    const installPending = () => {
      const update = pending.current;
      if (!update || gameBusy.current) return;
      pending.current = null;
      void installNow(update);
    };
    const offProgress = subscribeLaunchProgress((p) => {
      const wasBusy = gameBusy.current;
      gameBusy.current =
        getRunningGames().length > 0 || activeHosts().length > 0 || !["idle", "done", "error"].includes(p.phase);
      if (wasBusy && !gameBusy.current && p.phase === "error") installPending();
    });
    let exitTimer = 0;
    const recheck = () => {
      gameBusy.current = getRunningGames().length > 0 || activeHosts().length > 0 || launchingInstance() !== null;
      window.clearTimeout(exitTimer);
      if (!gameBusy.current) exitTimer = window.setTimeout(installPending, 2000);
    };
    const offGames = subscribeRunningGames(recheck);
    // Un servidor propio encendido también tiene gente jugando.
    const offHosts = subscribeHosts(recheck);
    return () => {
      window.clearTimeout(bootTimer);
      window.clearTimeout(exitTimer);
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      offProgress();
      offGames();
      offHosts();
    };
  }, [runCheck, installNow]);

  const visible =
    phase === "downloading" ||
    phase === "restarting" ||
    phase === "error";

  return (
    <UpdateContext.Provider
      value={{
        phase,
        progress,
        latestVersion,
        error,
        checkNow,
        installNow,
      }}
    >
      {children}
      <AnimatePresence>
        {visible && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[200] flex items-center justify-center bg-canvas-deep/88"
          >
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8 }}
              className="glass mx-4 w-full max-w-md p-8 text-center"
            >
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-gold-500/35 bg-gold-haze/30">
                <MettaMark size={48} />
              </div>

              {phase === "downloading" && (
                <>
                  <h2 className="mt-5 text-[18px] font-semibold text-ink">
                    Actualizando Metta
                    {latestVersion ? ` a v${latestVersion}` : ""}
                  </h2>
                  <p className="mt-2 text-[13px] text-ink-muted">
                    Descargando e instalando sobre la versión actual. No hace
                    falta desinstalar ni volver a instalar manualmente.
                  </p>
                  <div className="mt-6">
                    <div className="mb-1.5 flex justify-between text-[11.5px] text-ink-faint">
                      <span>Progreso</span>
                      <span>{progress}%</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-canvas-deep">
                      <div
                        className="h-full rounded-full bg-gold-500 transition-all duration-300"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </div>
                </>
              )}

              {phase === "restarting" && (
                <>
                  <h2 className="mt-5 text-[18px] font-semibold text-ink">
                    Reiniciando…
                  </h2>
                  <p className="mt-2 text-[13px] text-ink-muted">
                    La actualización está lista. Metta se abrirá de nuevo en un
                    instante.
                  </p>
                </>
              )}

              {phase === "error" && (
                <>
                  <h2 className="mt-5 text-[18px] font-semibold text-red-300">
                    No se pudo actualizar
                  </h2>
                  <p className="mt-2 text-[12.5px] text-ink-muted">{error}</p>
                  <button
                    type="button"
                    className="btn-gold mt-5"
                    onClick={() => {
                      setPhase("idle");
                      setError(null);
                      busy.current = false;
                    }}
                  >
                    Continuar
                  </button>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </UpdateContext.Provider>
  );
}
