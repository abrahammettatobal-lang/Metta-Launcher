import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { modGameData } from "../services/api/gameData";
import { makingExport, makingRead, makingSave } from "../services/api/making";
import { GameSource, useGameNames, useItemIcons } from "../services/game/gameFiles";
import { emptyCreature, emptyMerchant } from "../services/making/beings";
import { emptyItem, itemTitle } from "../services/making/items";
import { build, creatureTitle, merchantTitle, nextId, NOTHING, removeItem, usersOf, type Making, type Part } from "../services/making/making";
import { creatureIdeas, itemIdeas, merchantIdeas } from "../services/making/presets";
import { ItemPicture } from "../components/game/ItemSearch";
import { CreatureMaker, MerchantMaker } from "../components/making/BeingMakers";
import type { Shelf } from "../components/making/bits";
import { ItemMaker } from "../components/making/ItemMaker";
import { Rich } from "../components/texts/Rich";
import { useAsync } from "../hooks/useAsync";
import { SAVE_TEXT, useAutosave } from "../hooks/useAutosave";
import { ask } from "../ui/dialogs/ask";
import { Card } from "../ui/Card";
import { cx } from "../ui/cx";
import { Empty } from "../ui/Empty";
import { IconArrowLeft, IconCopy, IconDownload, IconPlus } from "../ui/icons";
import { LoadError, Notice, Skeleton } from "../ui/Status";
import { Tabs } from "../ui/Tabs";
import { Topbar } from "../ui/Topbar";
import { copyText } from "../utils/copy";
import { tap, toastOk } from "../utils/tap";
import "../styles/player.css";
import "../styles/loot.css";
import "../styles/making.css";
import { t } from "../i18n";

/** Los nombres y dibujos salen también de los mods de ese mundo. */
export function MakingPage() {
  const [params] = useSearchParams();
  return (
    <GameSource.Provider value={params.get("world")}>
      <MakingOfWorld />
    </GameSource.Provider>
  );
}

const WORDS: Record<Part, { new: string; copy: string; gone: string }> = {
  items: { new: "Nuevo objeto", copy: "Objeto", gone: "Objeto quitado" },
  merchants: { new: "Nuevo comerciante", copy: "Comerciante", gone: "Comerciante quitado" },
  creatures: { new: "Nueva criatura", copy: "Criatura", gone: "Criatura quitada" },
};

function MakingOfWorld() {
  const [params] = useSearchParams();
  const world = params.get("world") ?? "";
  const version = params.get("version") ?? "";
  const name = params.get("name") ?? "este mundo";
  const names = useGameNames();
  const { data, error, reload } = useAsync(async () => {
    const [game, saved] = await Promise.all([modGameData(world, version), makingRead(world)]);
    return { game: game?.data ?? null, saved: { ...NOTHING, ...saved } };
  }, [world, version]);
  const [made, setMade] = useState<Making | null>(null);
  const [part, setPart] = useState<Part>("items");
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    if (data) setMade(data.saved);
  }, [data]);
  const now = made ?? NOTHING;
  const items = useMemo(() => data?.game?.items ?? [], [data]);
  const known = useMemo(() => new Set(items), [items]);
  const built = useMemo(() => build(now, version, known, names), [now, version, known, names]);

  const { state, touch, settle } = useAutosave<Making>((m) => makingSave(world, version, m, build(m, version, known, names).functions));
  const change = (next: Making) => {
    setMade(next);
    touch(next);
  };
  const rows = now[part];
  const current = rows.find((r) => r.id === chosen) ?? rows[0] ?? null;
  const add = (thing: object) => {
    const id = nextId(now, part);
    change({ ...now, [part]: [...rows, { ...thing, id }] });
    setChosen(id);
  };
  const edit = (thing: { id: string }) => change({ ...now, [part]: rows.map((r) => (r.id === thing.id ? thing : r)) });
  const remove = async () => {
    if (!current) return;
    const users = part === "items" ? usersOf(now, current.id) : 0;
    if (users && !(await ask.confirm({ title: "¿Quitar este objeto?", message: `Lo ${users === 1 ? "usa otra de tus creaciones" : `usan ${users} de tus creaciones`}. Se quedará con el objeto normal.`, confirmLabel: "Quitar", danger: true }))) return;
    change(part === "items" ? removeItem(now, current.id) : { ...now, [part]: (rows as { id: string }[]).filter((r) => r.id !== current.id) });
    setChosen(null);
    toastOk(WORDS[part].gone);
  };
  const exportPack = () =>
    tap("Exportar creaciones", async () => {
      await settle();
      const dest = await saveDialog({ defaultPath: `creaciones-${name}.zip`, filters: [{ name: t("Paquete de datos"), extensions: ["zip"] }] });
      if (!dest) return;
      await makingExport(world, dest);
      toastOk("Creaciones exportadas", "Se puede poner en otro mundo o en un servidor como paquete de datos.");
    });

  const picture = (p: Part, x: Making[Part][number]) => (p === "items" ? (x as Making["items"][number]).item : p === "merchants" ? "minecraft:villager_spawn_egg" : `${(x as Making["creatures"][number]).entity}_spawn_egg`);
  const title = (p: Part, x: Making[Part][number]) => (p === "items" ? itemTitle(x as Making["items"][number], names) : p === "merchants" ? merchantTitle(x as Making["merchants"][number]) : creatureTitle(x as Making["creatures"][number], names));
  const ideas = useMemo(() => {
    if (part === "items") return itemIdeas(version, known).map((i) => ({ what: i.what, thing: i.item, item: i.item.item, name: i.item.name }));
    if (part === "merchants") return merchantIdeas(known).map((i) => ({ what: i.what, thing: i.make, item: "minecraft:villager_spawn_egg", name: i.make.name }));
    return creatureIdeas(version, known).map((i) => ({ what: i.what, thing: i.make, item: `${i.make.entity}_spawn_egg`, name: i.make.name }));
  }, [part, version, known]);
  const fresh = ideas.filter((i) => !rows.some((r) => r.name === i.name));
  const icon = useItemIcons([...rows.map((r) => picture(part, r)), ...fresh.map((i) => i.item)]);
  const enchantments = useMemo(() => {
    const list = data?.game?.enchantments ?? [];
    if (list.length) return list.map((e) => ({ id: e.id, maxLevel: e.maxLevel }));
    // Hasta la 1.20 el juego no los trae en sus archivos: quedan los nombres.
    return Object.keys(names).filter((k) => k.startsWith("enchantment.minecraft.")).map((k) => ({ id: `minecraft:${k.slice(22)}`, maxLevel: 1 }));
  }, [data, names]);
  const shelf: Shelf = { version, names, items, enchantments, own: now.items };
  const where = current && built.names[current.id];

  return (
    <div className="space-y-6">
      <Topbar
        title={
          <span className="flex items-center gap-3">
            <Link to="/worlds" className="btn-ghost !p-2" aria-label="Volver a los mundos">
              <IconArrowLeft width={17} height={17} />
            </Link>
            Creaciones
          </span>
        }
        subtitle={`Objetos, comerciantes y criaturas a tu medida para «${name}». No hace falta ningún mod.`}
        actions={
          Object.keys(built.names).length > 0 && (
            <>
              <span className="text-[13px] text-ink-muted" role="status">
                {SAVE_TEXT[state]}
              </span>
              <button type="button" className="btn" onClick={() => void exportPack()}>
                <IconDownload width={14} height={14} /> Exportar
              </button>
            </>
          )
        }
      />
      {error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !data || !made ? (
        <Skeleton rows={3} className="h-40" />
      ) : !data.game || data.game.version !== version ? (
        <Empty title={`Falta descargar Minecraft ${version}`} description="Abre una vez la instancia de este mundo para que el launcher conozca sus objetos." />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs<Part>
              label="Qué crear"
              value={part}
              onChange={(p) => {
                setPart(p);
                setChosen(null);
              }}
              items={[
                { value: "items", label: "Objetos", count: now.items.length },
                { value: "merchants", label: "Comerciantes", count: now.merchants.length },
                { value: "creatures", label: "Criaturas", count: now.creatures.length },
              ]}
            />
            <button type="button" className="btn-gold" onClick={() => add(part === "items" ? emptyItem("") : part === "merchants" ? emptyMerchant("") : emptyCreature(""))}>
              <IconPlus width={14} height={14} /> {WORDS[part].new}
            </button>
          </div>
          {current && where && (
            <div className="loot">
              <ul className="loot-list making-list">
                {rows.map((r) => (
                  <li key={r.id}>
                    <button type="button" className={cx(r.id === current.id && "on")} aria-current={r.id === current.id} onClick={() => setChosen(r.id)}>
                      <ItemPicture src={icon(picture(part, r))} name={title(part, r)} />
                      <span className="flex-1">{r.name ? <Rich text={r.name} /> : title(part, r)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <Card
                title={title(part, current)}
                action={
                  <span className="flex gap-1">
                    <button type="button" className="btn-ghost" onClick={() => add(current)}>
                      Duplicar
                    </button>
                    <button type="button" className="btn-ghost" onClick={() => void remove()}>
                      Quitar
                    </button>
                  </span>
                }
              >
                <GetIt part={part} main={where.main} egg={where.egg} full={built.functions[where.main][0]} />
                {part === "items" && <ItemMaker key={current.id} shelf={shelf} item={current as Making["items"][number]} onChange={edit} />}
                {part === "merchants" && <MerchantMaker key={current.id} shelf={shelf} merchant={current as Making["merchants"][number]} onChange={edit} />}
                {part === "creatures" && <CreatureMaker key={current.id} shelf={shelf} creature={current as Making["creatures"][number]} onChange={edit} />}
              </Card>
            </div>
          )}
          {fresh.length > 0 && (
            <Card title={rows.length ? "Más ideas" : "Empieza con una idea"}>
              <ul className="loot-ideas">
                {fresh.map((i) => (
                  <li key={i.name}>
                    <button type="button" className="option-card making-idea" onClick={() => add(i.thing)}>
                      <ItemPicture src={icon(i.item)} name={i.name} />
                      <span>
                        <b>
                          <Rich text={i.name} />
                        </b>
                        <span>{i.what}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

/** Cómo se consigue dentro del juego. */
function GetIt({ part, main, egg, full }: { part: Part; main: string; egg?: string; full: string }) {
  const short = `/function metta:${main}`;
  return (
    <Notice tone="info">
      <div className="making-get">
        <div>
          <p>
            En el chat del juego: <code>{short}</code>
          </p>
          <p className="text-ink-faint">Hacen falta los trucos (Mundos → Reglas). Con el mundo ya abierto, escribe antes /reload.{part !== "items" && " Aparece donde estés."}</p>
        </div>
        <button type="button" className="btn-ghost" onClick={() => void copyText(short, "Copiado: pégalo en el chat")}>
          <IconCopy width={13} height={13} /> Copiar
        </button>
        {egg && (
          <button type="button" className="btn-ghost" title="Te da un huevo que lo hace aparecer donde lo uses" onClick={() => void copyText(`/function metta:${egg}`, "Copiado: te da un huevo para ponerlo donde quieras")}>
            Copiar como huevo
          </button>
        )}
        <button type="button" className="btn-ghost" title="Para la consola de un servidor o un bloque de comandos" onClick={() => void copyText(`/${full}`, "Comando entero copiado")}>
          Comando entero
        </button>
      </div>
    </Notice>
  );
}
