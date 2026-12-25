import type { GameItem } from "../../services/api/players";
import { gameName, type GameNames } from "../../services/game/gameFiles";
import { cx } from "../../ui/cx";

interface Props {
  items: GameItem[];
  slots: number[];
  names: GameNames;
  icon: (id: string) => string | null;
  selected?: number | null;
  onPick?: (item: GameItem) => void;
  /** Texto de ayuda de las casillas vacías con función propia. */
  hints?: Record<number, string>;
}

export const itemLabel = (names: GameNames, i: GameItem) => i.name ?? gameName(names, "item", i.id);

/** Casillas con el aspecto del inventario del juego. */
export function Slots({ items, slots, names, icon, selected, onPick, hints }: Props) {
  const at = new Map(items.map((i) => [i.slot, i]));
  return (
    <div className="slots">
      {slots.map((slot) => {
        const i = at.get(slot);
        if (!i) return <span key={slot} className="slot" title={hints?.[slot]} />;
        const picture = icon(i.id);
        const label = itemLabel(names, i);
        return (
          <button
            key={slot}
            type="button"
            className={cx("slot", selected === slot && "on", i.enchantments.length > 0 && "magic")}
            title={label}
            aria-label={`${label}, ${i.count}`}
            disabled={!onPick}
            onClick={() => onPick?.(i)}
          >
            {picture ? <img src={picture} alt="" /> : <em>{label.slice(0, 2)}</em>}
            {i.count > 1 && <small>{i.count}</small>}
          </button>
        );
      })}
    </div>
  );
}
