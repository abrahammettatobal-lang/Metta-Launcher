import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { serverStatus, serversRead, serversWrite, type SavedServer, type ServerStatus } from "../services/api/library";
import { launchInstance } from "../services/launchInstance";
import { parseServerAddress } from "../services/minecraft/serverJoin";
import { useAsync } from "../hooks/useAsync";
import { useInstances } from "../hooks/useInstances";
import { ask } from "../ui/dialogs/ask";
import { Modal } from "../ui/dialogs/Modal";
import { Empty } from "../ui/Empty";
import { Field, FieldSelect } from "../ui/Field";
import { InstancePicker } from "../ui/InstancePicker";
import { LoadError, Skeleton } from "../ui/Status";
import { Topbar } from "../ui/Topbar";
import { IconCopy, IconPencil, IconPlay, IconPlus, IconRefresh, IconServer, IconTrash } from "../ui/icons";
import { cx } from "../ui/cx";
import { tap, toastOk } from "../utils/tap";
import { locale } from "../i18n";

type Statuses = Record<string, ServerStatus | "loading">;
const EVERY = 60_000;

/** Barras de cobertura como las del juego: menos latencia, más barras. */
export function signalBars(ms: number | null): number {
  if (ms === null) return 0;
  return ms < 80 ? 5 : ms < 150 ? 4 : ms < 300 ? 3 : ms < 600 ? 2 : 1;
}

export function ServersPage() {
  const nav = useNavigate();
  const { rows, current, select, loaded } = useInstances();
  const path = current?.instancePath;
  const { data, error, loading, reload, setData } = useAsync(
    async () => (path ? await serversRead(path) : []),
    [path],
  );
  const [statuses, setStatuses] = useState<Statuses>({});
  const [editing, setEditing] = useState<{ index: number | null; server: SavedServer } | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const ping = useCallback(async (addresses: string[]) => {
    setStatuses((prev) => ({ ...prev, ...Object.fromEntries(addresses.filter((a) => !prev[a]).map((a) => [a, "loading"])) }));
    await Promise.all(
      addresses.map(async (a) => {
        const s = await serverStatus(a).catch(() => null);
        if (s && alive.current) setStatuses((prev) => ({ ...prev, [a]: s }));
      }),
    );
  }, []);

  const addresses = data?.map((s) => s.address).join("\n") ?? "";
  useEffect(() => {
    if (!addresses) return;
    const list = [...new Set(addresses.split("\n"))];
    void ping(list);
    // Solo mientras se está mirando: no hay que molestar a los servidores.
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void ping(list);
    }, EVERY);
    return () => window.clearInterval(timer);
  }, [addresses, ping]);

  const store = async (next: SavedServer[]) => {
    if (!path) return;
    await serversWrite(path, next);
    setData(() => next);
  };
  const move = (from: number, to: number) => {
    if (!data || to < 0 || to >= data.length) return;
    const next = [...data];
    next.splice(to, 0, ...next.splice(from, 1));
    void tap("Ordenar servidores", () => store(next));
  };
  const copyTo = async (server: SavedServer) => {
    const target = await ask.choose({
      title: `Añadir «${server.name}» a…`,
      options: rows.filter((r) => r.id !== current?.id).map((r) => ({ value: r.instancePath, label: r.name, detail: r.minecraftVersion })),
    });
    if (!target) return;
    await tap("Copiar servidor", async () => {
      const list = await serversRead(target);
      if (list.some((s) => s.address === server.address)) return toastOk("Ya estaba en esa instancia");
      await serversWrite(target, [...list, server]);
      toastOk("Servidor copiado", server.name);
    });
  };

  return (
    <div className="space-y-5">
      <Topbar
        title="Servidores"
        subtitle="La misma lista que ves en Multijugador, con el estado de cada uno."
        actions={
          <>
            <InstancePicker rows={rows} current={current} onSelect={select} />
            <button type="button" className="btn" disabled={!data?.length} onClick={() => void ping(data!.map((s) => s.address))}>
              <IconRefresh width={14} height={14} /> Actualizar
            </button>
            <button
              type="button"
              className="btn-gold"
              disabled={!path}
              onClick={() => setEditing({ index: null, server: { name: "", address: "", icon: null, acceptTextures: null } })}
            >
              <IconPlus width={14} height={14} /> Añadir
            </button>
          </>
        }
      />
      {error && <LoadError message={error} onRetry={() => void reload()} />}
      {!data && loading && <Skeleton rows={3} />}
      {loaded && !current && (
        <Empty
          title="Primero crea una instancia"
          action={
            <button type="button" className="btn-gold" onClick={() => nav("/create")}>
              Crear instancia
            </button>
          }
        />
      )}
      {current && data?.length === 0 && (
        <Empty
          icon={<IconServer width={22} height={22} />}
          title="Tu lista está vacía"
          description="Añade la dirección de un servidor y entra con un clic."
        />
      )}
      <div className="space-y-3">
        {current &&
          data?.map((s, i) => (
            <ServerCard
              key={`${s.address}-${i}`}
              server={s}
              status={statuses[s.address]}
              canCopy={rows.length > 1}
              onPlay={() => void tap("Entrar al servidor", () => launchInstance(current.id, { joinServer: s.address }))}
              onUp={i > 0 ? () => move(i, i - 1) : undefined}
              onDown={i < data.length - 1 ? () => move(i, i + 1) : undefined}
              onEdit={() => setEditing({ index: i, server: s })}
              onCopy={() => void copyTo(s)}
              onRemove={() =>
                void ask
                  .confirm({ title: `¿Quitar «${s.name}»?`, message: s.address, confirmLabel: "Quitar", danger: true })
                  .then((yes) => (yes ? tap("Quitar servidor", () => store(data.filter((_, j) => j !== i))) : undefined))
              }
            />
          ))}
      </div>
      {editing && data && (
        <ServerForm
          initial={editing.server}
          isNew={editing.index === null}
          onClose={() => setEditing(null)}
          onSave={(s) =>
            tap("Guardar servidor", async () => {
              await store(editing.index === null ? [...data, s] : data.map((x, i) => (i === editing.index ? s : x)));
              setEditing(null);
            })
          }
        />
      )}
    </div>
  );
}

interface CardProps {
  server: SavedServer;
  status: ServerStatus | "loading" | undefined;
  canCopy: boolean;
  onPlay: () => void;
  onUp?: () => void;
  onDown?: () => void;
  onEdit: () => void;
  onCopy: () => void;
  onRemove: () => void;
}

function ServerCard({ server, status, canCopy, onPlay, onUp, onDown, onEdit, onCopy, onRemove }: CardProps) {
  const st = status === "loading" ? undefined : status;
  const icon = st?.icon ?? (server.icon ? `data:image/png;base64,${server.icon}` : null);
  const bars = signalBars(st?.online ? (st.latencyMs ?? 999) : null);
  return (
    <article className="glass server">
      <span className="world-icon">{icon ? <img src={icon} alt="" /> : <IconServer width={24} height={24} />}</span>
      <div className="min-w-0 flex-1">
        <h2 translate="no" className="truncate text-[15px] font-semibold">{server.name || server.address}</h2>
        <p translate="no" className="truncate font-mono text-[12px] text-ink-faint">{server.address}</p>
        <p className={cx("mt-1 line-clamp-2 whitespace-pre-line text-[13px]", st && !st.online ? "text-red-300" : "text-ink-muted")}>
          {!st ? "Consultando…" : st.online ? st.motd || "Sin descripción" : st.error}
        </p>
      </div>
      <div className="server-side">
        {st?.online && (
          <>
            <span
              className="num"
              title={st.playerSample.length ? st.playerSample.join("\n") : undefined}
            >
              <b>{st.playersOnline?.toLocaleString(locale()) ?? "?"}</b> / {st.playersMax?.toLocaleString(locale()) ?? "?"}
            </span>
            <span className="signal" role="img" aria-label={`Latencia ${st.latencyMs ?? "desconocida"} ms`} title={`${st.latencyMs ?? "?"} ms`}>
              {[1, 2, 3, 4, 5].map((n) => (
                <i key={n} className={cx(n <= bars && "on")} style={{ height: 3 + n * 2 }} />
              ))}
            </span>
            <small className="max-w-[140px] truncate text-ink-faint">{st.version}</small>
          </>
        )}
      </div>
      <div className="server-actions">
        <button type="button" className="btn-gold" onClick={onPlay}>
          <IconPlay width={13} height={13} /> Entrar
        </button>
        <span className="flex">
          <button type="button" className="btn-ghost !px-2" aria-label="Subir" disabled={!onUp} onClick={onUp}>
            ↑
          </button>
          <button type="button" className="btn-ghost !px-2" aria-label="Bajar" disabled={!onDown} onClick={onDown}>
            ↓
          </button>
          <button type="button" className="btn-ghost !px-2" aria-label="Editar" title="Editar" onClick={onEdit}>
            <IconPencil width={14} height={14} />
          </button>
          {canCopy && (
            <button type="button" className="btn-ghost !px-2" aria-label="Copiar a otra instancia" title="Copiar a otra instancia" onClick={onCopy}>
              <IconCopy width={14} height={14} />
            </button>
          )}
          <button type="button" className="btn-danger !px-2" aria-label="Quitar" title="Quitar" onClick={onRemove}>
            <IconTrash width={14} height={14} />
          </button>
        </span>
      </div>
    </article>
  );
}

function ServerForm({
  initial,
  isNew,
  onClose,
  onSave,
}: {
  initial: SavedServer;
  isNew: boolean;
  onClose: () => void;
  onSave: (s: SavedServer) => Promise<void>;
}) {
  const [name, setName] = useState(initial.name);
  const [address, setAddress] = useState(initial.address);
  const [textures, setTextures] = useState(initial.acceptTextures === null ? "ask" : initial.acceptTextures ? "yes" : "no");
  const [busy, setBusy] = useState(false);
  const valid = !!parseServerAddress(address.trim());
  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    await onSave({
      ...initial,
      // El icono guardado es del servidor anterior si cambió la dirección.
      icon: address.trim() === initial.address ? initial.icon : null,
      name: name.trim() || address.trim(),
      address: address.trim(),
      acceptTextures: textures === "ask" ? null : textures === "yes",
    });
    setBusy(false);
  };
  return (
    <Modal
      size="sm"
      title={isNew ? "Añadir servidor" : "Editar servidor"}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn-gold" disabled={!valid || busy} onClick={() => void submit()}>
            Guardar
          </button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field
          label="Dirección"
          autoFocus
          spellCheck={false}
          placeholder="servidor.com o 192.168.1.40:25565"
          value={address}
          aria-invalid={!!address && !valid}
          hint={address && !valid ? "Esa dirección no es válida." : undefined}
          onChange={(e) => setAddress(e.target.value)}
        />
        <Field label="Nombre" placeholder="Opcional" value={name} onChange={(e) => setName(e.target.value)} />
        <FieldSelect label="Paquetes de recursos del servidor" value={textures} onChange={(e) => setTextures(e.target.value)}>
          <option value="ask">Preguntar</option>
          <option value="yes">Aceptar</option>
          <option value="no">Rechazar</option>
        </FieldSelect>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
