import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  modrinthInstall,
  modrinthProject,
  modrinthVersions,
  type ContentKind,
  type InstallReport,
  type ProjectType,
  type ProjectVersion,
} from "../../services/api/content";
import type { InstanceRow } from "../../services/bridge";
import { installModrinthPack } from "../../services/content/modpackInstall";
import { errorText, useAsync } from "../../hooks/useAsync";
import { ContentIcon } from "../../pages/ExplorePage";
import { Modal } from "../../ui/dialogs/Modal";
import { ask } from "../../ui/dialogs/ask";
import { Markdown } from "../../ui/markdown/Markdown";
import { LoadError, Notice, Skeleton } from "../../ui/Status";
import { Tabs } from "../../ui/Tabs";
import { IconDownload, IconLink } from "../../ui/icons";
import { compactNumber, formatBytes, loaderLabel, relativeTime } from "../../utils/format";
import { tap, toastOk, toastWarn } from "../../utils/tap";
import { categoryLabel } from "../../services/content/categories";

interface Props {
  projectId: string;
  type: ProjectType;
  instance: InstanceRow | null;
  installed: boolean;
  onClose: () => void;
  onInstalled: () => void;
}

type Tab = "info" | "versions" | "gallery";

export const releaseLabel = { release: "Estable", beta: "Beta", alpha: "Alfa" } as const;

/** Resumen de una instalación para el aviso. */
export function reportInstall(report: InstallReport) {
  const main = report.installed.filter((f) => !f.dependency);
  const deps = report.installed.length - main.length;
  const title = main.length ? `${main.map((f) => f.title).join(", ")} instalado` : "Ya lo tenías instalado";
  toastOk(title, deps ? `Con ${deps} ${deps === 1 ? "dependencia" : "dependencias"}.` : undefined);
  if (report.warnings.length) toastWarn("Revisa esto", report.warnings.join("\n"));
}

export function ProjectDialog({ projectId, type, instance, installed, onClose, onInstalled }: Props) {
  const nav = useNavigate();
  const [tab, setTab] = useState<Tab>("info");
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState("");
  const [failure, setFailure] = useState("");
  const [allVersions, setAllVersions] = useState(false);
  const project = useAsync(() => modrinthProject(projectId), [projectId]);
  const loader = type === "mod" ? instance?.loaderType : undefined;
  const mc = type === "modpack" ? undefined : instance?.minecraftVersion;
  const versions = useAsync(
    () => modrinthVersions(projectId, allVersions ? null : loader, allVersions ? null : mc),
    [projectId, loader, mc, allVersions],
  );
  const best = useMemo(
    () => versions.data?.find((v) => v.versionType === "release") ?? versions.data?.[0],
    [versions.data],
  );
  const canInstall = type === "modpack" || (instance !== null && !(type === "mod" && instance.loaderType === "vanilla"));

  const install = async (v: ProjectVersion) => {
    if (busy) return;
    setFailure("");
    if (type === "modpack") {
      const name = await ask.text({
        title: "Instalar modpack",
        message: "Se crea una instancia nueva con su versión y su loader.",
        label: "Nombre de la instancia",
        initial: project.data?.title ?? v.name,
        confirmLabel: "Instalar",
      });
      if (!name) return;
      setBusy(v.id);
      try {
        const row = await installModrinthPack({ versionId: v.id }, name, setProgress);
        toastOk("Modpack instalado", row.name);
        onClose();
        nav("/instances");
      } catch (e) {
        setFailure(errorText(e));
      } finally {
        setBusy(null);
        setProgress("");
      }
      return;
    }
    if (!instance) return;
    const wrongVersion = mc && !v.gameVersions.includes(mc);
    const wrongLoader = loader && !v.loaders.includes(loader);
    if (wrongVersion || wrongLoader) {
      const yes = await ask.confirm({
        title: "Esta versión no es para tu instancia",
        message: `Es para ${v.loaders.map((l) => loaderLabel(l)).join(", ")} ${v.gameVersions.join(", ")}. Es probable que el juego no arranque.`,
        confirmLabel: "Instalar igualmente",
        danger: true,
      });
      if (!yes) return;
    }
    setBusy(v.id);
    try {
      reportInstall(
        await modrinthInstall({
          instancePath: instance.instancePath,
          kind: type as ContentKind,
          versionId: v.id,
          loader,
          gameVersion: mc,
        }),
      );
      onInstalled();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const p = project.data;
  const links = p
    ? [
        ["Modrinth", `https://modrinth.com/project/${encodeURIComponent(p.slug ?? p.id)}`],
        ["Código", p.sourceUrl],
        ["Errores", p.issuesUrl],
        ["Wiki", p.wikiUrl],
        ["Discord", p.discordUrl],
      ].filter((l): l is [string, string] => !!l[1])
    : [];

  return (
    <Modal
      size="lg"
      title={p?.title ?? "Cargando…"}
      description={p?.description}
      busy={busy !== null}
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto min-w-0 truncate text-[12.5px] text-ink-faint">
            {progress || (type === "modpack" ? "Se instala como instancia nueva" : instance ? `Se instala en «${instance.name}»` : "Crea una instancia para instalarlo")}
          </span>
          <button
            type="button"
            className="btn-gold"
            disabled={!best || !canInstall || busy !== null || allVersions}
            onClick={() => best && void install(best)}
          >
            <IconDownload width={14} height={14} />
            {busy ? "Instalando…" : installed ? "Reinstalar o actualizar" : "Instalar"}
          </button>
        </>
      }
    >
      {project.error && <LoadError message={project.error} onRetry={() => void project.reload()} />}
      {failure && (
        <Notice tone="bad">
          <span className="whitespace-pre-line">{failure}</span>
        </Notice>
      )}
      {!p && project.loading && <Skeleton rows={4} />}
      {p && (
        <div className="space-y-5">
          <div className="project-head">
            <ContentIcon url={p.iconUrl} size={72} />
            <div className="project-facts">
              <span>
                <b>{compactNumber(p.downloads)}</b> descargas
              </span>
              <span>
                <b>{compactNumber(p.followers)}</b> seguidores
              </span>
              <span>Actualizado {relativeTime(p.updated)}</span>
              <span className="w-full">{p.categories.map(categoryLabel).join(" · ")}</span>
              <span className="flex w-full flex-wrap gap-1">
                {links.map(([label, url]) => (
                  <button key={label} type="button" className="chip" onClick={() => void tap("Abrir enlace", () => openUrl(url))}>
                    <IconLink width={12} height={12} /> {label}
                  </button>
                ))}
              </span>
            </div>
          </div>
          <Tabs<Tab>
            label="Ficha"
            value={tab}
            onChange={setTab}
            items={[
              { value: "info", label: "Descripción" },
              { value: "versions", label: "Versiones", count: versions.data?.length },
              ...(p.gallery.length ? [{ value: "gallery" as const, label: "Imágenes", count: p.gallery.length }] : []),
            ]}
          />
          {tab === "info" && <Markdown source={p.body || p.description} />}
          {tab === "gallery" && (
            <div className="gallery">
              {p.gallery.map((g) => (
                <figure key={g.url}>
                  <img src={g.url} alt={g.title ?? ""} loading="lazy" referrerPolicy="no-referrer" />
                  {g.title && <figcaption translate="no">{g.title}</figcaption>}
                </figure>
              ))}
            </div>
          )}
          {tab === "versions" && (
            <div className="space-y-3">
              {mc && (
                <label className="flex items-center gap-2 text-[13px] text-ink-muted">
                  <input type="checkbox" checked={allVersions} onChange={(e) => setAllVersions(e.target.checked)} />
                  Mostrar también las que no son compatibles
                </label>
              )}
              {versions.error && <LoadError message={versions.error} onRetry={() => void versions.reload()} />}
              {!versions.data && versions.loading && <Skeleton rows={3} className="h-14" />}
              {versions.data?.length === 0 && (
                <Notice tone="warn">
                  No hay ninguna versión para {loader ? loaderLabel(loader) + " " : ""}
                  {mc}.
                </Notice>
              )}
              {versions.data?.slice(0, 80).map((v) => (
                <VersionRow key={v.id} version={v} busy={busy} disabled={!canInstall} onInstall={() => void install(v)} />
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function VersionRow({
  version: v,
  busy,
  disabled,
  onInstall,
}: {
  version: ProjectVersion;
  busy: string | null;
  disabled: boolean;
  onInstall: () => void;
}) {
  const size = v.files.find((f) => f.primary)?.size ?? v.files[0]?.size ?? 0;
  const mc = v.gameVersions.length > 3 ? `${v.gameVersions[0]} … ${v.gameVersions.at(-1)}` : v.gameVersions.join(", ");
  return (
    <details className="version-row">
      <summary>
        <span className={"dot dot-" + v.versionType} title={releaseLabel[v.versionType]} />
        <span className="min-w-0 flex-1">
          <b className="block truncate">{v.versionNumber}</b>
          <small className="block truncate">
            {v.loaders.map((l) => loaderLabel(l)).join(", ")} · {mc} · {relativeTime(v.datePublished)} · {formatBytes(size)}
          </small>
        </span>
        <button
          type="button"
          className="btn"
          disabled={disabled || busy !== null}
          onClick={(e) => {
            e.preventDefault();
            onInstall();
          }}
        >
          {busy === v.id ? "Instalando…" : "Instalar"}
        </button>
      </summary>
      <div className="version-notes">
        {v.changelog?.trim() ? <Markdown source={v.changelog} /> : <p className="text-ink-faint">Sin notas de la versión.</p>}
      </div>
    </details>
  );
}
