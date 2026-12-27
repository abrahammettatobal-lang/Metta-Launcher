import { useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { detectBedrock, isWindowsClient, launchBedrock, openBedrockFolder, openStorePage } from "../services/bedrock";
import {
  bedrockBackupDelete,
  bedrockBackupRestore,
  bedrockBackups,
  bedrockImport,
  bedrockWorldBackup,
  bedrockWorldDelete,
  bedrockWorldExport,
  bedrockWorlds,
  importedSummary,
  type BedrockWorld,
} from "../services/bedrock/bedrockWorlds";
import { useAsync } from "../hooks/useAsync";
import type { BedrockFolderKind } from "../types/bedrock";
import { Card } from "../ui/Card";
import { ask } from "../ui/dialogs/ask";
import { Empty } from "../ui/Empty";
import { IconBedrock, IconClock, IconDownload, IconFolder, IconPlay, IconTrash, IconUpload } from "../ui/icons";
import { LoadError, Notice, Skeleton } from "../ui/Status";
import { Tabs } from "../ui/Tabs";
import { Topbar } from "../ui/Topbar";
import { formatBytes, relativeTime } from "../utils/format";
import { tap, toastOk } from "../utils/tap";
import "../styles/hosting.css";
import { t } from "../i18n";

const FOLDERS: { kind: BedrockFolderKind; label: string }[] = [
  { kind: "worlds", label: "Mundos" },
  { kind: "resourcePacks", label: "Texturas" },
  { kind: "behaviorPacks", label: "Complementos" },
  { kind: "skinPacks", label: "Aspectos" },
  { kind: "screenshots", label: "Capturas" },
  { kind: "root", label: "Todos los datos" },
];

export function BedrockPage() {
  if (!isWindowsClient())
    return (
      <>
        <Topbar title="Bedrock" />
        <Empty icon={<IconBedrock width={26} height={26} />} title="Solo disponible en Windows" description="Minecraft Bedrock para ordenador se instala desde Microsoft Store." />
      </>
    );
  return <Windows />;
}

function Windows() {
  const { data: info, error, loading, reload } = useAsync(detectBedrock, []);
  const [tab, setTab] = useState<"worlds" | "backups">("worlds");
  const [busy, setBusy] = useState(false);
  const worlds = useAsync(bedrockWorlds, []);
  const backups = useAsync(bedrockBackups, []);
  const act = (label: string, fn: () => Promise<void>) =>
    tap(label, async () => {
      setBusy(true);
      try {
        await fn();
      } finally {
        setBusy(false);
        void worlds.reload();
        void backups.reload();
      }
    });
  const bring = async () => {
    const picked = await open({ multiple: true, filters: [{ name: "Minecraft Bedrock", extensions: ["mcworld", "mcpack", "mcaddon", "zip"] }] });
    const files = picked ? [picked].flat() : [];
    if (files.length)
      await act("Importar", async () => {
        const done = [];
        for (const f of files) done.push(...(await bedrockImport(f)));
        toastOk("Importado", `${importedSummary(done)}. Aparecerá la próxima vez que abras Minecraft.`);
      });
  };

  const installed = !!info?.installed;
  return (
    <div className="space-y-6">
      <Topbar
        title="Bedrock"
        subtitle={installed ? `Minecraft para Windows ${info.version ?? ""}` : "Tus mundos de Minecraft para Windows."}
        actions={
          <>
            <button type="button" className="btn" disabled={busy} onClick={() => void bring()}>
              <IconUpload width={14} height={14} /> Importar
            </button>
            {installed && (
              <button type="button" className="btn-gold" onClick={() => void tap("Abrir Minecraft Bedrock", launchBedrock)}>
                <IconPlay width={14} height={14} /> Jugar
              </button>
            )}
          </>
        }
      />
      {error && <LoadError message={error} onRetry={() => void reload()} />}
      {info && !installed && (
        <Notice tone="warn">
          <span>{info.diagnostic ?? "Minecraft Bedrock no está instalado."}</span>
          <button type="button" className="btn" onClick={() => void tap("Abrir Microsoft Store", openStorePage)}>
            Abrir la tienda
          </button>
          <button type="button" className="btn-ghost" disabled={loading} onClick={() => void reload()}>
            {loading ? "Buscando…" : "Volver a buscar"}
          </button>
        </Notice>
      )}
      <Tabs
        label="Contenido de Bedrock"
        items={[
          { value: "worlds", label: "Mundos", count: worlds.data?.length },
          { value: "backups", label: "Copias", count: backups.data?.length },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === "worlds" &&
        (worlds.error ? (
          <LoadError message={worlds.error} onRetry={() => void worlds.reload()} />
        ) : !worlds.data ? (
          <Skeleton rows={3} className="h-28" />
        ) : worlds.data.length ? (
          <div className="space-y-3">
            {worlds.data.map((w) => (
              <World key={w.path} world={w} busy={busy} act={act} />
            ))}
          </div>
        ) : (
          <Empty icon={<IconBedrock width={26} height={26} />} title="No hay mundos" description="Crea uno en Minecraft o importa un archivo .mcworld." />
        ))}
      {tab === "backups" &&
        (backups.error ? (
          <LoadError message={backups.error} onRetry={() => void backups.reload()} />
        ) : !backups.data ? (
          <Skeleton rows={2} className="h-16" />
        ) : backups.data.length ? (
          <Card>
            <ul className="rule-list">
              {backups.data.map((b) => (
                <li key={b.fileName}>
                  <div className="min-w-0">
                    <b>{b.world}</b>
                    <p>
                      {relativeTime(b.createdAt)} · {formatBytes(b.sizeBytes)}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      className="btn"
                      disabled={busy}
                      onClick={() =>
                        void act("Restaurar la copia", async () => {
                          await bedrockBackupRestore(b.fileName);
                          toastOk("Mundo recuperado", "Está junto a los demás: el actual no se ha tocado.");
                        })
                      }
                    >
                      Restaurar
                    </button>
                    <button
                      type="button"
                      className="btn-danger"
                      disabled={busy}
                      aria-label={`Borrar la copia de ${b.world}`}
                      onClick={() =>
                        void act("Borrar la copia", async () => {
                          await bedrockBackupDelete(b.fileName);
                          toastOk("Copia en la papelera");
                        })
                      }
                    >
                      <IconTrash width={13} height={13} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ) : (
          <Empty icon={<IconClock width={24} height={24} />} title="Todavía no hay copias" description="Haz una desde cualquier mundo. También se guarda una sola al borrar." />
        ))}
      <Card title="Abrir carpetas">
        <div className="chips">
          {FOLDERS.map((f) => (
            <button key={f.kind} type="button" className="chip" onClick={() => void tap(`Abrir ${f.label}`, () => openBedrockFolder(f.kind))}>
              <IconFolder width={13} height={13} /> {f.label}
            </button>
          ))}
        </div>
      </Card>
    </div>
  );
}

function World({ world: w, busy, act }: { world: BedrockWorld; busy: boolean; act: (label: string, fn: () => Promise<void>) => Promise<unknown> }) {
  const facts = [w.gameMode, w.difficulty, w.version, w.cheats && "con trucos", w.packs > 0 && (w.packs === 1 ? "1 paquete" : `${w.packs} paquetes`), formatBytes(w.sizeBytes)].filter(Boolean);
  const exportTo = async () => {
    const dest = await save({ defaultPath: `${w.name.replace(/[/\\:*?"<>|]/g, "_")}.mcworld`, filters: [{ name: t("Mundo de Bedrock"), extensions: ["mcworld"] }] });
    if (dest)
      await act("Exportar mundo", async () => {
        await bedrockWorldExport(w.path, dest);
        toastOk("Mundo exportado", "Ábrelo en otro equipo o en el móvil para añadirlo a Minecraft.");
      });
  };
  const remove = async () => {
    const yes = await ask.confirm({ title: `¿Borrar «${w.name}»?`, message: "Antes se guarda una copia en la pestaña Copias, por si te arrepientes.", confirmLabel: "Borrar", danger: true });
    if (yes)
      await act("Borrar mundo", async () => {
        await bedrockWorldDelete(w.path);
        toastOk("Mundo borrado", "Tienes una copia guardada.");
      });
  };
  return (
    <article className="glass world">
      <span className="world-icon">{w.icon ? <img src={w.icon} alt="" /> : <IconBedrock width={26} height={26} />}</span>
      <div className="min-w-0 flex-1">
        <h2 translate="no" className="truncate text-[16px] font-semibold">{w.name}</h2>
        <p className="mt-1 text-[12.5px] text-ink-muted">{facts.join(" · ")}</p>
        <p className="mt-1 text-[12.5px] text-ink-faint">
          Jugado {w.lastPlayed ? relativeTime(new Date(w.lastPlayed).toISOString()) : "nunca"}
          {w.seed && (
            <>
              {" · "}
              <button
                type="button"
                className="link"
                title="Copiar semilla"
                onClick={() =>
                  void tap("Copiar semilla", async () => {
                    await navigator.clipboard.writeText(w.seed!);
                    toastOk("Semilla copiada", w.seed!);
                  })
                }
              >
                semilla {w.seed}
              </button>
            </>
          )}
        </p>
        {w.damaged && <Notice tone="bad">Los datos principales de este mundo están dañados. Haz una copia antes de abrirlo.</Notice>}
        <div className="mt-3 flex flex-wrap gap-1">
          <button
            type="button"
            className="btn-ghost"
            disabled={busy}
            onClick={() =>
              void act("Hacer copia", async () => {
                await bedrockWorldBackup(w.path);
                toastOk("Copia creada");
              })
            }
          >
            <IconClock width={13} height={13} /> Hacer copia
          </button>
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => void exportTo()}>
            <IconDownload width={13} height={13} /> Exportar
          </button>
          <button type="button" className="btn-danger ml-auto" disabled={busy} onClick={() => void remove()}>
            <IconTrash width={13} height={13} /> Borrar
          </button>
        </div>
      </div>
    </article>
  );
}
