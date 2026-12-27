import { useMemo, useState } from "react";
import { openPath } from "@tauri-apps/plugin-opener";
import { crashSummarize, logFileRead, logFilesList, type LogFile } from "../../services/api/library";
import type { InstanceRow } from "../../services/bridge";
import { diagnoseLaunchFailure } from "../../services/minecraft/errorDiagnostics";
import { useAsync } from "../../hooks/useAsync";
import { Empty } from "../../ui/Empty";
import { LoadError, Skeleton } from "../../ui/Status";
import { IconCopy, IconFolder, IconRefresh, IconTerminal, IconWarning } from "../../ui/icons";
import { cx } from "../../ui/cx";
import { fullPath } from "../../utils/full-path";
import { formatBytes, relativeTime } from "../../utils/format";
import { tap, toastOk } from "../../utils/tap";
import { DiagnosisPanel } from "./DiagnosisPanel";
import { locale } from "../../i18n";

const KIND: Record<LogFile["kind"], string> = { crash: "Informe de error", jvm: "Error de Java", log: "Registro" };
const MAX_LINES = 6000;

/** Registros e informes de error guardados de una instancia. */
export function LogFiles({ instance }: { instance: InstanceRow }) {
  const list = useAsync(() => logFilesList(instance.instancePath), [instance.instancePath]);
  const [picked, setPicked] = useState("");
  const files = list.data ?? [];
  const file = files.find((f) => f.kind + f.fileName === picked) ?? files[0] ?? null;
  const content = useAsync(async () => {
    if (!file) return null;
    const text = await logFileRead(instance.instancePath, file.kind, file.fileName);
    return { text, crash: file.kind === "crash" ? await crashSummarize(text) : null };
  }, [instance.instancePath, file?.kind, file?.fileName]);
  const lines = useMemo(() => content.data?.text.split(/\r?\n/) ?? [], [content.data]);
  const diagnosis = useMemo(
    () => (file && file.kind !== "log" && lines.length ? diagnoseLaunchFailure(lines, "report") : null),
    [file, lines],
  );

  if (list.error) return <LoadError message={list.error} onRetry={() => void list.reload()} />;
  if (!list.data) return <Skeleton rows={4} className="h-14" />;
  if (!file)
    return (
      <Empty
        icon={<IconTerminal width={22} height={22} />}
        title="Sin archivos todavía"
        description="Minecraft guarda aquí sus registros y, si falla, un informe de error."
      />
    );
  const crash = content.data?.crash;
  return (
    <div className="log-files">
      <ul className="scrollbar-thin">
        {files.map((f) => (
          <li key={f.kind + f.fileName}>
            <button type="button" className={cx(f === file && "on")} aria-current={f === file} onClick={() => setPicked(f.kind + f.fileName)}>
              {f.kind !== "log" && <IconWarning width={14} height={14} className="shrink-0 text-red-300" />}
              <span className="min-w-0">
                <b translate="no">{f.fileName}</b>
                <small>
                  {KIND[f.kind]} · {relativeTime(f.modifiedAt)} · {formatBytes(f.sizeBytes)}
                </small>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="flex min-h-0 min-w-0 flex-col gap-3">
        <div className="flex flex-wrap gap-1">
          <button type="button" className="btn-ghost" onClick={() => void Promise.all([list.reload(), content.reload()])}>
            <IconRefresh width={13} height={13} /> Recargar
          </button>
          <button
            type="button"
            className="btn-ghost"
            disabled={!content.data}
            onClick={() =>
              void tap("Copiar registro", async () => {
                await navigator.clipboard.writeText(content.data!.text);
                toastOk("Registro copiado", file.fileName);
              })
            }
          >
            <IconCopy width={13} height={13} /> Copiar
          </button>
          <button
            type="button"
            className="btn-ghost"
            onClick={() =>
              void tap("Abrir carpeta", async () => {
                const folder = { log: "/logs", crash: "/crash-reports", jvm: "" }[file.kind];
                await openPath(await fullPath(instance.instancePath + folder));
              })
            }
          >
            <IconFolder width={13} height={13} /> Carpeta
          </button>
        </div>
        {diagnosis && content.data && (
          <DiagnosisPanel
            instance={instance}
            text={content.data!.text}
            diagnosis={{
              ...diagnosis,
              details: diagnosis.details.length ? diagnosis.details : crash?.exception ? [crash.exception] : [],
            }}
          />
        )}
        {content.error && <LoadError message={content.error} onRetry={() => void content.reload()} />}
        <div className="console scrollbar-thin" tabIndex={0} aria-label={`Contenido de ${file.fileName}`}>
          {!content.data && content.loading && <p className="console-empty">Cargando…</p>}
          {lines.length > MAX_LINES && <p className="console-empty !py-3">Se muestran las últimas {MAX_LINES.toLocaleString(locale())} líneas.</p>}
          {lines.slice(-MAX_LINES).map((l, i) => (
            <div key={i} className={cx("c-line", /\/(ERROR|FATAL)\]|^Caused by|Exception/.test(l) ? "error" : /\/WARN\]/.test(l) && "warn")}>
              <span>{l || " "}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
