import { useCallback, useEffect, useMemo, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import { screenshotDelete, screenshotExport, screenshotsList, type Screenshot } from "../services/api/library";
import { useAsync } from "../hooks/useAsync";
import { Modal } from "../ui/dialogs/Modal";
import { Empty } from "../ui/Empty";
import { LoadError, Skeleton } from "../ui/Status";
import { Topbar } from "../ui/Topbar";
import { IconDownload, IconFolder, IconImage, IconRefresh, IconTrash } from "../ui/icons";
import { formatBytes } from "../utils/format";
import { tap, toastOk } from "../utils/tap";
import { locale } from "../i18n";

const BATCH = 48;

/** Agrupa por día conservando el orden (de más nueva a más antigua). */
export function groupByDay(list: Screenshot[]): { day: string; items: Screenshot[] }[] {
  const out: { day: string; items: Screenshot[] }[] = [];
  for (const s of list) {
    const day = new Date(s.takenAt).toLocaleDateString(locale(), { day: "numeric", month: "long", year: "numeric" });
    const last = out.at(-1);
    if (last?.day === day) last.items.push(s);
    else out.push({ day, items: [s] });
  }
  return out;
}

export function ScreenshotsPage() {
  const { data, error, loading, reload, setData } = useAsync(screenshotsList, []);
  const [instance, setInstance] = useState("");
  const [limit, setLimit] = useState(BATCH);
  const [open, setOpen] = useState<string | null>(null);
  const names = useMemo(() => new Map((data ?? []).map((s) => [s.instanceId, s.instanceName])), [data]);
  const visible = useMemo(() => (data ?? []).filter((s) => !instance || s.instanceId === instance), [data, instance]);
  const groups = useMemo(() => groupByDay(visible.slice(0, limit)), [visible, limit]);
  const at = visible.findIndex((s) => s.path === open);
  const current = at >= 0 ? visible[at]! : null;

  const remove = (s: Screenshot) =>
    tap("Borrar captura", async () => {
      await screenshotDelete(s.instancePath, s.fileName);
      const next = visible[at + 1] ?? visible[at - 1];
      setData((prev) => prev?.filter((x) => x.path !== s.path) ?? null);
      setOpen(next?.path ?? null);
      toastOk("Captura en la papelera", "Puedes recuperarla desde Almacenamiento.");
    });

  return (
    <div className="space-y-5">
      <Topbar
        title="Capturas"
        subtitle="Las que haces con F2, de todas tus instancias."
        actions={
          <>
            {names.size > 1 && (
              <select className="field w-auto" aria-label="Instancia" value={instance} onChange={(e) => setInstance(e.target.value)}>
                <option value="">Todas las instancias</option>
                {[...names].map(([id, name]) => (
                  <option translate="no" key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            <button type="button" className="btn" onClick={() => void reload()}>
              <IconRefresh width={14} height={14} /> Recargar
            </button>
          </>
        }
      />
      {error && <LoadError message={error} onRetry={() => void reload()} />}
      {!data && loading && <Skeleton rows={3} className="h-40" />}
      {data?.length === 0 && (
        <Empty icon={<IconImage width={22} height={22} />} title="Aún no hay capturas" description="Pulsa F2 mientras juegas y aparecerán aquí." />
      )}
      {groups.map((g) => (
        <section key={g.day}>
          <h2 className="mb-3 text-[14px] font-semibold text-ink-soft">{g.day}</h2>
          <div className="shots">
            {g.items.map((s) => (
              <button key={s.path} type="button" className="shot" aria-label={`Abrir ${s.fileName}`} onClick={() => setOpen(s.path)}>
                <img src={convertFileSrc(s.path)} alt="" loading="lazy" decoding="async" />
                <span>{s.instanceName}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
      {visible.length > limit && (
        <div className="text-center">
          <button type="button" className="btn" onClick={() => setLimit((n) => n + BATCH)}>
            Ver más ({visible.length - limit})
          </button>
        </div>
      )}
      {current && (
        <Viewer
          shot={current}
          position={`${at + 1} de ${visible.length}`}
          onStep={(step) => {
            const next = visible[at + step];
            if (next) setOpen(next.path);
          }}
          onDelete={() => void remove(current)}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

function Viewer({
  shot,
  position,
  onStep,
  onDelete,
  onClose,
}: {
  shot: Screenshot;
  position: string;
  onStep: (step: 1 | -1) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const key = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") onStep(1);
      else if (e.key === "ArrowLeft") onStep(-1);
      else if (e.key === "Delete") onDelete();
    },
    [onStep, onDelete],
  );
  useEffect(() => {
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [key]);
  const exportShot = () =>
    tap("Guardar captura", async () => {
      const dest = await save({ defaultPath: shot.fileName });
      if (!dest) return;
      await screenshotExport(shot.instancePath, shot.fileName, dest);
      toastOk("Captura guardada", dest);
    });
  return (
    <Modal
      size="lg"
      title={shot.instanceName}
      description={[
        new Date(shot.takenAt).toLocaleString(locale(), { dateStyle: "long", timeStyle: "short" }),
        shot.width && `${shot.width} × ${shot.height}`,
        formatBytes(shot.sizeBytes),
      ]
        .filter(Boolean)
        .join(" · ")}
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto flex items-center gap-2 text-[12.5px] text-ink-faint">
            <button type="button" className="btn-ghost !px-3" aria-label="Anterior" onClick={() => onStep(-1)}>
              ←
            </button>
            {position}
            <button type="button" className="btn-ghost !px-3" aria-label="Siguiente" onClick={() => onStep(1)}>
              →
            </button>
          </span>
          <button type="button" className="btn-danger" onClick={onDelete}>
            <IconTrash width={13} height={13} /> Borrar
          </button>
          <button type="button" className="btn-ghost" onClick={() => void tap("Abrir carpeta", () => revealItemInDir(shot.path))}>
            <IconFolder width={13} height={13} /> Carpeta
          </button>
          <button type="button" className="btn" onClick={() => void exportShot()}>
            <IconDownload width={13} height={13} /> Guardar como…
          </button>
        </>
      }
    >
      <button type="button" className="shot-full" title="Abrir en el visor del sistema" onClick={() => void tap("Abrir captura", () => openPath(shot.path))}>
        <img src={convertFileSrc(shot.path)} alt={`Captura de ${shot.instanceName}`} />
      </button>
    </Modal>
  );
}
