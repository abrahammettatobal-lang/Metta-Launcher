import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { hostAcceptEula, hostDelete, hostStop, type HostInfo } from "../services/api/hosting";
import type { InstanceRow } from "../services/bridge";
import { KIND_NAMES, joinable, powerOn, shareAddress } from "../services/hosting/hostActions";
import { clearConsole, refreshHosts, useHosts } from "../services/hosting/hostStore";
import { launchInstance } from "../services/launchInstance";
import { useInstances } from "../hooks/useInstances";
import { errorText } from "../hooks/useAsync";
import { AddonsTab } from "../components/hosting/AddonsTab";
import { ConsoleTab } from "../components/hosting/ConsoleTab";
import { CreateHost } from "../components/hosting/CreateHost";
import { EulaDialog } from "../components/hosting/EulaDialog";
import { InviteTab } from "../components/hosting/InviteTab";
import { PlayersTab } from "../components/hosting/PlayersTab";
import { RulesTab } from "../components/hosting/RulesTab";
import { SettingsTab } from "../components/hosting/SettingsTab";
import { TasksTab } from "../components/hosting/TasksTab";
import { WorldTab } from "../components/hosting/WorldTab";
import { ask } from "../ui/dialogs/ask";
import { LoadError, Skeleton } from "../ui/Status";
import { Tabs } from "../ui/Tabs";
import { Topbar } from "../ui/Topbar";
import { IconPlay, IconPlus, IconStop, IconTrash } from "../ui/icons";
import { cx } from "../ui/cx";
import { formatDuration } from "../utils/format";
import { tap, toastOk, toastWarn } from "../utils/tap";
import "../styles/hosting.css";

type Tab = "console" | "players" | "rules" | "world" | "invite" | "addons" | "tasks" | "settings";
const PHASES = { off: "Apagado", starting: "Encendiendo…", running: "Encendido", stopping: "Guardando y apagando…" };

export function HostingPage() {
  const hosts = useHosts();
  const { rows } = useInstances();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const load = () =>
    refreshHosts().then(
      () => setFailed(null),
      (e: unknown) => setFailed(errorText(e)),
    );
  useEffect(() => {
    void load();
  }, []);
  const wanted = params.get("s");
  const host = hosts?.find((h) => h.id === wanted) ?? hosts?.find((h) => h.state.phase !== "off") ?? hosts?.[0] ?? null;
  const open = (id: string) => {
    setCreating(false);
    setParams({ s: id }, { replace: true });
  };
  const form = creating || hosts?.length === 0;

  return (
    <div className="space-y-6">
      <Topbar
        title="Mi servidor"
        subtitle="Monta un servidor en tu equipo y juega con quien quieras. Funciona mientras el launcher esté abierto."
        actions={
          !form && hosts ? (
            <button type="button" className="btn" onClick={() => setCreating(true)}>
              <IconPlus width={14} height={14} /> Nuevo servidor
            </button>
          ) : undefined
        }
      />
      {failed && <LoadError message={failed} onRetry={() => void load()} />}
      {!hosts && !failed && <Skeleton rows={3} />}
      {hosts && hosts.length > 1 && !creating && (
        <nav className="chips" aria-label="Tus servidores">
          {hosts.map((h) => (
            <button key={h.id} type="button" className={cx("chip", h.id === host?.id && "on")} onClick={() => open(h.id)}>
              <span className={cx("host-dot", h.state.phase)} /> {h.name}
            </button>
          ))}
        </nav>
      )}
      {form && (
        <CreateHost
          rows={rows}
          onCancel={hosts?.length ? () => setCreating(false) : undefined}
          onDone={(h) => {
            open(h.id);
            void refreshHosts();
          }}
        />
      )}
      {!form && host && <HostPanel key={host.id} host={host} rows={rows} />}
    </div>
  );
}

function HostPanel({ host, rows }: { host: HostInfo; rows: InstanceRow[] }) {
  const [tab, setTab] = useState<Tab>("console");
  const [eula, setEula] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const { phase, startedAt, problem, players } = host.state;
  useEffect(() => {
    if (phase !== "running") return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, [phase]);

  const start = () =>
    tap("Encender el servidor", async () => {
      setStep("Preparando Java…");
      try {
        clearConsole(host.id);
        await powerOn(host, setStep);
        setTab("console");
      } finally {
        setStep(null);
      }
    });
  const stop = async () => {
    const people = players.length;
    if (
      people &&
      !(await ask.confirm({
        title: "¿Apagar el servidor?",
        message: people === 1 ? "Hay 1 persona jugando y se desconectará. El mundo se guarda." : `Hay ${people} personas jugando y se desconectarán. El mundo se guarda.`,
        confirmLabel: "Apagar",
      }))
    ) {
      return;
    }
    await tap("Apagar el servidor", () => hostStop(host.id));
  };
  const force = async () => {
    const yes = await ask.confirm({
      title: "¿Forzar el cierre?",
      message: "Puede perderse lo último que se jugó. Hazlo solo si lleva mucho rato sin responder.",
      confirmLabel: "Forzar",
      danger: true,
    });
    if (yes) await tap("Forzar el cierre", () => hostStop(host.id, true));
  };
  const play = async () => {
    const list = joinable(host, rows);
    if (!list.length) return toastWarn(`Necesitas una instancia de ${host.kind === "forge" || host.kind === "neoforge" ? `${KIND_NAMES[host.kind]} ` : "Minecraft "}${host.version}`, "Créala en Nueva instancia y vuelve.");
    const id =
      list.length === 1
        ? list[0]!.id
        : await ask.choose({ title: "¿Con qué instancia entras?", options: list.map((r) => ({ value: r.id, label: r.name, detail: `${r.loaderType === "vanilla" ? "Vanilla" : r.loaderType} ${r.minecraftVersion}` })) });
    if (id) await tap("Entrar al servidor", () => launchInstance(id, { joinServer: shareAddress("localhost", host.port) }));
  };
  const remove = async () => {
    const yes = await ask.confirm({
      title: `¿Borrar «${host.name}»?`,
      message: "Irá a la papelera con su mundo. Puedes recuperarlo en Almacenamiento.",
      confirmLabel: "Borrar",
      danger: true,
    });
    if (!yes) return;
    await tap("Borrar el servidor", async () => {
      await hostDelete(host.id);
      await refreshHosts();
      toastOk("Servidor en la papelera", host.name);
    });
  };

  return (
    <>
      <section className={cx("glass host-head", phase)} aria-label={host.name}>
        <div className="min-w-0 flex-1">
          <h2 translate="no" className="truncate">{host.name}</h2>
          <p>
            {KIND_NAMES[host.kind]} · Minecraft {host.version}
          </p>
          <p className="host-phase" role="status">
            <span className={cx("host-dot", phase)} />
            {step ?? PHASES[phase]}
            {phase === "running" && startedAt && now - startedAt > 60_000 && ` desde hace ${formatDuration(Math.round((now - startedAt) / 1000))}`}
            {phase === "running" && ` · ${players.length === 1 ? "1 jugador" : `${players.length} jugadores`}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {phase === "off" ? (
            <>
              <button type="button" className="btn-danger !px-2.5" aria-label="Borrar servidor" title="Borrar" disabled={!!step} onClick={() => void remove()}>
                <IconTrash width={15} height={15} />
              </button>
              <button type="button" className="btn-gold host-power" disabled={!!step} onClick={() => (host.eula ? void start() : setEula(true))}>
                <IconPlay width={14} height={14} /> Encender
              </button>
            </>
          ) : (
            <>
              {phase === "stopping" && (
                <button type="button" className="btn-danger" onClick={() => void force()}>
                  Forzar cierre
                </button>
              )}
              <button type="button" className="btn host-power" disabled={phase === "stopping"} onClick={() => void stop()}>
                <IconStop width={14} height={14} /> Apagar
              </button>
              <button type="button" className="btn-gold host-power" disabled={phase !== "running"} onClick={() => void play()}>
                <IconPlay width={14} height={14} /> Entrar a jugar
              </button>
            </>
          )}
        </div>
      </section>
      {problem && (
        <div role="alert" className="feedback">
          <span className="min-w-0 break-words">{problem}</span>
          {tab !== "console" && (
            <button type="button" onClick={() => setTab("console")}>
              Ver consola
            </button>
          )}
        </div>
      )}
      <Tabs
        label="Secciones del servidor"
        value={tab}
        onChange={setTab}
        items={[
          { value: "console", label: "Consola" },
          { value: "players", label: "Jugadores", count: players.length || undefined },
          { value: "invite", label: "Invitar" },
          { value: "rules", label: "Reglas" },
          { value: "world", label: "Mundo" },
          ...(host.kind === "vanilla" ? [] : [{ value: "addons" as const, label: host.kind === "paper" ? "Plugins" : "Mods" }]),
          { value: "tasks", label: "Automático" },
          { value: "settings", label: "Ajustes" },
        ]}
      />
      {tab === "console" && <ConsoleTab host={host} />}
      {tab === "players" && <PlayersTab host={host} />}
      {tab === "invite" && <InviteTab host={host} />}
      {tab === "rules" && <RulesTab host={host} />}
      {tab === "world" && <WorldTab host={host} rows={rows} />}
      {tab === "addons" && host.kind !== "vanilla" && <AddonsTab host={host} />}
      {tab === "tasks" && <TasksTab host={host} />}
      {tab === "settings" && <SettingsTab host={host} />}
      {eula && (
        <EulaDialog
          onClose={() => setEula(false)}
          onAccept={() => {
            setEula(false);
            void tap("Aceptar las condiciones", async () => {
              await hostAcceptEula(host.id);
              await refreshHosts();
              await start();
            });
          }}
        />
      )}
    </>
  );
}
