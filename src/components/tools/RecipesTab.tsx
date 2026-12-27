import { useMemo, useState } from "react";
import type { ModGame, Recipe, RecipeKind } from "../../services/api/gameData";
import { allItems, gameName, pretty, useItemIcons, type Findable, type GameNames } from "../../services/game/gameFiles";
import type { RecipeBook } from "../../services/tools/recipes";
import { Card } from "../../ui/Card";
import { IconArrowRight } from "../../ui/icons";
import { ItemPicture, ItemSearch } from "../game/ItemSearch";
import { locale } from "../../i18n";

const KINDS: Record<RecipeKind, string> = {
  shaped: "Mesa de trabajo",
  shapeless: "Mesa de trabajo, en cualquier orden",
  smelting: "Horno",
  blasting: "Alto horno",
  smoking: "Ahumador",
  campfire: "Fogata",
  stonecutting: "Cortapiedras",
  smithing: "Mesa de herrería",
  machine: "Máquina de un mod",
};
/** El alto horno, el ahumador y la fogata repiten lo del horno. */
const REPEATS: RecipeKind[] = ["blasting", "smoking", "campfire"];
const POPULAR = ["crafting_table", "torch", "chest", "furnace", "iron_pickaxe", "shield", "bow", "enchanting_table", "anvil", "piston", "hopper", "beacon"].map((i) => `minecraft:${i}`);
const MAX_USES = 60;
const PAGE = 90;

interface Props {
  book: RecipeBook;
  names: GameNames;
  items: string[];
  /** Con una instancia elegida: nombres de sus máquinas y de sus mods. */
  mods?: Pick<ModGame, "stations" | "origins">;
  item: string | null;
  onItem: (id: string) => void;
  onMaterials: (id: string) => void;
}

export function RecipesTab({ book, names, items, mods, item, onItem, onMaterials }: Props) {
  const recipes = item ? book.of(item) : [];
  const shown = recipes.filter((r) => !REPEATS.includes(r.kind));
  const list = shown.length ? shown : recipes;
  const uses = item ? [...new Set(book.uses(item).map((r) => r.result))].filter((id) => id !== item) : [];
  const results = item ? uses.slice(0, MAX_USES) : POPULAR;
  const icon = useItemIcons([...(item ? [item] : []), ...results, ...list.flatMap((r) => [r.result, ...(r.also ?? []).map((m) => m.id), ...r.cells.flatMap((c) => book.options(c).slice(0, 1))])]);
  const origin = item && mods?.origins[item.split(":")[0]];
  const name = (id: string) => gameName(names, "item", id);
  return (
    <div className="space-y-6">
      <ItemSearch names={names} ids={items} label="¿Qué quieres fabricar?" onPick={(i) => onItem(i.id)} />
      {item && (
        <Card
          title={
            <span className="flex items-center gap-3">
              <ItemPicture src={icon(item)} name={name(item)} />
              {name(item)}
              {origin && <small className="text-[13px] font-normal text-ink-faint">de {origin}</small>}
            </span>
          }
          action={
            book.main(item) && (
              <button type="button" className="btn" onClick={() => onMaterials(item)}>
                Calcular materiales
              </button>
            )
          }
        >
          {list.length ? (
            <div className="recipes">
              {list.map((r, i) => (
                <RecipeView key={i} recipe={r} book={book} icon={icon} names={names} stations={mods?.stations} onItem={onItem} />
              ))}
            </div>
          ) : (
            <p className="text-[13.5px] text-ink-muted">No se fabrica: se encuentra por el mundo, se consigue de criaturas o con comercio.</p>
          )}
        </Card>
      )}
      {results.length > 0 && (
        <Card title={item ? "Sirve para hacer" : "Las más buscadas"}>
          <ul className="bag-results !mt-0">
            {results.map((id) => (
              <li key={id}>
                <button type="button" onClick={() => onItem(id)}>
                  <ItemPicture src={icon(id)} name={name(id)} />
                  {name(id)}
                </button>
              </li>
            ))}
          </ul>
          {uses.length > MAX_USES && <p className="mt-3 text-[13px] text-ink-faint">Y {uses.length - MAX_USES} cosas más.</p>}
        </Card>
      )}
      {!item && mods && <ByMod names={names} items={items} origins={mods.origins} onItem={onItem} />}
    </div>
  );
}

/** Todo lo que añade cada mod, para curiosear sin saber cómo se llama. */
function ByMod({ names, items, origins, onItem }: { names: GameNames; items: string[]; origins: Record<string, string>; onItem: (id: string) => void }) {
  const [mod, setMod] = useState("");
  const [shown, setShown] = useState(PAGE);
  const groups = useMemo(() => {
    const out = new Map<string, Findable[]>();
    for (const i of allItems(names, items)) {
      const space = i.id.split(":")[0];
      if (space !== "minecraft") out.set(space, [...(out.get(space) ?? []), i]);
    }
    return [...out].map(([space, list]) => ({ space, list, title: origins[space] ?? pretty(space) })).sort((a, b) => a.title.localeCompare(b.title, locale()));
  }, [names, items, origins]);
  const open = groups.find((g) => g.space === mod) ?? groups[0];
  const page = open?.list.slice(0, shown) ?? [];
  const icon = useItemIcons(page.map((i) => i.id));
  if (!open) return null;
  return (
    <Card
      title="Lo que añade cada mod"
      action={
        <select
          className="field w-auto max-w-[260px]"
          aria-label="Mod"
          value={open.space}
          onChange={(e) => {
            setMod(e.target.value);
            setShown(PAGE);
          }}
        >
          {groups.map((g) => (
            <option key={g.space} value={g.space}>
              {g.title} ({g.list.length})
            </option>
          ))}
        </select>
      }
    >
      <ul className="bag-results !mt-0">
        {page.map((i) => (
          <li key={i.id}>
            <button type="button" onClick={() => onItem(i.id)}>
              <ItemPicture src={icon(i.id)} name={i.name} />
              {i.name}
            </button>
          </li>
        ))}
      </ul>
      {open.list.length > shown && (
        <button type="button" className="btn mt-4" onClick={() => setShown((n) => n + PAGE)}>
          Ver más ({open.list.length - shown})
        </button>
      )}
    </Card>
  );
}

const percent = (chance?: number) => (chance === undefined ? "" : `${(chance * 100).toLocaleString(locale(), { maximumFractionDigits: 1 })} %`);

interface ViewProps {
  recipe: Recipe;
  book: RecipeBook;
  icon: (id: string) => string | null;
  names: GameNames;
  stations?: Record<string, string>;
  onItem: (id: string) => void;
}

function RecipeView({ recipe: r, book, icon, names, stations, onItem }: ViewProps) {
  const name = (id: string) => gameName(names, "item", id);
  const cooking = r.time !== null;
  const station = (id: string) => stations?.[id] ?? pretty(id);
  const liquid = (id: string) => (id.startsWith("#") ? pretty(id) : names[`fluid.${id.replace(/[:/]/g, ".")}`] ?? gameName(names, "block", id));
  const extras = [...(r.chance === undefined ? [] : [{ id: r.result, count: r.count, chance: r.chance }]), ...(r.also ?? [])];
  return (
    <figure className="recipe">
      <div className="flex items-center gap-4">
        <div className="recipe-grid" style={{ gridTemplateColumns: `repeat(${r.width}, 40px)` }}>
          {r.cells.map((cell, i) => {
            const all = book.options(cell);
            // Una etiqueta sin nada dentro es de un mod que no está: mejor decirlo que dejar un hueco.
            if (!all.length) return <span key={i} className="slot" title={cell[0] && `Algo de «${pretty(cell[0])}»`}>{cell[0] && <em>?</em>}</span>;
            const label = all.length > 1 ? `${name(all[0])} o parecido: ${all.slice(0, 8).map(name).join(", ")}${all.length > 8 ? "…" : ""}` : name(all[0]);
            return (
              <button key={i} type="button" className="recipe-cell" aria-label={label} title={label} onClick={() => onItem(all[0])}>
                <ItemPicture src={icon(all[0])} name={label} />
                {all.length > 1 && <i aria-hidden="true">+</i>}
              </button>
            );
          })}
        </div>
        <IconArrowRight width={18} height={18} className="shrink-0 text-ink-faint" />
        <ItemPicture src={icon(r.result)} name={name(r.result)} count={r.count} />
      </div>
      <figcaption>
        {r.station ? station(r.station) : KINDS[r.kind]}
        {cooking && ` · ${Math.round(r.time! / 20)} s`}
        {r.steps && (
          <span className="block">
            Pasos: {r.steps.map(station).join(" → ")}
            {r.loops && `, ${r.loops} veces`}
          </span>
        )}
        {r.fluids?.map((f) => (
          <span key={f.id} className="block">
            Con {f.amount.toLocaleString(locale())} mB de {liquid(f.id).toLowerCase()}
          </span>
        ))}
        {extras.length > 0 && (
          <span className="block">
            {r.chance === undefined ? "También: " : "Puede salir: "}
            {extras.map((m) => `${name(m.id)}${m.count > 1 ? ` ×${m.count}` : ""}${m.chance ? ` (${percent(m.chance)})` : ""}`).join(", ")}
          </span>
        )}
      </figcaption>
    </figure>
  );
}
