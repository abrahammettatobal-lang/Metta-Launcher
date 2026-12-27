import { useMemo, useState } from "react";
import { openPath } from "@tauri-apps/plugin-opener";
import { open } from "@tauri-apps/plugin-dialog";
import { useNavigate } from "react-router-dom";
import {
  backupsList,
  dirDiskUsage,
  instanceBackup,
  instanceDelete,
  instanceDuplicate,
  instanceRestoreBackup,
  instancesList,
  instancesSync,
  type InstanceRow,
} from "../services/bridge";
import { instanceMetaList, instanceMetaSave, optionsCopy, type InstanceMeta } from "../services/api/library";
import { mrpackInspect } from "../services/api/content";
import { shortcutCreate } from "../services/api/shortcut";
import { installModrinthPack } from "../services/content/modpackInstall";
import { launchInstance, stopInstance } from "../services/launchInstance";
import { groupItems, groupNames, joinMeta, matchesQuery, sortItems, type LibraryItem, type LibrarySort } from "../services/library/organize";
import { useRunningGames } from "../services/runningGames";
import { errorText, useAsync } from "../hooks/useAsync";
import { ImportDialog } from "../components/instances/ImportDialog";
import { ExportDialog } from "../components/instances/ExportDialog";
import { ModpackImportProgressBar, useModpackImport } from "../components/modpack/ModpackImport";
import { ask } from "../ui/dialogs/ask";
import { Empty } from "../ui/Empty";
import { findModLink } from "../components/logs/Culprits";
import { isModded } from "../hooks/useInstances";
import { Menu } from "../ui/Menu";
import { LoadError, Notice, Skeleton } from "../ui/Status";
import { Topbar } from "../ui/Topbar";
import {
  IconClock,
  IconCopy,
  IconBolt,
  IconCubes,
  IconDownload,
  IconFolder,
  IconLink,
  IconPencil,
  IconPlay,
  IconPlus,
  IconPuzzle,
  IconRefresh,
  IconWarning,
  IconSliders,
  IconStar,
  IconStop,
  IconTrash,
  IconUpload,
} from "../ui/icons";
import { cx } from "../ui/cx";
import { fullPath } from "../utils/full-path";
import { formatBytes, loaderLabel, relativeTime } from "../utils/format";
import { mineralClass } from "../utils/mineral";
import { tap, toastOk } from "../utils/tap";

const SORT_KEY = "metta.librarySort";
const SORTS: Record<LibrarySort, string> = {
  recent: "Última partida",
  name: "Nombre",
  version: "Versión",
  created: "Más nuevas",
  size: "Tamaño",
};

async function loadSizes(rows: InstanceRow[]): Promise<Record<string, number>> {
  const pairs = await Promise.all(rows.map(async (r) => [r.id, await dirDiskUsage(r.instancePath).catch(() => 0)] as const));
  return Object.fromEntries(pairs);
}

export function InstancesPage() {
  const nav = useNavigate();
  const running = useRunningGames();
  const modpack = useModpackImport();
  const [query, setQuery] = useState("");
  const [loader, setLoader] = useState("");
  const [sort, setSortState] = useState<LibrarySort>(() => {
    const saved = localStorage.getItem(SORT_KEY);
    return saved && saved in SORTS ? (saved as LibrarySort) : "recent";
  });
  const [exporting, setExporting] = useState<InstanceRow | null>(null);
  const [foreign, setForeign] = useState(false);
  const [step, setStep] = useState("");
  const [failure, setFailure] = useState("");
  const { data, error, loading, reload, setData } = useAsync(async () => {
    await instancesSync();
    const [rows, metas] = await Promise.all([instancesList(), instanceMetaList()]);
    return joinMeta(rows, metas);
  }, []);
  // Los tamaños tardan: la biblioteca aparece antes y se completan después.
  const ids = data?.map((i) => i.row.id).join() ?? "";
  const sizes = useAsync(async (): Promise<Record<string, number>> => (data ? loadSizes(data.map((i) => i.row)) : {}), [ids]);

  const setSort = (next: LibrarySort) => {
    setSortState(next);
    localStorage.setItem(SORT_KEY, next);
  };
  const items = data ?? [];
  const groups = useMemo(() => {
    const found = items.filter((i) => (!loader || i.row.loaderType === loader) && matchesQuery(i, query));
    return groupItems(sortItems(found, sort, sizes.data ?? {}));
  }, [items, loader, query, sort, sizes.data]);
  const count = groups.reduce((n, g) => n + g.items.length, 0);

  const saveMeta = (item: LibraryItem, change: Partial<InstanceMeta>) =>
    tap("Guardar", async () => {
      const meta = { ...item.meta, ...change };
      await instanceMetaSave(meta);
      setData((prev) => prev?.map((i) => (i.row.id === item.row.id ? { ...i, meta } : i)) ?? null);
    });
  const setGroup = async (item: LibraryItem) => {
    const existing = groupNames(items);
    let name: string | null = "+";
    if (existing.length || item.meta.groupName) {
      name = await ask.choose({
        title: `Mover «${item.row.name}» a…`,
        initial: item.meta.groupName,
        options: [
          ...existing.map((g) => ({ value: g, label: g })),
          ...(item.meta.groupName ? [{ value: "", label: "Sin grupo" }] : []),
          { value: "+", label: "Grupo nuevo…" },
        ],
      });
    }
    if (name === "+") name = await ask.text({ title: "Grupo nuevo", label: "Nombre", placeholder: "Con amigos" });
    if (name !== null) await saveMeta(item, { groupName: name });
  };
  const restore = async (row: InstanceRow) => {
    const backups = await backupsList();
    if (!backups.length) return toastOk("No hay copias", "Haz una desde el menú de la instancia.");
    const path = await ask.choose({
      title: `Restaurar en «${row.name}»`,
      message: "La instancia queda como estaba en la copia. Lo que tiene ahora va a la papelera.",
      options: backups.map((b) => ({
        value: b.path,
        label: b.name.replace(/\.zip$/i, ""),
        detail: `${relativeTime(b.modifiedAt)} · ${formatBytes(b.sizeBytes)}`,
      })),
    });
    if (!path) return;
    await instanceRestoreBackup(path, row.instancePath);
    toastOk("Copia restaurada", row.name);
    await reload();
  };
  const copySettings = async (row: InstanceRow) => {
    const from = await ask.choose({
      title: `Traer ajustes a «${row.name}» desde…`,
      message: "Controles, vídeo y sonido. Sustituyen a los de esta instancia.",
      options: items.filter((i) => i.row.id !== row.id).map((i) => ({ value: i.row.instancePath, label: i.row.name, detail: i.row.minecraftVersion })),
    });
    if (!from) return;
    const copied = await optionsCopy(from, row.instancePath, ["options"]);
    toastOk(copied.length ? "Ajustes copiados" : "Esa instancia aún no tiene ajustes", copied.join(", "));
  };
  const importPack = async () => {
    const file = await open({ multiple: false, filters: [{ name: "Modpack", extensions: ["mrpack", "zip"] }] });
    if (typeof file !== "string") return;
    setFailure("");
    if (!/\.mrpack$/i.test(file)) {
      await modpack.importZip(file);
      return reload();
    }
    try {
      const pack = await mrpackInspect(file);
      const name = await ask.text({
        title: "Importar modpack",
        message: `${loaderLabel(pack.loaderType)} ${pack.minecraftVersion} · ${pack.fileCount} archivos · ${formatBytes(pack.downloadBytes)}`,
        label: "Nombre de la instancia",
        initial: pack.name,
        confirmLabel: "Importar",
      });
      if (!name) return;
      const row = await installModrinthPack({ path: file }, name, setStep);
      toastOk("Modpack importado", row.name);
      await reload();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setStep("");
    }
  };

  const menuFor = (item: LibraryItem) => {
    const { row, meta } = item;
    const active = running.some((g) => g.instanceId === row.id);
    const size = 15;
    const icon = { width: size, height: size };
    return [
      { label: "Editar", icon: <IconSliders {...icon} />, onSelect: () => nav(`/instances/${row.id}/edit`) },
      { label: "Que vaya más fluido", icon: <IconBolt {...icon} />, onSelect: () => nav(`/instances/${row.id}/edit?tab=fluido`) },
      { label: "Contenido", icon: <IconPuzzle {...icon} />, onSelect: () => nav(`/mods?i=${row.id}`) },
      ...(isModded(row) ? [{ label: "Buscar un mod que falla", icon: <IconWarning {...icon} />, onSelect: () => nav(findModLink(row.id)) }] : []),
      {
        label: "Abrir carpeta",
        icon: <IconFolder {...icon} />,
        onSelect: () => void tap("Abrir carpeta", async () => openPath(await fullPath(row.instancePath))),
      },
      { label: "Diario y chat", icon: <IconClock {...icon} />, onSelect: () => nav(`/history?tab=diary&i=${row.id}`) },
      null,
      { label: "Mover a un grupo…", icon: <IconCubes {...icon} />, onSelect: () => void setGroup(item) },
      {
        label: "Notas…",
        icon: <IconPencil {...icon} />,
        onSelect: () =>
          void ask
            .text({ title: `Notas de «${row.name}»`, initial: meta.notes, multiline: true, placeholder: "Coordenadas, semilla, pendientes…" })
            .then((notes) => (notes === null ? undefined : saveMeta(item, { notes }))),
      },
      null,
      {
        label: "Duplicar",
        icon: <IconCopy {...icon} />,
        disabled: active,
        onSelect: () =>
          void tap("Duplicar instancia", async () => {
            await instanceDuplicate(row.id);
            await reload();
          }),
      },
      { label: "Traer ajustes de otra…", icon: <IconSliders {...icon} />, disabled: items.length < 2 || active, onSelect: () => void tap("Copiar ajustes", () => copySettings(row)) },
      { label: "Exportar modpack…", icon: <IconUpload {...icon} />, onSelect: () => setExporting(row) },
      {
        label: "Crear acceso directo…",
        icon: <IconLink {...icon} />,
        onSelect: () =>
          void tap("Crear el acceso directo", async () => {
            const where = await ask.choose({
              title: `Acceso directo a «${row.name}»`,
              message: "Al abrirlo empieza el juego directamente.",
              options: [
                { value: "desktop", label: "En el escritorio" },
                { value: "menu", label: "En el menú de aplicaciones" },
              ],
            });
            if (where) toastOk("Acceso directo creado", await shortcutCreate(row.id, where === "desktop"));
          }),
      },
      {
        label: "Hacer copia",
        icon: <IconClock {...icon} />,
        onSelect: () =>
          void tap("Hacer copia", async () => {
            const b = await instanceBackup(row.instancePath, row.name);
            toastOk("Copia creada", formatBytes(b.sizeBytes));
          }),
      },
      { label: "Restaurar copia…", icon: <IconRefresh {...icon} />, disabled: active, onSelect: () => void tap("Restaurar copia", () => restore(row)) },
      null,
      {
        label: "Eliminar",
        icon: <IconTrash {...icon} />,
        danger: true,
        disabled: active,
        onSelect: () =>
          void ask
            .confirm({
              title: `¿Eliminar «${row.name}»?`,
              message: "Sus mundos, mods y ajustes van a la papelera. Puedes recuperarla desde Almacenamiento.",
              confirmLabel: "Eliminar",
              danger: true,
            })
            .then(
              (yes) =>
                yes
                  ? tap("Eliminar instancia", async () => {
                  await instanceDelete(row.id);
                  await reload();
                })
                  : undefined,
            ),
      },
    ];
  };

  return (
    <div className="space-y-5">
      <Topbar
        title="Instancias"
        subtitle="Cada una con su versión, sus mods y sus mundos."
        actions={
          <>
            <button type="button" className="btn" disabled={modpack.busy || !!step} onClick={() => void tap("Importar modpack", importPack)}>
              <IconDownload width={14} height={14} /> Importar modpack
            </button>
            <button
              type="button"
              className="btn"
              disabled={modpack.busy || !!step}
              onClick={() => void tap("Importar carpeta", async () => { await modpack.pickFolder(); await reload(); })}
            >
              <IconFolder width={14} height={14} /> Desde carpeta
            </button>
            <button type="button" className="btn" onClick={() => setForeign(true)}>
              <IconUpload width={14} height={14} /> De otro launcher
            </button>
            <button type="button" className="btn-gold" onClick={() => nav("/create")}>
              <IconPlus width={14} height={14} /> Nueva
            </button>
          </>
        }
      />
      {(modpack.progress || modpack.error) && <ModpackImportProgressBar progress={modpack.progress} error={modpack.error} />}
      {step && <Notice>Importando el modpack: {step}</Notice>}
      {failure && (
        <Notice tone="bad">
          <span className="whitespace-pre-line">{failure}</span>
        </Notice>
      )}
      {items.length > 0 && (
        <div className="toolbar">
          <input className="field grow" type="search" placeholder="Buscar por nombre, versión, grupo o notas…" aria-label="Buscar instancias" value={query} onChange={(e) => setQuery(e.target.value)} />
          <select className="field w-auto" aria-label="Loader" value={loader} onChange={(e) => setLoader(e.target.value)}>
            <option value="">Todos los loaders</option>
            {[...new Set(items.map((i) => i.row.loaderType))].sort().map((l) => (
              <option key={l} value={l}>
                {loaderLabel(l)}
              </option>
            ))}
          </select>
          <select className="field w-auto" aria-label="Ordenar por" value={sort} onChange={(e) => setSort(e.target.value as LibrarySort)}>
            {Object.entries(SORTS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
      )}
      {error && <LoadError message={error} onRetry={() => void reload()} />}
      {!data && loading && <Skeleton rows={3} className="h-32" />}
      {data && !items.length && (
        <Empty
          icon={<IconCubes width={22} height={22} />}
          title="Tu biblioteca está vacía"
          description="Crea tu primera instancia o importa un modpack."
          action={
            <button type="button" className="btn-gold" onClick={() => nav("/create")}>
              <IconPlus width={14} height={14} /> Crear instancia
            </button>
          }
        />
      )}
      {items.length > 0 && !count && (
        <Empty
          title="Nada coincide"
          action={
            <button type="button" className="btn" onClick={() => { setQuery(""); setLoader(""); }}>
              Quitar filtros
            </button>
          }
        />
      )}
      {groups.map((g) => (
        <section key={g.name || "·"}>
          {(g.name || groups.length > 1) && (
            <h2 className="group-title">
              {g.name || "Sin grupo"} <small>{g.items.length}</small>
            </h2>
          )}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {g.items.map((i) => (
              <InstanceCard
                key={i.row.id}
                item={i}
                size={sizes.data?.[i.row.id]}
                running={running.some((r) => r.instanceId === i.row.id)}
                menu={<Menu label={`Más acciones de ${i.row.name}`} items={menuFor(i)} />}
                onFavorite={() => void saveMeta(i, { favorite: !i.meta.favorite })}
                onOpen={() => nav(`/instances/${i.row.id}/edit`)}
              />
            ))}
          </div>
        </section>
      ))}
      {foreign && <ImportDialog onClose={() => setForeign(false)} onImported={() => void reload()} />}
      {exporting && <ExportDialog instance={exporting} onClose={() => setExporting(null)} />}
    </div>
  );
}

function InstanceCard({
  item: { row, meta },
  size,
  running,
  menu,
  onFavorite,
  onOpen,
}: {
  item: LibraryItem;
  size: number | undefined;
  running: boolean;
  menu: React.ReactNode;
  onFavorite: () => void;
  onOpen: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const act = async () => {
    setBusy(true);
    await tap(running ? "Cerrar juego" : "Iniciar Minecraft", () => (running ? stopInstance(row.id) : launchInstance(row.id)));
    setBusy(false);
  };
  return (
    <article className="group glass surface-interactive p-5">
      <div className="flex items-start gap-4">
        <span className={"specimen inst-block " + mineralClass(row.loaderType)} aria-hidden />
        <div className="min-w-0 flex-1">
          <button translate="no" type="button" className="content-title link-title !text-[16px]" onClick={onOpen}>
            {row.name}
          </button>
          <p className="mt-1 truncate text-[12.5px] text-ink-faint">
            {row.loaderType === "vanilla" ? `Minecraft ${row.minecraftVersion}` : `${loaderLabel(row.loaderType, row.loaderVersion)} para ${row.minecraftVersion}`}
          </p>
          <p className="mt-1 truncate text-[12px] text-ink-faint">
            {row.lastPlayedAt ? `Jugada ${relativeTime(row.lastPlayedAt)}` : "Sin estrenar"}, {size === undefined ? "calculando tamaño…" : formatBytes(size)}
          </p>
        </div>
        <button
          type="button"
          className={cx("fav", meta.favorite && "on")}
          aria-label={meta.favorite ? "Quitar de favoritas" : "Marcar como favorita"}
          aria-pressed={meta.favorite}
          onClick={onFavorite}
        >
          <IconStar width={17} height={17} filled={meta.favorite} />
        </button>
      </div>
      {meta.notes.trim() && <p translate="no" className="mt-3 line-clamp-2 whitespace-pre-line text-[12.5px] text-ink-muted">{meta.notes}</p>}
      <div className="mt-4 flex items-center gap-2">
        <button type="button" className={running ? "btn" : "btn-gold"} disabled={busy} onClick={() => void act()}>
          {running ? <IconStop width={14} height={14} /> : <IconPlay width={14} height={14} />}
          {running ? "Cerrar" : busy ? "Preparando…" : "Jugar"}
        </button>
        {running && <span className="pill-live">En juego</span>}
        <span className="ml-auto">{menu}</span>
      </div>
    </article>
  );
}
