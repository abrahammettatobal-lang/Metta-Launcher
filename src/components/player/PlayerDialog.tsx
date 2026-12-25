import { useState } from "react";
import { playerEdit, playerInBackup, playerRestore, playersList, type GameItem, type PlayerChanges, type PlayerData } from "../../services/api/players";
import { gameItems } from "../../services/api/gameData";
import { worldBackups, type WorldBackup, type WorldInfo } from "../../services/api/worlds";
import { GameSource, gameName, useGameNames, useItemIcons } from "../../services/game/gameFiles";
import { dimensionName } from "../../services/map/places";
import { useAsync } from "../../hooks/useAsync";
import { ItemSearch } from "../game/ItemSearch";
import { cx } from "../../ui/cx";
import { ask } from "../../ui/dialogs/ask";
import { Modal } from "../../ui/dialogs/Modal";
import { Field, FieldSelect } from "../../ui/Field";
import { LoadError, Notice, Skeleton } from "../../ui/Status";
import { Tabs } from "../../ui/Tabs";
import { formatBytes, relativeTime } from "../../utils/format";
import { tap, toastOk } from "../../utils/tap";
import { itemLabel, Slots } from "./Slots";
import "../../styles/player.css";

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const GEAR = [103, 102, 101, 100, -106];
const HINTS = { 103: "Casco", 102: "Peto", 101: "Pantalones", 100: "Botas", [-106]: "Mano izquierda" };
const MODES = ["Supervivencia", "Creativo", "Aventura", "Espectador"];

interface Props {
  world: Pick<WorldInfo, "path" | "name" | "folder" | "version">;
  /** Sin instancia (mundo de un servidor propio) no hay copias que consultar. */
  instancePath: string | null;
  locked: string | null;
  onClose: () => void;
}

/** Ver y cambiar lo que lleva encima un jugador sin abrir el juego. */
export function PlayerDialog(props: Props) {
  return (
    <GameSource.Provider value={props.world.path}>
      <PlayersOfWorld {...props} />
    </GameSource.Provider>
  );
}

function PlayersOfWorld({ world, instancePath, locked, onClose }: Props) {
  const { data: players, error, reload } = useAsync(() => playersList(world.path), [world.path]);
  const { data: ids } = useAsync(() => gameItems(world.version ?? null, world.path), [world.version, world.path]);
  const [index, setIndex] = useState(0);
  const [tab, setTab] = useState<"items" | "ender" | "state" | "backup">("items");
  const [busy, setBusy] = useState(false);
  const player = players?.[Math.min(index, players.length - 1)];
  const edit = (label: string, changes: PlayerChanges, done: string) =>
    tap(label, async () => {
      if (!player) return;
      setBusy(true);
      try {
        await playerEdit(world.path, player.uuid, changes);
        await reload();
        toastOk(done);
      } finally {
        setBusy(false);
      }
    });
  return (
    <Modal size="lg" title={`Jugadores de «${world.name}»`} description="Cambia lo que llevan encima sin entrar en el mundo." busy={busy} onClose={onClose}>
      {error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !players ? (
        <Skeleton rows={3} className="h-16" />
      ) : !player ? (
        <p className="py-6 text-[13.5px] text-ink-muted">Todavía no ha entrado nadie en este mundo.</p>
      ) : (
        <div className="space-y-5">
          {locked && <Notice tone="warn">{locked}</Notice>}
          {players.length > 1 && (
            <div className="chips">
              {players.map((p, i) => (
                <button key={p.uuid ?? "me"} type="button" className={cx("chip", p === player && "on")} aria-pressed={p === player} onClick={() => setIndex(i)}>
                  {playerName(p)}
                </button>
              ))}
            </div>
          )}
          <Tabs
            label="Datos del jugador"
            value={tab}
            onChange={setTab}
            items={[
              { value: "items", label: "Inventario" },
              { value: "ender", label: "Cofre de Ender", count: player.ender.length || undefined },
              { value: "state", label: "Estado" },
              ...(instancePath ? [{ value: "backup" as const, label: "Recuperar" }] : []),
            ]}
          />
          <fieldset disabled={busy || !!locked} className="min-w-0">
            {(tab === "items" || tab === "ender") && <Bag key={`${player.uuid}${tab}`} player={player} ender={tab === "ender"} ids={ids ?? []} edit={edit} />}
            {tab === "state" && <State key={JSON.stringify([player.uuid, player.health, player.food, player.level, player.gameMode])} player={player} edit={edit} />}
          </fieldset>
          {tab === "backup" && instancePath && (
            <Recover
              world={world}
              instancePath={instancePath}
              player={player}
              locked={busy || !!locked}
              onDone={reload}
            />
          )}
        </div>
      )}
    </Modal>
  );
}

export const playerName = (p: Pick<PlayerData, "name" | "uuid" | "owner">) => p.name ?? (p.owner ? "Tú" : `Jugador ${p.uuid?.slice(0, 4) ?? ""}`);

type Edit = (label: string, changes: PlayerChanges, done: string) => Promise<unknown>;

function Bag({ player, ender, ids, edit }: { player: PlayerData; ender: boolean; ids: string[]; edit: Edit }) {
  const names = useGameNames();
  const [slot, setSlot] = useState<number | null>(null);
  const [count, setCount] = useState("1");
  const items = ender ? player.ender : player.inventory;
  const picked = items.find((i) => i.slot === slot) ?? null;
  const icon = useItemIcons(items.map((i) => i.id));
  const shared = { items, names, icon, selected: slot, onPick: (i: GameItem) => setSlot(i.slot) };
  const amount = Math.min(99, Math.max(1, Math.round(Number(count)) || 1));
  return (
    <div className="space-y-5">
      <div className="bag">
        {ender ? (
          <Slots {...shared} slots={range(0, 26)} />
        ) : (
          <div className="flex gap-4">
            <div className="bag-gear">
              <Slots {...shared} slots={GEAR} hints={HINTS} />
            </div>
            <div className="space-y-2">
              <Slots {...shared} slots={range(9, 35)} />
              <Slots {...shared} slots={range(0, 8)} />
            </div>
          </div>
        )}
        <div className="bag-info">
          {picked ? (
            <>
              <b>{itemLabel(names, picked)}</b>
              <p>
                {picked.name && `${gameName(names, "item", picked.id)} · `}
                {picked.count === 1 ? "1 unidad" : `${picked.count} unidades`}
                {picked.damage > 0 && ` · ${picked.damage} de desgaste`}
              </p>
              {picked.enchantments.length > 0 && (
                <ul>
                  {picked.enchantments.map(([id, level]) => (
                    <li key={id}>
                      {gameName(names, "enchantment", id)} {level}
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                {picked.damage > 0 && !ender && (
                  <button type="button" className="btn" onClick={() => void edit("Reparar", { repair: [picked.slot] }, "Objeto reparado")}>
                    Reparar
                  </button>
                )}
                <button
                  type="button"
                  className="btn-danger"
                  onClick={() => void edit("Quitar", ender ? { removeEnder: [picked.slot] } : { remove: [picked.slot] }, "Objeto quitado").then(() => setSlot(null))}
                >
                  Quitar
                </button>
              </div>
            </>
          ) : (
            <p>{items.length ? "Pulsa un objeto para ver sus detalles." : ender ? "El cofre de Ender está vacío." : "No lleva nada encima."}</p>
          )}
        </div>
      </div>
      {!ender && player.editable && ids.length > 0 && Object.keys(names).length > 0 && (
        <div className="grid grid-cols-[1fr_96px] items-start gap-3">
          <ItemSearch
            keep
            names={names}
            ids={ids}
            label="Añadir un objeto"
            onPick={(r) => void edit("Añadir", { give: [{ id: r.id, count: amount }] }, `${r.name} añadido`)}
          />
          <Field label="Cantidad" type="number" min={1} max={99} value={count} onChange={(e) => setCount(e.target.value)} />
        </div>
      )}
    </div>
  );
}

function State({ player, edit }: { player: PlayerData; edit: Edit }) {
  const [health, setHealth] = useState(String(Math.round(player.health)));
  const [food, setFood] = useState(String(player.food));
  const [level, setLevel] = useState(String(player.level));
  const [mode, setMode] = useState(player.gameMode);
  const next: PlayerChanges = {};
  const number = (v: string, min: number, max: number) => (v.trim() && Number.isFinite(+v) ? Math.min(max, Math.max(min, Math.round(+v))) : null);
  const [h, f, l] = [number(health, 1, 1024), number(food, 0, 20), number(level, 0, 20_000)];
  if (h !== null && h !== Math.round(player.health)) next.health = h;
  if (f !== null && f !== player.food) next.food = f;
  if (l !== null && l !== player.level) next.level = l;
  if (mode !== player.gameMode) next.gameMode = mode;
  const [x, y, z] = player.position.map(Math.floor);
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Vida" type="number" min={1} max={1024} hint="20 son 10 corazones" value={health} onChange={(e) => setHealth(e.target.value)} />
        <Field label="Comida" type="number" min={0} max={20} value={food} onChange={(e) => setFood(e.target.value)} />
        <Field label="Nivel" type="number" min={0} value={level} onChange={(e) => setLevel(e.target.value)} />
        <FieldSelect label="Modo de juego" value={mode} onChange={(e) => setMode(Number(e.target.value))}>
          {MODES.map((m, i) => (
            <option key={m} value={i}>
              {m}
            </option>
          ))}
        </FieldSelect>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-gold" disabled={!Object.keys(next).length} onClick={() => void edit("Guardar", next, "Jugador actualizado")}>
          Guardar
        </button>
        <button type="button" className="btn" onClick={() => void edit("Curar", { health: Math.max(20, player.health), food: 20, clearEffects: true }, "Vida y comida al máximo, sin efectos")}>
          Curar del todo
        </button>
      </div>
      <ul className="rule-list">
        <li>
          <div>
            <b>Está en</b>
            <p>
              {x} {y} {z} · {dimensionName(player.dimension)}. Para moverlo, abre el mapa del mundo, elige un sitio y pulsa «Llevar aquí».
            </p>
          </div>
        </li>
        {player.death && (
          <li>
            <div>
              <b>Murió en</b>
              <p>
                {player.death[0].join(" ")} · {dimensionName(player.death[1])}
              </p>
            </div>
            <button
              type="button"
              className="btn shrink-0"
              onClick={() => {
                const [dx, dy, dz] = player.death![0];
                void edit("Llevar", { place: { x: dx + 0.5, y: dy, z: dz + 0.5, dimension: player.death![1] } }, "Aparecerá donde murió");
              }}
            >
              Llevar allí
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

function Recover({ world, instancePath, player, locked, onDone }: { world: Props["world"]; instancePath: string; player: PlayerData; locked: boolean; onDone: () => Promise<void> }) {
  const { data, error, reload } = useAsync(() => worldBackups(instancePath), [instancePath]);
  const [open, setOpen] = useState<WorldBackup | null>(null);
  const mine = data?.filter((b) => b.world === world.folder);
  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!mine) return <Skeleton rows={2} className="h-14" />;
  if (!mine.length) return <p className="text-[13.5px] text-ink-muted">Este mundo no tiene copias de seguridad. Haz una de vez en cuando y, si pierdes tus cosas, podrás recuperarlas aquí.</p>;
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-ink-muted">Elige una copia para ver lo que llevabas. Se recuperan los objetos y la experiencia; el mundo no cambia.</p>
      <ul className="rule-list">
        {mine.map((b) => (
          <li key={b.fileName} className="wide">
            <div className="flex items-center justify-between gap-4">
              <div>
                <b className="first-letter:uppercase">{relativeTime(b.createdAt)}</b>
                <p>{formatBytes(b.sizeBytes)}</p>
              </div>
              <button type="button" className="btn" aria-expanded={open === b} onClick={() => setOpen(open === b ? null : b)}>
                {open === b ? "Ocultar" : "Ver objetos"}
              </button>
            </div>
            {open === b && <Saved backup={b} instancePath={instancePath} world={world.path} player={player} locked={locked} onDone={onDone} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Saved({ backup, instancePath, world, player, locked, onDone }: { backup: WorldBackup; instancePath: string; world: string; player: PlayerData; locked: boolean; onDone: () => Promise<void> }) {
  const names = useGameNames();
  const { data, error } = useAsync(() => playerInBackup(instancePath, backup.fileName, player.uuid), [instancePath, backup.fileName, player.uuid]);
  const [busy, setBusy] = useState(false);
  const icon = useItemIcons(data?.inventory.map((i) => i.id) ?? []);
  if (error) return <Notice tone="warn">{error}</Notice>;
  if (!data) return <Skeleton rows={1} className="h-24" />;
  return (
    <div className="space-y-3">
      <Slots items={data.inventory} slots={[...range(0, 35), ...GEAR]} names={names} icon={icon} hints={HINTS} />
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-ink-muted">
          Nivel {data.level}
          {data.ender.length > 0 && ` · ${data.ender.length} en el cofre de Ender`}
        </span>
        <button
          type="button"
          className="btn-gold"
          disabled={locked || busy}
          onClick={() =>
            void tap("Recuperar objetos", async () => {
              const now = player.inventory.length + player.ender.length;
              const ok =
                !now ||
                (await ask.confirm({
                  title: "¿Cambiar lo que lleva ahora?",
                  message: `Los ${now} objetos que tiene ahora encima y en el cofre de Ender se sustituyen por los de la copia.`,
                  confirmLabel: "Sustituir",
                  danger: true,
                }));
              if (!ok) return;
              setBusy(true);
              try {
                await playerRestore(world, instancePath, backup.fileName, player.uuid);
                await onDone();
                toastOk("Objetos recuperados");
              } finally {
                setBusy(false);
              }
            })
          }
        >
          {busy ? "Recuperando…" : "Recuperar todo esto"}
        </button>
      </div>
    </div>
  );
}
