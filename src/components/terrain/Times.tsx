import { STEPS, stepName, stepOf } from "../../services/terrain/terrain";
import { cx } from "../../ui/cx";

/** «Cuánto más»: de nada a dieciséis veces, con lo normal siempre en el mismo sitio. */
export function Times({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const name = stepName(value);
  return (
    <span className={cx("terrain-times", value !== 1 && "on")}>
      <input
        type="range"
        className="slider"
        min={0}
        max={STEPS.length - 1}
        step={1}
        aria-label={label}
        aria-valuetext={name}
        value={stepOf(value)}
        onChange={(e) => onChange(STEPS[Number(e.target.value)]!)}
      />
      <button type="button" disabled={value === 1} title={value === 1 ? undefined : "Volver a lo normal"} onClick={() => onChange(1)}>
        {name}
      </button>
    </span>
  );
}
