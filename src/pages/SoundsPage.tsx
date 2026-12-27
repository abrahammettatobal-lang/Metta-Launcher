import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { NO_CHANGE, soundExport, soundList, soundResetAll, soundSave, type SoundChange, type SoundList } from "../services/api/sounds";
import { useGameNames } from "../services/game/gameFiles";
import { useRunningGames } from "../services/runningGames";
import { findSounds, GROUPS, nameSounds, type GroupId, type NamedSound } from "../services/sounds/names";
import { changeText, PRESETS, presetChanges, presetState } from "../services/sounds/presets";
import { SoundDialog, usePlayer } from "../components/sounds/SoundDialog";
import { PackOff } from "../components/textures/PackOff";
import { PersonalizeTabs } from "../components/textures/PersonalizeTabs";
import { useAsync } from "../hooks/useAsync";
import { useInstances } from "../hooks/useInstances";
import { cx } from "../ui/cx";
import { ask } from "../ui/dialogs/ask";
import { Empty } from "../ui/Empty";
import { IconDownload, IconPlay, IconStop } from "../ui/icons";
import { InstancePicker } from "../ui/InstancePicker";
import { Menu } from "../ui/Menu";
import { LoadError, Skeleton } from "../ui/Status";
import { Toggle } from "../ui/Toggle";
import { Topbar } from "../ui/Topbar";
import { tap, toastOk } from "../utils/tap";
import "../styles/textures.css";
import "../styles/personalize.css";
import { t } from "../i18n";

const PAGE = 80;
type Shown = GroupId | "quick" | "changed";

export function SoundsPage() {
  const nav = useNavigate();
  const { rows, current, select, loaded } = useInstances();
  const running = useRunningGames().some((g) => g.instanceId === current?.id);
  const path = current?.instancePath ?? "";
  const version = current?.minecraftVersion ?? "";
  const { data, error, reload } = useAsync(async () => (path ? soundList(path, version) : null), [path, version]);
  const changed = Object.keys(data?.changes ?? {}).length;

  const exportPack = () =>
    tap("Exportar sonidos", async () => {
      const dest = await saveDialog({ defaultPath: "mis-sonidos.zip", filters: [{ name: t("Paquete de recursos"), extensions: ["zip"] }] });
      if (!dest) return;
      await soundExport(path, dest);
      toastOk("Sonidos exportados", "Es un paquete de recursos normal: se puede compartir.");
    });
  const resetAll = async () => {
    if (!(await ask.confirm({ title: "¿Volver a los sonidos originales?", message: `Se quitan tus ${changed} cambios y los archivos que hayas añadido.`, confirmLabel: "Quitar todos", danger: true }))) return;
    await tap("Quitar los cambios", () => soundResetAll(path).then(reload));
  };

  return (
    <div className="space-y-6">
      <Topbar
        title="Sonidos"
        subtitle="Baja lo que molesta, cambia un sonido por otro o pon los tuyos. Siempre puedes volver atrás."
        actions={
          current && (
            <>
              <InstancePicker rows={rows} current={current} onSelect={select} />
              {changed > 0 && (
                <Menu
                  label="Más opciones"
                  items={[
                    { label: "Exportar como paquete", icon: <IconDownload width={14} height={14} />, onSelect: () => void exportPack() },
                    { label: "Quitar todos los cambios", danger: true, onSelect: () => void resetAll() },
                  ]}
                />
              )}
            </>
          )
        }
      />
      <PersonalizeTabs value="/sounds" />
      {loaded && !current ? (
        <Empty title="Primero crea una instancia" action={<button type="button" className="btn-gold" onClick={() => nav("/create")}>Crear instancia</button>} />
      ) : error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !data ? (
        <Skeleton rows={6} className="h-14" />
      ) : (
        <>
          {changed > 0 && !data.active && <PackOff instance={path} folder="metta-sonidos" running={running} onDone={() => void reload()} />}
          <Sounds key={path} instance={path} version={version} data={data} running={running} reload={reload} />
        </>
      )}
    </div>
  );
}

function Sounds({ instance, version, data, running, reload }: { instance: string; version: string; data: SoundList; running: boolean; reload: () => Promise<void> }) {
  const names = useGameNames();
  const [params, setParams] = useSearchParams();
  const [group, setGroup] = useState<Shown>("quick");
  const [text, setText] = useState("");
  const query = useDeferredValue(text);
  const [shown, setShown] = useState(PAGE);
  const player = usePlayer(instance, version);
  const all = useMemo(() => nameSounds(data.sounds, names), [data.sounds, names]);
  const byId = useMemo(() => new Map(all.map((s) => [s.id, s])), [all]);
  const nameOf = (id: string) => byId.get(id)?.name ?? id;
  const searching = !!query.trim();
  const found = useMemo(() => {
    if (searching) return findSounds(all, query);
    return group === "changed" ? all.filter((s) => data.changes[s.id]) : all.filter((s) => s.group === group);
  }, [all, query, searching, group, data.changes]);
  useEffect(() => setShown(PAGE), [query, group]);
  const editing = byId.get(params.get("s") ?? "");
  const edit = (id: string | null) =>
    setParams((p) => {
      if (id) p.set("s", id);
      else p.delete("s");
      return p;
    });
  const count = Object.keys(data.changes).length;
  const chips: { id: Shown; label: string }[] = [{ id: "quick", label: "Arreglos rápidos" }, ...(count ? [{ id: "changed" as const, label: `Los tuyos (${count})` }] : []), ...GROUPS];

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <input className="field !w-64" type="search" placeholder="Buscar: vaca, lluvia, puerta…" aria-label="Buscar un sonido" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="chips">
          {chips.map((c) => (
            <button
              key={c.id}
              type="button"
              className={cx("chip", c.id === group && !searching && "on")}
              aria-pressed={c.id === group && !searching}
              onClick={() => {
                setText("");
                setGroup(c.id);
              }}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>
      {group === "quick" && !searching ? (
        <Quick instance={instance} version={version} data={data} running={running} reload={reload} />
      ) : found.length ? (
        <>
          <ul className="sound-list">
            {found.slice(0, shown).map((s) => (
              <Row key={s.id} sound={s} change={data.changes[s.id]} playing={player.playing === s.id} nameOf={nameOf} onPlay={() => void player.toggle(s.id, data.changes[s.id] ?? NO_CHANGE)} onEdit={() => edit(s.id)} />
            ))}
          </ul>
          {found.length > shown && (
            <button type="button" className="btn mx-auto flex" onClick={() => setShown(shown + PAGE)}>
              Ver más ({found.length - shown})
            </button>
          )}
        </>
      ) : (
        <Empty title={searching ? "Ningún sonido se llama así" : "Aquí no hay sonidos"} />
      )}
      {editing && <SoundDialog key={editing.id} instance={instance} version={version} sound={editing} all={all} saved={data.changes[editing.id] ?? null} running={running} onClose={() => edit(null)} onSaved={() => void reload()} />}
    </>
  );
}

function Row({ sound, change, playing, nameOf, onPlay, onEdit }: { sound: NamedSound; change?: SoundChange; playing: boolean; nameOf: (id: string) => string; onPlay: () => void; onEdit: () => void }) {
  return (
    <li>
      <button type="button" className="sound-play" aria-label={playing ? `Parar ${sound.name}` : `Escuchar ${sound.name}`} onClick={onPlay}>
        {playing ? <IconStop width={14} height={14} /> : <IconPlay width={14} height={14} />}
      </button>
      <button type="button" className="sound-main" title={sound.id} onClick={onEdit}>
        <b>{sound.name}</b>
        {change ? <em>{changeText(change, nameOf)}</em> : sound.text && <small>{sound.text}</small>}
      </button>
      <button type="button" className="btn-ghost" onClick={onEdit}>
        Cambiar
      </button>
    </li>
  );
}

function Quick({ instance, version, data, running, reload }: { instance: string; version: string; data: SoundList; running: boolean; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const rows = PRESETS.map((p) => ({ p, ...presetState(p, data.sounds, data.changes) })).filter((r) => r.ids.length);
  const set = (r: (typeof rows)[number], on: boolean) =>
    tap(r.p.label, async () => {
      setBusy(true);
      try {
        await soundSave(instance, version, presetChanges(r.p, r.ids, on, data.changes));
        await reload();
        toastOk(on ? r.p.label : "Suena como al principio", running ? "Pulsa F3 + T dentro del juego para oírlo." : undefined);
      } finally {
        setBusy(false);
      }
    });
  return (
    <ul className="quick-list">
      {rows.map((r) => (
        <li key={r.p.id}>
          <div>
            <b>{r.p.label}</b>
            <p>{r.p.help}</p>
          </div>
          <Toggle checked={r.on} disabled={busy} onChange={(on) => void set(r, on)} label={r.p.label} />
        </li>
      ))}
    </ul>
  );
}
