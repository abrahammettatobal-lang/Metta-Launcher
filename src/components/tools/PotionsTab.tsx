import { useMemo, useState } from "react";
import { gameName, useItemIcons, type GameNames } from "../../services/game/gameFiles";
import { POTIONS } from "../../services/tools/potions";
import { rankBy } from "../../utils/rank";
import { Card } from "../../ui/Card";
import { Field } from "../../ui/Field";
import { IconArrowRight } from "../../ui/icons";
import { ItemPicture } from "../game/ItemSearch";
import { t } from "../../i18n";

const EXTRAS = [
  { id: "redstone", text: "Dura más" },
  { id: "glowstone_dust", text: "Más fuerte, pero dura menos" },
  { id: "gunpowder", text: "Arrojadiza: se lanza y afecta a quien esté cerca" },
  { id: "dragon_breath", text: "Persistente: deja una nube. Se añade a una arrojadiza" },
];

export function PotionsTab({ names }: { names: GameNames }) {
  const [text, setText] = useState("");
  const list = useMemo(() => (text.trim() ? rankBy(POTIONS, text, (p) => `${t(p.name)} ${t(p.effect)}`) : POTIONS), [text]);
  const icon = useItemIcons([...POTIONS.flatMap((p) => p.steps), ...EXTRAS.map((e) => e.id), "potion", "blaze_powder"].map((i) => `minecraft:${i}`));
  const name = (id: string) => gameName(names, "item", id);
  const picture = (id: string) => <ItemPicture src={icon(`minecraft:${id}`)} name={id === "potion" ? "Botella de agua" : name(id)} />;
  return (
    <div className="space-y-6">
      <Card title="Antes de empezar">
        <p className="mb-4 text-[13.5px] leading-relaxed text-ink-muted">
          Llena botellas de agua y ponlas en un soporte para pociones, de tres en tres. El soporte funciona con polvo de blaze: cada uno da para 20 mezclas. Al terminar puedes añadir:
        </p>
        <ul className="grid gap-3 sm:grid-cols-2">
          {EXTRAS.map((e) => (
            <li key={e.id} className="flex items-center gap-3 text-[13px]">
              {picture(e.id)}
              <span>
                <b className="block font-semibold">{name(e.id)}</b>
                <span className="text-ink-muted">{e.text}</span>
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <Field label="Buscar una poción" type="search" placeholder="Fuego, vida, velocidad…" value={text} onChange={(e) => setText(e.target.value)} />
      <ul className="potions">
        {list.map((p) => (
          <li key={p.id} className="glass">
            <h3>
              {p.name}
              {p.since && <small>Desde la {p.since}</small>}
            </h3>
            <p>{p.effect}</p>
            <div className="potion-steps">
              {["potion", ...p.steps].map((s, i) => (
                <span key={s} className="flex items-center gap-1.5">
                  {i > 0 && <IconArrowRight width={13} height={13} className="text-ink-faint" />}
                  {picture(s)}
                </span>
              ))}
            </div>
            <p className="text-[12.5px]">{["Agua", ...p.steps.map(name)].join(" → ")}</p>
            <dl>
              <div>
                <dt>Dura</dt>
                <dd>{p.time ?? "Al momento"}</dd>
              </div>
              {p.long && (
                <div>
                  <dt>Con redstone</dt>
                  <dd>{p.long}</dd>
                </div>
              )}
              {p.strong && (
                <div>
                  <dt>Con piedra luminosa</dt>
                  <dd>{p.strong}</dd>
                </div>
              )}
            </dl>
          </li>
        ))}
      </ul>
      {!list.length && <p className="text-[13.5px] text-ink-muted">Ninguna poción coincide con «{text}».</p>}
    </div>
  );
}
