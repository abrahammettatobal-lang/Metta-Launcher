import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  hostAddonAdd,
  hostAddonEnable,
  hostAddonInstall,
  hostAddonRemove,
  hostAddons,
  hostAddonUpdates,
  type Addon,
  type HostInfo,
} from "../../services/api/hosting";
import { modrinthSearch, type InstallReport } from "../../services/api/content";
import { useAsync, useDebounced } from "../../hooks/useAsync";
import { Card } from "../../ui/Card";
import { IconPuzzle, IconTrash, IconUpload } from "../../ui/icons";
import { LoadError, Notice, Skeleton } from "../../ui/Status";
import { Toggle } from "../../ui/Toggle";
import { compactNumber, formatBytes } from "../../utils/format";
import { tap, toastOk, toastWarn } from "../../utils/tap";

const PAGE = 12;

/** Plugins en Paper; mods en Fabric, Forge y NeoForge: buscar, instalar, actualizar y quitar. */
export function AddonsTab({ host }: { host: HostInfo }) {
  const plugin = host.kind === "paper";
  const one = plugin ? "plugin" : "mod";
  const many = plugin ? "plugins" : "mods";
  const off = host.state.phase === "off";
  const installed = useAsync(() => hostAddons(host.id), [host.id, host.state.phase]);
  const updates = useAsync(() => hostAddonUpdates(host.id).catch(() => []), [host.id]);
  const [busy, setBusy] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const query = useDebounced(text.trim(), 350);
  const found = useAsync(
    () => modrinthSearch({ query, projectType: one, gameVersion: host.version, loader: host.kind, sort: query ? "relevance" : "downloads", limit, forServer: true }),
    [query, limit, host.version, host.kind],
  );

  const act = (key: string, label: string, fn: () => Promise<void>) =>
    tap(label, async () => {
      setBusy(key);
      try {
        await fn();
      } finally {
        setBusy(null);
        void installed.reload();
      }
    });
  const report = (r: InstallReport) => {
    const extra = r.installed.filter((i) => i.dependency).map((i) => i.title);
    const main = r.installed.find((i) => !i.dependency)?.title ?? r.skipped[0];
    if (r.installed.length) toastOk(`${main} instalado`, extra.length ? `También hacía falta: ${extra.join(", ")}.` : "Se cargará al encender el servidor.");
    if (r.warnings.length) toastWarn("Ten en cuenta", r.warnings.join(" "));
  };
  const install = (projectId: string, versionId: string | null = null) => act(projectId, `Instalar ${one}`, async () => report(await hostAddonInstall(host.id, projectId, versionId)));
  const updateAll = () =>
    act("updates", "Actualizar", async () => {
      const list = updates.data ?? [];
      for (const u of list) await hostAddonInstall(host.id, u.projectId, u.newVersion.id);
      toastOk(list.length === 1 ? `${list[0].title} actualizado` : `${list.length} ${many} actualizados`);
      await updates.reload();
    });
  const add = async () => {
    const picked = await open({ multiple: true, filters: [{ name: plugin ? "Plugins" : "Mods", extensions: ["jar"] }] });
    const files = picked ? [picked].flat() : [];
    if (files.length)
      await act("file", "Añadir archivo", async () => {
        for (const f of files) await hostAddonAdd(host.id, f);
        toastOk(files.length === 1 ? "Archivo añadido" : `${files.length} archivos añadidos`);
      });
  };
  const have = new Set(installed.data?.map((a) => a.projectId).filter(Boolean));
  const pending = updates.data?.length ?? 0;

  return (
    <div className="space-y-6">
      {!off && <Notice>Apaga el servidor para instalar, activar o quitar {many}: solo se cargan al encenderlo.</Notice>}
      <Card
        title="Instalados"
        action={
          <div className="flex gap-2">
            {pending > 0 && (
              <button type="button" className="btn-gold" disabled={!off || !!busy} onClick={() => void updateAll()}>
                {busy === "updates" ? "Actualizando…" : pending === 1 ? "Actualizar 1" : `Actualizar ${pending}`}
              </button>
            )}
            <button type="button" className="btn" disabled={!!busy} onClick={() => void add()}>
              <IconUpload width={13} height={13} /> Añadir archivo
            </button>
          </div>
        }
      >
        {installed.error && <LoadError message={installed.error} onRetry={() => void installed.reload()} />}
        {!installed.data && !installed.error && <Skeleton rows={2} className="h-12" />}
        {installed.data?.length === 0 && <p className="text-[13px] text-ink-muted">Este servidor todavía no tiene {many}. Elige alguno de abajo.</p>}
        <ul className="rule-list">
          {installed.data?.map((a) => (
            <Installed
              key={a.fileName}
              addon={a}
              locked={!off || !!busy}
              onToggle={(on) => void act(a.fileName, on ? "Activar" : "Desactivar", () => hostAddonEnable(host.id, a.fileName, on))}
              onRemove={() =>
                void act(a.fileName, "Quitar", async () => {
                  await hostAddonRemove(host.id, a.fileName);
                  toastOk(`${a.title} quitado`, "Está en la papelera. Sus ajustes se conservan.");
                })
              }
            />
          ))}
        </ul>
      </Card>
      <Card title={query ? "Resultados" : `Los ${many} más usados`}>
        <input
          className="field mb-3"
          type="search"
          placeholder={plugin ? "Buscar: protección, economía, mapa web…" : "Buscar: rendimiento, mapa, comandos…"}
          aria-label={`Buscar ${many}`}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setLimit(PAGE);
          }}
        />
        {found.error && <LoadError message={found.error} onRetry={() => void found.reload()} />}
        {!found.data && !found.error && <Skeleton rows={4} className="h-14" />}
        {found.data?.hits.length === 0 && <p className="text-[13px] text-ink-muted">No hay {many} con ese nombre para Minecraft {host.version}.</p>}
        <ul className="rule-list">
          {found.data?.hits.map((h) => (
            <li key={h.projectId}>
              <Icon url={h.iconUrl} />
              <div className="min-w-0 flex-1">
                <b translate="no">{h.title}</b>
                <p translate="no" className="line-clamp-2">{h.description}</p>
                <p>
                  {h.author} · {compactNumber(h.downloads)} descargas
                </p>
              </div>
              {have.has(h.projectId) ? (
                <span className="shrink-0 text-[13px] text-ink-faint">Instalado</span>
              ) : (
                <button type="button" className="btn shrink-0" disabled={!off || !!busy} aria-label={`Instalar ${h.title}`} onClick={() => void install(h.projectId)}>
                  {busy === h.projectId ? "Instalando…" : "Instalar"}
                </button>
              )}
            </li>
          ))}
        </ul>
        {found.data && found.data.totalHits > found.data.hits.length && limit < 96 && (
          <button type="button" className="btn-ghost mt-2" onClick={() => setLimit(limit + PAGE)}>
            Ver más
          </button>
        )}
      </Card>
    </div>
  );
}

function Icon({ url }: { url: string | null }) {
  return <span className="addon-icon">{url ? <img src={url} alt="" loading="lazy" /> : <IconPuzzle width={18} height={18} />}</span>;
}

function Installed({ addon: a, locked, onToggle, onRemove }: { addon: Addon; locked: boolean; onToggle: (on: boolean) => void; onRemove: () => void }) {
  return (
    <li>
      <Icon url={a.iconUrl} />
      <div className="min-w-0 flex-1">
        <b translate="no">{a.title}</b>
        {a.description && <p translate="no" className="line-clamp-1">{a.description}</p>}
        <p>{[a.version, formatBytes(a.sizeBytes), !a.enabled && "desactivado"].filter(Boolean).join(" · ")}</p>
      </div>
      <fieldset disabled={locked} className="flex shrink-0 items-center gap-2">
        <Toggle label={`Activar ${a.title}`} checked={a.enabled} onChange={onToggle} />
        <button type="button" className="btn-danger" aria-label={`Quitar ${a.title}`} title="Quitar" onClick={onRemove}>
          <IconTrash width={13} height={13} />
        </button>
      </fieldset>
    </li>
  );
}
