import type { InstanceRow } from "../services/bridge";
import { loaderLabel } from "../utils/format";
import { mineralClass } from "../utils/mineral";

interface Props {
  rows: InstanceRow[];
  current: InstanceRow | null;
  onSelect: (id: string) => void;
}

/** Selector compacto de instancia para la cabecera de cada sección. */
export function InstancePicker({ rows, current, onSelect }: Props) {
  if (!current) return null;
  return (
    <label className="picker">
      <span className={"picker-block " + mineralClass(current.loaderType)} aria-hidden />
      <span className="picker-text">
        <b translate="no">{current.name}</b>
        <small>
          {loaderLabel(current.loaderType)} {current.minecraftVersion}
        </small>
      </span>
      <select aria-label="Instancia" value={current.id} onChange={(e) => onSelect(e.target.value)}>
        {rows.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name} ({loaderLabel(r.loaderType)} {r.minecraftVersion})
          </option>
        ))}
      </select>
    </label>
  );
}
