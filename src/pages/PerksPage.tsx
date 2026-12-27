import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { modGameData } from "../services/api/gameData";
import { perksExport, perksRead, perksSave, type Perks } from "../services/api/perks";
import { gameName, GameSource, useGameNames, useItemIcons } from "../services/game/gameFiles";
import { ALL_PERKS, missing, PERK_GROUPS, phrases, PRESETS, setPerk } from "../services/perks/perks";
import { ItemPicture, ItemSearch } from "../components/game/ItemSearch";
import { Num } from "../components/making/bits";
import { useAsync } from "../hooks/useAsync";
import { SAVE_TEXT, useAutosave } from "../hooks/useAutosave";
import { Card } from "../ui/Card";
import { Field } from "../ui/Field";
import { IconArrowLeft, IconCopy, IconDownload, IconX } from "../ui/icons";
import { LoadError, Notice, Skeleton } from "../ui/Status";
import { Toggle } from "../ui/Toggle";
import { Topbar } from "../ui/Topbar";
import { copyText } from "../utils/copy";
import { tap, toastOk } from "../utils/tap";
import "../styles/player.css";
import "../styles/loot.css";
import "../styles/making.css";
import "../styles/newworld.css";
import "../styles/perks.css";
import { t } from "../i18n";

export function PerksPage() {
  const [params] = useSearchParams();
  return (
    <GameSource.Provider value={params.get("world")}>
      <PerksOfWorld />
    </GameSource.Provider>
  );
}

function PerksOfWorld() {
  const [params] = useSearchParams();
  const world = params.get("world") ?? "";
  const version = params.get("version") ?? "";
  const name = params.get("name") ?? "este mundo";
  const names = useGameNames();
  const { data, error, reload } = useAsync(async () => {
    const [game, view] = await Promise.all([modGameData(world, version).catch(() => null), perksRead(world, version)]);
    return { items: game?.data.items ?? [], ...view };
  }, [world, version]);
  const [made, setMade] = useState<Perks | null>(null);
  useEffect(() => {
    if (data) setMade(data.perks);
  }, [data]);
  const { state, touch, settle } = useAutosave<Perks>(async (p) => void (await perksSave(world, version, p)));
  const icon = useItemIcons([...ALL_PERKS.map((p) => `minecraft:${p.icon}`), ...PRESETS.map((p) => `minecraft:${p.icon}`), ...(made?.kit.map((s) => s.item) ?? [])]);
  const change = (next: Perks) => {
    setMade(next);
    touch(next);
  };
  const exportPack = () =>
    tap("Exportar comodidades", async () => {
      await settle();
      const dest = await saveDialog({ defaultPath: `comodidades-${name}.zip`, filters: [{ name: t("Paquete de datos"), extensions: ["zip"] }] });
      if (!dest) return;
      await perksExport(world, dest);
      toastOk("Comodidades exportadas", "Se pueden poner en otro mundo o en un servidor como paquete de datos.");
    });
  const can = new Set(data?.available);
  const says = made ? phrases(made) : [];
  return (
    <div className="space-y-6">
      <Topbar
        title={
          <span className="flex items-center gap-3">
            <Link to="/worlds" className="btn-ghost !p-2" aria-label="Volver a los mundos">
              <IconArrowLeft width={17} height={17} />
            </Link>
            Comodidades
          </span>
        }
        subtitle={`Pequeñas mejoras para «${name}», sin mods. Valen para todos los que jueguen en él.`}
        actions={
          !!made?.on.length && (
            <>
              <span className="text-[13px] text-ink-muted" role="status">
                {SAVE_TEXT[state]}
              </span>
              <button type="button" className="btn-ghost" onClick={() => void exportPack()}>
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
      ) : !can.size ? (
        <Notice tone="warn">Este mundo es de la {version}. Las comodidades funcionan desde la 1.20.2.</Notice>
      ) : (
        <>
          {!made.on.length && (
            <Card title="Empieza con un conjunto">
              <ul className="loot-ideas world-ideas">
                {PRESETS.map((p) => (
                  <li key={p.title}>
                    <button type="button" className="option-card making-idea" onClick={() => change({ ...made, on: p.on.filter((x) => can.has(x)) })}>
                      <ItemPicture src={icon(`minecraft:${p.icon}`)} name={p.title} />
                      <span>
                        <b>{p.title}</b>
                        <span>{p.what}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {says.length > 0 && (
            <Card title="Lo que se escribe en el chat">
              <ul className="perk-says">
                {says.map((s) => (
                  <li key={s.text}>
                    <button type="button" title="Copiar" onClick={() => void copyText(s.text, "Copiado")}>
                      <code>{s.text}</code> <IconCopy width={12} height={12} />
                    </button>
                    <span>{s.does}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-[13px] text-ink-muted">No hacen falta trucos ni permisos. Si ya estás dentro del mundo, sal y vuelve a entrar para que se note.</p>
            </Card>
          )}
          {missing(made).map((m) => (
            <Notice key={m} tone="warn">
              {m}
            </Notice>
          ))}
          <div className="grid items-start gap-6 xl:grid-cols-2">
            {PERK_GROUPS.map((g) => {
              const perks = g.perks.filter((p) => can.has(p.id));
              return (
                perks.length > 0 && (
                  <Card key={g.title} title={g.title}>
                    <ul className="perk-rows">
                      {perks.map((p) => {
                        const on = made.on.includes(p.id);
                        return (
                          <li key={p.id}>
                            <div>
                              <ItemPicture src={icon(`minecraft:${p.icon}`)} name={p.label} />
                              <span>
                                <b>{p.label}</b>
                                <small>{p.what}</small>
                              </span>
                              <Toggle label={p.label} checked={on} onChange={(v) => change(setPerk(made, p.id, v))} />
                            </div>
                            {on && p.id === "magnet" && (
                              <div className="perk-more">
                                <span className="text-[13px]">Desde qué distancia</span>
                                <Num label="Distancia del imán" value={made.magnet} min={1} max={32} suffix="bloques" onChange={(n) => change({ ...made, magnet: Math.round(n) })} />
                              </div>
                            )}
                            {on && p.id === "welcome" && (
                              <div className="perk-more">
                                <Field label="Mensaje" value={made.welcome} maxLength={120} placeholder="¡Bienvenido a nuestro mundo!" onChange={(e) => change({ ...made, welcome: e.target.value })} />
                              </div>
                            )}
                            {on && p.id === "kit" && (
                              <div className="perk-more perk-kit">
                                {made.kit.map((s) => {
                                  const title = gameName(names, "item", s.item);
                                  return (
                                    <div key={s.item}>
                                      <ItemPicture src={icon(s.item)} name={title} />
                                      <span>{title}</span>
                                      <Num label={`Cantidad: ${title}`} value={s.count} min={1} max={64} onChange={(n) => change({ ...made, kit: made.kit.map((x) => (x.item === s.item ? { ...x, count: Math.round(n) } : x)) })} />
                                      <button type="button" className="btn-ghost !p-1" aria-label={`Quitar ${title}`} onClick={() => change({ ...made, kit: made.kit.filter((x) => x.item !== s.item) })}>
                                        <IconX width={13} height={13} />
                                      </button>
                                    </div>
                                  );
                                })}
                                {made.kit.length < 36 && <ItemSearch names={names} ids={data.items.filter((i) => !made.kit.some((s) => s.item === i))} label="Añadir al kit" max={6} onPick={(i) => change({ ...made, kit: [...made.kit, { item: i.id, count: 1 }] })} />}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    {g.perks.some((p) => p.id === "spawn") && !can.has("spawn") && <p className="mt-3 text-[13px] text-ink-muted">«Volver al inicio» saldrá aquí cuando hayas entrado una vez en el mundo.</p>}
                  </Card>
                )
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
