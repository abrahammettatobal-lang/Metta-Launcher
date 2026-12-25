import { useEffect, useMemo, useState } from "react";
import { gameName, useItemIcons, type GameNames } from "../../services/game/gameFiles";
import { planMaterials, stacks, type RecipeBook } from "../../services/tools/recipes";
import { useStored } from "../../hooks/useStored";
import { Card } from "../../ui/Card";
import { IconTrash } from "../../ui/icons";
import { copyText } from "../../utils/copy";
import { ItemPicture, ItemSearch } from "../game/ItemSearch";

type Target = { id: string; count: number };

interface Props {
  book: RecipeBook;
  names: GameNames;
  items: string[];
  /** Objeto que se trae de otra pestaña. */
  add: string | null;
  onRecipe: (id: string) => void;
}

/** Lista de la compra: qué reunir para fabricar varias cosas. */
export function MaterialsTab({ book, names, items, add, onRecipe }: Props) {
  const [targets, setTargets] = useStored<Target[]>("metta.guide.materials", []);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [all, setAll] = useState(false);
  const include = (id: string) => setTargets((list) => (list.some((t) => t.id === id) ? list : [...list, { id, count: 1 }]));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al llegar con un objeto nuevo
  useEffect(() => void (add && include(add)), [add]);
  const valid = targets.filter((t) => t.count > 0);
  const plan = planMaterials(book, valid, (key) => all || open.has(key));
  const icon = useItemIcons([...targets.map((t) => t.id), ...plan.materials.map((m) => m.options[0]), ...plan.crafts.map((c) => c.options[0])]);
  const name = (options: string[]) => gameName(names, "item", options[0]) + (options.length > 1 ? " o parecido" : "");
  const craftable = useMemo(() => items.filter((id) => book.main(id)), [items, book]);
  const copy = () => copyText(plan.materials.map((m) => `${m.count} × ${name(m.options)}`).join("\n"), "Lista copiada");
  return (
    <div className="space-y-6">
      <ItemSearch names={names} label="Añade lo que quieres fabricar" ids={craftable} onPick={(i) => include(i.id)} />
      {targets.length > 0 && (
        <>
          <Card
            title="Vas a fabricar"
            action={
              <button type="button" className="btn-ghost" onClick={() => setTargets([])}>
                Vaciar
              </button>
            }
          >
            <ul className="rule-list items">
              {targets.map((t) => (
                <li key={t.id}>
                  <ItemPicture src={icon(t.id)} name={name([t.id])} />
                  <div>
                    <b>{name([t.id])}</b>
                  </div>
                  <input
                    className="field !w-24"
                    type="number"
                    min={1}
                    max={99999}
                    aria-label={`Cantidad de ${name([t.id])}`}
                    value={t.count || ""}
                    onChange={(e) => {
                      const count = Math.min(99999, Math.max(0, Math.floor(Number(e.target.value)) || 0));
                      setTargets(targets.map((x) => (x.id === t.id ? { ...x, count } : x)));
                    }}
                  />
                  <button type="button" className="btn-ghost" aria-label={`Quitar ${name([t.id])}`} onClick={() => setTargets(targets.filter((x) => x.id !== t.id))}>
                    <IconTrash width={14} height={14} />
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          {plan.materials.length > 0 && (
            <div className="grid items-start gap-6 lg:grid-cols-2">
              <Card
                title="Necesitas"
                action={
                  <div className="flex gap-2">
                    <button type="button" className={all ? "chip on" : "chip"} aria-pressed={all} onClick={() => setAll(!all)}>
                      Hasta lo más básico
                    </button>
                    <button type="button" className="btn" onClick={() => void copy()}>
                      Copiar
                    </button>
                  </div>
                }
              >
                <ul className="rule-list items">
                  {plan.materials.map((m) => (
                    <li key={m.key}>
                      <ItemPicture src={icon(m.options[0])} name={name(m.options)} />
                      <div>
                        <b>
                          {m.count} × {name(m.options)}
                        </b>
                        {m.count >= 64 && <p>{stacks(m.count)}</p>}
                      </div>
                      {m.craftable && (
                        <button type="button" className="btn-ghost" onClick={() => setOpen(new Set([...open, m.key]))}>
                          Fabricar
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </Card>
              <Card title="En este orden">
                <ol className="rule-list items">
                  {plan.crafts.map((c) => (
                    <li key={c.key}>
                      <ItemPicture src={icon(c.options[0])} name={name(c.options)} />
                      <div>
                        <b>
                          {c.made} × {name(c.options)}
                        </b>
                        <p>{c.times === 1 ? "Se fabrica una vez" : `Se fabrica ${c.times} veces`}</p>
                      </div>
                      {open.has(c.key) && !all ? (
                        <button type="button" className="btn-ghost" onClick={() => setOpen(new Set([...open].filter((k) => k !== c.key)))}>
                          Ya lo tengo
                        </button>
                      ) : (
                        <button type="button" className="btn-ghost" onClick={() => onRecipe(c.options[0])}>
                          Receta
                        </button>
                      )}
                    </li>
                  ))}
                </ol>
                {plan.spare.length > 0 && <p className="mt-3 text-[13px] text-ink-muted">Te sobrará: {plan.spare.map((s) => `${s.count} × ${name(s.options)}`).join(", ")}.</p>}
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}
