import { useMemo, type ReactNode } from "react";
import { choices } from "../../services/goals/goals";
import { CREATURES } from "../../services/making/base";
import { emptyTrade, GEAR, PROFESSIONS, VILLAGE_BIOMES, type Creature, type GearSlot, type Merchant, type Trade } from "../../services/making/beings";
import { entityTitle } from "../../services/making/making";
import { useItemIcons } from "../../services/game/gameFiles";
import { atLeast } from "../../services/tools/give";
import { FieldSelect } from "../../ui/Field";
import { IconArrowRight, IconPlus, IconTrash } from "../../ui/icons";
import { ItemPicture, ItemSearch } from "../game/ItemSearch";
import { ColorText, Num, StackPick, Switch, type Shelf } from "./bits";
import { EffectList } from "./ItemMaker";

export function MerchantMaker({ shelf, merchant: m, onChange }: { shelf: Shelf; merchant: Merchant; onChange: (m: Merchant) => void }) {
  const set = (part: Partial<Merchant>) => onChange({ ...m, ...part });
  const trade = (i: number, part: Partial<Trade>) => set({ trades: m.trades.map((t, j) => (j === i ? { ...t, ...part } : t)) });
  return (
    <div className="space-y-6">
      <div className="making-pair">
        <ColorText label="Nombre" value={m.name} placeholder="Comerciante" onChange={(name) => set({ name })} />
        <div className="grid grid-cols-2 gap-4">
          <FieldSelect label="Oficio" hint="Decide la ropa." value={m.profession} onChange={(e) => set({ profession: e.target.value })}>
            {PROFESSIONS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </FieldSelect>
          <FieldSelect label="De dónde es" value={m.biome} onChange={(e) => set({ biome: e.target.value })}>
            {VILLAGE_BIOMES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </FieldSelect>
        </div>
      </div>
      <section>
        <h3>Lo que vende</h3>
        <ul className="making-trades">
          {m.trades.map((t, i) => (
            <li key={i}>
              <StackPick shelf={shelf} label="Cuesta" value={t.buy} onChange={(buy) => trade(i, { buy })} />
              <StackPick shelf={shelf} label="Y además" value={t.extra} onChange={(extra) => trade(i, { extra })} onRemove={() => trade(i, { extra: null })} />
              <IconArrowRight width={16} height={16} />
              <StackPick shelf={shelf} label="Da" value={t.sell} onChange={(sell) => trade(i, { sell })} />
              <label className="making-limit">
                <input type="checkbox" checked={t.limit === null} onChange={(e) => trade(i, { limit: e.target.checked ? null : 10 })} />
                Sin límite
                {t.limit !== null && <Num label="Veces que se puede" value={t.limit} min={1} max={10_000} suffix="veces" onChange={(n) => trade(i, { limit: Math.round(n) })} />}
              </label>
              <button type="button" className="btn-ghost !p-2" aria-label="Quitar intercambio" disabled={m.trades.length < 2} onClick={() => set({ trades: m.trades.filter((_, j) => j !== i) })}>
                <IconTrash width={14} height={14} />
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="btn mt-3" onClick={() => set({ trades: [...m.trades, emptyTrade()] })}>
          <IconPlus width={13} height={13} /> Añadir intercambio
        </button>
      </section>
      <section className="making-switches">
        <Switch label="No se mueve" hint="Se queda donde aparece." checked={m.still} onChange={(still) => set({ still })} />
        <Switch label="No se le puede dañar" checked={m.safe} onChange={(safe) => set({ safe })} />
        <Switch label="Callado" hint="Sin sus «mmm»." checked={m.quiet} onChange={(quiet) => set({ quiet })} />
      </section>
    </div>
  );
}

const GEAR_NAME: Record<GearSlot, string> = { mainhand: "En la mano", offhand: "Otra mano", head: "Cabeza", chest: "Pecho", legs: "Piernas", feet: "Pies" };

export function CreatureMaker({ shelf, creature: c, onChange }: { shelf: Shelf; creature: Creature; onChange: (c: Creature) => void }) {
  const set = (part: Partial<Creature>) => onChange({ ...c, ...part });
  const all = useMemo(() => choices("entity", shelf.items, [], shelf.names), [shelf.items, shelf.names]);
  const icon = useItemIcons([`${c.entity}_spawn_egg`]);
  const base = CREATURES[c.entity.replace(/^minecraft:/, "")];
  const sizes = atLeast(shelf.version, "1.20.5");
  const row = (label: string, hint: string, field: ReactNode) => (
    <div className="making-switch">
      <span>
        <b>{label}</b>
        <small>{hint}</small>
      </span>
      {field}
    </div>
  );
  return (
    <div className="making-body">
      <div className="making-look">
        <div className="making-hero">
          <ItemPicture src={icon(`${c.entity}_spawn_egg`)} name={entityTitle(shelf.names, c.entity)} />
          <b>{entityTitle(shelf.names, c.entity)}</b>
        </div>
        <ItemSearch names={shelf.names} ids={shelf.items} among={all} picture={(id) => `${id}_spawn_egg`} label="Criatura" placeholder="Cambiar por otra…" max={6} onPick={(i) => set({ entity: i.id, health: null, damage: null })} />
        <ColorText label="Nombre" value={c.name} placeholder="Sin nombre" onChange={(name) => set({ name })} />
        <section>
          <h3>Lo que lleva</h3>
          <div className="making-gear">
            {GEAR.map((g) => (
              <StackPick
                key={g}
                shelf={shelf}
                count={false}
                label={GEAR_NAME[g]}
                value={c.gear[g] ?? null}
                onChange={(s) => set({ gear: { ...c.gear, [g]: s } })}
                onRemove={() => {
                  const { [g]: _, ...gear } = c.gear;
                  set({ gear });
                }}
              />
            ))}
          </div>
          <p className="mt-2 text-[12.5px] text-ink-faint">Solo se ve en criaturas con forma de persona.</p>
          <Switch label="Lo suelta al morir" checked={c.drops} onChange={(drops) => set({ drops })} />
        </section>
      </div>
      <div className="making-traits">
        <section>
          <h3>Cómo es</h3>
          {row("Vida", base ? `Lo normal es ${base.health}. Cada 2 son un corazón.` : "Cada 2 son un corazón.", <Num label="Vida" value={c.health ?? base?.health ?? 20} min={1} max={1024} onChange={(health) => set({ health })} />)}
          {base?.damage != null && row("Daño", `Lo normal es ${base.damage}. Con un arma en la mano se suma.`, <Num label="Daño" value={c.damage ?? base.damage} min={0} max={2048} onChange={(damage) => set({ damage })} />)}
          {base && row("Velocidad", "100 % es lo normal.", <Num label="Velocidad" value={Math.round(c.speed * 100)} min={0} max={1000} suffix="%" onChange={(n) => set({ speed: n / 100 })} />)}
          {sizes && row("Tamaño", "Del 10 % al 1600 %.", <Num label="Tamaño" value={Math.round(c.scale * 100)} min={10} max={1600} suffix="%" onChange={(n) => set({ scale: n / 100 })} />)}
        </section>
        <section>
          <h3>Efectos para siempre</h3>
          <EffectList version={shelf.version} timed={false} effects={c.effects} onChange={(effects) => set({ effects })} />
        </section>
        <section>
          <h3>Además</h3>
          <Switch label="Es una cría" hint="Si esa criatura las tiene." checked={c.baby} onChange={(baby) => set({ baby })} />
          <Switch label="Con contorno brillante" hint="Se ve a través de las paredes." checked={c.glowing} onChange={(glowing) => set({ glowing })} />
          <Switch label="No se mueve" checked={c.still} onChange={(still) => set({ still })} />
          <Switch label="No se le puede dañar" checked={c.safe} onChange={(safe) => set({ safe })} />
          <Switch label="Callada" checked={c.quiet} onChange={(quiet) => set({ quiet })} />
        </section>
      </div>
    </div>
  );
}
