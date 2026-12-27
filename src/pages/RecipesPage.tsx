import { useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { modGameData } from "../services/api/gameData";
import { ownRecipes, ownRecipesExport, ownRecipesSave, type OwnRecipe, type OwnRecipes } from "../services/api/ownRecipes";
import { GameSource, gameName, useGameNames, useItemIcons } from "../services/game/gameFiles";
import { isOven, KINDS, onTable, usefulIdeas } from "../services/recipes/own";
import { recipeBook } from "../services/tools/recipes";
import { ItemPicture, ItemSearch } from "../components/game/ItemSearch";
import { RecipeEditor, thingName } from "../components/recipes/RecipeEditor";
import { errorText, useAsync } from "../hooks/useAsync";
import { Card } from "../ui/Card";
import { Empty } from "../ui/Empty";
import { IconArrowLeft, IconArrowRight, IconDownload, IconPencil, IconTrash, IconX } from "../ui/icons";
import { LoadError, Skeleton } from "../ui/Status";
import { Topbar } from "../ui/Topbar";
import { tap, toastOk, toastWarn } from "../utils/tap";
import "../styles/player.css";
import "../styles/guide.css";
import "../styles/lists.css";
import "../styles/recipes.css";
import { t } from "../i18n";

/** Los nombres y dibujos salen también de los mods de ese mundo. */
export function RecipesPage() {
  const [params] = useSearchParams();
  return (
    <GameSource.Provider value={params.get("world")}>
      <RecipesOfWorld />
    </GameSource.Provider>
  );
}

function RecipesOfWorld() {
  const [params] = useSearchParams();
  const world = params.get("world") ?? "";
  const version = params.get("version") ?? "";
  const { data, error, reload, setData } = useAsync(async () => {
    const [game, own] = await Promise.all([modGameData(world, version), ownRecipes(world)]);
    return { game: game?.data ?? null, own };
  }, [world, version]);
  const names = useGameNames();
  const [editing, setEditing] = useState<number | null>(null);
  const form = useRef<HTMLDivElement>(null);
  const game = data?.game ?? null;
  const own = data?.own ?? { recipes: [], removed: [] };
  const book = useMemo(() => (game ? recipeBook(game) : null), [game]);
  const ideas = useMemo(() => (game ? usefulIdeas(game.items, own.recipes) : []), [game, own]);
  const first = (id: string) => book?.options([id])[0] ?? id;
  const used = [...own.recipes, ...ideas.map((i) => i.recipe)].flatMap((r) => [r.result, ...r.cells.filter((c): c is string => !!c)]);
  const icon = useItemIcons([...used.map(first)]);
  const store = async (next: OwnRecipes, done: string) => {
    try {
      await ownRecipesSave(world, version, next);
      setData((d) => d && { ...d, own: next });
      toastOk(done, "Vale al entrar en el mundo. Si ya estás dentro, escribe /reload en el chat.");
      return true;
    } catch (e) {
      toastWarn("No se guardó", errorText(e));
      return false;
    }
  };
  const saveOne = async (r: OwnRecipe) => {
    const recipes = editing === null ? [...own.recipes, r] : own.recipes.map((o, i) => (i === editing ? r : o));
    const ok = await store({ ...own, recipes }, editing === null ? "Receta añadida" : "Receta cambiada");
    if (ok) setEditing(null);
    return ok;
  };
  const removeVanilla = (item: string) => {
    if (!own.removed.includes(item)) void store({ ...own, removed: [...own.removed, item] }, `${gameName(names, "item", item)}: receta del juego quitada`);
  };
  const exportPack = () =>
    tap("Exportar recetas", async () => {
      const dest = await saveDialog({ defaultPath: `recetas-${params.get("name") ?? "mundo"}.zip`, filters: [{ name: t("Paquete de datos"), extensions: ["zip"] }] });
      if (!dest) return;
      await ownRecipesExport(world, dest);
      toastOk("Recetas exportadas", "Se puede poner en otro mundo o en un servidor como paquete de datos.");
    });
  return (
    <div className="space-y-6">
      <Topbar
        title={
          <span className="flex items-center gap-3">
            <Link to="/worlds" className="btn-ghost !p-2" aria-label="Volver a los mundos">
              <IconArrowLeft width={17} height={17} />
            </Link>
            Recetas propias
          </span>
        }
        subtitle={`Inventa recetas para «${params.get("name") ?? "este mundo"}» o cambia las del juego. No hace falta ningún mod.`}
        actions={
          own.recipes.length + own.removed.length > 0 && (
            <button type="button" className="btn" onClick={() => void exportPack()}>
              <IconDownload width={14} height={14} /> Exportar
            </button>
          )
        }
      />
      {error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !data ? (
        <Skeleton rows={3} className="h-40" />
      ) : !game || !book || game.version !== version ? (
        <Empty title={`Falta descargar Minecraft ${version}`} description="Abre una vez la instancia de este mundo para que el launcher conozca sus objetos y recetas." />
      ) : (
        <>
          <div ref={form}>
            <Card title={editing === null ? "Nueva receta" : "Cambiar receta"}>
              <RecipeEditor
                key={editing ?? "nueva"}
                data={game}
                book={book}
                names={names}
                initial={editing === null ? null : (own.recipes[editing] ?? null)}
                removed={own.removed}
                onSave={saveOne}
                onCancel={() => setEditing(null)}
                onRemoveVanilla={removeVanilla}
              />
            </Card>
          </div>
          {own.recipes.length > 0 && (
            <Card title={`Tus recetas (${own.recipes.length})`}>
              <ul className="own-recipes">
                {own.recipes.map((r, i) => (
                  <li key={i}>
                    <Small recipe={r} icon={(id) => icon(first(id))} name={(id) => thingName(names, id)} />
                    <div>
                      <b>
                        {r.count > 1 && `${r.count} × `}
                        {thingName(names, r.result)}
                      </b>
                      <p>
                        {KINDS.find((k) => k.value === r.kind)?.label}
                        {isOven(r.kind) && r.seconds ? ` · ${r.seconds} s` : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn-ghost !p-2"
                      aria-label={`Cambiar ${thingName(names, r.result)}`}
                      title="Cambiar"
                      onClick={() => {
                        setEditing(i);
                        form.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
                      }}
                    >
                      <IconPencil width={15} height={15} />
                    </button>
                    <button
                      type="button"
                      className="btn-ghost !p-2"
                      aria-label={`Quitar ${thingName(names, r.result)}`}
                      title="Quitar"
                      onClick={() => {
                        setEditing(null);
                        void store({ ...own, recipes: own.recipes.filter((_, n) => n !== i) }, "Receta quitada");
                      }}
                    >
                      <IconTrash width={15} height={15} />
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {ideas.length > 0 && (
            <Card title="Ideas para añadir">
              <ul className="own-recipes ideas">
                {ideas.map((i) => (
                  <li key={i.title}>
                    <button type="button" onClick={() => void store({ ...own, recipes: [...own.recipes, i.recipe] }, "Receta añadida")}>
                      <Small recipe={i.recipe} icon={(id) => icon(first(id))} name={(id) => thingName(names, id)} />
                      <b>{i.title}</b>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card title="Quitar recetas del juego">
            <ItemSearch names={names} ids={game.items} label="¿Qué no se debería poder fabricar?" placeholder="Dinamita, elytra, cama…" onPick={(i) => (book.of(i.id).length ? removeVanilla(i.id) : toastWarn("Eso no se fabrica", `${i.name} no tiene ninguna receta en el juego.`))} max={6} />
            {own.removed.length > 0 && (
              <div className="chips mt-4">
                {own.removed.map((id) => (
                  <button key={id} type="button" className="chip" title="Volver a permitirla" onClick={() => void store({ ...own, removed: own.removed.filter((r) => r !== id) }, "Vuelve la receta del juego")}>
                    {gameName(names, "item", id)} <IconX width={12} height={12} />
                  </button>
                ))}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

function Small({ recipe: r, icon, name }: { recipe: OwnRecipe; icon: (id: string) => string | null; name: (id: string) => string }) {
  const cells = r.kind === "shaped" ? r.cells : r.cells.filter(Boolean);
  const width = onTable(r.kind) ? 3 : 1;
  return (
    <span className="small-recipe">
      <span style={{ gridTemplateColumns: `repeat(${Math.min(width, Math.max(1, cells.length))}, 20px)` }}>
        {cells.map((c, i) => (c ? <ItemPicture key={i} src={icon(c)} name={name(c)} /> : <span key={i} className="slot" />))}
      </span>
      <IconArrowRight width={13} height={13} className="text-ink-faint" />
      <ItemPicture src={icon(r.result)} name={name(r.result)} count={r.count} />
    </span>
  );
}
