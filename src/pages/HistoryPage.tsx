import { useState } from "react";
import { launchHistoryList, type LaunchHistoryRow } from "../services/bridge";
import { sessionOutcome, sessionSeconds } from "../services/stats/format";
import { useAsync } from "../hooks/useAsync";
import { Empty } from "../ui/Empty";
import { LoadError, Skeleton } from "../ui/Status";
import { IconClock } from "../ui/icons";
import { formatDuration } from "../utils/format";
import { locale } from "../i18n";

/** Partidas una a una; pestaña de Actividad. */
export function HistoryList() {
  const [limit, setLimit] = useState(50);
  const { data, error, loading, reload } = useAsync(() => launchHistoryList(limit), [limit]);
  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return loading ? <Skeleton rows={6} className="h-12" /> : null;
  if (!data.length)
    return <Empty icon={<IconClock width={22} height={22} />} title="Sin partidas registradas" description="Cada vez que juegues desde Metta aparecerá aquí." />;
  return (
    <div className="space-y-4">
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>Instancia</th>
              <th>Empezó</th>
              <th className="!text-right">Duración</th>
              <th>Resultado</th>
            </tr>
          </thead>
          <tbody>
            {data.map((r) => (
              <HistoryRow key={r.id} row={r} />
            ))}
          </tbody>
        </table>
      </div>
      {data.length === limit && (
        <div className="text-center">
          <button type="button" className="btn" onClick={() => setLimit((n) => n + 100)}>
            Ver más
          </button>
        </div>
      )}
    </div>
  );
}

function HistoryRow({ row }: { row: LaunchHistoryRow }) {
  const outcome = sessionOutcome(row);
  const seconds = sessionSeconds(row);
  return (
    <tr>
      <td className="font-medium">{row.instanceName ?? "Instancia eliminada"}</td>
      <td className="text-ink-muted" title={new Date(row.startedAt).toLocaleString(locale())}>
        {new Date(row.startedAt).toLocaleString(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
      </td>
      <td className="num !text-right text-ink-muted">{seconds === null ? "—" : formatDuration(seconds)}</td>
      <td>
        <span className={outcome.tone === "live" ? "pill-live" : outcome.tone === "bad" ? "pill pill-bad" : "pill"}>{outcome.text}</span>
      </td>
    </tr>
  );
}
