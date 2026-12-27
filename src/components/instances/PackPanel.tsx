import { useMemo, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { modrinthSearch, modrinthVersions, type ProjectVersion, type SearchHit } from "../../services/api/content";
import { packLink, packPlan, packState, type PackPlan } from "../../services/api/packUpdate";
import type { InstanceRow } from "../../services/bridge";
import { changePackVersion, downloadPack, newerVersion, planGroups, planWarnings } from "../../services/content/packUpdate";
import { errorText, useAsync, useDebounced } from "../../hooks/useAsync";
import { Card } from "../../ui/Card";
import { cx } from "../../ui/cx";
import { Field } from "../../ui/Field";
import { LoadError, Notice, Skeleton } from "../../ui/Status";
import { formatBytes, relativeTime } from "../../utils/format";
import { tap, toastOk } from "../../utils/tap";
import { Markdown } from "../../ui/markdown/Markdown";
import { t } from "../../i18n";

interface Props {
  row: InstanceRow;
  locked: boolean;
  dirty: boolean;
  onChanged: () => Promise<void>;
}

const CHANNEL = { release: "", beta: "Beta", alpha: "Alfa" } as const;

/** Versión del modpack instalado: ver las demás y cambiar a una de ellas. */
export function PackPanel({ row, locked, dirty, onChanged }: Props) {
  const { data, error, loading, reload } = useAsync(async () => ({ state: await packState(row.instancePath) }), [row.instancePath]);
  const [step, setStep] = useState("");
  const [ready, setReady] = useState<{ version: ProjectVersion | null; file: string; plan: PackPlan } | null>(null);
  const [backup, setBackup] = useState(true);
  const blocked = locked || dirty || step !== "";
  const state = data?.state ?? null;
  const next = useMemo(() => (state ? newerVersion(state.versions, state.installed.versionId) : null), [state]);

  const work = (label: string, run: () => Promise<void>) => void tap(label, run).finally(() => setStep(""));
  const prepare = (version: ProjectVersion) =>
    work("Preparar la actualización", async () => {
      setStep("Descargando la lista de cambios…");
      const file = await downloadPack(version.id);
      setStep("Comparando con lo que tienes…");
      setReady({ version, file, plan: await packPlan(row.instancePath, file) });
    });
  const fromFile = () =>
    work("Abrir el modpack", async () => {
      const file = await open({ multiple: false, filters: [{ name: t("Modpack de Modrinth"), extensions: ["mrpack"] }] });
      if (typeof file !== "string") return;
      setStep("Comparando con lo que tienes…");
      setReady({ version: null, file, plan: await packPlan(row.instancePath, file) });
    });
  const go = () =>
    ready &&
    work("Actualizar el modpack", async () => {
      await changePackVersion(row.id, ready.file, backup, setStep);
      toastOk("Modpack actualizado", `${ready.plan.pack.name} ${ready.plan.pack.versionId}`);
      setReady(null);
      await onChanged();
      await reload();
    });

  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return loading ? <Skeleton rows={3} className="h-28" /> : null;
  if (!state) return <LinkPack row={row} onLinked={() => void reload()} />;
  const groups = ready ? planGroups(ready.plan) : [];
  return (
    <div className="space-y-4">
      {locked && <Notice tone="warn">Cierra el juego antes de cambiar de versión.</Notice>}
      {dirty && <Notice tone="warn">Guarda primero los cambios de las otras pestañas.</Notice>}
      <Card
        title={state.installed.name}
        action={
          <button type="button" className="btn-ghost" disabled={blocked} onClick={fromFile}>
            Actualizar desde un archivo
          </button>
        }
      >
        <p className="text-[13px] text-ink-muted">
          Tienes la versión {state.installed.version}.{" "}
          {step || (next ? `${next.gameVersions.includes(row.minecraftVersion) ? "Hay una más nueva" : `Es la última para Minecraft ${row.minecraftVersion}. Hay otra para ${next.gameVersions.join(", ")}`}: ${next.versionNumber}, de ${relativeTime(next.datePublished)}.` : state.versions.length ? "Es la más nueva." : "Modrinth no conoce este modpack, así que solo se puede actualizar con su archivo.")}
        </p>
        {next && !ready && (
          <button type="button" className="btn-gold mt-4" disabled={blocked} onClick={() => prepare(next)}>
            Ver qué cambia en la {next.versionNumber}
          </button>
        )}
      </Card>
      {ready && (
        <Card title={`Cambiar a la ${ready.version?.versionNumber ?? ready.plan.pack.versionId}`}>
          {groups.length ? (
            <div className="space-y-1">
              {groups.map((g) => (
                <details key={g.action} className="pack-group">
                  <summary>{g.text}</summary>
                  <ul>
                    {g.paths.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </details>
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-ink-muted">Los archivos son los mismos que ya tienes.</p>
          )}
          <p className="mt-3 text-[13px] text-ink-muted">
            {ready.plan.downloadBytes > 0 && `Se descargan ${formatBytes(ready.plan.downloadBytes)}. `}
            Tus mundos, los mods que añadiste y los ajustes que cambiaste se quedan. Lo que se quita va a la papelera.
          </p>
          {planWarnings(row, ready.plan).map((w) => (
            <div key={w} className="mt-3">
              <Notice tone="warn">{w}</Notice>
            </div>
          ))}
          <label className="my-4 flex items-center gap-3 text-[13px]">
            <input type="checkbox" checked={backup} disabled={blocked} onChange={(e) => setBackup(e.target.checked)} />
            Hacer antes una copia de la instancia
          </label>
          <div className="flex gap-2">
            <button type="button" className="btn-gold" disabled={blocked} onClick={go}>
              {step || "Cambiar de versión"}
            </button>
            <button type="button" className="btn" disabled={step !== ""} onClick={() => setReady(null)}>
              Cancelar
            </button>
          </div>
        </Card>
      )}
      {state.versions.length > 0 && (
        <Card title="Todas las versiones">
          <ul className="pack-versions">
            {state.versions.map((v) => {
              const mine = v.id === state.installed.versionId;
              return (
                <li key={v.id}>
                  <details>
                    <summary>
                      <b>{v.versionNumber}</b>
                      <span>{[`Minecraft ${v.gameVersions.join(", ")}`, relativeTime(v.datePublished), CHANNEL[v.versionType]].filter(Boolean).join(" · ")}</span>
                    </summary>
                    <div>{v.changelog?.trim() ? <Markdown source={v.changelog} /> : <p className="text-ink-faint">Sin notas de la versión.</p>}</div>
                  </details>
                  <button type="button" className={cx("btn", mine && "invisible")} disabled={blocked} aria-label={`Cambiar a la ${v.versionNumber}`} onClick={() => prepare(v)}>
                    Cambiar
                  </button>
                  {mine && <em>La que tienes</em>}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}

/** Para las instancias de antes: se busca el modpack y la versión de la que salieron. */
function LinkPack({ row, onLinked }: { row: InstanceRow; onLinked: () => void }) {
  const [text, setText] = useState("");
  const query = useDebounced(text.trim(), 350);
  const [hit, setHit] = useState<SearchHit | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const { data: hits } = useAsync(
    async () => (query ? (await modrinthSearch({ query, projectType: "modpack", limit: 6, offset: 0 })).hits : []),
    [query],
  );
  const { data: versions, loading } = useAsync(async () => (hit ? modrinthVersions(hit.projectId) : []), [hit]);
  const link = async (v: ProjectVersion) => {
    setBusy(true);
    setFailure("");
    try {
      await packLink(row.instancePath, await downloadPack(v.id));
      toastOk("Modpack reconocido", "Ya se puede actualizar desde aquí.");
      onLinked();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="¿Esta instancia viene de un modpack?">
      <p className="mb-4 max-w-[64ch] text-[13px] text-ink-muted">
        Los modpacks de Modrinth que instales a partir de ahora se reconocen solos. Si instalaste este antes, dile al launcher cuál es para poder actualizarlo. No se cambia ningún archivo.
      </p>
      {!hit ? (
        <>
          <Field label="Nombre del modpack" type="search" placeholder="Fabulously Optimized, Cobblemon…" value={text} onChange={(e) => setText(e.target.value)} />
          <ul className="pack-versions mt-3">
            {hits?.map((h) => (
              <li key={h.projectId}>
                <span className="min-w-0 flex-1">
                  <b translate="no">{h.title}</b>
                  <span translate="no" className="truncate">{h.description}</span>
                </span>
                <button type="button" className="btn" aria-label={`Es ${h.title}`} onClick={() => setHit(h)}>
                  Es este
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <p className="mb-2 text-[13.5px]">
            ¿Qué versión de <b translate="no">{hit.title}</b> instalaste?{" "}
            <button type="button" className="link" disabled={busy} onClick={() => setHit(null)}>
              Buscar otro
            </button>
          </p>
          {loading && <Skeleton rows={3} className="h-12" />}
          <ul className="pack-versions">
            {[...(versions ?? [])]
              // Primero las de su misma versión del juego.
              .sort((a, b) => Number(b.gameVersions.includes(row.minecraftVersion)) - Number(a.gameVersions.includes(row.minecraftVersion)))
              .slice(0, 30)
              .map((v) => (
                <li key={v.id}>
                  <span className="min-w-0 flex-1">
                    <b>{v.versionNumber}</b>
                    <span>{`Minecraft ${v.gameVersions.join(", ")} · ${relativeTime(v.datePublished)}`}</span>
                  </span>
                  <button type="button" className="btn" disabled={busy} aria-label={`Instalé la ${v.versionNumber}`} onClick={() => void link(v)}>
                    Esta
                  </button>
                </li>
              ))}
          </ul>
        </>
      )}
      {failure && <Notice tone="bad">{failure}</Notice>}
    </Card>
  );
}
