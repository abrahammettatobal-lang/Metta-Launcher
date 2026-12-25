import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { gameData, modGameData, type ModGame } from "../services/api/gameData";
import { instancesList } from "../services/bridge";
import { GameSource, useGameNames } from "../services/game/gameFiles";
import { ensureGameFiles } from "../services/minecraft/gameFilesDownload";
import { recipeBook } from "../services/tools/recipes";
import { AnvilTab } from "../components/tools/AnvilTab";
import { CommandsTab } from "../components/tools/CommandsTab";
import { MaterialsTab } from "../components/tools/MaterialsTab";
import { OresTab } from "../components/tools/OresTab";
import { PortalsTab } from "../components/tools/PortalsTab";
import { PotionsTab } from "../components/tools/PotionsTab";
import { RecipesTab } from "../components/tools/RecipesTab";
import { ShapesTab } from "../components/tools/ShapesTab";
import { useAsync } from "../hooks/useAsync";
import { useStored } from "../hooks/useStored";
import { Empty } from "../ui/Empty";
import { IconBook } from "../ui/icons";
import { LoadError, Skeleton } from "../ui/Status";
import { Tabs, type TabItem } from "../ui/Tabs";
import { Topbar } from "../ui/Topbar";
import { tap } from "../utils/tap";
import "../styles/player.css";
import "../styles/making.css";
import "../styles/guide.css";

const TABS = [
  { value: "recipes", label: "Recetas" },
  { value: "materials", label: "Materiales" },
  { value: "anvil", label: "Encantar" },
  { value: "ores", label: "Minerales" },
  { value: "potions", label: "Pociones" },
  { value: "portals", label: "Portales" },
  { value: "shapes", label: "Formas" },
  { value: "commands", label: "Comandos" },
] satisfies TabItem<string>[];
type Tab = (typeof TABS)[number]["value"];
/** Las que salen de los archivos del juego. */
const FROM_GAME: Tab[] = ["recipes", "materials", "anvil", "ores"];

export function GuidePage() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.value === params.get("t"))?.value ?? "recipes";
  /** Una versión del juego (`v:1.21.11`) o una instancia con sus mods (`i:<id>`). */
  const [from, setFrom] = useStored("metta.guide.from", "");
  const { data: rows } = useAsync(instancesList, []);
  const modded = useMemo(() => (rows ?? []).filter((r) => r.loaderType !== "vanilla"), [rows]);
  const instance = modded.find((r) => from === `i:${r.id}`);
  const version = from.startsWith("v:") ? from.slice(2) : null;
  const { data: plain } = useAsync(() => gameData(version), [version]);
  const { data: found, error, loading, reload } = useAsync(async (): Promise<Partial<ModGame> | null> => {
    if (!rows) return new Promise(() => {});
    if (instance) return modGameData(instance.id);
    const data = await gameData(version);
    return data && { data };
  }, [instance?.id, version, !rows]);
  const data = found === null ? null : found?.data;
  const own = useGameNames();
  const names = useMemo(() => ({ ...own, ...found?.names }), [own, found]);
  const mods = useMemo(() => (found?.stations && found.origins ? { stations: found.stations, origins: found.origins } : undefined), [found]);
  const [fetching, setFetching] = useState(false);
  const fetchGame = async () => {
    setFetching(true);
    await tap("No se pudo descargar esa versión", () => ensureGameFiles(instance!.minecraftVersion, ["client"]));
    setFetching(false);
    void reload();
  };
  const book = useMemo(() => (data ? recipeBook(data) : null), [data]);
  const open = (next: Tab, item?: string) => setParams(item ? { t: next, item } : { t: next }, { replace: next === tab });
  const needsGame = FROM_GAME.includes(tab);
  return (
    <div>
      <Topbar
        title="Ayudas para jugar"
        subtitle="Recetas, encantamientos, alturas y cálculos, con los datos de tu versión del juego."
        actions={
          (needsGame || tab === "commands") && ((plain?.versions.length ?? 0) > 1 || modded.length > 0) ? (
            <select className="field w-auto max-w-[280px]" aria-label="Versión del juego o instancia" value={instance ? from : `v:${version ?? plain?.version ?? ""}`} onChange={(e) => setFrom(e.target.value)}>
              <optgroup label="Minecraft sin mods">
                {plain?.versions.map((v) => (
                  <option key={v} value={`v:${v}`}>
                    {v}
                  </option>
                ))}
              </optgroup>
              {modded.length > 0 && (
                <optgroup label="Con los mods de…">
                  {modded.map((r) => (
                    <option key={r.id} value={`i:${r.id}`}>
                      {r.name} ({r.minecraftVersion})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          ) : undefined
        }
      />
      <div className="mb-6">
        <Tabs label="Ayudas" items={TABS} value={tab} onChange={(t) => open(t)} />
      </div>
      {!needsGame ? (
        <>
          {tab === "potions" && <PotionsTab names={names} />}
          {tab === "portals" && <PortalsTab />}
          {tab === "shapes" && <ShapesTab />}
          {tab === "commands" && <CommandsTab version={data?.version ?? plain?.version ?? "1.21.11"} names={names} items={data?.items ?? []} />}
        </>
      ) : error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : loading && !data ? (
        <Skeleton rows={3} className="h-28" />
      ) : data === null && instance ? (
        <Empty
          icon={<IconBook width={22} height={22} />}
          title={`Falta Minecraft ${instance.minecraftVersion}`}
          description={`Las recetas de «${instance.name}» parten de las del juego, y esa versión no está descargada todavía.`}
          action={
            <button type="button" className="btn-gold" disabled={fetching} onClick={() => void fetchGame()}>
              {fetching ? "Descargando…" : "Descargarla"}
            </button>
          }
        />
      ) : data === null ? (
        <Empty
          icon={<IconBook width={22} height={22} />}
          title="Hace falta una versión del juego"
          description="Estas ayudas leen los archivos de Minecraft. Juega una vez con cualquier instancia y aparecerán."
          action={
            <Link className="btn-gold" to="/instances">
              Ver instancias
            </Link>
          }
        />
      ) : !data || !book ? (
        <Skeleton rows={3} className="h-28" />
      ) : (
        <GameSource.Provider value={instance?.id ?? null}>
          {tab === "recipes" && <RecipesTab book={book} names={names} items={data.items} mods={mods} item={params.get("item")} onItem={(id) => open("recipes", id)} onMaterials={(id) => open("materials", id)} />}
          {tab === "materials" && <MaterialsTab book={book} names={names} items={data.items} add={params.get("item")} onRecipe={(id) => open("recipes", id)} />}
          {tab === "anvil" && <AnvilTab data={data} names={names} />}
          {tab === "ores" && <OresTab ores={data.ores} names={names} />}
        </GameSource.Provider>
      )}
    </div>
  );
}
