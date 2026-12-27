import { useState } from "react";
import type { InstanceRow } from "../../services/bridge";
import { modrinthInstall, type ContentKind, type UpdateInfo } from "../../services/api/content";
import { errorText } from "../../hooks/useAsync";
import { ContentIcon } from "../../pages/ExplorePage";
import { Modal } from "../../ui/dialogs/Modal";
import { Markdown } from "../../ui/markdown/Markdown";
import { IconCheck } from "../../ui/icons";
import { relativeTime } from "../../utils/format";
import { releaseLabel } from "./ProjectDialog";

type State = "working" | "done" | { error: string };

/** Lista de actualizaciones: se eligen, se leen los cambios y se instalan una a una. */
export function UpdatesDialog({
  updates,
  instance,
  kind,
  onClose,
}: {
  updates: UpdateInfo[];
  instance: InstanceRow;
  kind: ContentKind;
  onClose: () => void;
}) {
  // Las versiones de prueba no se marcan solas.
  const [chosen, setChosen] = useState(() => new Set(updates.filter((u) => u.newVersion.versionType === "release").map((u) => u.fileName)));
  const [states, setStates] = useState<Record<string, State>>({});
  const [busy, setBusy] = useState(false);
  const pending = updates.filter((u) => chosen.has(u.fileName) && states[u.fileName] !== "done");

  const install = async () => {
    setBusy(true);
    for (const u of pending) {
      setStates((s) => ({ ...s, [u.fileName]: "working" }));
      try {
        // Un mod desactivado se actualiza y sigue desactivado.
        await modrinthInstall({
          instancePath: instance.instancePath,
          kind,
          versionId: u.newVersion.id,
          loader: kind === "mod" ? instance.loaderType : null,
          gameVersion: instance.minecraftVersion,
        });
        setStates((s) => ({ ...s, [u.fileName]: "done" }));
      } catch (e) {
        setStates((s) => ({ ...s, [u.fileName]: { error: errorText(e) } }));
      }
    }
    setBusy(false);
  };

  return (
    <Modal
      size="lg"
      title={updates.length === 1 ? "1 actualización" : `${updates.length} actualizaciones`}
      description={`Para «${instance.name}». Las versiones anteriores van a la papelera.`}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cerrar
          </button>
          <button type="button" className="btn-gold" disabled={busy || !pending.length} onClick={() => void install()}>
            {busy ? "Actualizando…" : `Actualizar ${pending.length}`}
          </button>
        </>
      }
    >
      <div className="space-y-2">
        {updates.map((u) => {
          const state = states[u.fileName];
          return (
            <details key={u.fileName} className="version-row">
              <summary>
                <input
                  type="checkbox"
                  checked={chosen.has(u.fileName)}
                  disabled={busy || state === "done"}
                  aria-label={`Actualizar ${u.title}`}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) =>
                    setChosen((prev) => {
                      const next = new Set(prev);
                      if (e.target.checked) next.add(u.fileName);
                      else next.delete(u.fileName);
                      return next;
                    })
                  }
                />
                <ContentIcon url={u.iconUrl} size={36} />
                <span className="min-w-0 flex-1">
                  <b translate="no" className="block truncate">{u.title}</b>
                  <small className="block truncate">
                    {u.currentVersion} → {u.newVersion.versionNumber} · {relativeTime(u.newVersion.datePublished)}
                    {u.newVersion.versionType !== "release" && ` · ${releaseLabel[u.newVersion.versionType]}`}
                  </small>
                  {typeof state === "object" && <small className="block text-red-300">{state.error}</small>}
                </span>
                {state === "working" && <small>Instalando…</small>}
                {state === "done" && (
                  <span className="pill-live">
                    <IconCheck width={11} height={11} /> Listo
                  </span>
                )}
              </summary>
              <div className="version-notes">
                {u.newVersion.changelog?.trim() ? <Markdown source={u.newVersion.changelog} /> : <p className="text-ink-faint">Sin notas de la versión.</p>}
              </div>
            </details>
          );
        })}
      </div>
    </Modal>
  );
}
