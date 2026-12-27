import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { modGameData } from "../services/api/gameData";
import { goalsExport, goalsRead, goalsSave, type Goal, type Goals } from "../services/api/goals";
import { GameSource, gameName, useGameNames, useItemIcons } from "../services/game/gameFiles";
import { EMPTY, emptyGoal, removeGoal } from "../services/goals/goals";
import { fromPack, PACKS } from "../services/goals/packs";
import { ItemPicture, ItemSearch } from "../components/game/ItemSearch";
import { GoalDialog } from "../components/goals/GoalDialog";
import { GoalTree } from "../components/goals/GoalTree";
import { errorText, useAsync } from "../hooks/useAsync";
import { ask } from "../ui/dialogs/ask";
import { Modal } from "../ui/dialogs/Modal";
import { Card } from "../ui/Card";
import { Field } from "../ui/Field";
import { IconArrowLeft, IconDownload, IconPencil, IconPlus } from "../ui/icons";
import { LoadError, Skeleton } from "../ui/Status";
import { Topbar } from "../ui/Topbar";
import { tap, toastOk, toastWarn } from "../utils/tap";
import "../styles/player.css";
import "../styles/loot.css";
import "../styles/goals.css";
import { t } from "../i18n";

/** Los nombres y dibujos salen también de los mods de ese mundo. */
export function GoalsPage() {
  const [params] = useSearchParams();
  return (
    <GameSource.Provider value={params.get("world")}>
      <GoalsOfWorld />
    </GameSource.Provider>
  );
}

function GoalsOfWorld() {
  const [params] = useSearchParams();
  const world = params.get("world") ?? "";
  const version = params.get("version") ?? "";
  const name = params.get("name") ?? "este mundo";
  const names = useGameNames();
  const { data, error, reload, setData } = useAsync(async () => {
    const [game, view] = await Promise.all([modGameData(world, version), goalsRead(world, version)]);
    return { items: game?.data.items ?? [], ...view };
  }, [world, version]);
  const [editing, setEditing] = useState<{ goal: Goal; isNew: boolean } | null>(null);
  const [naming, setNaming] = useState(false);
  const goals = data?.goals ?? EMPTY;
  const { list } = goals;
  const icon = useItemIcons([goals.icon, ...list.map((g) => g.icon), ...list.flatMap((g) => g.prizes.map((p) => p.id))]);

  const store = async (next: Goals, done: string) => {
    try {
      await goalsSave(world, version, next);
      setData((d) => d && { ...d, goals: next });
      toastOk(done, "Sale en Logros al entrar en el mundo. Si ya estás dentro, escribe /reload en el chat.");
      return true;
    } catch (e) {
      toastWarn("No se guardó", errorText(e));
      return false;
    }
  };
  const add = (after: string | null) => setEditing({ goal: emptyGoal(list, after), isNew: true });
  const saveOne = async (g: Goal) => {
    const isNew = !list.some((o) => o.id === g.id);
    const ok = await store({ ...goals, list: isNew ? [...list, g] : list.map((o) => (o.id === g.id ? g : o)) }, isNew ? "Reto añadido" : "Reto cambiado");
    if (ok) setEditing(null);
    return ok;
  };
  const clear = async () => {
    if (await ask.confirm({ title: "¿Quitar todos los retos?", message: `Desaparece la pestaña «${goals.title}» de este mundo.`, confirmLabel: "Quitar todos", danger: true })) await store(EMPTY, "Retos quitados");
  };
  const exportPack = () =>
    tap("Exportar retos", async () => {
      const dest = await saveDialog({ defaultPath: `retos-${name}.zip`, filters: [{ name: t("Paquete de datos"), extensions: ["zip"] }] });
      if (!dest) return;
      await goalsExport(world, dest);
      toastOk("Retos exportados", "Se puede poner en otro mundo o en un servidor como paquete de datos.");
    });

  return (
    <div className="space-y-6">
      <Topbar
        title={
          <span className="flex items-center gap-3">
            <Link to="/worlds" className="btn-ghost !p-2" aria-label="Volver a los mundos">
              <IconArrowLeft width={17} height={17} />
            </Link>
            Retos propios
          </span>
        }
        subtitle={`Inventa logros para «${name}», con su aviso y su premio. No hace falta ningún mod.`}
        actions={
          list.length > 0 && (
            <>
              <button type="button" className="btn-ghost" onClick={() => void clear()}>
                Quitar todos
              </button>
              <button type="button" className="btn" onClick={() => void exportPack()}>
                <IconDownload width={14} height={14} /> Exportar
              </button>
              <button type="button" className="btn-gold" onClick={() => add(null)}>
                <IconPlus width={14} height={14} /> Nuevo reto
              </button>
            </>
          )
        }
      />
      {error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !data ? (
        <Skeleton rows={3} className="h-40" />
      ) : (
        <>
          {list.length > 0 ? (
            <Card
              title={
                <span className="flex items-center gap-2.5">
                  <ItemPicture src={icon(goals.icon)} name={goals.title} />
                  {goals.title}
                </span>
              }
              action={
                <button type="button" className="btn-ghost" onClick={() => setNaming(true)}>
                  <IconPencil width={14} height={14} /> Nombre y dibujo
                </button>
              }
            >
              <GoalTree goals={goals} done={data.done} icon={icon} onEdit={(goal) => setEditing({ goal, isNew: false })} onAdd={add} />
              <ul className="goal-list">
                {list.map((g) => (
                  <li key={g.id}>
                    <button type="button" onClick={() => setEditing({ goal: g, isNew: false })}>
                      <ItemPicture src={icon(g.icon)} name={g.title} />
                      <span>
                        <b translate="no">{g.title}</b>
                        <small translate="no">{g.text}</small>
                      </span>
                      <span className="goal-gives">
                        {data.done[g.id] ? <em>{data.done[g.id] === 1 ? "Conseguido" : `Conseguido por ${data.done[g.id]}`}</em> : null}
                        {g.xp > 0 && <i>{g.xp} XP</i>}
                        {g.prizes.slice(0, 3).map((p) => (
                          <ItemPicture key={p.id} src={icon(p.id)} name={gameName(names, "item", p.id)} count={p.count} />
                        ))}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          ) : (
            <Card title="Empieza con uno tuyo">
              <p className="mb-4 max-w-[60ch] text-[13.5px] text-ink-muted">Tú dices qué hay que hacer y qué se gana. En el juego aparece una pestaña nueva en Logros (tecla L).</p>
              <button type="button" className="btn-gold" onClick={() => add(null)}>
                <IconPlus width={14} height={14} /> Nuevo reto
              </button>
            </Card>
          )}
          <Card title={list.length ? "Añadir una colección" : "O con una colección hecha"}>
            <ul className="loot-ideas">
              {PACKS.map((p) => {
                const made = fromPack(p, list, data.items, data.biomes, names);
                const have = new Set(list.map((g) => g.title));
                const fresh = made.some((g) => !have.has(g.title));
                return (
                  <li key={p.id}>
                    <button type="button" className="option-card" disabled={!made.length || !fresh} onClick={() => void store({ ...goals, title: list.length ? goals.title : p.title, list: [...list, ...made] }, `${p.title}: ${made.length} retos añadidos`)}>
                      <b>{p.title}</b>
                      <span>{p.what}</span>
                      <span>{fresh ? `${made.length} retos` : "Ya la tienes"}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        </>
      )}
      {editing && data && (
        <GoalDialog
          key={editing.goal.id}
          goal={editing.goal}
          isNew={editing.isNew}
          list={list}
          items={data.items}
          biomes={data.biomes}
          names={names}
          onSave={saveOne}
          onRemove={() => {
            void store({ ...goals, list: removeGoal(list, editing.goal.id) }, "Reto quitado");
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {naming && data && (
        <TabDialog
          goals={goals}
          items={data.items}
          onClose={() => setNaming(false)}
          onSave={async (next) => {
            if (await store(next, "Pestaña cambiada")) setNaming(false);
          }}
        />
      )}
    </div>
  );
}

function TabDialog({ goals, items, onSave, onClose }: { goals: Goals; items: string[]; onSave: (g: Goals) => Promise<void>; onClose: () => void }) {
  const names = useGameNames();
  const [title, setTitle] = useState(goals.title);
  const [picture, setPicture] = useState(goals.icon);
  const icon = useItemIcons([picture]);
  return (
    <Modal
      title="La pestaña en el juego"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn-gold" disabled={!title.trim()} onClick={() => void onSave({ ...goals, title: title.trim(), icon: picture })}>
            Guardar
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="goal-face">
          <span className="goal-node task">
            <ItemPicture src={icon(picture)} name={gameName(names, "item", picture)} />
          </span>
          <Field label="Nombre" className="flex-1" maxLength={40} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <ItemSearch names={names} ids={items} label="Dibujo" onPick={(i) => setPicture(i.id)} max={6} />
      </div>
    </Modal>
  );
}
