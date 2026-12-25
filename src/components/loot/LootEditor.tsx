import { useEffect, useState } from "react";
import type { AddedDrop, DropEdit, LootEntry, LootGroup, LootTable, Range, TableEdit } from "../../services/api/loot";
import { gameName, type GameNames } from "../../services/game/gameFiles";
import { countText, editDrop, isDraw, kindOf, needsText, odds, percent, tableName, value } from "../../services/loot/loot";
import { cx } from "../../ui/cx";
import { IconPlus, IconTrash, IconUndo } from "../../ui/icons";
import { ItemPicture, ItemSearch } from "../game/ItemSearch";

interface Props {
  table: LootTable;
  edit: TableEdit;
  names: GameNames;
  items: string[];
  icon: (id: string) => string | null;
  onChange: (next: TableEdit) => void;
}

/** Lo que suelta una cosa, para cambiarlo. */
export function LootEditor({ table, edit, names, items, icon, onChange }: Props) {
  const [adding, setAdding] = useState(false);
  const creature = kindOf(table.id) === "entities";
  const change = (original: Parameters<typeof editDrop>[1], c: DropEdit) => onChange(editDrop(edit, original, c));
  const setAdded = (i: number, c: Partial<AddedDrop>) => onChange({ ...edit, added: edit.added.map((a, n) => (n === i ? { ...a, ...c } : a)) });
  return (
    <div className="loot-editor">
      {table.groups.map((g) => {
        const draw = isDraw(g);
        return (
          <section key={g.at}>
            {draw && (
              <header>
                <span>
                  {g.rolls[1] > 1 ? `Se sortean ${countText(g.rolls)} de estas cosas` : "Sale una de estas cosas"}
                  {g.needs.length > 0 && `, ${needsText(g.needs)}`}
                </span>
                {g.chance !== null && <Chance label="Probabilidad del grupo" value={value(g, edit.drops[g.at], "chance") ?? 1} onChange={(chance) => change(g, { chance })} />}
              </header>
            )}
            {(g === table.groups[0] || draw) && g.drops.some((d) => d.count) && (
              <div className="loot-heads" aria-hidden>
                <span>Cantidad</span>
                <span>{draw ? "Frecuencia" : "Probabilidad"}</span>
              </div>
            )}
            <ul>
              {g.drops.map((d) => (
                <Drop key={d.at} group={g} drop={d} draw={draw} edit={edit} names={names} icon={icon} change={change} />
              ))}
            </ul>
          </section>
        );
      })}
      {edit.added.length > 0 && (
        <section>
          <ul>
            {edit.added.map((a, i) => (
              <li key={i} className="changed">
                <ItemPicture src={icon(a.item)} name={gameName(names, "item", a.item)} />
                <div>
                  <b>{gameName(names, "item", a.item)}</b>
                  <p>Añadido por ti</p>
                </div>
                {creature && (
                  <label className="loot-player">
                    <input type="checkbox" checked={a.player} onChange={(e) => setAdded(i, { player: e.target.checked })} />
                    Solo si la matas tú
                  </label>
                )}
                <Count value={a.count} onChange={(count) => setAdded(i, { count })} />
                <Chance label="Probabilidad" value={a.chance} onChange={(chance) => setAdded(i, { chance })} />
                <button type="button" className="btn-ghost !p-2" aria-label={`Quitar ${gameName(names, "item", a.item)}`} onClick={() => onChange({ ...edit, added: edit.added.filter((_, n) => n !== i) })}>
                  <IconTrash width={15} height={15} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!table.groups.length && !edit.added.length && <p className="text-[13px] text-ink-muted">En el juego no suelta nada.</p>}
      <div className="loot-foot">
        {adding ? (
          <div className="w-80">
            <ItemSearch
              names={names}
              ids={items}
              label={`¿Qué más suelta ${tableName(names, table.id).toLowerCase()}?`}
              onPick={(i) => {
                onChange({ ...edit, added: [...edit.added, { item: i.id, count: [1, 1], chance: 1, player: false }] });
                setAdding(false);
              }}
              max={6}
            />
          </div>
        ) : (
          <button type="button" className="btn" onClick={() => setAdding(true)}>
            <IconPlus width={14} height={14} /> Añadir algo
          </button>
        )}
        {table.groups.length > 0 && kindOf(table.id) !== "blocks" && (
          <label>
            Cantidad de todo
            <select className="field !h-9 !w-auto !py-0" value={Math.max(1, edit.times)} onChange={(e) => onChange({ ...edit, times: Number(e.target.value) })}>
              <option value={1}>Lo normal</option>
              {[2, 3, 5, 10].map((n) => (
                <option key={n} value={n}>
                  × {n}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </div>
  );
}

interface DropProps {
  group: LootGroup;
  drop: LootEntry;
  draw: boolean;
  edit: TableEdit;
  names: GameNames;
  icon: Props["icon"];
  change: (original: Parameters<typeof editDrop>[1], c: DropEdit) => void;
}

function Drop({ group: g, drop: d, draw, edit, names, icon, change }: DropProps) {
  const mine = edit.drops[d.at];
  const removed = !!mine?.removed;
  const name =
    d.kind === "empty" ? "Nada" : d.kind === "table" ? `Lo de «${tableName(names, d.id.replace("minecraft:", ""))}»` : d.kind === "other" ? "Lo que lleve dentro" : gameName(names, "item", d.id.replace(/^#/, ""));
  const count = value(d, mine, "count");
  // En un grupo de una sola cosa, su probabilidad puede estar en el grupo.
  const shared = g.drops.length === 1 && d.chance === null && g.chance !== null;
  const needs = draw ? d.needs : [...new Set([...g.needs, ...d.needs])];
  const total = odds(g, d, edit.drops, Math.max(1, edit.times));
  const touched = !!mine || (shared && !!edit.drops[g.at]);
  return (
    <li className={cx(touched && "changed", removed && "removed")}>
      <ItemPicture src={d.kind === "item" ? icon(d.id) : null} name={name} />
      <div>
        <b>{name}</b>
        <p>
          {removed ? "Ya no sale" : needsText(needs) || (d.kind === "empty" ? "Esta vez no sale nada" : draw || total < 1 ? "" : count && count[0] < 1 ? "Puede que no salga" : "Siempre")}
          {!removed && draw && `${needsText(needs) ? " · " : ""}sale el ${percent(total)} de las veces`}
        </p>
      </div>
      {!removed && (
        <>
          {count && <Count value={count} onChange={(c) => change(d, { count: c })} />}
          {draw && !d.ordered ? (
            <Num label="Frecuencia" title="Cuanto más alta, más a menudo sale frente a las demás" value={value(d, mine, "weight")} max={100000} onChange={(weight) => change(d, { weight })} />
          ) : (
            d.kind !== "empty" && <Chance label="Probabilidad" value={(shared ? value(g, edit.drops[g.at], "chance") : value(d, mine, "chance")) ?? 1} onChange={(chance) => change(shared ? g : d, { chance })} />
          )}
        </>
      )}
      {touched ? (
        <button
          type="button"
          className="btn-ghost !p-2"
          aria-label={`Dejar ${name} como en el juego`}
          title="Como en el juego"
          onClick={() => change(shared && !mine ? g : d, shared && !mine ? { chance: null } : { count: null, chance: null, weight: null, removed: false })}
        >
          <IconUndo width={15} height={15} />
        </button>
      ) : (
        <button type="button" className={cx("btn-ghost !p-2", d.kind === "empty" && "invisible")} aria-label={`Que no suelte ${name}`} title="Que no salga" onClick={() => change(d, { removed: true })}>
          <IconTrash width={15} height={15} />
        </button>
      )}
    </li>
  );
}

function Count({ value: [min, max], onChange }: { value: Range; onChange: (v: Range) => void }) {
  return (
    <span className="loot-count" role="group" aria-label="Cantidad">
      <Num label="Mínimo" min={0} max={640} value={Math.max(0, min)} onChange={(n) => onChange([n, Math.max(n, max, 1)])} />
      <span aria-hidden>a</span>
      <Num label="Máximo" min={1} max={640} value={max} onChange={(n) => onChange([Math.min(Math.max(0, min), n), n])} />
    </span>
  );
}

function Chance({ label, value: v, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  // Dos decimales bastan, pero no se redondea lo que nadie ha tocado.
  return <Num label={label} unit="%" min={0.01} max={100} step={0.01} value={Number((v * 100).toFixed(2))} onChange={(n) => onChange(n / 100)} />;
}

interface NumProps {
  label: string;
  title?: string;
  unit?: string;
  value: number;
  min?: number;
  max: number;
  step?: number;
  onChange: (n: number) => void;
}

/** Número que se guarda al terminar de escribir. */
function Num({ label, title, unit, value: v, min = 1, max, step = 1, onChange }: NumProps) {
  const show = (n: number) => String(n).replace(".", ",");
  const [text, setText] = useState(show(v));
  useEffect(() => setText(show(v)), [v]);
  const commit = () => {
    const n = Number(text.replace(",", "."));
    if (!text.trim() || !Number.isFinite(n)) return setText(show(v));
    const fixed = Math.min(max, Math.max(min, step === 1 ? Math.round(n) : n));
    setText(show(fixed));
    if (fixed !== v) onChange(fixed);
  };
  return (
    <span className="loot-num" title={title ?? label}>
      <input className="field" inputMode="decimal" aria-label={label} value={text} onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.select()} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
      {unit}
    </span>
  );
}
