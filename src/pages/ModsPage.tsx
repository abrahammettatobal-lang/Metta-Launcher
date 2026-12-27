import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { modsCheck, type InstanceRow, type ModProblem } from "../services/bridge";
import {
  contentRecords,
  modrinthIdentify,
  modrinthInstall,
  modrinthUpdates,
  packAdd,
  packRemove,
  packSetEnabled,
  packsList,
  type ContentKind,
  type ContentRecord,
  type ContentRecords,
  type UpdateInfo,
} from "../services/api/content";
import { deleteMod, listMods, setModEnabled } from "../services/modsService";
import { useAsync } from "../hooks/useAsync";
import { useInstances } from "../hooks/useInstances";
import { useRunningGames } from "../services/runningGames";
import { bisectState } from "../services/api/culprits";
import { findModLink } from "../components/logs/Culprits";
import { ContentIcon } from "./ExplorePage";
import { ProjectDialog, reportInstall } from "../components/content/ProjectDialog";
import { ModSetsDialog } from "../components/content/ModSetsDialog";
import { UpdatesDialog } from "../components/content/UpdatesDialog";
import { ask } from "../ui/dialogs/ask";
import { Empty } from "../ui/Empty";
import { InstancePicker } from "../ui/InstancePicker";
import { LoadError, Notice, Skeleton } from "../ui/Status";
import { Tabs } from "../ui/Tabs";
import { Toggle } from "../ui/Toggle";
import { Topbar } from "../ui/Topbar";
import { IconCompass, IconCubes, IconFolder, IconPuzzle, IconBrush, IconRefresh, IconSliders, IconTrash, IconUpload, IconWarning } from "../ui/icons";
import { cx } from "../ui/cx";
import { fullPath } from "../utils/full-path";
import { formatBytes } from "../utils/format";
import { tap, toastInfo, toastOk } from "../utils/tap";

const KINDS: { value: ContentKind; label: string; folder: string; ext: string; one: string }[] = [
  { value: "mod", label: "Mods", folder: "mods", ext: "jar", one: "mod" },
  { value: "resourcepack", label: "Recursos", folder: "resourcepacks", ext: "zip", one: "paquete" },
  { value: "shader", label: "Shaders", folder: "shaderpacks", ext: "zip", one: "shader" },
];

export interface ContentItem {
  fileName: string;
  title: string;
  subtitle: string;
  icon: string | null;
  size: number;
  enabled: boolean;
  /** Ruta desde la carpeta del launcher; solo en mods. */
  relPath?: string;
  record?: ContentRecord;
  search: string;
}

async function loadItems(instance: InstanceRow, kind: ContentKind, records: ContentRecords): Promise<ContentItem[]> {
  const folder = KINDS.find((k) => k.value === kind)!.folder;
  if (kind === "mod") {
    return (await listMods(instance.instancePath)).map((m) => {
      const record = records[`${folder}/${m.fileName}`];
      const meta = m.metadata;
      const title = meta?.name ?? record?.title ?? m.fileName.replace(/\.jar$/i, "");
      const authors = meta?.authors.slice(0, 2).join(", ");
      return {
        fileName: m.fileName,
        title,
        subtitle: [meta?.version ?? record?.versionNumber, authors].filter(Boolean).join(" · ") || m.fileName,
        icon: record?.iconUrl ?? meta?.icon ?? null,
        size: m.size,
        enabled: m.enabled,
        relPath: m.relPath,
        record,
        search: [title, m.fileName, meta?.modId, authors, meta?.description].join(" ").toLowerCase(),
      };
    });
  }
  return (await packsList(instance.instancePath, kind)).map((p) => {
    const record = records[`${folder}/${p.fileName}`];
    const title = record?.title ?? p.fileName.replace(/\.zip$/i, "");
    return {
      fileName: p.fileName,
      title,
      subtitle: [record?.versionNumber, p.description].filter(Boolean).join(" · ") || p.fileName,
      icon: p.icon ?? record?.iconUrl ?? null,
      size: p.sizeBytes,
      enabled: p.enabled,
      record,
      search: [title, p.fileName, p.description].join(" ").toLowerCase(),
    };
  });
}

type Show = "all" | "on" | "off";

export function ModsPage() {
  const nav = useNavigate();
  const { rows, current, select, loaded } = useInstances();
  const running = useRunningGames();
  const [params, setParams] = useSearchParams();
  const kind = KINDS.find((k) => k.value === params.get("tipo")) ?? KINDS[0]!;
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");
  const [updates, setUpdates] = useState<UpdateInfo[] | null>(null);
  const [project, setProject] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [sets, setSets] = useState(false);

  const { data, error, loading, reload, setData } = useAsync(async () => {
    if (!current) return [];
    return loadItems(current, kind.value, await contentRecords(current.instancePath));
  }, [current?.id, kind.value]);
  const doctor = useAsync(
    async () =>
      current && kind.value === "mod" ? await modsCheck(current.instancePath, current.loaderType, current.minecraftVersion) : [],
    [current?.id, current?.loaderType, current?.minecraftVersion, kind.value],
  );
  useEffect(() => setPicked(new Set()), [current?.id, kind.value]);
  const locked = !!current && running.some((g) => g.instanceId === current.id);

  const refresh = useCallback(async () => {
    await Promise.all([reload(), doctor.reload()]);
  }, [reload, doctor.reload]);
  const run = async (label: string, fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(label);
    try {
      await tap(label, fn);
      await refresh();
    } finally {
      setBusy("");
    }
  };

  const addFiles = useCallback(
    async (files: string[]) => {
      if (!current) return;
      const good = files.filter((f) => f.toLowerCase().endsWith("." + kind.ext));
      if (!good.length) {
        toastInfo("Nada que añadir", `Aquí van archivos .${kind.ext}.`);
        return;
      }
      await tap("Añadir archivos", async () => {
        try {
          for (const f of good) await packAdd(current.instancePath, kind.value, f);
          toastOk(good.length === 1 ? "Archivo añadido" : `${good.length} archivos añadidos`);
        } finally {
          await refresh();
        }
      });
    },
    [current, kind, refresh],
  );

  // Soltar archivos en la ventana. La función cambia con la instancia: la suscripción no.
  const dropped = useRef(addFiles);
  dropped.current = addFiles;
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    void getCurrentWebview()
      .onDragDropEvent((e) => {
        if (e.payload.type === "enter" || e.payload.type === "over") setDragging(true);
        else {
          setDragging(false);
          if (e.payload.type === "drop") void dropped.current(e.payload.paths);
        }
      })
      .then((fn) => (gone ? fn() : (off = fn)))
      .catch(console.warn);
    return () => {
      gone = true;
      off?.();
    };
  }, []);

  const items = data ?? [];
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((i) => (show === "all" || i.enabled === (show === "on")) && (!q || i.search.includes(q)));
  }, [items, query, show]);
  const problems = useMemo(() => {
    const map = new Map<string, ModProblem[]>();
    for (const p of doctor.data ?? []) map.set(p.fileName, [...(map.get(p.fileName) ?? []), p]);
    return map;
  }, [doctor.data]);
  const errors = (doctor.data ?? []).filter((p) => p.severity === "error").length;
  const chosen = items.filter((i) => picked.has(i.fileName));

  const setEnabled = async (item: ContentItem, enabled: boolean) => {
    if (!current) return;
    if (kind.value === "mod") await setModEnabled(current.instancePath, item.fileName, enabled);
    else await packSetEnabled(current.instancePath, kind.value, item.fileName, enabled);
  };
  const toggleOne = (item: ContentItem, enabled: boolean) =>
    tap(enabled ? "Activar" : "Desactivar", async () => {
      await setEnabled(item, enabled);
      setData(
        (prev) =>
          prev?.map((i) =>
            i.fileName === item.fileName
              ? { ...i, enabled, relPath: i.relPath?.replace(/\.disabled$/, "") + (enabled || kind.value !== "mod" ? "" : ".disabled") }
              : // Solo puede haber un shader activo.
                kind.value === "shader" && enabled
                ? { ...i, enabled: false }
                : i,
          ) ?? null,
      );
      if (kind.value === "mod") void doctor.reload();
    });
  const removeItems = async (list: ContentItem[]) => {
    if (!current || !list.length) return;
    const yes = await ask.confirm({
      title: list.length === 1 ? `¿Borrar «${list[0]!.title}»?` : `¿Borrar ${list.length} elementos?`,
      message: "Van a la papelera del launcher: puedes recuperarlos desde Almacenamiento.",
      confirmLabel: "Borrar",
      danger: true,
    });
    if (!yes) return;
    await run("Borrar", async () => {
      for (const i of list) {
        if (i.relPath) await deleteMod(i.relPath);
        else await packRemove(current.instancePath, kind.value, i.fileName);
      }
      setPicked(new Set());
    });
  };
  const findUpdates = () =>
    run("Buscar actualizaciones", async () => {
      if (!current) return;
      const found = await modrinthUpdates(current.instancePath, kind.value, current.loaderType, current.minecraftVersion);
      if (found.length) setUpdates(found);
      else toastOk("Todo está al día");
    });
  const identify = () =>
    run("Identificar archivos", async () => {
      if (!current) return;
      const before = items.filter((i) => i.record).length;
      const records = await modrinthIdentify(current.instancePath, kind.value);
      const after = items.filter((i) => records[`${kind.folder}/${i.fileName}`]).length;
      toastOk(after > before ? `${after - before} archivos reconocidos` : "No hay archivos nuevos que reconocer");
    });
  const installMissing = (id: string) =>
    run("Instalar dependencia", async () => {
      if (!current) return;
      // El identificador del mod suele ser también el nombre corto en Modrinth.
      const { modrinthVersions } = await import("../services/api/content");
      const list = await modrinthVersions(id.replace(/_/g, "-"), current.loaderType, current.minecraftVersion).catch(() => []);
      if (!list[0]) {
        nav(`/explore?tipo=mod&q=${encodeURIComponent(id.replace(/[_-]/g, " "))}`);
        return;
      }
      reportInstall(
        await modrinthInstall({
          instancePath: current.instancePath,
          kind: "mod",
          versionId: (list.find((v) => v.versionType === "release") ?? list[0]).id,
          loader: current.loaderType,
          gameVersion: current.minecraftVersion,
        }),
      );
    });

  if (loaded && !current)
    return (
      <>
        <Topbar title="Contenido" subtitle="Mods, recursos y shaders de cada instancia." />
        <Empty
          title="Primero crea una instancia"
          action={
            <button type="button" className="btn-gold" onClick={() => nav("/create")}>
              Crear instancia
            </button>
          }
        />
      </>
    );

  return (
    <div className={cx("space-y-5", dragging && "dropping")}>
      <Topbar
        title="Contenido"
        subtitle="Mods, recursos y shaders de cada instancia. Puedes soltar archivos aquí."
        actions={
          <>
            <InstancePicker rows={rows} current={current} onSelect={select} />
            {kind.value === "resourcepack" && (
              <button type="button" className="btn" onClick={() => nav("/textures")}>
                <IconBrush width={14} height={14} /> Texturas, sonidos y textos
              </button>
            )}
            {kind.value === "mod" && (
              <button type="button" className="btn" onClick={() => nav("/configs")}>
                <IconSliders width={14} height={14} /> Ajustes de los mods
              </button>
            )}
            <button type="button" className="btn-gold" onClick={() => nav(`/explore?tipo=${kind.value}`)}>
              <IconCompass width={14} height={14} /> Explorar
            </button>
          </>
        }
      />
      <div className="toolbar">
        <Tabs
          label="Tipo"
          items={KINDS.map((k) => ({ value: k.value, label: k.label, count: k.value === kind.value ? data?.length : undefined }))}
          value={kind.value}
          onChange={(v) => {
            setShow("all");
            setParams((p) => (p.set("tipo", v), p), { replace: true });
          }}
        />
        <input className="field grow" type="search" placeholder="Buscar…" aria-label="Buscar en esta lista" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select className="field w-auto" aria-label="Mostrar" value={show} onChange={(e) => setShow(e.target.value as Show)}>
          <option value="all">Todos</option>
          <option value="on">Activos</option>
          <option value="off">Desactivados</option>
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" className="btn-ghost" disabled={!!busy || !items.length} onClick={() => void findUpdates()}>
          <IconRefresh width={13} height={13} /> Buscar actualizaciones
        </button>
        <button type="button" className="btn-ghost" disabled={!!busy || !items.length} title="Reconoce en Modrinth los archivos que añadiste a mano" onClick={() => void identify()}>
          <IconPuzzle width={13} height={13} /> Identificar
        </button>
        <button
          type="button"
          className="btn-ghost"
          onClick={() =>
            void openDialog({ multiple: true, filters: [{ name: kind.label, extensions: [kind.ext] }] }).then((f) => f && addFiles(f))
          }
        >
          <IconUpload width={13} height={13} /> Añadir archivos
        </button>
        <button
          type="button"
          className="btn-ghost"
          onClick={() => void tap("Abrir carpeta", async () => current && openPath(await fullPath(`${current.instancePath}/${kind.folder}`)))}
        >
          <IconFolder width={13} height={13} /> Carpeta
        </button>
        {kind.value === "mod" && (
          <button type="button" className="btn-ghost" disabled={!!busy || !current} onClick={() => setSets(true)}>
            <IconCubes width={13} height={13} /> Conjuntos
          </button>
        )}
        {busy && (
          <span role="status" className="ml-2 text-[13px] text-ink-faint">
            {busy}…
          </span>
        )}
        {chosen.length > 0 && (
          <span className="ml-auto flex items-center gap-1">
            <span className="mr-2 text-[13px] text-ink-muted">{chosen.length} elegidos</span>
            {kind.value !== "shader" && (
              <>
                <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => void run("Activar", async () => { for (const i of chosen) if (!i.enabled) await setEnabled(i, true); })}>
                  Activar
                </button>
                <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => void run("Desactivar", async () => { for (const i of chosen) if (i.enabled) await setEnabled(i, false); })}>
                  Desactivar
                </button>
              </>
            )}
            <button type="button" className="btn-danger" disabled={!!busy || locked} onClick={() => void removeItems(chosen)}>
              Borrar
            </button>
          </span>
        )}
      </div>
      {sets && current && <ModSetsDialog instance={current} locked={locked} onClose={() => setSets(false)} onChange={() => void refresh()} />}
      {current && <SearchNotice key={current.id} instance={current} />}
      {locked && <Notice tone="warn">El juego está abierto: los cambios se notarán la próxima vez que lo abras.</Notice>}
      {errors > 0 && (
        <Notice tone="bad">
          <IconWarning width={16} height={16} />
          <span>
            {errors === 1 ? "Hay un problema que puede" : `Hay ${errors} problemas que pueden`} impedir que el juego arranque. Están marcados en la lista.
          </span>
        </Notice>
      )}
      {error && <LoadError message={error} onRetry={() => void reload()} />}
      {!data && loading && <Skeleton rows={6} className="h-16" />}
      {data && !visible.length && (
        <Empty
          icon={<IconPuzzle width={22} height={22} />}
          title={items.length ? "Nada coincide" : `Sin ${kind.label.toLowerCase()} en esta instancia`}
          description={items.length ? "Cambia la búsqueda o el filtro." : "Búscalos en Explorar o suelta aquí los archivos."}
        />
      )}
      {visible.length > 0 && (
        <div className="content-list">
          <label className="content-all">
            <input
              type="checkbox"
              checked={visible.every((i) => picked.has(i.fileName))}
              onChange={(e) => setPicked(e.target.checked ? new Set(visible.map((i) => i.fileName)) : new Set())}
            />
            Elegir todo
            <span className="ml-auto num">{formatBytes(visible.reduce((n, i) => n + i.size, 0))}</span>
          </label>
          {visible.map((i) => (
            <ContentRow
              key={i.fileName}
              item={i}
              problems={problems.get(i.fileName)}
              picked={picked.has(i.fileName)}
              busy={!!busy}
              locked={locked}
              onPick={(on) =>
                setPicked((prev) => {
                  const next = new Set(prev);
                  if (on) next.add(i.fileName);
                  else next.delete(i.fileName);
                  return next;
                })
              }
              onOpen={i.record ? () => setProject(i.record!.projectId) : undefined}
              onToggle={(v) => void toggleOne(i, v)}
              onDelete={() => void removeItems([i])}
              onInstall={(id) => void installMissing(id)}
            />
          ))}
        </div>
      )}
      {updates && current && (
        <UpdatesDialog
          updates={updates}
          instance={current}
          kind={kind.value}
          onClose={() => {
            setUpdates(null);
            void refresh();
          }}
        />
      )}
      {project && (
        <ProjectDialog projectId={project} type={kind.value} instance={current} installed onClose={() => setProject(null)} onInstalled={() => void refresh()} />
      )}
    </div>
  );
}

function ContentRow({
  item,
  problems,
  picked,
  busy,
  locked,
  onPick,
  onOpen,
  onToggle,
  onDelete,
  onInstall,
}: {
  item: ContentItem;
  problems?: ModProblem[];
  picked: boolean;
  busy: boolean;
  locked: boolean;
  onPick: (on: boolean) => void;
  onOpen?: () => void;
  onToggle: (v: boolean) => void;
  onDelete: () => void;
  onInstall: (id: string) => void;
}) {
  return (
    <div className={cx("content-row", !item.enabled && "off")}>
      <input type="checkbox" checked={picked} aria-label={`Elegir ${item.title}`} onChange={(e) => onPick(e.target.checked)} />
      <ContentIcon url={item.icon} size={40} />
      <div className="min-w-0 flex-1">
        {onOpen ? (
          <button translate="no" type="button" className="content-title link-title" onClick={onOpen}>
            {item.title}
          </button>
        ) : (
          <span translate="no" className="content-title">{item.title}</span>
        )}
        <span className="block truncate text-[12.5px] text-ink-faint" title={item.fileName}>
          {item.subtitle}
        </span>
        {item.enabled &&
          problems?.map((p) => (
            <span key={p.kind + p.message} className={cx("problem", p.severity)}>
              <IconWarning width={13} height={13} /> {p.message}
              {p.kind === "missing" && p.otherId && (
                <button type="button" className="link" disabled={busy || locked} onClick={() => onInstall(p.otherId!)}>
                  Instalar
                </button>
              )}
            </span>
          ))}
      </div>
      <span className="num text-[12.5px] text-ink-faint">{formatBytes(item.size)}</span>
      <Toggle checked={item.enabled} label={`${item.title} activo`} onChange={onToggle} />
      <button type="button" className="btn-danger !px-2.5" disabled={busy || locked} aria-label={`Borrar ${item.title}`} onClick={onDelete}>
        <IconTrash width={14} height={14} />
      </button>
    </div>
  );
}

/** Una búsqueda a medias deja mods apagados: que no parezca un fallo. */
function SearchNotice({ instance }: { instance: InstanceRow }) {
  const { data } = useAsync(() => bisectState(instance.instancePath), [instance.instancePath]);
  if (!data) return null;
  return (
    <Notice tone="warn">
      <span>Estás buscando un mod culpable: {data.total - data.on} mods están apagados por ahora.</span>
      <Link className="btn" to={findModLink(instance.id)}>
        Seguir buscando
      </Link>
    </Notice>
  );
}
