import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { nbtFiles, type NbtEdit, type NbtFile } from "../services/api/nbt";
import { fileName, groupOf, GROUPS } from "../services/nbt/explain";
import { NbtEditor } from "../components/nbt/NbtEditor";
import { useAsync } from "../hooks/useAsync";
import { cx } from "../ui/cx";
import { ask } from "../ui/dialogs/ask";
import { Empty } from "../ui/Empty";
import { IconArrowLeft } from "../ui/icons";
import { LoadError, Notice, Skeleton } from "../ui/Status";
import { Topbar } from "../ui/Topbar";
import { formatBytes } from "../utils/format";
import "../styles/hosting.css";
import "../styles/nbt.css";

/** Todo lo que el juego guarda de un mundo, dato a dato. */
export function DataPage() {
  const [params] = useSearchParams();
  const world = params.get("world") ?? "";
  const { data: files, error, reload } = useAsync(() => nbtFiles(world), [world]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [edits, setEdits] = useState<NbtEdit[]>([]);
  const file = files?.find((f) => f.path === chosen) ?? files?.[0];
  const pick = async (f: NbtFile) => {
    if (f.path === file?.path) return;
    if (edits.length && !(await ask.confirm({ title: "¿Salir sin guardar?", message: `Los cambios de «${fileName(file!)}» se perderán.`, confirmLabel: "Salir sin guardar", danger: true }))) return;
    setEdits([]);
    setChosen(f.path);
  };
  return (
    <div className="space-y-6 pb-20">
      <Topbar
        title={
          <span className="flex items-center gap-3">
            <Link to="/worlds" className="btn-ghost !p-2" aria-label="Volver a los mundos">
              <IconArrowLeft width={17} height={17} />
            </Link>
            Datos avanzados
          </span>
        }
        subtitle={`Todo lo que el juego guarda de «${params.get("name") ?? "este mundo"}», dato a dato.`}
      />
      <Notice tone="warn">Un dato mal puesto puede hacer que el mundo no se abra. Antes de guardar se hace siempre una copia, y puedes volver a ella.</Notice>
      {error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !files ? (
        <Skeleton rows={5} className="h-12" />
      ) : !file ? (
        <Empty title="No hay datos que enseñar" description="Entra una vez en el mundo desde el juego y aparecerán." />
      ) : (
        <div className="nbt">
          <nav className="nbt-files" aria-label="Archivos">
            {GROUPS.map((g) => {
              const list = files.filter((f) => groupOf(f.path) === g.id);
              return (
                list.length > 0 && (
                  <div key={g.id}>
                    <h2>{g.label}</h2>
                    {list.map((f) => (
                      <button key={f.path} type="button" title={`${f.path} · ${formatBytes(f.size)}`} className={cx(f.path === file.path && "on")} aria-current={f.path === file.path} onClick={() => void pick(f)}>
                        {fileName(f)}
                      </button>
                    ))}
                  </div>
                )
              );
            })}
          </nav>
          <NbtEditor key={file.path} world={world} file={file} edits={edits} onEdits={setEdits} />
        </div>
      )}
    </div>
  );
}
