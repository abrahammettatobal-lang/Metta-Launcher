import { useMemo, useState } from "react";
import type { GameData } from "../../services/api/gameData";
import { gameName, useItemIcons, type GameNames } from "../../services/game/gameFiles";
import { anvilPlan } from "../../services/tools/anvil";
import { giveCommand } from "../../services/tools/give";
import { cx } from "../../ui/cx";
import { Card } from "../../ui/Card";
import { Field, FieldSelect } from "../../ui/Field";
import { Notice } from "../../ui/Status";
import { copyText } from "../../utils/copy";
import { ItemPicture, ItemSearch } from "../game/ItemSearch";
import { locale } from "../../i18n";

const COMMON = ["diamond_sword", "diamond_pickaxe", "diamond_axe", "diamond_shovel", "bow", "crossbow", "trident", "mace", "fishing_rod", "diamond_helmet", "diamond_chestplate", "diamond_leggings", "diamond_boots", "elytra", "shield"].map((i) => `minecraft:${i}`);

export function AnvilTab({ data, names }: { data: GameData; names: GameNames }) {
  const [item, setItem] = useState("minecraft:diamond_sword");
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [uses, setUses] = useState(0);
  const [label, setLabel] = useState("");
  const accepts = useMemo(() => new Set(data.enchantments.flatMap((e) => e.items)), [data]);
  const icon = useItemIcons([...COMMON, item, "minecraft:enchanted_book"]);
  const name = (id: string) => gameName(names, "item", id);
  const title = (id: string) => gameName(names, "enchantment", id);
  const possible = data.enchantments.filter((e) => e.items.includes(item)).sort((a, b) => Number(a.curse) - Number(b.curse) || title(a.id).localeCompare(title(b.id), locale()));
  const chosen = possible.filter((e) => levels[e.id]);
  const books = chosen.map((e) => ({ id: e.id, level: levels[e.id], anvilCost: e.anvilCost }));
  const plan = anvilPlan(books, uses);
  const ids = useMemo(() => [...accepts], [accepts]);
  if (!data.enchantments.length) {
    return <Notice tone="info">Minecraft {data.version} no trae esta información en sus archivos. Elige una versión desde la 1.21.</Notice>;
  }
  const shown = COMMON.filter((id) => accepts.has(id));
  const pick = (id: string) => {
    setItem(id);
    setLevels({});
  };
  const describe = (set: string[], isItem: boolean) => {
    const list = set.map((id) => `${title(id)}${data.enchantments.find((e) => e.id === id)?.maxLevel === 1 ? "" : ` ${levels[id]}`}`).join(", ");
    return isItem ? (list ? `${name(item)} con ${list}` : name(item)) : `Libro de ${list}`;
  };
  const copy = () =>
    copyText(
      giveCommand(data.version, { id: item, count: 1, name: label, unbreakable: false, enchantments: chosen.map((e) => ({ id: e.id, level: levels[e.id] })) }),
      "Comando copiado",
    );
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Objeto que se encanta">
        {(shown.includes(item) ? shown : [item, ...shown]).map((id) => (
          <button key={id} type="button" className={cx("pick", id === item && "on")} aria-pressed={id === item} aria-label={name(id)} onClick={() => pick(id)}>
            <ItemPicture src={icon(id)} name={name(id)} />
          </button>
        ))}
      </div>
      <ItemSearch names={names} label="Otro objeto" placeholder="Casco de hierro, tijeras, caña…" ids={ids} onPick={(i) => pick(i.id)} />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card title={`Encantamientos para ${name(item)}`}>
          <ul className="enchants">
            {possible.map((e) => {
              const rival = chosen.find((c) => c.id !== e.id && e.excludes.includes(c.id));
              const value = levels[e.id] ?? 0;
              return (
                <li key={e.id} className={cx(rival && "off")}>
                  <div>
                    <b>{title(e.id)}</b>
                    <p>{rival ? `No va con ${title(rival.id)}` : e.curse ? "Maldición" : e.treasure ? "Solo en cofres, comercio o pesca" : ""}</p>
                  </div>
                  <div className="levels" role="group" aria-label={`Nivel de ${title(e.id)}`}>
                    {Array.from({ length: e.maxLevel }, (_, i) => i + 1).map((n) => (
                      <button key={n} type="button" className={cx(value === n && "on")} aria-pressed={value === n} disabled={!!rival} onClick={() => setLevels({ ...levels, [e.id]: value === n ? 0 : n })}>
                        {e.maxLevel === 1 ? "Sí" : n}
                      </button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
        <Card title="Orden más barato en el yunque">
          <FieldSelect label="Veces que ya pasó por el yunque" value={uses} onChange={(e) => setUses(Number(e.target.value))}>
            {[0, 1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? "Ninguna" : n}
              </option>
            ))}
          </FieldSelect>
          {!chosen.length ? (
            <p className="mt-5 text-[13.5px] text-ink-muted">Marca los encantamientos que quieres. Se cuenta un libro para cada uno, ya con su nivel.</p>
          ) : !plan ? (
            <div className="mt-5">
              <Notice tone="warn">No se puede en supervivencia: algún paso costaría más de 39 niveles. Quita algún encantamiento o empieza con un objeto sin usar.</Notice>
            </div>
          ) : (
            <>
              <ol className="steps">
                {plan.steps.map((s, i) => (
                  <li key={i}>
                    <div>
                      <b>{describe(s.left, s.leftIsItem)}</b>
                      <p>+ {describe(s.right, false)}</p>
                    </div>
                    <span>{s.cost === 1 ? "1 nivel" : `${s.cost} niveles`}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-4 text-[13.5px]">
                <b className="font-semibold">{plan.levels} niveles en total</b>
                <span className="text-ink-muted"> · unos {plan.points.toLocaleString(locale())} puntos de experiencia</span>
              </p>
            </>
          )}
          {chosen.length > 0 && (
            <div className="mt-6 flex items-end gap-3">
              <div className="flex-1">
                <Field label="O consíguelo con un comando" placeholder="Nombre del objeto (opcional)" maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} />
              </div>
              <button type="button" className="btn mb-0.5" onClick={() => void copy()}>
                Copiar comando
              </button>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
