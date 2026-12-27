import { RECORDING_ENABLED } from "./config/features";
import { startGameConsole } from "./services/gameConsole";
import { startCrashWatch } from "./services/lastCrash";
import { startHostStore, useHosts } from "./services/hosting/hostStore";
import { MotionConfig } from "framer-motion";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import {
  Link,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { Hotbar, type AppStatus } from "./ui/Hotbar";
import { Backpack, type BackpackHandle } from "./ui/Backpack";
import { Dashboard } from "./pages/Dashboard";
import { PageBoundary } from "./ui/PageBoundary";
import { PageTransition } from "./ui/PageTransition";
import { Empty } from "./ui/Empty";
import { getRunningGames, startRunningGames, useRunningGames } from "./services/runningGames";
import { DialogHost } from "./ui/dialogs/ask";
import {
  subscribeLaunchProgress,
  type LaunchProgress,
} from "./services/launchProgress";
import {
  onNativeEvent,
  subscribeGameExit,
  subscribeGameLog,
} from "./services/downloads/downloadEvents";
import {
  recorderGetSettings,
  recorderGetStatus,
  recorderStop,
} from "./services/recorder/recorderService";
import { logAppend, settingGet } from "./services/bridge";
import { diagnoseLaunchFailure } from "./services/minecraft/errorDiagnostics";
import { tap } from "./utils/tap";
import { WantedInstance } from "./components/WantedInstance";
import { RootGuard } from "./components/RootGuard";
import { destinations } from "./ui/navigation";


// La consola del juego escucha desde el arranque para no perder líneas.
startRunningGames();
startGameConsole();
startCrashWatch();
startHostStore();

const InstancesPage = lazy(() =>
  import("./pages/InstancesPage").then((m) => ({ default: m.InstancesPage })),
);
const RecipesPage = lazy(() => import("./pages/RecipesPage").then((m) => ({ default: m.RecipesPage })));
const DataPage = lazy(() => import("./pages/DataPage").then((m) => ({ default: m.DataPage })));
const FindModPage = lazy(() => import("./pages/FindModPage").then((m) => ({ default: m.FindModPage })));
const NewWorldPage = lazy(() => import("./pages/NewWorldPage").then((m) => ({ default: m.NewWorldPage })));
const MakingPage = lazy(() => import("./pages/MakingPage").then((m) => ({ default: m.MakingPage })));
const ArtPage = lazy(() => import("./pages/ArtPage").then((m) => ({ default: m.ArtPage })));
const PerksPage = lazy(() => import("./pages/PerksPage").then((m) => ({ default: m.PerksPage })));
const TerrainPage = lazy(() => import("./pages/TerrainPage").then((m) => ({ default: m.TerrainPage })));
const GoalsPage = lazy(() => import("./pages/GoalsPage").then((m) => ({ default: m.GoalsPage })));
const LootPage = lazy(() => import("./pages/LootPage").then((m) => ({ default: m.LootPage })));
const SkinsPage = lazy(() => import("./pages/SkinsPage").then((m) => ({ default: m.SkinsPage })));
const SoundsPage = lazy(() => import("./pages/SoundsPage").then((m) => ({ default: m.SoundsPage })));
const TextsPage = lazy(() => import("./pages/TextsPage").then((m) => ({ default: m.TextsPage })));
const TexturesPage = lazy(() => import("./pages/TexturesPage").then((m) => ({ default: m.TexturesPage })));
const ProgressPage = lazy(() => import("./pages/ProgressPage").then((m) => ({ default: m.ProgressPage })));
const ConfigsPage = lazy(() =>
  import("./pages/ConfigsPage").then((m) => ({
    default: m.ConfigsPage,
  })),
);
const CreateInstancePage = lazy(() =>
  import("./pages/CreateInstancePage").then((m) => ({
    default: m.CreateInstancePage,
  })),
);
const ModsPage = lazy(() =>
  import("./pages/ModsPage").then((m) => ({ default: m.ModsPage })),
);
const AccountsPage = lazy(() =>
  import("./pages/AccountsPage").then((m) => ({ default: m.AccountsPage })),
);
const LogsPage = lazy(() =>
  import("./pages/LogsPage").then((m) => ({ default: m.LogsPage })),
);
const SettingsPage = lazy(() =>
  import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })),
);
const BedrockPage = lazy(() =>
  import("./pages/BedrockPage").then((m) => ({ default: m.BedrockPage })),
);
const DiagnosticsPage = lazy(() =>
  import("./pages/DiagnosticsPage").then((m) => ({
    default: m.DiagnosticsPage,
  })),
);
const EditInstancePage = lazy(() =>
  import("./pages/EditInstancePage").then((m) => ({
    default: m.EditInstancePage,
  })),
);
const ExplorePage = lazy(() =>
  import("./pages/ExplorePage").then((m) => ({ default: m.ExplorePage })),
);
const BlueprintsPage = lazy(() =>
  import("./pages/BlueprintsPage").then((m) => ({ default: m.BlueprintsPage })),
);
const GuidePage = lazy(() =>
  import("./pages/GuidePage").then((m) => ({ default: m.GuidePage })),
);
const LabPage = lazy(() =>
  import("./pages/LabPage").then((m) => ({ default: m.LabPage })),
);
const WorldsPage = lazy(() =>
  import("./pages/WorldsPage").then((m) => ({ default: m.WorldsPage })),
);
const MapPage = lazy(() =>
  import("./pages/MapPage").then((m) => ({ default: m.MapPage })),
);
const HostingPage = lazy(() =>
  import("./pages/HostingPage").then((m) => ({ default: m.HostingPage })),
);
const ServersPage = lazy(() =>
  import("./pages/ServersPage").then((m) => ({ default: m.ServersPage })),
);
const ScreenshotsPage = lazy(() =>
  import("./pages/ScreenshotsPage").then((m) => ({ default: m.ScreenshotsPage })),
);
const StatsPage = lazy(() =>
  import("./pages/StatsPage").then((m) => ({ default: m.StatsPage })),
);
const StoragePage = lazy(() =>
  import("./pages/StoragePage").then((m) => ({ default: m.StoragePage })),
);
const RecordingPage = lazy(() =>
  import("./pages/RecordingPage").then((m) => ({ default: m.RecordingPage })),
);
const SetupPage = lazy(() =>
  import("./pages/OnboardingGate").then((m) => ({ default: m.SetupPage })),
);

function Shell() {
  const [progress, setProgress] = useState<LaunchProgress | null>(null);
  const running = useRunningGames();
  const serving = (useHosts() ?? []).filter((h) => h.state.phase !== "off");
  const { pathname } = useLocation();
  const scroller = useRef<HTMLDivElement>(null);
  const pack = useRef<BackpackHandle>(null);
  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
  }, [pathname]);
  useEffect(
    () =>
      subscribeLaunchProgress((p) =>
        setProgress(p.phase === "idle" ? null : p),
      ),
    [],
  );
  useEffect(() => {
    if (!isTauri()) return;
    let verbose = false;
    const readVerbose = () =>
      void settingGet("verboseGameLogs")
        .then((s) => {
          verbose = s !== "false";
        })
        .catch(() => {});
    readVerbose();
    window.addEventListener("metta-settings-changed", readVerbose);
    const offLogs = onNativeEvent(
      subscribeGameLog((e) => {
        if (verbose)
          void logAppend(
            "game",
            "info",
            "[" + e.stream + "] " + e.line,
            e.instanceId,
          ).catch(console.warn);
      }),
    );
    const offExit = onNativeEvent(
      subscribeGameExit((e) => {
        window.dispatchEvent(new Event("metta-session-ended"));
        const lines = e.logTail ?? e.stderrTail ?? [];
        const d = e.success ? null : diagnoseLaunchFailure(lines, e.code);
        const message = e.success
          ? "Minecraft se cerró."
          : d
            ? d.title + ". " + d.cause
            : "Minecraft se cerró con código " + (e.code ?? "desconocido");
        void logAppend(
          "launcher",
          e.success ? "info" : "error",
          message,
          e.instanceId,
        ).catch(console.warn);
        if (!e.success)
          window.dispatchEvent(
            new CustomEvent("metta-toast", {
              detail: {
                kind: "error",
                title: message,
                message:
                  d?.suggestions[0] ??
                  "Consulta Registros para ver los detalles.",
              },
            }),
          );
        if (RECORDING_ENABLED) void tap("Finalizar grabación", async () => {
          const settings = await recorderGetSettings();
          if (!settings.autoStopOnExit) return;
          const status = await recorderGetStatus();
          if (["recording", "paused", "countdown"].includes(status.phase))
            await recorderStop();
        });
        // Solo se recupera la ventana que minimizó el propio launcher, y nunca
        // encima de otra partida que siga abierta.
        const others = getRunningGames().some((g) => g.instanceId !== e.instanceId);
        void settingGet("closeOnLaunch")
          .then(async (minimized) => {
            if (minimized !== "true" || others) return;
            const win = (await import("@tauri-apps/api/window")).getCurrentWindow();
            await win.unminimize();
            await win.setFocus();
          })
          .catch(console.warn);
      }),
    );
    return () => {
      offLogs();
      offExit();
      window.removeEventListener("metta-settings-changed", readVerbose);
    };
  }, []);
  const status: AppStatus = progress
    ? { text: progress.label, variant: progress.phase === "error" ? "error" : "busy" }
    : running.length
      ? {
          text: running.length === 1 ? "Juego en ejecución" : `${running.length} juegos abiertos`,
          variant: "playing",
        }
      : serving.length
        ? { text: serving.length === 1 ? "Servidor encendido" : `${serving.length} servidores encendidos`, variant: "playing" }
        : { text: "Listo", variant: "idle" };
  const desktopOnly = !isTauri() && pathname !== "/";
  return (
    <MotionConfig reducedMotion="user">
    <div className="app-shell">
      {isTauri() && <WantedInstance />}
      <main className="workspace">
        <div ref={scroller} className="workspace-scroll">
          <div className={pathname === "/" ? "workspace-home" : "workspace-inner"}>
            {isTauri() && <RootGuard />}
            <PageTransition>
              <Suspense fallback={<p role="status">Cargando sección…</p>}>
                {desktopOnly ? (
                  <Empty
                    title={
                      destinations.find((i) => i.to === pathname)?.label ??
                      "Metta Launcher"
                    }
                    description="Abre Metta Launcher en tu computadora para acceder a los archivos y perfiles de juego."
                    action={
                      <div className="flex flex-wrap justify-center gap-2">
                        <a
                          className="btn-gold"
                          href="https://github.com/abrahammettatobal-lang/Metta-Launcher/releases"
                          target="_blank"
                          rel="noreferrer"
                        >
                          Descargar launcher
                        </a>
                        <Link className="btn" to="/">
                          Volver a inicio
                        </Link>
                      </div>
                    }
                  />
                ) : (
                  <PageBoundary>
                    <Outlet />
                  </PageBoundary>
                )}
              </Suspense>
            </PageTransition>
          </div>
        </div>
      </main>
      <Hotbar status={status} onBackpack={() => pack.current?.open()} />
    </div>
    <Backpack ref={pack} />
    <DialogHost />
    </MotionConfig>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<Dashboard />} />
        <Route path="instances" element={<InstancesPage />} />
        <Route path="create" element={<CreateInstancePage />} />
        <Route path="instances/:id/edit" element={<EditInstancePage />} />
        <Route path="bedrock" element={<BedrockPage />} />
        <Route path="mods" element={<ModsPage />} />
        <Route path="recipes" element={<RecipesPage />} />
        <Route path="data" element={<DataPage />} />
        <Route path="find-mod" element={<FindModPage />} />
        <Route path="loot" element={<LootPage />} />
        <Route path="goals" element={<GoalsPage />} />
        <Route path="new-world" element={<NewWorldPage />} />
        <Route path="making" element={<MakingPage />} />
        <Route path="art" element={<ArtPage />} />
        <Route path="perks" element={<PerksPage />} />
        <Route path="terrain" element={<TerrainPage />} />
        <Route path="textures" element={<TexturesPage />} />
        <Route path="sounds" element={<SoundsPage />} />
        <Route path="texts" element={<TextsPage />} />
        <Route path="skins" element={<SkinsPage />} />
        <Route path="progress" element={<ProgressPage />} />
        <Route path="configs" element={<ConfigsPage />} />
        <Route path="accounts" element={<AccountsPage />} />
        <Route path="setup" element={<SetupPage />} />
        <Route path="logs" element={<LogsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="diagnostics" element={<DiagnosticsPage />} />
        <Route path="history" element={<StatsPage />} />
        <Route path="explore" element={<ExplorePage />} />
        <Route path="guide" element={<GuidePage />} />
        <Route path="blueprints" element={<BlueprintsPage />} />
        <Route path="lab" element={<LabPage />} />
        <Route path="worlds" element={<WorldsPage />} />
        <Route path="map" element={<MapPage />} />
        <Route path="servers" element={<ServersPage />} />
        <Route path="hosting" element={<HostingPage />} />
        <Route path="screenshots" element={<ScreenshotsPage />} />
        <Route path="storage" element={<StoragePage />} />
        {RECORDING_ENABLED && <Route path="recording" element={<RecordingPage />} />}
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
