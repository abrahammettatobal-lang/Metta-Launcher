import { useMemo, useState } from "react";
import type { Goal } from "../../services/api/goals";
import { changeKind, choices, describe, FRAMES, fromRaw, goalProblem, kindInfo, KINDS, markOf, MARKS, pictureOf, targetName, toRaw, under } from "../../services/goals/goals";
import { gameName, useItemIcons, type GameNames } from "../../services/game/gameFiles";
import { GROUPS } from "../../services/recipes/own";
import { cx } from "../../ui/cx";
import { Modal } from "../../ui/dialogs/Modal";
import { Field, FieldSelect } from "../../ui/Field";
import { IconX } from "../../ui/icons";
import { Toggle } from "../../ui/Toggle";
import { ItemPicture, ItemSearch } from "../game/ItemSearch";

interface Props {
  goal: Goal;
  isNew: boolean;
  /** Los demás retos, para elegir de cuál sale. */
  list: Goal[];
  items: string[];
  biomes: string[];
  names: GameNames;
  onSave: (goal: Goal) => Promise<boolean>;
  onRemove: () => void;
  onClose: () => void;
}

/** Un número que se puede dejar a medias mientras se escribe. */
function Num({ value, min, max, label, suffix, onChange }: { value: number; min: number; max: number; label: string; suffix?: string; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  const shown = Number(text) === value ? text : String(value);
  return (
    <span className="goal-num">
      <input
        className="field"
        type="number"
        aria-label={label}
        min={min}
        max={max}
        step="any"
        value={text === "" ? "" : shown}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
        }}
        onBlur={() => setText(String(value))}
      />
      {suffix}
    </span>
  );
}

export function GoalDialog({ goal, isNew, list, items, biomes, names, onSave, onRemove, onClose }: Props) {
  const [g, setG] = useState(goal);
  const [choosingIcon, setChoosingIcon] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const info = kindInfo(g.kind);
  const known = useMemo(() => new Set(items), [items]);
  const has = (id: string) => known.has(id);
  const among = useMemo(() => (info.wants ? choices(info.wants, items, biomes, names) : []), [info.wants, items, biomes, names]);
  const picture = (id: string) => pictureOf(g.kind, id, has);
  const icon = g.icon || picture(g.targets[0]);
  const icons = useItemIcons([icon, ...g.targets.map(picture), ...g.prizes.map((p) => p.id)]);
  const auto = describe(g, names);
  const problem = goalProblem(g);
  const below = useMemo(() => under(list, goal.id), [list, goal.id]);
  const set = (part: Partial<Goal>) => setG((v) => ({ ...v, ...part }));
  const mark = markOf(g.targets[0]);
  const groups = ["have", "fish", "trade"].includes(g.kind) ? GROUPS.filter((t) => !g.targets.includes(t.tag)) : [];

  const save = async () => {
    setTried(true);
    if (problem) return;
    setSaving(true);
    const ok = await onSave({ ...g, title: g.title.trim() || auto, text: g.text.trim() || (g.title.trim() ? auto : ""), icon });
    if (!ok) setSaving(false);
  };

  return (
    <Modal
      title={isNew ? "Nuevo reto" : "Cambiar reto"}
      size="lg"
      busy={saving}
      onClose={onClose}
      footer={
        <>
          {!isNew && (
            <button type="button" className="btn-ghost mr-auto text-[#f0857a]" disabled={saving} onClick={onRemove}>
              Quitar reto
            </button>
          )}
          <button type="button" className="btn-ghost" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn-gold" disabled={saving} onClick={() => void save()}>
            {isNew ? "Añadir reto" : "Guardar"}
          </button>
        </>
      }
    >
      <div className="goal-form">
        <section>
          <FieldSelect label="¿Qué hay que hacer?" hint={info.what} value={g.kind} onChange={(e) => setG(changeKind(g, e.target.value as Goal["kind"]))}>
            {KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </FieldSelect>
          {info.wants === "stat" ? (
            <div className="goal-row">
              <FieldSelect
                label="Marca"
                className="flex-1"
                value={mark.id}
                onChange={(e) => {
                  const next = markOf(e.target.value);
                  set({ targets: [next.id], amount: toRaw(next, next.start) });
                }}
              >
                {MARKS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </FieldSelect>
              <Num key={mark.id} label="Cuánto" value={fromRaw(mark, g.amount)} min={mark.each > 1 ? 0.1 : 1} max={Math.floor(2_000_000_000 / mark.each)} suffix={mark.unit} onChange={(n) => set({ amount: toRaw(mark, n) })} />
            </div>
          ) : (
            <>
              {g.targets.length > 0 && (
                <ul className="goal-picked">
                  {g.targets.map((t) => (
                    <li key={t}>
                      <ItemPicture src={icons(picture(t))} name={targetName(names, g.kind, t)} />
                      {GROUPS.find((x) => x.tag === t)?.label ?? targetName(names, g.kind, t)}
                      <button type="button" className="btn-ghost !p-1" aria-label={`Quitar ${targetName(names, g.kind, t)}`} onClick={() => set({ targets: g.targets.filter((x) => x !== t) })}>
                        <IconX width={13} height={13} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {g.targets.length > 1 && (
                <div className="chips">
                  {[false, true].map((any) => (
                    <button key={String(any)} type="button" className={cx("chip", g.any === any && "on")} aria-pressed={g.any === any} onClick={() => set({ any })}>
                      {any ? "Basta con uno" : "Hacen falta todos"}
                    </button>
                  ))}
                </div>
              )}
              {info.wants && (
                <ItemSearch
                  key={info.wants}
                  names={names}
                  ids={items}
                  among={among}
                  picture={picture}
                  browse={!["item", "block"].includes(info.wants)}
                  label={g.targets.length ? "Añadir más" : "¿Cuál?"}
                  placeholder="Escribe para buscar…"
                  onPick={(i) => !g.targets.includes(i.id) && set({ targets: [...g.targets, i.id] })}
                />
              )}
              {groups.length > 0 && (
                <div className="chips">
                  {groups.map((t) => (
                    <button key={t.tag} type="button" className="chip" onClick={() => set({ targets: [...g.targets, t.tag] })}>
                      {t.label}
                    </button>
                  ))}
                </div>
              )}
              {info.amount && (
                <label className="goal-row">
                  <span className="field-label !mb-0">{info.amount}</span>
                  <Num key={g.kind} label={info.amount} value={g.amount} min={g.kind === "height" || g.kind === "depth" ? -64 : 1} max={g.kind === "have" ? 64 : g.kind === "height" || g.kind === "depth" ? 1000 : 1_000_000} onChange={(n) => set({ amount: Math.round(n) })} />
                </label>
              )}
            </>
          )}
          {tried && problem && (
            <p role="alert" className="text-[13px] text-[#f0857a]">
              {problem}
            </p>
          )}
        </section>

        <section>
          <div className="goal-face">
            <button type="button" className={cx("goal-node", g.frame)} aria-label="Cambiar el dibujo" title="Cambiar el dibujo" onClick={() => setChoosingIcon((v) => !v)}>
              <ItemPicture src={icons(icon)} name={gameName(names, "item", icon)} />
            </button>
            <Field label="Nombre" className="flex-1" maxLength={60} placeholder={auto} value={g.title} onChange={(e) => set({ title: e.target.value })} />
          </div>
          {choosingIcon && (
            <div>
              <ItemSearch
                names={names}
                ids={items}
                label="Dibujo"
                max={6}
                onPick={(i) => {
                  set({ icon: i.id });
                  setChoosingIcon(false);
                }}
              />
              {g.icon && (
                <button type="button" className="btn-ghost mt-2" onClick={() => set({ icon: "" })}>
                  Que se elija solo
                </button>
              )}
            </div>
          )}
          <Field label="Explicación" maxLength={200} placeholder={g.title.trim() ? auto : "Opcional"} value={g.text} onChange={(e) => set({ text: e.target.value })} />
          <div>
            <span className="field-label">Aspecto</span>
            <div className="chips">
              {FRAMES.map((f) => (
                <button key={f.id} type="button" className={cx("chip", g.frame === f.id && "on")} aria-pressed={g.frame === f.id} title={f.what} onClick={() => set({ frame: f.id })}>
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          <FieldSelect label="Va después de" hint="Solo cambia dónde se dibuja: se puede conseguir en cualquier orden." value={g.after ?? ""} onChange={(e) => set({ after: e.target.value || null })}>
            <option value="">El principio</option>
            {list
              .filter((o) => !below.has(o.id))
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.title}
                </option>
              ))}
          </FieldSelect>
          <div className="goal-row">
            <span>
              <b>Secreto</b>
              <small>No se ve hasta conseguirlo.</small>
            </span>
            <Toggle label="Secreto" checked={g.hidden} onChange={(hidden) => set({ hidden })} />
          </div>
          <div>
            <span className="field-label">Premio</span>
            <ul className="goal-prizes">
              <li>
                <span>Experiencia</span>
                <Num label="Puntos de experiencia" value={g.xp} min={0} max={100_000} suffix="puntos" onChange={(n) => set({ xp: Math.round(n) })} />
              </li>
              {g.prizes.map((p, i) => (
                <li key={p.id}>
                  <ItemPicture src={icons(p.id)} name={gameName(names, "item", p.id)} />
                  <span>{gameName(names, "item", p.id)}</span>
                  <Num label={`Cantidad de ${gameName(names, "item", p.id)}`} value={p.count} min={1} max={6400} onChange={(n) => set({ prizes: g.prizes.map((x, j) => (j === i ? { ...x, count: Math.round(n) } : x)) })} />
                  <button type="button" className="btn-ghost !p-1" aria-label={`Quitar ${gameName(names, "item", p.id)}`} onClick={() => set({ prizes: g.prizes.filter((_, j) => j !== i) })}>
                    <IconX width={13} height={13} />
                  </button>
                </li>
              ))}
            </ul>
            <ItemSearch names={names} ids={items} label="Añadir un objeto al premio" placeholder="Diamante, manzana dorada…" max={6} onPick={(i) => !g.prizes.some((p) => p.id === i.id) && set({ prizes: [...g.prizes, { id: i.id, count: 1 }] })} />
          </div>
        </section>
      </div>
    </Modal>
  );
}
