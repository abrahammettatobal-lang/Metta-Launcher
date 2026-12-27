import { useMemo } from "react";
import type { Land, TerrainPlan } from "../../services/api/terrain";
import { useGameNames, useItemIcons } from "../../services/game/gameFiles";
import { amountOf, distanceText, GROUPS, SECTIONS, sectionOf, setAmount, setIcon, setName, setTimes, thingIcon, thingName, timesOf } from "../../services/terrain/terrain";
import { Card } from "../../ui/Card";
import { ItemPicture } from "../game/ItemSearch";
import { Times } from "./Times";
import { locale } from "../../i18n";

interface Props {
  land: Land;
  plan: TerrainPlan;
  onChange: (p: TerrainPlan) => void;
}

export function Things({ land, plan, onChange }: Props) {
  const names = useGameNames();
  const icon = useItemIcons(land.things.map((t) => thingIcon(t.id)));
  const groups = useMemo(
    () =>
      SECTIONS.map((s) => ({
        ...s,
        rows: land.things.filter((t) => sectionOf(t.id) === s.id).map((t) => ({ ...t, name: thingName(names, t.id) })).sort((a, b) => a.name.localeCompare(b.name, locale())),
      })).filter((s) => s.rows.length),
    [land, names],
  );
  return (
    <div className="grid items-start gap-6 xl:grid-cols-2">
      {groups.map((g) => (
        <Card key={g.id} title={g.label}>
          <ul className="terrain-rows">
            {g.rows.map((t) => {
              const now = amountOf(plan, t.id);
              return (
                <li key={t.id}>
                  <ItemPicture src={icon(thingIcon(t.id))} name={t.name} />
                  <span className="terrain-name">
                    {t.name}
                    {GROUPS[t.id]?.what && <small>{GROUPS[t.id]!.what}</small>}
                  </span>
                  <span className="terrain-pair">
                    <Times label={`Cantidad de ${t.name}`} value={now.amount} onChange={(amount) => onChange(setAmount(plan, t.id, { amount }))} />
                    {t.vein > 0 && now.amount > 0 && (
                      <label>
                        <small>Tamaño de las vetas</small>
                        <Times label={`Tamaño de las vetas de ${t.name}`} value={now.size} onChange={(size) => onChange(setAmount(plan, t.id, { size: size || 0.25 }))} />
                      </label>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
    </div>
  );
}

export function Structures({ land, plan, onChange }: Props) {
  const rows = useMemo(() => land.structures.map((s) => ({ ...s, name: setName(s.id) })).sort((a, b) => a.name.localeCompare(b.name, locale())), [land]);
  const icon = useItemIcons(rows.map((s) => setIcon(s.id)));
  return (
    <Card title="Lo que el juego construye solo">
      <ul className="terrain-rows wide">
        {rows.map((s) => {
          const times = timesOf(plan, s.id);
          return (
            <li key={s.id}>
              <ItemPicture src={icon(setIcon(s.id))} name={s.name} />
              <span className="terrain-name">
                {s.name}
                <small>{distanceText(s.distance, times)}</small>
              </span>
              <Times label={`Cantidad de ${s.name}`} value={times} onChange={(n) => onChange(setTimes(plan, s.id, n))} />
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-[13px] text-ink-muted">Cada una sigue saliendo solo en sus biomas, así que puede haber que andar más de lo que dice.</p>
    </Card>
  );
}
