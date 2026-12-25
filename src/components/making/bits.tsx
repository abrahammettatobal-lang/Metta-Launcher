import { useState } from "react";
import { gameName, useItemIcons, type GameNames } from "../../services/game/gameFiles";
import { itemTitle, type OwnItem, type Stack } from "../../services/making/items";
import { COLORS } from "../../services/texts/texts";
import { Field } from "../../ui/Field";
import { IconX } from "../../ui/icons";
import { Toggle } from "../../ui/Toggle";
import { ItemPicture, ItemSearch } from "../game/ItemSearch";
import { Rich } from "../texts/Rich";

/** Lo que necesita cualquiera de los editores. */
export interface Shelf {
  version: string;
  names: GameNames;
  items: string[];
  enchantments: { id: string; maxLevel: number }[];
  own: OwnItem[];
}

/** Un número que se puede dejar a medias mientras se escribe. */
export function Num({ value, min, max, label, suffix, onChange }: { value: number; min: number; max: number; label: string; suffix?: string; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  const same = Number(text) === value;
  return (
    <span className="making-num">
      <input
        className="field"
        type="number"
        step="any"
        aria-label={label}
        min={min}
        max={max}
        value={text === "" || same ? text : String(value)}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
        }}
        onBlur={() => setText(String(value))}
      />
      {suffix}
    </span>
  );
}

/** Un nombre con color: se escribe normal y el color se elige con un toque. */
export function ColorText({ label, value, placeholder, onChange }: { label: string; value: string; placeholder?: string; onChange: (text: string) => void }) {
  // Un solo color delante; quien quiera más puede escribir los códigos.
  const [, color, bold, body] = /^(?:§([0-9a-f]))?(§l)?([\s\S]*)$/.exec(value) ?? [];
  const put = (c: string | undefined, b: boolean, text: string) => onChange(text ? `${c ? `§${c}` : ""}${b ? "§l" : ""}${text}` : "");
  return (
    <div>
      <Field label={label} value={body ?? ""} placeholder={placeholder} maxLength={80} onChange={(e) => put(color, !!bold, e.target.value)} />
      {body && (
        <div className="making-colors">
          {COLORS.filter((c) => !"0".includes(c.code)).map((c) => (
            <button key={c.code} type="button" className={c.code === color ? "on" : ""} style={{ background: c.hex }} aria-label={c.name} title={c.name} aria-pressed={c.code === color} onClick={() => put(c.code === color ? undefined : c.code, !!bold, body)} />
          ))}
          <button type="button" className={bold ? "chip on" : "chip"} aria-pressed={!!bold} onClick={() => put(color, !bold, body)}>
            Negrita
          </button>
          <span className="ml-1">
            <Rich text={value} />
          </span>
        </div>
      )}
    </div>
  );
}

export function Switch({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="making-switch">
      <span>
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </span>
      <Toggle label={label} checked={checked} onChange={onChange} />
    </div>
  );
}

/** Un objeto, normal o propio, que se puede cambiar pulsándolo. */
export function StackPick({ shelf, value, label, count = true, onChange, onRemove }: { shelf: Shelf; value: Stack | null; label: string; count?: boolean; onChange: (s: Stack) => void; onRemove?: () => void }) {
  const [open, setOpen] = useState(false);
  const mine = value?.own ? shelf.own.find((o) => o.id === value.own) : undefined;
  const id = mine?.item ?? value?.item;
  const icon = useItemIcons([...(id ? [id] : []), ...(open ? shelf.own.map((o) => o.item) : [])]);
  const title = mine ? itemTitle(mine, shelf.names) : id ? gameName(shelf.names, "item", id) : label;
  const pick = (item: string, own: string | null) => {
    // Lo que no se apila no puede ir de cuatro en cuatro.
    onChange({ item, own, count: value?.item === item ? value.count : 1 });
    setOpen(false);
  };
  return (
    <div className="making-stack">
      <div>
        <button type="button" className="making-slot" aria-expanded={open} title={value ? `Cambiar ${title}` : label} onClick={() => setOpen((v) => !v)}>
          {id ? <ItemPicture src={icon(id)} name={title} /> : <span className="slot">+</span>}
          <span>
            <small>{label}</small>
            {value ? mine ? <Rich text={mine.name || title} /> : title : "Nada"}
          </span>
        </button>
        {value && count && <Num label={`Cantidad: ${title}`} value={value.count} min={1} max={64} onChange={(n) => onChange({ ...value, count: Math.round(n) })} />}
        {value && onRemove && (
          <button type="button" className="btn-ghost !p-1" aria-label={`Quitar ${title}`} onClick={onRemove}>
            <IconX width={13} height={13} />
          </button>
        )}
      </div>
      {open && (
        <div className="making-choose">
          {shelf.own.length > 0 && (
            <div className="chips">
              {shelf.own.map((o) => (
                <button key={o.id} type="button" className="chip" onClick={() => pick(o.item, o.id)}>
                  {itemTitle(o, shelf.names)}
                </button>
              ))}
            </div>
          )}
          <ItemSearch names={shelf.names} ids={shelf.items} label={shelf.own.length ? "O un objeto normal" : "Elegir objeto"} max={6} onPick={(i) => pick(i.id, null)} />
        </div>
      )}
    </div>
  );
}
