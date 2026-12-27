import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { modGameData } from "../services/api/gameData";
import { lootExport, lootRead, lootSave, lootTables, type Loot, type LootTable } from "../services/api/loot";
import { GameSource, gameName, useGameNames, useItemIcons } from "../services/game/gameFiles";
import { dropsOf, findTables, isNormal, kindOf, LOOT_KINDS, lootIdeas, NO_EDIT, NO_LOOT, setTable, tableName, type LootKind } from "../services/loot/loot";
import { ItemPicture } from "../components/game/ItemSearch";
import { LootEditor } from "../components/loot/LootEditor";
import { errorText, useAsync } from "../hooks/useAsync";
import { ask } from "../ui/dialogs/ask";
import { Card } from "../ui/Card";
import { cx } from "../ui/cx";
import { Empty } from "../ui/Empty";
import { IconArrowLeft, IconDownload } from "../ui/icons";
import { LoadError, Skeleton } from "../ui/Status";
import { Topbar } from "../ui/Topbar";
import { tap, toastOk, toastWarn } from "../utils/tap";
import "../styles/player.css";
import "../styles/recipes.css";
import "../styles/loot.css";
import { t } from "../i18n";

const PAGE = 60;

/** Los nombres y dibujos salen también de los mods de ese mundo. */
export function LootPage() {
  const [params] = useSearchParams();
  return (
    <GameSource.Provider value={params.get("world")}>
      <LootOfWorld />
    </GameSource.Provider>
  );
}

function LootOfWorld() {
  const [params] = useSearchParams();
  const world = params.get("world") ?? "";
  const version = params.get("version") ?? "";
  const names = useGameNames();
  const { data, error, reload, setData } = useAsync(async () => {
    const [game, tables, loot] = await Promise.all([modGameData(world, version), lootTables(world, version), lootRead(world)]);
    return { items: game?.data.items ?? [], tables, loot: { ...NO_LOOT, ...loot, mobs: Math.max(1, loot.mobs) } };
  }, [world, version]);
  const [kind, setKind] = useState<LootKind | "mine">("entities");
  const [text, setText] = useState("");
  const query = useDeferredValue(text);
  const [shown, setShown] = useState(PAGE);
  const [chosen, setChosen] = useState<string | null>(null);
  const loot = data?.loot ?? NO_LOOT;
  const mine = useMemo(() => new Set(Object.keys(loot.tables)), [loot]);
  const found = useMemo(() => {
    if (!data) return [];
    if (kind === "mine") return data.tables.filter((t) => mine.has(t.id));
    return findTables(data.tables, names, kind, query);
  }, [data, names, kind, query, mine]);
  useEffect(() => setShown(PAGE), [kind, query]);
  const page = found.slice(0, shown);
  const table = data?.tables.find((t) => t.id === chosen) ?? page[0] ?? null;
  const edit = (table && loot.tables[table.id]) || NO_EDIT;
  const ideas = useMemo(() => (data ? lootIdeas(data.tables, loot) : []), [data, loot]);
  const icon = useItemIcons([...page.flatMap((t) => dropsOf(t).slice(0, 4)), ...(table ? dropsOf(table) : []), ...edit.added.map((a) => a.item)]);

  const store = async (next: Loot, done?: string) => {
    const before = loot;
    // Se ve al momento; si no se puede guardar, vuelve atrás.
    setData((d) => d && { ...d, loot: next });
    try {
      await lootSave(world, version, next);
      if (done) toastOk(done, "Vale al entrar en el mundo. Si ya estás dentro, escribe /reload en el chat.");
    } catch (e) {
      setData((d) => d && { ...d, loot: before });
      toastWarn("No se guardó", errorText(e));
    }
  };
  const clear = async () => {
    if (await ask.confirm({ title: "¿Volver al botín del juego?", message: "Se quitan todos los cambios de este mundo.", confirmLabel: "Quitar los cambios", danger: true })) await store(NO_LOOT, "Botín como en el juego");
  };
  const exportPack = () =>
    tap("Exportar botín", async () => {
      const dest = await saveDialog({ defaultPath: `botin-${params.get("name") ?? "mundo"}.zip`, filters: [{ name: t("Paquete de datos"), extensions: ["zip"] }] });
      if (!dest) return;
      await lootExport(world, dest);
      toastOk("Botín exportado", "Se puede poner en otro mundo o en un servidor como paquete de datos.");
    });
  const any = mine.size > 0 || loot.mobs > 1;

  return (
    <div className="space-y-6">
      <Topbar
        title={
          <span className="flex items-center gap-3">
            <Link to="/worlds" className="btn-ghost !p-2" aria-label="Volver a los mundos">
              <IconArrowLeft width={17} height={17} />
            </Link>
            Botín
          </span>
        }
        subtitle={`Decide qué sueltan las criaturas, los bloques y los cofres de «${params.get("name") ?? "este mundo"}».`}
        actions={
          any && (
            <>
              <button type="button" className="btn-ghost" onClick={() => void clear()}>
                Quitar los cambios
              </button>
              <button type="button" className="btn" onClick={() => void exportPack()}>
                <IconDownload width={14} height={14} /> Exportar
              </button>
            </>
          )
        }
      />
      {error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !data ? (
        <Skeleton rows={3} className="h-40" />
      ) : !data.tables.length ? (
        <Empty title={`Falta descargar Minecraft ${version}`} description="Abre una vez la instancia de este mundo para que el launcher sepa qué suelta cada cosa." />
      ) : (
        <>
          {(ideas.length > 0 || loot.mobs > 1) && (
            <Card title="Con un clic">
              <ul className="loot-ideas">
                {loot.mobs > 1 && (
                  <li>
                    <button type="button" className="option-card on" aria-pressed onClick={() => void store({ ...loot, mobs: 1 }, "Las criaturas sueltan lo normal")}>
                      <b>Todas las criaturas sueltan × {loot.mobs}</b>
                      <span>Pulsa para volver a lo normal.</span>
                    </button>
                  </li>
                )}
                {ideas.map((i) => (
                  <li key={i.title}>
                    <button type="button" className="option-card" onClick={() => void store(i.apply(loot), i.title)}>
                      <b>{i.title}</b>
                      <span>{i.what}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <div className="loot">
            <div>
              <input className="field" type="search" placeholder="Buscar: zombi, perla, mazmorra…" aria-label="Buscar criatura, bloque, cofre u objeto" value={text} onChange={(e) => { setText(e.target.value); if (kind === "mine") setKind("entities"); setChosen(null); }} />
              <div className="chips my-3">
                {[...(mine.size ? [{ id: "mine" as const, label: `Cambiados (${mine.size})` }] : []), ...LOOT_KINDS].map((k) => (
                  <button key={k.id} type="button" className={cx("chip", k.id === kind && !query.trim() && "on")} aria-pressed={k.id === kind} onClick={() => { setKind(k.id); setText(""); setChosen(null); }}>
                    {k.label}
                  </button>
                ))}
              </div>
              <ul className="loot-list">
                {page.map((t) => (
                  <Row key={t.id} table={t} name={tableName(names, t.id)} on={t.id === table?.id} changed={!isNormal(loot.tables[t.id])} mixed={!!query.trim()} icon={icon} itemName={(id) => gameName(names, "item", id)} onPick={() => setChosen(t.id)} />
                ))}
              </ul>
              {!page.length && <p className="p-3 text-[13px] text-ink-faint">Nada se llama así ni lo suelta.</p>}
              {found.length > shown && (
                <button type="button" className="btn-ghost mt-2" onClick={() => setShown(shown + PAGE)}>
                  Ver más ({found.length - shown})
                </button>
              )}
            </div>
            {table && (
              <Card
                title={tableName(names, table.id)}
                action={
                  !isNormal(edit) && (
                    <button type="button" className="btn-ghost" onClick={() => void store(setTable(loot, table.id, NO_EDIT), "Como en el juego")}>
                      Como en el juego
                    </button>
                  )
                }
              >
                <LootEditor key={table.id} table={table} edit={edit} names={names} items={data.items} icon={icon} onChange={(next) => void store(setTable(loot, table.id, next))} />
              </Card>
            )}
          </div>
        </>
      )}
    </div>
  );
}

const KIND_NAME: Record<LootKind, string> = { entities: "Criatura", blocks: "Bloque", chests: "Cofre", other: "" };

interface RowProps {
  table: LootTable;
  name: string;
  on: boolean;
  changed: boolean;
  /** Hay de todo en la lista: se dice qué es cada cosa. */
  mixed: boolean;
  icon: (id: string) => string | null;
  itemName: (id: string) => string;
  onPick: () => void;
}

function Row({ table, name, on, changed, mixed, icon, itemName, onPick }: RowProps) {
  const what = [mixed && KIND_NAME[kindOf(table.id)], changed && "cambiado"].filter(Boolean).join(" · ");
  return (
    <li>
      <button type="button" className={cx(on && "on")} aria-current={on} onClick={onPick}>
        <span>
          {name}
          {what && <small className={cx(changed && "changed")}>{what}</small>}
        </span>
        <span className="loot-mini">
          {dropsOf(table)
            .slice(0, 4)
            .map((d) => (
              <ItemPicture key={d} src={icon(d)} name={itemName(d)} />
            ))}
        </span>
      </button>
    </li>
  );
}
