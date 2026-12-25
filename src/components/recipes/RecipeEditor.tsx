import { useState } from "react";
import type { GameData } from "../../services/api/gameData";
import type { OwnRecipe } from "../../services/api/ownRecipes";
import { gameName, useItemIcons, type GameNames } from "../../services/game/gameFiles";
import { changeKind, clash, emptyRecipe, GROUPS, isOven, KINDS, onTable, recipeProblem } from "../../services/recipes/own";
import type { RecipeBook } from "../../services/tools/recipes";
import { cx } from "../../ui/cx";
import { IconArrowRight } from "../../ui/icons";
import { Notice } from "../../ui/Status";
import { ItemPicture, ItemSearch } from "../game/ItemSearch";

interface Props {
  data: GameData;
  book: RecipeBook;
  names: GameNames;
  /** La que se está cambiando, o `null` para una nueva. */
  initial: OwnRecipe | null;
  removed: string[];
  onSave: (r: OwnRecipe) => Promise<boolean>;
  onCancel: () => void;
  onRemoveVanilla: (item: string) => void;
}

/** Nombre de un objeto o de un grupo como `#minecraft:planks`. */
export const thingName = (names: GameNames, id: string) => (id.startsWith("#") ? (GROUPS.find((g) => g.tag === id)?.label ?? id) : gameName(names, "item", id));

export function RecipeEditor({ data, book, names, initial, removed, onSave, onCancel, onRemoveVanilla }: Props) {
  const [recipe, setRecipe] = useState<OwnRecipe>(initial ?? emptyRecipe());
  const [brush, setBrush] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const kind = KINDS.find((k) => k.value === recipe.kind)!;
  const problem = recipeProblem(recipe);
  const same = problem ? null : clash(recipe, book, removed);
  const first = (id: string) => book.options([id])[0] ?? id;
  const icon = useItemIcons([recipe.result, brush, ...recipe.cells].filter((id): id is string => !!id).map(first));
  const picture = (id: string) => icon(first(id));
  const name = (id: string) => thingName(names, id);
  const paint = (i: number) => {
    // Sin nada elegido, o con lo mismo, la casilla se vacía.
    const next = recipe.cells[i] === brush ? null : brush;
    setRecipe({ ...recipe, cells: recipe.cells.map((c, n) => (n === i ? next : c)) });
  };
  const setResult = () => brush && !brush.startsWith("#") && setRecipe({ ...recipe, result: brush });
  const save = async () => {
    setBusy(true);
    const ok = await onSave(recipe);
    setBusy(false);
    if (ok) {
      setRecipe(emptyRecipe());
      setBrush(null);
    }
  };
  const groups = GROUPS.filter((g) => data.tags[g.tag]?.length);
  const cells = onTable(recipe.kind) ? recipe.cells : recipe.cells.slice(0, 1);
  return (
    <div className="maker">
      <div className="chips">
        {KINDS.map((k) => (
          <button key={k.value} type="button" className={cx("chip", k.value === recipe.kind && "on")} aria-pressed={k.value === recipe.kind} onClick={() => setRecipe(changeKind(recipe, k.value))}>
            {k.label}
          </button>
        ))}
      </div>
      <div className="maker-body">
        <div>
          <p className="maker-help">{kind.help}</p>
          <div className="maker-table">
            <div className="recipe-grid" style={{ gridTemplateColumns: `repeat(${onTable(recipe.kind) ? 3 : 1}, 52px)` }}>
              {cells.map((c, i) => (
                <button key={i} type="button" className="recipe-cell" aria-label={c ? `Casilla ${i + 1}: ${name(c)}` : `Casilla ${i + 1}, vacía`} title={c ? name(c) : undefined} onClick={() => paint(i)}>
                  {c ? <ItemPicture src={picture(c)} name={name(c)} /> : <span className="slot" />}
                  {c?.startsWith("#") && <i aria-hidden>+</i>}
                </button>
              ))}
            </div>
            <IconArrowRight width={20} height={20} className="shrink-0 text-ink-faint" />
            <div className="maker-result">
              <button type="button" className="recipe-cell" aria-label={recipe.result ? `Se consigue: ${name(recipe.result)}` : "Lo que se consigue, vacío"} title={recipe.result ? name(recipe.result) : undefined} onClick={setResult}>
                {recipe.result ? <ItemPicture src={picture(recipe.result)} name={name(recipe.result)} count={recipe.count} /> : <span className="slot" />}
              </button>
              {isOven(recipe.kind) ? (
                <>
                  <label>
                    Segundos
                    <input className="field" type="number" min={1} max={3600} value={recipe.seconds ?? ""} onChange={(e) => setRecipe({ ...recipe, seconds: Number(e.target.value) || null })} />
                  </label>
                  <label>
                    Experiencia
                    <input className="field" type="number" min={0} max={100} step={0.1} value={recipe.xp ?? 0} onChange={(e) => setRecipe({ ...recipe, xp: Number(e.target.value) })} />
                  </label>
                </>
              ) : (
                <label>
                  Cantidad
                  <input className="field" type="number" min={1} max={64} value={recipe.count || ""} onChange={(e) => setRecipe({ ...recipe, count: Math.round(Number(e.target.value)) })} />
                </label>
              )}
            </div>
          </div>
        </div>
        <div className="min-w-0">
          <ItemSearch names={names} ids={data.items} label="Elige un objeto y pulsa las casillas donde va" onPick={(i) => setBrush(i.id)} max={6} />
          {brush ? (
            <p className="maker-brush">
              <ItemPicture src={picture(brush)} name={name(brush)} />
              <span>
                <b>{name(brush)}</b>
                <small>{brush.startsWith("#") ? "Vale cualquiera de ellos. Solo como ingrediente." : "Púlsalo otra vez en una casilla para quitarlo."}</small>
              </span>
              <button type="button" className="btn-ghost" onClick={() => setBrush(null)}>
                Soltar
              </button>
            </p>
          ) : (
            <div className="chips">
              {groups.map((g) => (
                <button key={g.tag} type="button" className="chip" onClick={() => setBrush(g.tag)}>
                  {g.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {same && (
        <Notice tone="warn">
          <span>El juego ya usa esto para hacer {gameName(names, "item", same.result)}. Con las dos a la vez, no se sabe cuál saldría.</span>
          <button type="button" className="btn" onClick={() => onRemoveVanilla(same.result)}>
            Quitar la del juego
          </button>
        </Notice>
      )}
      <div className="flex items-center gap-3">
        <button type="button" className="btn-gold" disabled={!!problem || busy} onClick={() => void save()}>
          {initial ? "Guardar cambios" : "Añadir receta"}
        </button>
        {(initial || recipe.cells.some(Boolean) || recipe.result) && (
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              setRecipe(emptyRecipe());
              onCancel();
            }}
          >
            {initial ? "Cancelar" : "Vaciar"}
          </button>
        )}
        {problem && <small className="text-[13px] text-ink-faint">{problem}</small>}
      </div>
    </div>
  );
}
