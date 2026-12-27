import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { storageClean, storageReport, trashList, trashPurge, trashRestore, type TrashItem } from "../services/api/library";
import { instancesSync } from "../services/bridge";
import { useAsync } from "../hooks/useAsync";
import { ask } from "../ui/dialogs/ask";
import { RankList } from "../ui/charts/BarChart";
import { Card } from "../ui/Card";
import { Empty } from "../ui/Empty";
import { LoadError, Skeleton } from "../ui/Status";
import { Tabs } from "../ui/Tabs";
import { Topbar } from "../ui/Topbar";
import { IconCheck, IconRefresh, IconTrash } from "../ui/icons";
import { formatBytes, relativeTime } from "../utils/format";
import { tap, toastOk } from "../utils/tap";

const KIND: Record<string, string> = {
  world: "Mundo",
  mod: "Mod",
  screenshot: "Captura",
  backup: "Copia de mundo",
  datapack: "Paquete de datos",
  pack: "Paquete",
  resourcepack: "Paquete de recursos",
  shader: "Shader",
  instance: "Instancia",
};

export function StoragePage() {
  const nav = useNavigate();
  const [tab, setTab] = useState<"space" | "trash">("space");
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const report = useAsync(storageReport, []);
  const trash = useAsync(trashList, []);
  const refresh = () => Promise.all([report.reload(), trash.reload()]);
  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await tap(label, fn);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const options = report.data?.cleanup ?? [];
  const selected = options.filter((o) => chosen.has(o.key));
  const freed = selected.reduce((sum, o) => sum + o.bytes, 0);
  const toggle = (key: string) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const clean = async () => {
    const yes = await ask.confirm({
      title: `¿Liberar ${formatBytes(freed)}?`,
      message: `Se borra para siempre: ${selected.map((o) => o.label.toLowerCase()).join(", ")}.`,
      confirmLabel: "Liberar",
      danger: true,
    });
    if (!yes) return;
    await run("Liberar espacio", async () => {
      toastOk("Espacio liberado", formatBytes(await storageClean(selected.map((o) => o.key))));
      setChosen(new Set());
    });
  };
  const emptyTrash = async () => {
    const size = trash.data?.reduce((n, i) => n + i.sizeBytes, 0) ?? 0;
    const yes = await ask.confirm({
      title: "¿Vaciar la papelera?",
      message: `Se borran para siempre ${trash.data?.length ?? 0} elementos (${formatBytes(size)}).`,
      confirmLabel: "Vaciar",
      danger: true,
    });
    if (yes) await run("Vaciar papelera", () => storageClean(["trash"]));
  };

  return (
    <div className="space-y-5">
      <Topbar
        title="Almacenamiento"
        subtitle={report.data ? `Metta ocupa ${formatBytes(report.data.total)}.${report.data.free !== null ? ` Quedan ${formatBytes(report.data.free)} libres en el disco.` : ""}` : "Calculando cuánto ocupa todo…"}
        actions={
          <button type="button" className="btn" disabled={report.loading} onClick={() => void refresh()}>
            <IconRefresh width={14} height={14} /> Recalcular
          </button>
        }
      />
      <Tabs
        label="Vista"
        value={tab}
        onChange={setTab}
        items={[
          { value: "space", label: "Espacio" },
          { value: "trash", label: "Papelera", count: trash.data?.length },
        ]}
      />
      {tab === "space" && (
        <>
          {report.error && <LoadError message={report.error} onRetry={() => void report.reload()} />}
          {!report.data && report.loading && <Skeleton rows={3} className="h-40" />}
          {report.data && (
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <Card title="Qué ocupa espacio">
                <RankList format={formatBytes} items={report.data.slices.map((s) => ({ key: s.key, label: s.label, value: s.bytes }))} />
              </Card>
              <div className="space-y-4">
                <Card title="Liberar espacio">
                  {options.length === 0 ? (
                    <p className="flex items-center gap-2 text-[13px] text-ink-muted">
                      <IconCheck width={15} height={15} /> No hay nada que limpiar.
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {options.map((o) => (
                        <label key={o.key} className="check-row">
                          <input type="checkbox" checked={chosen.has(o.key)} onChange={() => toggle(o.key)} />
                          <span className="min-w-0 flex-1">
                            <b>{o.label}</b>
                            <small>{o.detail}</small>
                          </span>
                          <span className="num">{formatBytes(o.bytes)}</span>
                        </label>
                      ))}
                      <button type="button" className="btn-gold !mt-3" disabled={!selected.length || busy} onClick={() => void clean()}>
                        {selected.length ? `Liberar ${formatBytes(freed)}` : "Elige qué limpiar"}
                      </button>
                    </div>
                  )}
                </Card>
                <Card title="Por instancia">
                  <RankList
                    format={formatBytes}
                    items={report.data.instances.map((i) => ({
                      key: i.id,
                      label: i.name,
                      value: i.total,
                      detail:
                        (
                          [
                            ["mundos", i.saves],
                            ["mods", i.mods],
                            ["paquetes", i.packs],
                            ["capturas", i.screenshots],
                            ["registros", i.logs],
                          ] as const
                        )
                          .filter(([, n]) => n > 1024 * 1024)
                          .map(([name, n]) => `${name} ${formatBytes(n)}`)
                          .join(" · ") || undefined,
                    }))}
                  />
                </Card>
              </div>
            </div>
          )}
        </>
      )}
      {tab === "trash" && (
        <>
          {trash.error && <LoadError message={trash.error} onRetry={() => void trash.reload()} />}
          {trash.data?.length === 0 && (
            <Empty
              icon={<IconTrash width={22} height={22} />}
              title="La papelera está vacía"
              description="Lo que borres desde el launcher pasa por aquí antes de desaparecer."
            />
          )}
          {!!trash.data?.length && (
            <>
              <div className="flex justify-end">
                <button type="button" className="btn-danger" disabled={busy} onClick={() => void emptyTrash()}>
                  <IconTrash width={13} height={13} /> Vaciar papelera
                </button>
              </div>
              <TrashTable
                items={trash.data}
                busy={busy}
                onRestore={(i) =>
                  void run("Restaurar", async () => {
                    await trashRestore(i.id);
                    if (i.kind === "instance") {
                      await instancesSync();
                      nav("/instances");
                    }
                    toastOk("Restaurado", i.name);
                  })
                }
                onPurge={(i) =>
                  void ask
                    .confirm({ title: `¿Borrar «${i.name}» para siempre?`, confirmLabel: "Borrar", danger: true })
                    .then((yes) => (yes ? run("Borrar", () => trashPurge(i.id)) : undefined))
                }
              />
            </>
          )}
        </>
      )}
    </div>
  );
}

function TrashTable({
  items,
  busy,
  onRestore,
  onPurge,
}: {
  items: TrashItem[];
  busy: boolean;
  onRestore: (i: TrashItem) => void;
  onPurge: (i: TrashItem) => void;
}) {
  return (
    <div className="table-wrap">
      <table className="t">
        <thead>
          <tr>
            <th>Elemento</th>
            <th>Tipo</th>
            <th>Borrado</th>
            <th className="!text-right">Tamaño</th>
            <th aria-label="Acciones" />
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id}>
              <td className="max-w-[320px]">
                <b translate="no" className="block truncate font-medium">{i.name}</b>
                <small className="block truncate font-mono text-[11.5px] text-ink-faint">{i.original}</small>
              </td>
              <td className="text-ink-muted">{KIND[i.kind] ?? "Archivo"}</td>
              <td className="text-ink-muted">{relativeTime(i.deletedAt)}</td>
              <td className="num !text-right text-ink-muted">{formatBytes(i.sizeBytes)}</td>
              <td>
                <div className="flex justify-end gap-1">
                  <button type="button" className="btn-ghost" disabled={busy} onClick={() => onRestore(i)}>
                    Restaurar
                  </button>
                  <button type="button" className="btn-danger" disabled={busy} aria-label={`Borrar ${i.name} para siempre`} onClick={() => onPurge(i)}>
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
