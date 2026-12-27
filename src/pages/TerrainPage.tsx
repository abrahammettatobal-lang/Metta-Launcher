import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { terrainCopy, terrainExport, terrainRead, terrainSave, terrainWorlds, type TerrainPlan } from "../services/api/terrain";
import { EXPERIMENTAL } from "../services/art/art";
import { GameSource, useItemIcons } from "../services/game/gameFiles";
import { ensureGameFiles } from "../services/minecraft/gameFilesDownload";
import { changesIn, EMPTY_PLAN, IDEAS, isEmpty } from "../services/terrain/terrain";
import { ItemPicture } from "../components/game/ItemSearch";
import { Structures, Things } from "../components/terrain/Amounts";
import { Biomes } from "../components/terrain/Biomes";
import { Builds } from "../components/terrain/Builds";
import { useAsync } from "../hooks/useAsync";
import { SAVE_TEXT, useAutosave } from "../hooks/useAutosave";
import { ask } from "../ui/dialogs/ask";
import { Card } from "../ui/Card";
import { Empty } from "../ui/Empty";
import { IconArrowLeft, IconCopy, IconDownload, IconUndo } from "../ui/icons";
import { Menu } from "../ui/Menu";
import { LoadError, Notice, Skeleton } from "../ui/Status";
import { Tabs } from "../ui/Tabs";
import { Topbar } from "../ui/Topbar";
import { tap, toastOk } from "../utils/tap";
import "../styles/player.css";
import "../styles/loot.css";
import "../styles/making.css";
import "../styles/newworld.css";
import "../styles/terrain.css";
import { t } from "../i18n";

type Part = "ideas" | "things" | "structures" | "biomes" | "builds";

export function TerrainPage() {
  const [params] = useSearchParams();
  return (
    <GameSource.Provider value={params.get("world")}>
      <TerrainOfWorld />
    </GameSource.Provider>
  );
}

function TerrainOfWorld() {
  const [params] = useSearchParams();
  const world = params.get("world") ?? "";
  const version = params.get("version") ?? "";
  const instance = params.get("instance") ?? "";
  const name = params.get("name") ?? "este mundo";
  const { data, error, reload } = useAsync(() => terrainRead(world, version), [world, version]);
  const others = useAsync(async () => (await terrainWorlds(instance)).filter((f) => !world.endsWith(`/${f}`) && !world.endsWith(`\\${f}`)), [instance, world]);
  const [made, setMade] = useState<TerrainPlan | null>(null);
  const [part, setPart] = useState<Part>("ideas");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!data) return;
    setMade(data.plan);
    if (!isEmpty(data.plan)) setPart(data.plan.builds.length ? "builds" : "things");
  }, [data]);
  const plan = made ?? EMPTY_PLAN;

  const { state, touch, settle } = useAutosave<TerrainPlan>((p) => terrainSave(world, version, p), 700);
  const change = (next: TerrainPlan) => {
    setMade(next);
    touch(next);
  };
  const count = changesIn(plan);
  const exportPack = () =>
    tap("Exportar el terreno", async () => {
      await settle();
      const dest = await saveDialog({ defaultPath: `terreno-${name}.zip`, filters: [{ name: t("Paquete de datos"), extensions: ["zip"] }] });
      if (!dest) return;
      await terrainExport(world, dest);
      toastOk("Terreno exportado", "Se puede poner en otro mundo o en un servidor como paquete de datos.");
    });
  const copyFrom = () =>
    tap("Copiar de otro mundo", async () => {
      const from = await ask.choose({
        title: "¿De qué mundo?",
        message: isEmpty(plan) ? "Se copian todos sus cambios en el terreno." : "Sus cambios sustituyen a los de este.",
        options: (others.data ?? []).map((f) => ({ value: f, label: f })),
      });
      if (!from) return;
      await settle();
      setMade(await terrainCopy(world.replace(/[^/\\]+$/, () => from), world, version));
      toastOk("Terreno copiado", from);
    });
  const reset = async () => {
    if (await ask.confirm({ title: "¿Dejar el terreno como siempre?", message: "Se quitan todos los cambios, también tus construcciones. Lo que ya se haya creado se queda.", confirmLabel: "Dejar como siempre", danger: true })) change(EMPTY_PLAN);
  };
  const download = async () => {
    setBusy(true);
    await tap(`Descargar Minecraft ${version}`, () => ensureGameFiles(version, ["client"]));
    setBusy(false);
    void reload();
  };

  return (
    <div className="space-y-6">
      <Topbar
        title={
          <span className="flex items-center gap-3">
            <Link to="/worlds" className="btn-ghost !p-2" aria-label="Volver a los mundos">
              <IconArrowLeft width={17} height={17} />
            </Link>
            Terreno
          </span>
        }
        subtitle={`Cómo se crea «${name}»: qué hay bajo tierra, qué se encuentra y cómo se ve. No hace falta ningún mod.`}
        actions={
          made && (
            <>
              <span className="text-[13px] text-ink-muted" role="status">
                {(state !== "saved" || !isEmpty(plan)) && SAVE_TEXT[state]}
              </span>
              <Menu
                label="Más opciones"
                items={[
                  { label: "Exportar como paquete", icon: <IconDownload width={14} height={14} />, disabled: isEmpty(plan), onSelect: () => void exportPack() },
                  { label: "Copiar de otro mundo…", icon: <IconCopy width={14} height={14} />, disabled: !others.data?.length, onSelect: () => void copyFrom() },
                  null,
                  { label: "Dejar como siempre", icon: <IconUndo width={14} height={14} />, danger: true, disabled: isEmpty(plan), onSelect: () => void reset() },
                ]}
              />
            </>
          )
        }
      />
      {error?.includes("Abre una vez") ? (
        <Empty
          title={`Falta descargar Minecraft ${version}`}
          description="Hace falta para saber cómo crea sus mundos. Son unos 30 MB."
          action={
            <button type="button" className="btn-gold" disabled={busy} onClick={() => void download()}>
              {busy ? "Descargando…" : "Descargar"}
            </button>
          }
        />
      ) : error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !data || !made ? (
        <Skeleton rows={3} className="h-40" />
      ) : (
        <>
          <Notice>
            Lo que ya has explorado no cambia: verás las novedades en zonas nuevas. Los colores, el tiempo y las criaturas sí cambian en todas partes. {EXPERIMENTAL}
          </Notice>
          <Tabs<Part>
            label="Qué cambiar"
            value={part}
            onChange={setPart}
            items={[
              { value: "ideas", label: "Ideas" },
              { value: "things", label: "Minerales y plantas", count: count.things || undefined },
              { value: "structures", label: "Estructuras", count: count.structures || undefined },
              { value: "biomes", label: "Biomas", count: count.biomes || undefined },
              { value: "builds", label: "Tus construcciones", count: count.builds || undefined },
            ]}
          />
          {part === "ideas" && (
            <Ideas
              onPick={(i) => {
                change(i.apply(data, plan));
                toastOk(i.title, "Se suma a lo que ya tenías cambiado.");
              }}
            />
          )}
          {part === "things" && <Things land={data} plan={plan} onChange={change} />}
          {part === "structures" && <Structures land={data} plan={plan} onChange={change} />}
          {part === "biomes" && <Biomes land={data} plan={plan} onChange={change} />}
          {part === "builds" && <Builds land={data} plan={plan} world={world} version={version} instance={instance} settle={settle} onChange={change} />}
        </>
      )}
    </div>
  );
}

function Ideas({ onPick }: { onPick: (i: (typeof IDEAS)[number]) => void }) {
  const icon = useItemIcons(IDEAS.map((i) => `minecraft:${i.icon}`));
  return (
    <Card title="Empieza con una idea">
      <ul className="loot-ideas world-ideas">
        {IDEAS.map((i) => (
          <li key={i.title}>
            <button type="button" className="option-card making-idea" onClick={() => onPick(i)}>
              <ItemPicture src={icon(`minecraft:${i.icon}`)} name={i.title} />
              <span>
                <b>{i.title}</b>
                <span>{i.what}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[13px] text-ink-muted">Se pueden combinar. Después ajusta lo que quieras en las otras pestañas.</p>
    </Card>
  );
}
