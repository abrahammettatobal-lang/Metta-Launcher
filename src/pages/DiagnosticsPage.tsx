import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { openPath, openUrl } from "@tauri-apps/plugin-opener";
import { cacheClear, instancesList, launcherCheckUpdate, networkCheck, systemDiagnose, systemMemory } from "../services/bridge";
import { findProblems, javaLabel } from "../services/diagnostics/checks";
import { hideHome, systemReport } from "../services/diagnostics/report";
import { useAsync } from "../hooks/useAsync";
import { Card } from "../ui/Card";
import { cx } from "../ui/cx";
import { IconCheck, IconCopy, IconFolder, IconRefresh, IconWarning } from "../ui/icons";
import { LoadError, Skeleton } from "../ui/Status";
import { Toggle } from "../ui/Toggle";
import { Topbar } from "../ui/Topbar";
import { copyText } from "../utils/copy";
import { formatBytes } from "../utils/format";
import { tap, toastOk } from "../utils/tap";

const SYSTEMS: Record<string, string> = { linux: "Linux", windows: "Windows", macos: "macOS" };

export function DiagnosticsPage() {
  const system = useAsync(systemDiagnose, []);
  const memory = useAsync(systemMemory, []);
  const network = useAsync(networkCheck, []);
  const update = useAsync(launcherCheckUpdate, []);
  const [includeLogs, setIncludeLogs] = useState(false);
  const diag = system.data;
  const busy = system.loading || network.loading;
  const problems = useMemo(() => (diag ? findProblems({ diag, net: network.data, memoryMb: memory.data }) : []), [diag, network.data, memory.data]);
  const refresh = () => Promise.all([system.reload(), network.reload(), update.reload()]);
  const report = () =>
    tap("Copiar informe", async () => {
      if (!diag) return;
      const text = systemReport(diag, network.data ?? [], memory.data, (await instancesList()).length);
      await copyText(text, "Informe copiado. No incluye tu nombre ni tus cuentas");
    });
  const clean = () =>
    tap("Limpiar caché", async () => {
      const r = await cacheClear(includeLogs);
      toastOk("Caché limpiada", r.removedFiles ? `${r.removedFiles} archivos · ${formatBytes(r.freedBytes)}` : "No había nada que limpiar.");
    });
  return (
    <div className="space-y-6">
      <Topbar
        title="Diagnóstico"
        subtitle="Comprueba que todo está listo para jugar y, si algo falla, cómo arreglarlo."
        actions={
          <>
            <button type="button" className="btn" disabled={busy} onClick={() => void refresh()}>
              <IconRefresh width={14} height={14} /> {busy ? "Comprobando…" : "Comprobar"}
            </button>
            <button type="button" className="btn" disabled={!diag} onClick={() => void report()}>
              <IconCopy width={14} height={14} /> Copiar informe
            </button>
          </>
        }
      />

      {system.error && <LoadError message={system.error} onRetry={() => void system.reload()} />}
      {diag && (
        <section className="checkup" aria-live="polite">
          {problems.map((p) => (
            <article key={p.title} className={p.level}>
              <IconWarning width={19} height={19} />
              <div>
                <h2>{p.title}</h2>
                <p>{p.detail}</p>
              </div>
              {p.to && (
                <Link className="btn" to={p.to.path}>
                  {p.to.label}
                </Link>
              )}
            </article>
          ))}
          {!problems.length && (
            <article className="good">
              <IconCheck width={19} height={19} />
              <div>
                <h2>{network.loading ? "Tu equipo está listo" : "Todo está bien"}</h2>
                <p>{network.loading ? "Comprobando la conexión…" : "Tu equipo y los servicios que usa el launcher funcionan."}</p>
              </div>
            </article>
          )}
          {update.data?.updateAvailable && (
            <article className="good">
              <IconRefresh width={19} height={19} />
              <div>
                <h2>Hay una versión nueva: {update.data.latestVersion}</h2>
                <p>Tienes la {update.data.currentVersion}.</p>
              </div>
              {update.data.releaseUrl && (
                <button type="button" className="btn" onClick={() => void openUrl(update.data!.releaseUrl!)}>
                  Ver novedades
                </button>
              )}
            </article>
          )}
        </section>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card title="Conexión">
          {network.error ? (
            <LoadError message={network.error} onRetry={() => void network.reload()} />
          ) : !network.data ? (
            <Skeleton rows={4} className="h-9" />
          ) : (
            <ul className="rule-list net-list">
              {network.data.map((e) => (
                <li key={e.name} title={e.url}>
                  <span>
                    <i className={cx(e.ok ? "up" : "down")} aria-hidden />
                    {e.name}
                  </span>
                  <small>{e.ok ? `${e.latencyMs} ms` : e.error}</small>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Tu equipo">
          {!diag ? (
            <Skeleton rows={4} className="h-9" />
          ) : (
            <dl className="facts">
              <Fact label="Launcher" value={`${diag.launcherVersion}${update.data?.latestVersion && !update.data.updateAvailable ? " · al día" : ""}`} />
              <Fact label="Sistema" value={`${SYSTEMS[diag.os] ?? diag.os} · ${diag.arch}`} />
              <Fact label="Memoria" value={memory.data ? formatBytes(memory.data * 1024 * 1024) : "Desconocida"} />
              {diag.freeBytes !== null && <Fact label="Espacio libre" value={formatBytes(diag.freeBytes)} />}
              <Fact label="Carpeta" value={hideHome(diag.launcherRoot)} onOpen={() => void tap("Abrir carpeta", () => openPath(diag.launcherRoot))} />
              <Fact label="Java" value={diag.javaCandidates.length ? diag.javaCandidates.map((j) => `${javaLabel(j.version)} · ${hideHome(j.path)}`).join("\n") : "Se descarga solo al jugar"} />
            </dl>
          )}
        </Card>
      </div>

      <Card title="Mantenimiento">
        <ul className="rule-list">
          <li>
            <div>
              <b>Limpiar la caché</b>
              <p>Borra descargas a medias y archivos temporales. No toca tus instancias ni tus mundos.</p>
            </div>
            <button type="button" className="btn" onClick={() => void clean()}>
              Limpiar
            </button>
          </li>
          <li>
            <div>
              <b>Incluir registros antiguos</b>
              <p>Los de hace más de 30 días.</p>
            </div>
            <Toggle label="Incluir registros antiguos" checked={includeLogs} onChange={setIncludeLogs} />
          </li>
        </ul>
      </Card>
    </div>
  );
}

function Fact({ label, value, onOpen }: { label: string; value: string; onOpen?: () => void }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {value}
        {onOpen && (
          <button type="button" className="btn-ghost !p-1.5" aria-label={`Abrir ${label.toLowerCase()}`} title="Abrir" onClick={onOpen}>
            <IconFolder width={14} height={14} />
          </button>
        )}
      </dd>
    </div>
  );
}
