import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { openPath } from "@tauri-apps/plugin-opener";
import {
  hostBackupCreate,
  hostBackupDelete,
  hostBackupRestore,
  hostBackups,
  hostModsCopy,
  hostWorldBring,
  hostWorldReset,
  hostWorldTake,
  type HostInfo,
} from "../../services/api/hosting";
import { worldsList } from "../../services/api/worlds";
import type { InstanceRow } from "../../services/bridge";
import { mapLink } from "../../services/map/link";
import { KIND_NAMES, modsSummary, usesMods } from "../../services/hosting/hostActions";
import { refreshHosts } from "../../services/hosting/hostStore";
import { useAsync } from "../../hooks/useAsync";
import { PlayerDialog } from "../player/PlayerDialog";
import { ask } from "../../ui/dialogs/ask";
import { Card } from "../../ui/Card";
import { LoadError, Notice } from "../../ui/Status";
import { formatBytes, relativeTime } from "../../utils/format";
import { tap, toastOk, toastWarn } from "../../utils/tap";

export function WorldTab({ host, rows }: { host: HostInfo; rows: InstanceRow[] }) {
  const navigate = useNavigate();
  const off = host.state.phase === "off";
  const { data: backups, error, reload } = useAsync(() => hostBackups(host.id), [host.id, host.state.phase]);
  const [busy, setBusy] = useState<string | null>(null);
  const [players, setPlayers] = useState(false);
  const work = (label: string, fn: () => Promise<void>) =>
    tap(label, async () => {
      setBusy(label);
      try {
        await fn();
      } finally {
        setBusy(null);
      }
    });
  const pickInstance = (title: string, list: InstanceRow[]) =>
    ask.choose({ title, options: list.map((r) => ({ value: r.instancePath, label: r.name, detail: `${r.loaderType === "vanilla" ? "" : r.loaderType + " "}${r.minecraftVersion}` })) });

  const bring = async () => {
    const instancePath = await pickInstance("¿De qué instancia?", rows);
    if (!instancePath) return;
    await work("Copiar el mundo", async () => {
      const worlds = await worldsList(instancePath);
      if (!worlds.length) return toastWarn("Esa instancia no tiene mundos");
      const folder = await ask.choose({
        title: "¿Qué mundo?",
        message: host.hasWorld ? "El mundo actual del servidor irá a la papelera. El de tu instancia no se toca." : "Se usa una copia: tu mundo original no se toca.",
        options: worlds.map((w) => ({ value: w.folder, label: w.name, detail: [w.version, formatBytes(w.sizeBytes)].filter(Boolean).join(" · ") })),
      });
      if (!folder) return;
      await hostWorldBring(host.id, { instancePath, folder });
      await refreshHosts();
      toastOk("El servidor usará una copia de ese mundo");
    });
  };
  const take = async () => {
    const target = await pickInstance("¿A qué instancia?", rows);
    if (!target) return;
    await work("Copiar el mundo", async () => {
      const folder = await hostWorldTake(host.id, target);
      toastOk("Mundo copiado", `Lo tienes en Mundos como «${folder}».`);
    });
  };
  const reset = async () => {
    const seed = await ask.text({
      title: "¿Empezar un mundo nuevo?",
      message: "El mundo actual irá a la papelera, de donde puedes recuperarlo.",
      label: "Semilla",
      placeholder: "Al azar",
      confirmLabel: "Empezar de nuevo",
    });
    if (seed === null) return;
    await work("Empezar un mundo nuevo", async () => {
      await hostWorldReset(host.id, seed);
      await refreshHosts();
      toastOk("Se creará un mundo nuevo al encender");
    });
  };
  const mods = async () => {
    const list = rows.filter((r) => r.loaderType === host.kind && r.minecraftVersion === host.version);
    if (!list.length) return toastWarn("No tienes instancias compatibles", `Hace falta una de ${KIND_NAMES[host.kind]} ${host.version}.`);
    const from = await pickInstance("¿De qué instancia copiar los mods?", list);
    if (!from) return;
    await work("Copiar los mods", async () => {
      const r = await hostModsCopy(host.id, from);
      if (!r.copied.length) return toastWarn("No había mods para el servidor");
      const { title, detail } = modsSummary(r);
      (r.unsure ? toastWarn : toastOk)(title, detail);
    });
  };

  return (
    <div className="space-y-6">
      {players && (
        <PlayerDialog
          world={{ path: host.worldPath, name: host.name, folder: "world", version: host.version }}
          instancePath={null}
          locked={off ? null : "Apaga el servidor para cambiar algo: si no, escribiría encima."}
          onClose={() => setPlayers(false)}
        />
      )}
      {!off && <Notice>Para cambiar de mundo o restaurar una copia, apaga antes el servidor. Las copias sí se pueden hacer con gente jugando.</Notice>}
      <Card title="Mundo">
        <ul className="rule-list">
          {host.hasWorld && (
            <Action
              title="Mapa"
              help="Mira por dónde han ido los jugadores, busca aldeas y guarda sitios."
              label="Ver mapa"
              onClick={async () => navigate(mapLink({ world: host.worldPath, name: host.name, from: "/hosting" }))}
            />
          )}
          {host.hasWorld && (
            <Action
              title="Jugadores"
              help="Mira o cambia lo que lleva cada uno, su vida y su nivel."
              label="Ver jugadores"
              onClick={async () => setPlayers(true)}
            />
          )}
          <Action title="Usar un mundo mío" help="Copia al servidor un mundo de tus instancias." label="Elegir mundo" disabled={!off || !!busy || !rows.length} onClick={bring} />
          <Action title="Jugarlo a solas" help="Copia el mundo del servidor a una de tus instancias." label="Copiar" disabled={!off || !!busy || !host.hasWorld || !rows.length} onClick={take} />
          <Action title="Empezar de nuevo" help="Crea un mundo distinto, con la semilla que quieras." label="Mundo nuevo" disabled={!off || !!busy} onClick={reset} />
          {usesMods(host.kind) && (
            <Action title="Mods" help="Copia los de una instancia. Los que solo cambian el aspecto del juego se quedan fuera." label="Copiar mods" disabled={!off || !!busy} onClick={mods} />
          )}
          <Action
            title="Archivos"
            help="Abre la carpeta del servidor."
            label="Abrir carpeta"
            onClick={async () => void tap("Abrir la carpeta", () => openPath(host.path))}
          />
        </ul>
      </Card>
      <Card
        title="Copias de seguridad"
        action={
          <button
            type="button"
            className="btn"
            disabled={!!busy || !host.hasWorld}
            onClick={() =>
              void work("Hacer una copia", async () => {
                await hostBackupCreate(host.id);
                await reload();
                toastOk("Copia hecha");
              })
            }
          >
            {busy === "Hacer una copia" ? "Copiando…" : "Hacer copia"}
          </button>
        }
      >
        {error && <LoadError message={error} onRetry={() => void reload()} />}
        {backups?.length === 0 && <p className="text-[13px] text-ink-muted">Todavía no hay ninguna.</p>}
        <ul className="rule-list">
          {backups?.map((b) => (
            <li key={b.fileName}>
              <div className="min-w-0">
                <b>{relativeTime(b.createdAt)}</b>
                <p>
                  {b.automatic ? "Automática" : "Hecha a mano"} · {formatBytes(b.sizeBytes)}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  className="btn"
                  disabled={!off || !!busy}
                  onClick={() =>
                    void ask
                      .confirm({ title: "¿Volver a esta copia?", message: "El mundo actual irá a la papelera. También se recuperan los ajustes y permisos de ese momento.", confirmLabel: "Restaurar" })
                      .then((yes) =>
                        yes
                          ? work("Restaurar la copia", async () => {
                              await hostBackupRestore(host.id, b.fileName);
                              await refreshHosts();
                              toastOk("Copia restaurada");
                            })
                          : undefined,
                      )
                  }
                >
                  Restaurar
                </button>
                <button
                  type="button"
                  className="btn-danger"
                  disabled={!!busy}
                  onClick={() =>
                    void work("Quitar la copia", async () => {
                      await hostBackupDelete(host.id, b.fileName);
                      await reload();
                      toastOk("Copia en la papelera");
                    })
                  }
                >
                  Quitar
                </button>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function Action({ title, help, label, disabled, onClick }: { title: string; help: string; label: string; disabled?: boolean; onClick: () => Promise<void> }) {
  return (
    <li>
      <div className="min-w-0">
        <b>{title}</b>
        <p>{help}</p>
      </div>
      <button type="button" className="btn shrink-0" disabled={disabled} onClick={() => void onClick()}>
        {label}
      </button>
    </li>
  );
}
