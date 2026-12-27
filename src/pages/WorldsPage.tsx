import { useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";
import { Link, useNavigate } from "react-router-dom";
import {
  datapackAdd,
  datapackRemove,
  datapacksList,
  backupsMirror,
  worldBackup,
  worldBackupDelete,
  worldBackupRestore,
  worldBackups,
  worldCopy,
  worldDelete,
  worldExport,
  worldImport,
  worldRecover,
  worldRename,
  worldsList,
  type WorldBackup,
  type WorldInfo,
} from "../services/api/worlds";
import type { InstanceRow } from "../services/bridge";
import { launchInstance } from "../services/launchInstance";
import { supportsQuickPlay } from "../services/minecraft/serverJoin";
import { useAsync } from "../hooks/useAsync";
import { useInstances } from "../hooks/useInstances";
import { useRunningGames } from "../services/runningGames";
import { WorldRulesDialog } from "../components/rules/WorldRulesDialog";
import { mapLink } from "../services/map/link";
import { PlayerDialog } from "../components/player/PlayerDialog";
import { ask } from "../ui/dialogs/ask";
import { Modal } from "../ui/dialogs/Modal";
import { Empty } from "../ui/Empty";
import { InstancePicker } from "../ui/InstancePicker";
import { Menu } from "../ui/Menu";
import { dataLink } from "../services/nbt/edits";
import { CustomizeDialog } from "../components/worlds/CustomizeDialog";
import { progressLink } from "../services/progress/progress";
import { LoadError, Notice, Skeleton } from "../ui/Status";
import { Tabs } from "../ui/Tabs";
import { Topbar } from "../ui/Topbar";
import {
  IconClock,
  IconCopy,
  IconDownload,
  IconFolder,
  IconGlobe,
  IconMap,
  IconPencil,
  IconPlay,
  IconPuzzle,
  IconSliders,
  IconTrash,
  IconTrophy, IconPlus, IconWand,
  IconUpload,
  IconUser,
} from "../ui/icons";
import { formatBytes, loaderLabel, relativeTime } from "../utils/format";
import { tap, toastOk, toastWarn } from "../utils/tap";
import { locale, t } from "../i18n";

const zipOnly = () => [{ name: t("Mundo en ZIP"), extensions: ["zip"] }];
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function WorldsPage() {
  const nav = useNavigate();
  const { rows, current, select, loaded } = useInstances();
  const running = useRunningGames();
  const [tab, setTab] = useState<"worlds" | "backups">("worlds");
  const [packsOf, setPacksOf] = useState<WorldInfo | null>(null);
  const [playersOf, setPlayersOf] = useState<WorldInfo | null>(null);
  const [rulesOf, setRulesOf] = useState<WorldInfo | null>(null);
  const [busy, setBusy] = useState("");
  const path = current?.instancePath;
  const { data, error, loading, reload } = useAsync(
    async () => (path ? { worlds: await worldsList(path), backups: await worldBackups(path) } : null),
    [path],
  );
  const locked = !!current && running.some((g) => g.instanceId === current.id);

  /** Ejecuta una acción larga, bloquea los botones y recarga. */
  const act = async (label: string, fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(label);
    try {
      await tap(label, fn);
      await reload();
    } finally {
      setBusy("");
    }
  };

  const importWorld = async () => {
    if (!path) return;
    const file = await open({ multiple: false, filters: zipOnly() });
    if (typeof file !== "string") return;
    await act("Importar mundo", async () => {
      const folder = await worldImport(path, file);
      toastOk("Mundo importado", folder);
    });
  };

  return (
    <div className="space-y-5">
      <Topbar
        title="Mundos"
        subtitle="Copias de seguridad, paquetes de datos y traslados entre instancias."
        actions={
          <>
            <InstancePicker rows={rows} current={current} onSelect={select} />
            <button type="button" className="btn" disabled={!path || !!busy} onClick={() => void importWorld()}>
              <IconUpload width={14} height={14} /> Importar
            </button>
            {current && (
              <Link className="btn-gold" to={`/new-world?i=${current.id}`}>
                <IconPlus width={14} height={14} /> Nuevo mundo
              </Link>
            )}
          </>
        }
      />
      {loaded && !current ? (
        <Empty
          icon={<IconGlobe width={22} height={22} />}
          title="Primero crea una instancia"
          description="Los mundos se guardan dentro de cada instancia."
          action={
            <button type="button" className="btn-gold" onClick={() => nav("/create")}>
              Crear instancia
            </button>
          }
        />
      ) : (
        <>
          <div className="toolbar">
            <Tabs
              label="Vista"
              value={tab}
              onChange={setTab}
              items={[
                { value: "worlds", label: "Mundos", count: data?.worlds.length },
                { value: "backups", label: "Copias", count: data?.backups.length },
              ]}
            />
            {busy && <span role="status" className="text-[13px] text-ink-faint">{busy}…</span>}
          </div>
          {locked && <Notice tone="warn">El juego está abierto: puedes hacer copias, pero no cambiar los mundos.</Notice>}
          {error && <LoadError message={error} onRetry={() => void reload()} />}
          {!data && loading && <Skeleton rows={3} className="h-28" />}
          {data && current && path && tab === "worlds" && (
            data.worlds.length ? (
              <div className="space-y-3">
                {data.worlds.map((w) => (
                  <WorldCard
                    key={w.folder}
                    world={w}
                    instance={current}
                    others={rows.filter((r) => r.id !== current.id)}
                    lastBackup={data.backups.find((b) => b.world === w.folder)}
                    disabled={!!busy}
                    locked={locked}
                    act={act}
                    onPacks={() => setPacksOf(w)}
                    onPlayers={() => setPlayersOf(w)}
                    onRules={() => setRulesOf(w)}
                  />
                ))}
              </div>
            ) : (
              <Empty
                icon={<IconGlobe width={22} height={22} />}
                title="Aún no hay mundos aquí"
                description="Crea uno jugando o importa un ZIP con un mundo descargado."
              />
            )
          )}
          {data && path && tab === "backups" && (
            <BackupList backups={data.backups} instancePath={path} disabled={!!busy} act={act} />
          )}
        </>
      )}
      {playersOf && path && (
        <PlayerDialog
          world={playersOf}
          instancePath={path}
          locked={locked ? "Cierra el juego para cambiar algo: si no, Minecraft escribiría encima." : null}
          onClose={() => setPlayersOf(null)}
        />
      )}
      {rulesOf && path && (
        <WorldRulesDialog
          instancePath={path}
          world={rulesOf}
          playing={locked}
          onClose={() => setRulesOf(null)}
          onSaved={() => void reload()}
        />
      )}
      {packsOf && path && (
        <DatapacksDialog
          instancePath={path}
          world={packsOf}
          locked={locked}
          onClose={() => {
            setPacksOf(null);
            void reload();
          }}
        />
      )}
    </div>
  );
}

interface CardProps {
  world: WorldInfo;
  instance: InstanceRow;
  others: InstanceRow[];
  lastBackup?: WorldBackup;
  disabled: boolean;
  locked: boolean;
  act: (label: string, fn: () => Promise<unknown>) => Promise<void>;
  onPacks: () => void;
  onPlayers: () => void;
  onRules: () => void;
}

function WorldCard({ world: w, instance, others, lastBackup, disabled, locked, act, onPacks, onPlayers, onRules }: CardProps) {
  const nav = useNavigate();
  const [customize, setCustomize] = useState(false);
  const path = instance.instancePath;
  const frozen = disabled || locked;
  const facts = [
    w.gameMode && (w.hardcore ? "Extremo" : w.gameMode),
    !w.hardcore && w.difficulty,
    w.cheats && "Con trucos",
    w.version,
    w.daysPlayed !== null && plural(w.daysPlayed, "día", "días"),
    formatBytes(w.sizeBytes),
  ].filter(Boolean);

  const rename = async () => {
    const name = await ask.text({ title: "Cambiar nombre", label: "Nombre del mundo", initial: w.name });
    if (name && name !== w.name) await act("Renombrar", () => worldRename(path, w.folder, name));
  };
  const copy = async () => {
    const target = await ask.choose({
      title: `Copiar «${w.name}» a…`,
      message: "Abrir un mundo en una versión anterior puede dañarlo. La copia deja el original intacto.",
      options: [
        { value: path, label: "Esta misma instancia", detail: "Crea un duplicado" },
        ...others.map((o) => ({
          value: o.instancePath,
          label: o.name,
          detail: `${loaderLabel(o.loaderType)} ${o.minecraftVersion}`,
        })),
      ],
    });
    if (target) {
      await act("Copiar mundo", async () => {
        const folder = await worldCopy(path, w.folder, target);
        toastOk("Mundo copiado", folder);
      });
    }
  };
  const exportZip = async () => {
    const dest = await save({ defaultPath: `${w.name.replace(/[/\\:*?"<>|]/g, "_")}.zip`, filters: zipOnly() });
    if (dest) {
      await act("Exportar mundo", async () => {
        await worldExport(path, w.folder, dest);
        toastOk("Mundo exportado", dest);
      });
    }
  };
  const remove = async () => {
    const yes = await ask.confirm({
      title: `¿Borrar «${w.name}»?`,
      message: "Va a la papelera del launcher: puedes recuperarlo desde Almacenamiento.",
      confirmLabel: "Borrar",
      danger: true,
    });
    if (yes) await act("Borrar mundo", () => worldDelete(path, w.folder));
  };

  return (
    <article className="glass world">
      <span className="world-icon">
        {w.iconPath ? <img src={convertFileSrc(w.iconPath)} alt="" /> : <IconGlobe width={26} height={26} />}
      </span>
      <div className="min-w-0 flex-1">
        <h2 translate="no" className="truncate text-[16px] font-semibold">{w.name}</h2>
        <p className="mt-1 text-[12.5px] text-ink-muted">{facts.join(" · ")}</p>
        <p className="mt-1 text-[12.5px] text-ink-faint">
          Jugado {w.lastPlayed ? relativeTime(new Date(w.lastPlayed).toISOString()) : "nunca"} ·{" "}
          {lastBackup ? `copia ${relativeTime(lastBackup.createdAt)}` : "sin copias"}
          {w.seed && (
            <>
              {" · "}
              <button
                type="button"
                className="link"
                title="Copiar semilla"
                onClick={() =>
                  void tap("Copiar semilla", async () => {
                    await navigator.clipboard.writeText(w.seed!);
                    toastOk("Semilla copiada", w.seed!);
                  })
                }
              >
                semilla {w.seed}
              </button>
            </>
          )}
        </p>
        {w.damaged && (
          <Notice tone="bad">
            <span>
              El archivo principal del mundo está dañado.
              {w.recoverable ? " Hay una versión anterior guardada por el juego." : " No hay versión anterior que usar."}
            </span>
            {w.recoverable && (
              <button type="button" className="btn" disabled={frozen} onClick={() => void act("Recuperar mundo", () => worldRecover(path, w.folder))}>
                Recuperar
              </button>
            )}
          </Notice>
        )}
        <div className="mt-3 flex flex-wrap gap-1">
          {supportsQuickPlay(instance.minecraftVersion) && !w.damaged && (
            <button type="button" className="btn" disabled={frozen} onClick={() => void tap("Abrir mundo", () => launchInstance(instance.id, { joinWorld: w.folder }))}>
              <IconPlay width={13} height={13} /> Jugar
            </button>
          )}
          <button type="button" className="btn-ghost" disabled={w.damaged} onClick={() => setCustomize(true)}>
            <IconWand width={13} height={13} /> Personalizar
          </button>
          {customize && <CustomizeDialog world={w.path} name={w.name} version={instance.minecraftVersion} instance={instance.instancePath} onClose={() => setCustomize(false)} />}
          <Link className="btn-ghost" to={mapLink({ world: w.path, name: w.name, instance: path, folder: w.folder })}>
            <IconMap width={13} height={13} /> Mapa
          </Link>
          <button type="button" className="btn-ghost" disabled={disabled} onClick={() => void act("Hacer copia", async () => {
            const b = await worldBackup(path, w.folder);
            const other = await backupsMirror(path).catch((e: unknown) => {
              toastWarn("Copia creada solo en este equipo", String(e));
              return null;
            });
            if (other) toastOk("Copia creada", other.enabled ? `${formatBytes(b.sizeBytes)}, también en la otra carpeta.` : formatBytes(b.sizeBytes));
          })}>
            <IconClock width={13} height={13} /> Hacer copia
          </button>
          <Link className="btn-ghost" to={progressLink({ world: w.path, name: w.name, version: instance.minecraftVersion })}>
            <IconTrophy width={13} height={13} /> Logros
          </Link>
          <button type="button" className="btn-ghost" disabled={w.damaged} onClick={onPlayers}>
            <IconUser width={13} height={13} /> Jugador
          </button>
          <button type="button" className="btn-ghost" disabled={disabled || w.damaged} onClick={onRules}>
            <IconSliders width={13} height={13} /> Reglas
          </button>
          <button type="button" className="btn-ghost" onClick={onPacks}>
            <IconPuzzle width={13} height={13} /> Datos{w.datapackCount > 0 && ` (${w.datapackCount})`}
          </button>
          <Menu
            label={`Más opciones de ${w.name}`}
            items={[
              { label: "Datos avanzados", icon: <IconSliders width={14} height={14} />, disabled: w.damaged, onSelect: () => nav(dataLink({ world: w.path, name: w.name })) },
              { label: "Copiar a…", icon: <IconCopy width={14} height={14} />, disabled: frozen, onSelect: () => void copy() },
              { label: "Exportar", icon: <IconDownload width={14} height={14} />, disabled, onSelect: () => void exportZip() },
              { label: "Renombrar", icon: <IconPencil width={14} height={14} />, disabled: frozen || w.damaged, onSelect: () => void rename() },
              { label: "Abrir carpeta", icon: <IconFolder width={14} height={14} />, onSelect: () => void tap("Abrir carpeta", () => openPath(w.path)) },
              null,
              { label: "Borrar", icon: <IconTrash width={14} height={14} />, danger: true, disabled: frozen, onSelect: () => void remove() },
            ]}
          />
        </div>
      </div>
    </article>
  );
}

function BackupList({
  backups,
  instancePath,
  disabled,
  act,
}: {
  backups: WorldBackup[];
  instancePath: string;
  disabled: boolean;
  act: CardProps["act"];
}) {
  if (!backups.length)
    return (
      <Empty
        icon={<IconClock width={22} height={22} />}
        title="Todavía no hay copias"
        description="Haz una desde la pestaña Mundos, o activa las copias automáticas en Ajustes."
      />
    );
  return (
    <div className="table-wrap">
      <table className="t">
        <thead>
          <tr>
            <th>Mundo</th>
            <th>Creada</th>
            <th className="!text-right">Tamaño</th>
            <th aria-label="Acciones" />
          </tr>
        </thead>
        <tbody>
          {backups.map((b) => (
            <tr key={b.fileName}>
              <td className="font-medium">{b.world}</td>
              <td className="text-ink-muted" title={new Date(b.createdAt).toLocaleString(locale())}>
                {relativeTime(b.createdAt)}
                {b.auto && " · automática"}
              </td>
              <td className="num !text-right text-ink-muted">{formatBytes(b.sizeBytes)}</td>
              <td>
                <div className="flex justify-end gap-1">
                  <button
                    type="button"
                    className="btn-ghost"
                    disabled={disabled}
                    title="Se restaura como un mundo nuevo, sin tocar el actual"
                    onClick={() =>
                      void act("Restaurar copia", async () => {
                        const folder = await worldBackupRestore(instancePath, b.fileName);
                        toastOk("Copia restaurada", `Aparece como «${folder}», junto al mundo actual.`);
                      })
                    }
                  >
                    Restaurar
                  </button>
                  <button
                    type="button"
                    className="btn-danger"
                    disabled={disabled}
                    aria-label={`Borrar la copia de ${b.world}`}
                    onClick={() =>
                      void ask
                        .confirm({ title: "¿Borrar esta copia?", message: `${b.world}, ${relativeTime(b.createdAt)}. Va a la papelera.`, confirmLabel: "Borrar", danger: true })
                        .then((yes) => (yes ? act("Borrar copia", () => worldBackupDelete(instancePath, b.fileName)) : undefined))
                    }
                  >
                    <IconTrash width={13} height={13} />
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DatapacksDialog({
  instancePath,
  world,
  locked,
  onClose,
}: {
  instancePath: string;
  world: WorldInfo;
  locked: boolean;
  onClose: () => void;
}) {
  const { data, error, loading, reload } = useAsync(
    () => datapacksList(instancePath, world.folder),
    [instancePath, world.folder],
  );
  const add = () =>
    tap("Añadir paquete de datos", async () => {
      const files = await open({ multiple: true, filters: [{ name: t("Paquete de datos"), extensions: ["zip"] }] });
      if (!files) return;
      try {
        for (const f of files) await datapackAdd(instancePath, world.folder, f);
      } finally {
        await reload();
      }
    });
  return (
    <Modal
      title="Paquetes de datos"
      description={`Se cargan al abrir «${world.name}». Dentro del juego puedes recargarlos con /reload.`}
      onClose={onClose}
      footer={
        <button type="button" className="btn-gold" onClick={() => void add()}>
          <IconUpload width={14} height={14} /> Añadir ZIP
        </button>
      }
    >
      {error && <LoadError message={error} onRetry={() => void reload()} />}
      {!data && loading && <Skeleton rows={2} className="h-12" />}
      {data?.length === 0 && <p className="py-6 text-center text-ink-faint">Este mundo no tiene paquetes de datos.</p>}
      <ul className="space-y-2">
        {data?.map((d) => (
          <li key={d.fileName} className="glass-soft flex items-center gap-3 px-4 py-3">
            <span className="min-w-0 flex-1">
              <b translate="no" className="block truncate text-[13.5px]">{d.fileName}</b>
              <small className="block truncate text-ink-faint">
                {[d.description, formatBytes(d.sizeBytes), !d.enabled && "Desactivado en el mundo"].filter(Boolean).join(" · ")}
              </small>
            </span>
            <button
              type="button"
              className="btn-danger"
              disabled={locked}
              aria-label={`Quitar ${d.fileName}`}
              onClick={() =>
                void tap("Quitar paquete", async () => {
                  await datapackRemove(instancePath, world.folder, d.fileName);
                  await reload();
                })
              }
            >
              <IconTrash width={13} height={13} />
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
