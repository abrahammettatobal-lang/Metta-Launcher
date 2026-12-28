import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { recipeRead, recipeSave, type CodeEdit, type Recipe, type TweakValue } from "../services/api/codelab";
import {
  adaptRecipe,
  availableTweaks,
  compileTweaks,
  emptyRecipe,
  ensureCode,
  exportRecipe,
  importRecipe,
  manualEdits,
  samePlace,
  setTweak,
  unsupportedReason,
  withManualEdit,
  withManualEdits,
} from "../services/codelab/recipe";
import { TWEAK_GROUPS, TWEAK_PACKS, TWEAKS, tweakById, type Tweak, type TweakGroup } from "../services/codelab/tweaks";
import type { InstanceRow } from "../services/bridge";
import { launchInstance } from "../services/launchInstance";
import { useRunningGames } from "../services/runningGames";
import { Catalogue } from "../components/codelab/Catalogue";
import { ChangeList } from "../components/codelab/ChangeList";
import { CodeExplorer } from "../components/codelab/CodeExplorer";
import { TweakCard } from "../components/codelab/TweakCard";
import { useAsync } from "../hooks/useAsync";
import { useInstances } from "../hooks/useInstances";
import { ask } from "../ui/dialogs/ask";
import { Empty } from "../ui/Empty";
import { InstancePicker } from "../ui/InstancePicker";
import { Menu } from "../ui/Menu";
import { LoadError, Notice } from "../ui/Status";
import { Tabs } from "../ui/Tabs";
import { Toggle } from "../ui/Toggle";
import { Topbar } from "../ui/Topbar";
import { IconFlask, IconPlay } from "../ui/icons";
import { cx } from "../ui/cx";
import { tap, toastOk, toastWarn } from "../utils/tap";
import { t as translate } from "../i18n";

export function LabPage() {
  const nav = useNavigate();
  const { rows, current, select, loaded, error } = useInstances();
  const reason = current && unsupportedReason(current);
  return (
    <div className="space-y-5">
      <Topbar
        title="Laboratorio"
        subtitle="Cambia el código de Minecraft sin saber programar. El juego original no se toca."
        actions={<InstancePicker rows={rows} current={current} onSelect={select} />}
      />
      {error && <LoadError message={error} />}
      {loaded && !current && (
        <Empty
          title="Primero crea una instancia"
          action={
            <button type="button" className="btn-gold" onClick={() => nav("/create")}>
              Crear instancia
            </button>
          }
        />
      )}
      {current &&
        (reason ? (
          <Empty icon={<IconFlask width={22} height={22} />} title="Aquí no se puede" description={reason} />
        ) : (
          <Lab key={current.id} row={current} />
        ))}
    </div>
  );
}

type Tab = "ajustes" | "listas" | "codigo" | "cambios";

function Lab({ row }: { row: InstanceRow }) {
  const version = row.minecraftVersion;
  const running = useRunningGames().some((g) => g.instanceId === row.id);
  const { data, error, reload, setData } = useAsync(async () => {
    await ensureCode(version);
    const available = await availableTweaks(version);
    let recipe = await recipeRead(row.instancePath);
    let lost: string[] = [];
    if (recipe.version !== version) {
      const had = recipe.edits.length > 0;
      ({ recipe, lost } = await adaptRecipe(recipe, version));
      if (had) await recipeSave(row.instancePath, recipe);
    }
    return { recipe, available, lost };
  }, [row.instancePath, version]);
  const [tab, setTab] = useState<Tab>("ajustes");
  const [group, setGroup] = useState<TweakGroup | "">("");
  const [query, setQuery] = useState("");

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TWEAKS.filter(
      (t) =>
        data?.available.has(t.id) &&
        (q ? `${translate(t.name)} ${translate(t.what)}`.toLowerCase().includes(q) : !group || t.group === group),
    );
  }, [data, group, query]);

  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data)
    return (
      <div className="lab-loading" role="status">
        <span className="skeleton h-28" />
        <p>Leyendo el código de Minecraft {version}. La primera vez se descargan los nombres que publica Mojang (unos 10 MB).</p>
      </div>
    );

  const { recipe, available } = data;
  const total = Object.keys(recipe.tweaks).length + manualEdits(recipe).length;

  /** Guarda y, si el código no lo admite, lo deja como estaba. */
  const store = (next: Recipe) =>
    tap("Guardar el cambio", async () => {
      setData((prev) => prev && { ...prev, recipe: next });
      try {
        await recipeSave(row.instancePath, next);
      } catch (e) {
        setData((prev) => prev && { ...prev, recipe });
        throw e;
      }
    });
  const withTweaks = (tweaks: Recipe["tweaks"], base = recipe): Recipe => {
    const { edits } = compileTweaks(tweaks, available);
    return { ...base, version, tweaks, edits: [...edits, ...manualEdits(base)] };
  };
  const change = (tweak: Tweak, value: TweakValue | null) => {
    const { [tweak.id]: _old, ...rest } = recipe.tweaks;
    void store(withTweaks(value === null ? rest : setTweak(recipe.tweaks, tweak, value)));
  };
  const removeEdit = (edit: CodeEdit) =>
    void store({ ...recipe, edits: recipe.edits.filter((e) => e.source !== "manual" || !samePlace(e, edit)) });
  const applyPack = (id: string) => {
    const pack = TWEAK_PACKS.find((p) => p.id === id)!;
    const usable = Object.entries(pack.tweaks).filter(([t]) => available.has(t));
    void store({ ...withTweaks({ ...recipe.tweaks, ...Object.fromEntries(usable) }), enabled: true }).then(() =>
      toastOk(pack.name, "Se notará la próxima vez que abras el juego."),
    );
  };
  const removePack = (id: string) => {
    const pack = TWEAK_PACKS.find((p) => p.id === id)!;
    void store(withTweaks(Object.fromEntries(Object.entries(recipe.tweaks).filter(([t]) => !(t in pack.tweaks)))));
  };
  const clear = async () => {
    const yes = await ask.confirm({
      title: "¿Quitar todos los cambios?",
      message: `${row.name} volverá a ser el Minecraft original. Tus mundos no se tocan.`,
      confirmLabel: "Quitar todo",
      danger: true,
    });
    if (yes) await store(emptyRecipe(version));
  };
  const share = () =>
    tap("Copiar la receta", async () => {
      await navigator.clipboard.writeText(exportRecipe(recipe, row.name));
      toastOk("Receta copiada", "Pégala donde quieras. Solo contiene tus cambios, no el juego.");
    });
  const receive = async () => {
    const raw = await ask.text({
      title: "Importar una receta",
      message: "Pega el texto que te han pasado. Sustituye a los cambios de esta instancia.",
      multiline: true,
      confirmLabel: "Importar",
      validate: (v) => {
        try {
          importRecipe(v);
          return null;
        } catch (e) {
          return (e as Error).message;
        }
      },
    });
    if (raw === null) return;
    await tap("Importar la receta", async () => {
      const { name, recipe: incoming } = importRecipe(raw);
      const next = await adaptRecipe(incoming, version);
      await recipeSave(row.instancePath, next.recipe);
      setData((prev) => prev && { ...prev, recipe: next.recipe, lost: [] });
      if (next.lost.length) toastWarn(`${name}: importada en parte`, `No existe en ${version}: ${next.lost.join(", ")}`);
      else toastOk("Receta importada", name);
    });
  };

  return (
    <div className="space-y-5">
      <section className={cx("lab-status", total > 0 && recipe.enabled && "on")}>
        <span className="lab-status-icon">
          <IconFlask width={20} height={20} />
        </span>
        <div className="min-w-0 flex-1">
          <b>{total === 0 ? "Minecraft original" : recipe.enabled ? `${total} ${total === 1 ? "cambio activo" : "cambios activos"}` : "Cambios en pausa"}</b>
          <p>
            {running
              ? "El juego está abierto: lo que cambies se notará cuando lo vuelvas a abrir."
              : total === 0
                ? "Mueve un control y juega. Siempre puedes volver al original."
                : "Se aplican sobre una copia del juego cada vez que juegas."}
          </p>
        </div>
        {total > 0 && (
          <label className="flex items-center gap-3 text-[13px]">
            Usar cambios
            <Toggle checked={recipe.enabled} label="Usar los cambios al jugar" onChange={(enabled) => void store({ ...recipe, enabled })} />
          </label>
        )}
        <Menu
          label="Más acciones"
          items={[
            { label: "Copiar receta", disabled: total === 0, onSelect: () => void share() },
            { label: "Importar receta…", onSelect: () => void receive() },
            null,
            { label: "Quitar todos los cambios", danger: true, disabled: total === 0, onSelect: () => void clear() },
          ]}
        />
        <button type="button" className="btn-gold" disabled={running} onClick={() => void tap("Jugar", () => launchInstance(row.id))}>
          <IconPlay width={14} height={14} /> {running ? "Jugando" : "Probar"}
        </button>
      </section>
      {data.lost.length > 0 && (
        <Notice tone="warn">Al cambiar de versión se han quitado cambios que ya no encajan: {data.lost.join(", ")}.</Notice>
      )}
      {total > 0 && recipe.enabled && (
        <Notice>Pensado para tus mundos. En servidores de otros, algunos cambios no funcionan y otros pueden costarte una expulsión.</Notice>
      )}
      <Tabs<Tab>
        label="Secciones del laboratorio"
        value={tab}
        onChange={setTab}
        items={[
          { value: "ajustes", label: "Ajustes listos" },
          { value: "listas", label: "Listas completas" },
          { value: "codigo", label: "Explorar el código" },
          { value: "cambios", label: "Mis cambios", count: total },
        ]}
      />
      {tab === "ajustes" && (
        <div className="space-y-5">
          {!query && !group && (
            <section>
              <h2 className="group-title">Para empezar</h2>
              <div className="lab-packs">
                {TWEAK_PACKS.filter((p) => Object.keys(p.tweaks).some((t) => available.has(t))).map((p) => {
                  const usable = Object.entries(p.tweaks).filter(([t]) => available.has(t));
                  const on = usable.every(([t, v]) => recipe.tweaks[t] === v);
                  return (
                    <button key={p.id} type="button" className={cx("option-card", on && "on")} aria-pressed={on} onClick={() => (on ? removePack(p.id) : applyPack(p.id))}>
                      <b>{p.name}</b>
                      <span>{p.what}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
          <div className="toolbar">
            <input
              className="field grow"
              type="search"
              aria-label="Buscar ajustes"
              placeholder="Buscar: salto, creeper, horno…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {!query && (
              <div className="chips" role="group" aria-label="Tema">
                {[{ id: "" as const, label: "Todo" }, ...TWEAK_GROUPS].map((g) => (
                  <button key={g.id} type="button" className={cx("chip", group === g.id && "on")} aria-pressed={group === g.id} onClick={() => setGroup(g.id)}>
                    {g.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          {list.length === 0 && (
            <p className="text-[13.5px] text-ink-muted">
              {query ? "Ningún ajuste habla de eso. Prueba en «Listas completas» o en «Explorar el código»." : "Esta versión no admite ajustes de este tema."}
            </p>
          )}
          {TWEAK_GROUPS.map((g) => {
            const items = list.filter((t) => t.group === g.id);
            if (!items.length) return null;
            return (
              <section key={g.id}>
                <h2 className="group-title">
                  {g.label} <small>{g.hint}</small>
                </h2>
                <div className="tweaks">
                  {items.map((t) => (
                    <TweakCard key={t.id} tweak={t} value={recipe.tweaks[t.id]} onChange={(v) => change(t, v)} />
                  ))}
                </div>
              </section>
            );
          })}
          {available.size < TWEAKS.length && !query && (
            <p className="text-[12.5px] text-ink-faint">
              {TWEAKS.length - available.size} ajustes no aparecen porque el código de Minecraft {version} es distinto.
            </p>
          )}
        </div>
      )}
      {tab === "listas" && <Catalogue version={version} recipe={recipe} onEdits={(edits) => void store(withManualEdits(recipe, edits))} />}
      {tab === "codigo" && (
        <CodeExplorer version={version} recipe={recipe} onEdit={(e) => void store(withManualEdit(recipe, e))} onRemove={removeEdit} />
      )}
      {tab === "cambios" && (
        <ChangeList recipe={recipe} onRemoveTweak={(t) => change(tweakById.get(t.id)!, null)} onRemoveEdit={removeEdit} />
      )}
    </div>
  );
}
