import { ATTRIBUTES, attributeInfo, EFFECTS, effectName, INSTANT, inVersion } from "../../services/making/attributes";
import { effectText, isDyed, isPotion, itemTitle, powerText, slotOf, type Effect, type OwnItem } from "../../services/making/items";
import { gameName, useItemIcons, type GameNames } from "../../services/game/gameFiles";
import { atLeast } from "../../services/tools/give";
import { FieldTextarea } from "../../ui/Field";
import { IconX } from "../../ui/icons";
import { ItemPicture, ItemSearch } from "../game/ItemSearch";
import { Rich } from "../texts/Rich";
import { ColorText, Num, Switch, type Shelf } from "./bits";
import { locale } from "../../i18n";

const WHERE: Record<string, string> = { mainhand: "En la mano", offhand: "En la otra mano", head: "En la cabeza", chest: "En el pecho", legs: "En las piernas", feet: "En los pies", body: "Puesto en el animal", saddle: "Puesto en el animal" };

/** El recuadro que sale en el juego al pasar el ratón por encima. */
export function Tooltip({ item, names }: { item: OwnItem; names: GameNames }) {
  const magic = item.enchantments.length > 0;
  const shown = [...(isPotion(item.item) || item.food !== null ? item.effects : [])];
  return (
    <div className="mc-tooltip">
      <b className={magic ? "magic" : undefined}>
        <Rich text={item.name || gameName(names, "item", item.item)} />
      </b>
      {shown.map((e) => (
        <p key={e.id} className={EFFECTS.find((x) => x.id === e.id)?.bad ? "bad" : "good"}>
          {effectText(e)}
        </p>
      ))}
      {item.enchantments.map((e) => (
        <p key={e.id}>
          {gameName(names, "enchantment", e.id)} {e.level}
        </p>
      ))}
      {item.lore.map((l, i) => (
        <p key={i}>{l ? <Rich text={l} /> : "\u00a0"}</p>
      ))}
      {item.powers.length > 0 && (
        <>
          <p className="mt-2">{WHERE[slotOf(item.item)] ?? "Puesto"}:</p>
          {item.powers.map((p, i) => (
            <p key={i} className={p.amount < 0 ? "bad" : "good"}>
              {powerText(p)}
            </p>
          ))}
        </>
      )}
      {item.unbreakable && <p className="good">Irrompible</p>}
    </div>
  );
}

export function EffectList({ version, effects, timed = true, onChange }: { version: string; effects: Effect[]; timed?: boolean; onChange: (e: Effect[]) => void }) {
  const set = (i: number, part: Partial<Effect>) => onChange(effects.map((e, j) => (j === i ? { ...e, ...part } : e)));
  const left = inVersion(EFFECTS, version).filter((e) => !effects.some((x) => x.id === e.id) && (timed || !INSTANT.includes(e.id)));
  return (
    <div>
      <ul className="making-rows">
        {effects.map((e, i) => (
          <li key={e.id}>
            <span>{effectName(e.id)}</span>
            <Num label={`Nivel de ${effectName(e.id)}`} value={e.level} min={1} max={100} suffix="nivel" onChange={(n) => set(i, { level: Math.round(n) })} />
            {timed && !INSTANT.includes(e.id) && <Num label={`Segundos de ${effectName(e.id)}`} value={e.seconds} min={1} max={36_000} suffix="s" onChange={(n) => set(i, { seconds: Math.round(n) })} />}
            <button type="button" className="btn-ghost !p-1" aria-label={`Quitar ${effectName(e.id)}`} onClick={() => onChange(effects.filter((_, j) => j !== i))}>
              <IconX width={13} height={13} />
            </button>
          </li>
        ))}
      </ul>
      <select className="field" aria-label="Añadir un efecto" value="" onChange={(e) => onChange([...effects, { id: e.target.value, level: 1, seconds: 60 }])}>
        <option value="">Añadir un efecto…</option>
        {left.map((e) => (
          <option key={e.id} value={e.id}>
            {e.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function ItemMaker({ shelf, item: it, onChange }: { shelf: Shelf; item: OwnItem; onChange: (item: OwnItem) => void }) {
  const { version, names } = shelf;
  const icon = useItemIcons([it.item]);
  const set = (part: Partial<OwnItem>) => onChange({ ...it, ...part });
  const potion = isPotion(it.item);
  const canEat = !potion && atLeast(version, "1.20.5");
  const spells = shelf.enchantments.filter((e) => !it.enchantments.some((x) => x.id === e.id)).sort((a, b) => gameName(names, "enchantment", a.id).localeCompare(gameName(names, "enchantment", b.id), locale()));
  return (
    <div className="making-body">
      <div className="making-look">
        <div className="making-hero">
          <ItemPicture src={icon(it.item)} name={itemTitle(it, names)} count={it.count} />
          <Tooltip item={it} names={names} />
        </div>
        <ItemSearch names={names} ids={shelf.items} label={`Objeto: ${gameName(names, "item", it.item)}`} placeholder="Cambiar por otro…" max={6} onPick={(i) => set({ item: i.id, color: isDyed(i.id) ? it.color : null })} />
        <ColorText label="Nombre" value={it.name} placeholder={gameName(names, "item", it.item)} onChange={(name) => set({ name })} />
        <FieldTextarea label="Descripción" rows={2} maxLength={400} placeholder="Sale en gris debajo del nombre" value={it.lore.join("\n")} onChange={(e) => set({ lore: e.target.value ? e.target.value.split("\n").slice(0, 12) : [] })} />
        <div className="making-switch">
          <b>Cantidad que da</b>
          <Num label="Cantidad" value={it.count} min={1} max={64} onChange={(n) => set({ count: Math.round(n) })} />
        </div>
        {isDyed(it.item) && (
          <div className="making-switch">
            <b>Color</b>
            <span className="flex items-center gap-2">
              {it.color && (
                <button type="button" className="btn-ghost" onClick={() => set({ color: null })}>
                  Quitar
                </button>
              )}
              <input type="color" aria-label="Color" value={it.color ?? (potion ? "#385dc6" : "#a06540")} onChange={(e) => set({ color: e.target.value })} />
            </span>
          </div>
        )}
      </div>
      <div className="making-traits">
        <section>
          <h3>Capacidades</h3>
          <ul className="making-rows">
            {it.powers.map((p, i) => {
              const info = attributeInfo(p.id);
              const change = (part: Partial<typeof p>) => set({ powers: it.powers.map((x, j) => (j === i ? { ...x, ...part } : x)) });
              return (
                <li key={i} title={info.what}>
                  <span>
                    {info.label}
                    <small>{info.what}</small>
                  </span>
                  <Num label={info.label} value={p.amount} min={p.percent ? -100 : info.min} max={p.percent ? 2000 : info.max} onChange={(amount) => change({ amount })} />
                  <select className="field making-unit" aria-label={`Unidad de ${info.label}`} value={p.percent ? "%" : "+"} onChange={(e) => change(e.target.value === "%" ? { percent: true, amount: 50 } : { percent: false, amount: info.percent ? 1 : info.start })}>
                    <option value="+">puntos</option>
                    <option value="%">%</option>
                  </select>
                  <button type="button" className="btn-ghost !p-1" aria-label={`Quitar ${info.label}`} onClick={() => set({ powers: it.powers.filter((_, j) => j !== i) })}>
                    <IconX width={13} height={13} />
                  </button>
                </li>
              );
            })}
          </ul>
          <select
            className="field"
            aria-label="Añadir una capacidad"
            value=""
            onChange={(e) => {
              const a = attributeInfo(e.target.value);
              set({ powers: [...it.powers, { id: a.id, amount: a.start, percent: !!a.percent, anywhere: false }] });
            }}
          >
            <option value="">Añadir una capacidad…</option>
            {inVersion(ATTRIBUTES, version)
              .filter((a) => !it.powers.some((p) => p.id === a.id))
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}: {a.what}
                </option>
              ))}
          </select>
          {it.powers.length > 0 && <Switch label="Vale en cualquier sitio" hint={`Si no, solo ${(WHERE[slotOf(it.item)] ?? "puesto").toLowerCase()}.`} checked={it.powers.every((p) => p.anywhere)} onChange={(anywhere) => set({ powers: it.powers.map((p) => ({ ...p, anywhere })) })} />}
        </section>
        <section>
          <h3>Encantamientos</h3>
          <ul className="making-rows">
            {it.enchantments.map((e, i) => (
              <li key={e.id}>
                <span>{gameName(names, "enchantment", e.id)}</span>
                <Num label={`Nivel de ${gameName(names, "enchantment", e.id)}`} value={e.level} min={1} max={255} suffix="nivel" onChange={(n) => set({ enchantments: it.enchantments.map((x, j) => (j === i ? { ...x, level: Math.round(n) } : x)) })} />
                <button type="button" className="btn-ghost !p-1" aria-label={`Quitar ${gameName(names, "enchantment", e.id)}`} onClick={() => set({ enchantments: it.enchantments.filter((_, j) => j !== i) })}>
                  <IconX width={13} height={13} />
                </button>
              </li>
            ))}
          </ul>
          <select className="field" aria-label="Añadir un encantamiento" value="" onChange={(e) => set({ enchantments: [...it.enchantments, { id: e.target.value, level: shelf.enchantments.find((x) => x.id === e.target.value)?.maxLevel ?? 1 }] })}>
            <option value="">Añadir un encantamiento…</option>
            {spells.map((e) => (
              <option key={e.id} value={e.id}>
                {gameName(names, "enchantment", e.id)}
              </option>
            ))}
          </select>
        </section>
        {(potion || canEat) && (
          <section>
            <h3>{potion ? "Efectos al beberla" : "Comida"}</h3>
            {!potion && <Switch label="Se puede comer" hint="Sea lo que sea." checked={it.food !== null} onChange={(v) => set({ food: v ? 6 : null })} />}
            {it.food !== null && !potion && (
              <div className="making-switch">
                <b>Hambre que quita</b>
                <Num label="Hambre que quita" value={it.food} min={0} max={20} suffix="de 20" onChange={(n) => set({ food: Math.round(n) })} />
              </div>
            )}
            {(potion || it.food !== null) && <EffectList version={version} effects={it.effects} onChange={(effects) => set({ effects })} />}
          </section>
        )}
        <section>
          <h3>Además</h3>
          <Switch label="No se gasta" hint="Ni herramienta ni armadura se rompen." checked={it.unbreakable} onChange={(unbreakable) => set({ unbreakable })} />
          <Switch label="Brilla" hint="Como si estuviera encantado." checked={it.shiny} onChange={(shiny) => set({ shiny })} />
          {atLeast(version, "1.20.5") && <Switch label="No se quema" hint="Flota en la lava, como la netherita." checked={it.fireproof} onChange={(fireproof) => set({ fireproof })} />}
          {atLeast(version, "1.21.2") && slotOf(it.item) !== "mainhand" && <Switch label="Permite planear" hint="Como unos élitros." checked={it.glide} onChange={(glide) => set({ glide })} />}
        </section>
      </div>
    </div>
  );
}
