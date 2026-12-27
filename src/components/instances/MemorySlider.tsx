import { memoryAdvice, memoryLimits } from "../../services/minecraft/memory";
import { Notice } from "../../ui/Status";
import { locale } from "../../i18n";

interface Props {
  min: number;
  max: number;
  /** Memoria del equipo en MB; `null` si no se conoce. */
  total: number | null;
  modded: boolean;
  label?: string;
  /** Sin la opción de reservarla entera al arrancar. */
  hideReserve?: boolean;
  onChange: (min: number, max: number) => void;
}

const gb = (mb: number) => `${(mb / 1024).toLocaleString(locale(), { maximumFractionDigits: 1 })} GB`;

export function MemorySlider({ min, max, total, modded, label = "Memoria para el juego", hideReserve, onChange }: Props) {
  const limits = memoryLimits(total, max);
  const advice = memoryAdvice(max, total, modded);
  const fill = ((max - limits.min) / (limits.max - limits.min)) * 100;
  return (
    <div className="space-y-3">
      <label className="block">
        <span className="flex items-baseline justify-between gap-4">
          <span className="text-[13.5px]">{label}</span>
          <b className="num text-[17px] font-semibold">{gb(max)}</b>
        </span>
        <input
          type="range"
          className="slider"
          min={limits.min}
          max={limits.max}
          step={512}
          value={max}
          aria-valuetext={gb(max)}
          style={{ "--fill": `${fill}%` } as React.CSSProperties}
          onChange={(e) => {
            const next = Number(e.target.value);
            onChange(Math.min(min, next), next);
          }}
        />
        <span className="flex justify-between text-[12px] text-ink-faint">
          <span>{gb(limits.min)}</span>
          <span>{total ? `Tu equipo tiene ${gb(total)}` : gb(limits.max)}</span>
        </span>
      </label>
      {advice && <Notice tone={advice.tone}>{advice.text}</Notice>}
      {!hideReserve && (
        <label className="flex items-center justify-between gap-4">
          <span>
            <span className="block text-[13.5px]">Reservarla al arrancar</span>
            <small className="block text-[12px] text-ink-faint">Evita tirones al principio, pero ocupa la memoria desde el primer segundo.</small>
          </span>
          <input type="checkbox" checked={min === max} onChange={(e) => onChange(e.target.checked ? max : Math.min(1024, max), max)} />
        </label>
      )}
    </div>
  );
}
