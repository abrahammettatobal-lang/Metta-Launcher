import { useEffect, useState } from "react";
import { useBlocker } from "react-router-dom";
import { getVersion } from "@tauri-apps/api/app";
import { open } from "@tauri-apps/plugin-dialog";
import { openPath, openUrl } from "@tauri-apps/plugin-opener";
import { appPaths, javaDetect, launcherSetRoot, openDevtools, systemMemory } from "../services/bridge";
import { backupsMirrorCheck } from "../services/api/worlds";
import { jvmWarnings } from "../services/minecraft/jvmPresets";
import { getHostPlatform, hostArchLabel, hostOsLabel } from "../services/platform";
import { changedKeys, loadSettings, saveSettings, type Settings } from "../services/settings";
import { checkAppUpdate, type AppUpdateStatus } from "../services/updateService";
import { MemorySlider } from "../components/instances/MemorySlider";
import { useUpdater } from "../components/UpdateProvider";
import { useAsync } from "../hooks/useAsync";
import { LANGUAGES, setLanguage, useLanguage, useLanguageChoice, type LanguageChoice } from "../i18n";
import { setSkyMode, useSkyMode, type SkyMode } from "../scenery/sky";
import { Card } from "../ui/Card";
import { cx } from "../ui/cx";
import { ask } from "../ui/dialogs/ask";
import { Field, FieldSelect, FieldTextarea } from "../ui/Field";
import { IconBolt, IconFolder, MettaMark } from "../ui/icons";
import { LoadError, Notice, Skeleton } from "../ui/Status";
import { Toggle } from "../ui/Toggle";
import { Topbar } from "../ui/Topbar";
import { tap, toastInfo, toastOk } from "../utils/tap";
import "../styles/hosting.css";

export function SettingsPage() {
  const { data: saved, error, reload, setData: setSaved } = useAsync(loadSettings, []);
  return (
    <div className="space-y-6 pb-20">
      <Topbar title="Ajustes" subtitle="Carpeta de datos, Java, memoria por defecto y comportamiento del launcher." />
      {/* Sin haber leído los ajustes no se enseña el formulario: guardarlo los borraría. */}
      {error ? <LoadError message={error} onRetry={() => void reload()} /> : saved ? <Form saved={saved} onSaved={(s) => setSaved(() => s)} /> : <Skeleton rows={5} className="h-24" />}
    </div>
  );
}

function Form({ saved, onSaved }: { saved: Settings; onSaved: (s: Settings) => void }) {
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const { data: totalMemory } = useAsync(systemMemory, []);
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const changes = changedKeys(saved, draft).length;

  const blocker = useBlocker(({ currentLocation, nextLocation }) => changes > 0 && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    void ask
      .confirm({ title: "¿Salir sin guardar?", message: "Los cambios en los ajustes se perderán.", confirmLabel: "Salir sin guardar", danger: true })
      .then((yes) => (yes ? blocker.proceed() : blocker.reset()));
  }, [blocker]);

  const save = () =>
    tap("Guardar los ajustes", async () => {
      setBusy(true);
      try {
        const next = await saveSettings(saved, draft);
        onSaved(next);
        setDraft(next);
        toastOk("Ajustes guardados");
      } finally {
        setBusy(false);
      }
    });

  return (
    <>
      <div className="grid gap-5 xl:grid-cols-[1.2fr_1fr]">
        <div className="space-y-5">
          <RootCard />
          <JavaCard value={draft.javaPath} onChange={(v) => set("javaPath", v)} />
          <Card title="Memoria por defecto">
            <p className="mb-4 text-[13px] text-ink-muted">Se usa al crear una instancia. Las que ya tienes mantienen la suya.</p>
            <MemorySlider
              min={draft.globalMinRamMb}
              max={draft.globalMaxRamMb}
              total={totalMemory}
              modded={false}
              onChange={(min, max) => setDraft((d) => ({ ...d, globalMinRamMb: min, globalMaxRamMb: max }))}
            />
            <FieldTextarea
              label="Argumentos extra para Java, uno por línea"
              className="mt-5"
              inputClassName="font-mono text-xs"
              rows={4}
              spellCheck={false}
              value={draft.globalJvmArgs}
              onChange={(e) => set("globalJvmArgs", e.target.value)}
              hint="Se aplican a todas las instancias al jugar."
            />
            {jvmWarnings(draft.globalJvmArgs, null).map((w) => (
              <Notice key={w} tone="warn">
                {w}
              </Notice>
            ))}
          </Card>
        </div>

        <div className="space-y-5">
          <LanguageCard unsaved={changes > 0} />
          <SkyCard />
          <Card title="Mientras juegas">
            <div className="divide-y divide-line">
              <Switch checked={draft.closeOnLaunch} onChange={(v) => set("closeOnLaunch", v)} title="Minimizar al jugar" help="Esconde el launcher en la barra de tareas al abrir el juego." />
              <Switch checked={draft.verboseGameLogs} onChange={(v) => set("verboseGameLogs", v)} title="Guardar la consola del juego" help="Lo que escribe Minecraft se queda también en Registros → Launcher." />
            </div>
          </Card>

          <Card title="Copias de tus mundos">
            <Switch checked={draft.autoBackupWorlds} onChange={(v) => set("autoBackupWorlds", v)} title="Copiar antes de jugar" help="Guarda una copia de los mundos que cambiaron desde la anterior." />
            {draft.autoBackupWorlds && (
              <FieldSelect
                className="mt-4"
                label="Copias que se conservan de cada mundo"
                value={draft.autoBackupKeep}
                onChange={(e) => set("autoBackupKeep", Number(e.target.value))}
                hint="Al hacer una nueva se borra la automática más antigua. Las que haces tú no se tocan."
              >
                {[...new Set([3, 5, 10, 20, draft.autoBackupKeep])].sort((a, b) => a - b).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </FieldSelect>
            )}
            <MirrorField value={draft.backupMirrorDir} onChange={(v) => set("backupMirrorDir", v)} />
          </Card>

          <Card title="CurseForge">
            <Field
              label="Clave de CurseForge"
              type="password"
              autoComplete="off"
              inputClassName="font-mono text-xs"
              value={draft.curseforgeApiKey}
              onChange={(e) => set("curseforgeApiKey", e.target.value)}
              hint="Hace falta para importar modpacks de CurseForge. Se consigue gratis en console.curseforge.com."
            />
          </Card>

          <Card title="Inicio de sesión con Microsoft">
            <Field
              label="Identificador propio de Azure"
              placeholder="Vacío: el del launcher"
              inputClassName="font-mono text-xs"
              value={draft.microsoftClientId}
              onChange={(e) => set("microsoftClientId", e.target.value)}
              hint="Solo si al iniciar sesión sale el error AADSTS700016: registra una app pública para cuentas personales en portal.azure.com y pega aquí su «Application (client) ID»."
            />
          </Card>

          <UpdatesCard draft={draft} set={set} />
        </div>
      </div>
      {changes > 0 && (
        <div className="save-bar" role="status">
          <span>{changes === 1 ? "1 cambio sin guardar" : `${changes} cambios sin guardar`}</span>
          <button type="button" className="btn" disabled={busy} onClick={() => setDraft(saved)}>
            Descartar
          </button>
          <button type="button" className="btn-gold" disabled={busy} onClick={() => void save()}>
            Guardar
          </button>
        </div>
      )}
    </>
  );
}

const SKIES: { value: SkyMode; label: string; help: string }[] = [
  { value: "auto", label: "Según la hora", help: "Amanece y anochece contigo." },
  { value: "day", label: "Siempre de día", help: "Fondo claro." },
  { value: "night", label: "Siempre de noche", help: "Fondo oscuro." },
];

/** Se aplica en el momento y solo en este equipo: no pasa por «Guardar». */
function SkyCard() {
  const mode = useSkyMode();
  return (
    <Card title="Cielo">
      <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Cielo">
        {SKIES.map((s) => (
          <button key={s.value} type="button" role="radio" aria-checked={mode === s.value} className={cx("option-card", mode === s.value && "on")} onClick={() => setSkyMode(s.value)}>
            <b>{s.label}</b>
            <span>{s.help}</span>
          </button>
        ))}
      </div>
    </Card>
  );
}

/** Se aplica en el momento. Cada idioma se escribe en el suyo para poder encontrarlo. */
function LanguageCard({ unsaved }: { unsaved: boolean }) {
  const choice = useLanguageChoice();
  const language = useLanguage();
  const change = (next: LanguageChoice) =>
    tap("Cambiar el idioma", async () => {
      // La pantalla se vuelve a montar y perdería lo que no se ha guardado.
      if (unsaved && !(await ask.confirm({ title: "¿Cambiar el idioma sin guardar?", message: "Los cambios en los ajustes se perderán.", confirmLabel: "Cambiar sin guardar", danger: true }))) return;
      await setLanguage(next);
    });
  return (
    <Card title="Idioma">
      <FieldSelect label="Idioma del launcher" value={choice} onChange={(e) => void change(e.target.value as LanguageChoice)} hint="El del juego se cambia dentro de Minecraft.">
        <option value="auto">El del sistema</option>
        {LANGUAGES.map((l) => (
          <option key={l.id} value={l.id} lang={l.id} translate="no">
            {l.name}
          </option>
        ))}
      </FieldSelect>
      {language !== "es" && language !== "en" && (
        <p className="mt-3 text-[13px] text-ink-muted">Traducción automática: solo están repasadas a mano las pantallas principales. Puede tener fallos.</p>
      )}
    </Card>
  );
}

/** La carpeta se cambia aparte: afecta a todo el launcher en el momento. */
function RootCard() {
  const { data: paths, reload } = useAsync(appPaths, []);
  const change = (to: string) =>
    tap("Cambiar la carpeta", async () => {
      if (!paths || to === paths.launcherRoot) return;
      const yes = await ask.confirm({
        title: "¿Cambiar la carpeta del launcher?",
        message: `Metta usará «${to}». Tus instancias y mundos no se mueven: siguen en «${paths.launcherRoot}». Para llevártelos, copia antes esa carpeta a la nueva.`,
        confirmLabel: "Cambiarla",
      });
      if (!yes) return;
      await launcherSetRoot(to);
      await reload();
      toastOk("Carpeta cambiada");
    });
  return (
    <Card title="Carpeta del launcher">
      <p className="break-all font-mono text-[12.5px]">{paths?.launcherRoot ?? "…"}</p>
      <p className="mt-1.5 text-[13px] text-ink-muted">Aquí se guardan las instancias, los mundos y lo que se descarga.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn"
          disabled={!paths}
          onClick={() => void open({ directory: true, defaultPath: paths?.launcherRoot }).then((to) => (typeof to === "string" ? change(to) : undefined))}
        >
          Elegir otra…
        </button>
        <button type="button" className="btn-ghost" disabled={!paths} onClick={() => void tap("Abrir carpeta", async () => openPath(paths!.launcherRoot))}>
          <IconFolder width={14} height={14} /> Abrir
        </button>
        {paths && paths.launcherRoot !== paths.defaultLauncherRoot && (
          <button type="button" className="btn-ghost" onClick={() => void change(paths.defaultLauncherRoot)}>
            Volver a la de fábrica
          </button>
        )}
      </div>
    </Card>
  );
}

/** Si se estropea el disco, las copias que están en él se pierden con los mundos. */
function MirrorField({ value, onChange }: { value: string; onChange: (dir: string) => void }) {
  const choose = () =>
    tap("Elegir la carpeta", async () => {
      const dir = await open({ directory: true, defaultPath: value || undefined });
      if (typeof dir !== "string") return;
      await backupsMirrorCheck(dir);
      onChange(dir);
    });
  return (
    <div className="mt-3 border-t border-line pt-4">
      <b className="text-[13.5px] font-medium">Guardarlas también en otra carpeta</b>
      <p className="mt-0.5 text-[12.5px] text-ink-muted">Un USB, otro disco o una carpeta que se suba a la nube. Se ponen al día con cada copia nueva.</p>
      {value && <p className="mt-2 break-all font-mono text-[12.5px]">{value}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => void choose()}>
          {value ? "Cambiar…" : "Elegir carpeta…"}
        </button>
        {value && (
          <button type="button" className="btn-ghost" onClick={() => onChange("")}>
            Dejar de usarla
          </button>
        )}
      </div>
    </div>
  );
}

function JavaCard({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [found, setFound] = useState<Awaited<ReturnType<typeof javaDetect>>>([]);
  const detect = () =>
    tap("Detectar Java", async () => {
      const list = await javaDetect();
      setFound(list);
      if (!list.length) toastInfo("No hay Java instalado", "Metta descarga el que haga falta al jugar.");
    });
  return (
    <Card title="Java">
      <Field
        label="Java que se usa siempre"
        placeholder="Automático"
        inputClassName="font-mono text-xs"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        hint="Vacío es lo mejor: cada versión de Minecraft usa el suyo."
      />
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => void detect()}>
          <IconBolt width={14} height={14} /> Ver los instalados
        </button>
        {value && (
          <button type="button" className="btn-ghost" onClick={() => onChange("")}>
            Automático
          </button>
        )}
      </div>
      {found.length > 0 && (
        <ul className="mt-4 divide-y divide-line">
          {found.map((j) => (
            <li key={j.path}>
              <button type="button" className="flex w-full items-center justify-between gap-3 py-2.5 text-left hover:underline" aria-pressed={j.path === value} onClick={() => onChange(j.path)}>
                <span className="truncate font-mono text-[12.5px]">{j.path}</span>
                <span className="shrink-0 text-[12.5px] text-ink-muted">{j.version ?? "?"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function UpdatesCard({ draft, set }: { draft: Settings; set: <K extends keyof Settings>(key: K, value: Settings[K]) => void }) {
  const { data: version } = useAsync(getVersion, []);
  const { data: host } = useAsync(getHostPlatform, []);
  const { data: paths } = useAsync(appPaths, []);
  const { installNow, phase, progress } = useUpdater();
  const [status, setStatus] = useState<AppUpdateStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const working = phase === "downloading" || phase === "restarting";
  const check = () =>
    tap("Comprobar actualizaciones", async () => {
      setChecking(true);
      setStatus(null);
      try {
        setStatus(await checkAppUpdate());
      } finally {
        setChecking(false);
      }
    });
  return (
    <Card title="Versión y actualizaciones">
      <div className="flex items-center gap-4">
        <MettaMark size={72} />
        <p className="text-[15px] font-medium">
          Metta Launcher {version ?? "…"}
          {host && <span className="block text-[13px] font-normal text-ink-muted">{`${hostOsLabel(host.os)} ${hostArchLabel(host.arch)}`}</span>}
        </p>
      </div>
      <div className="mt-2 divide-y divide-line">
        <Switch checked={draft.autoCheckUpdates} onChange={(v) => set("autoCheckUpdates", v)} title="Buscar actualizaciones" help="Al abrir Metta y cada hora." />
        <Switch checked={draft.autoInstallUpdates} onChange={(v) => set("autoInstallUpdates", v)} title="Instalarlas solas" help="Se instalan encima y Metta se reinicia. Si estás jugando, espera a que termines." />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="btn" disabled={checking || working} onClick={() => void check()}>
          {checking ? "Comprobando…" : "Comprobar ahora"}
        </button>
        {status?.native && (
          <button type="button" className="btn-gold" disabled={working} onClick={() => void tap("Actualizar", () => installNow(status.native!))}>
            Actualizar a la {status.latestVersion}
          </button>
        )}
        {status?.updateAvailable && !status.native && status.releaseUrl && (
          <button type="button" className="btn-gold" onClick={() => void tap("Abrir la descarga", () => openUrl(status.releaseUrl!))}>
            Ir a la descarga
          </button>
        )}
        {host?.os === "macos" && (
          <button type="button" className="btn-ghost" onClick={() => void tap("Abrir inspector", () => openDevtools())}>
            Abrir el inspector
          </button>
        )}
      </div>
      {working && (
        <div className="mt-4" role="status">
          <p className="mb-1.5 flex justify-between text-[12.5px] text-ink-muted">
            <span>{phase === "restarting" ? "Reiniciando…" : "Instalando la actualización…"}</span>
            <span className="num">{progress}%</span>
          </p>
          <progress className="w-full" max={100} value={progress} />
        </div>
      )}
      {status && (
        <div className="mt-3 text-[13px] text-ink-muted">
          <p>
            {status.updateAvailable
              ? `Hay una versión nueva: la ${status.latestVersion}.${status.native ? "" : " Esta instalación no se puede actualizar sola: descárgala e instálala encima."}`
              : "Tienes la última versión."}
          </p>
          {status.notes && <p className="mt-2 line-clamp-6 whitespace-pre-wrap">{status.notes}</p>}
        </div>
      )}
      {paths && <p className="mt-4 break-all text-[12px] text-ink-faint">Base de datos: {paths.dbPath}</p>}
    </Card>
  );
}

function Switch({ checked, onChange, title, help }: { checked: boolean; onChange: (v: boolean) => void; title: string; help: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <b className="text-[13.5px] font-medium">{title}</b>
        <p className="mt-0.5 text-[12.5px] text-ink-muted">{help}</p>
      </div>
      <Toggle checked={checked} onChange={onChange} label={title} />
    </div>
  );
}
