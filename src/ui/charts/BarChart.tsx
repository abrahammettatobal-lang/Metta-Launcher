import { useState } from "react";
import { cx } from "../cx";

export interface Bar {
  key: string;
  /** Etiqueta del eje; vacía para saltarla cuando hay muchas barras. */
  tick: string;
  /** Título del globo. */
  label: string;
  value: number;
}

interface Props {
  title: string;
  bars: Bar[];
  format: (value: number) => string;
  /** Valor redondo de la línea superior; sin él, el máximo de los datos. */
  top?: number;
  height?: number;
}

/** Horas redondas que contienen el máximo: 30 min, 1 h, 2 h, 5 h… */
export function niceTop(seconds: number): number {
  const steps = [600, 1800, 3600, 7200, 14400, 21600, 28800, 43200, 86400];
  const fit = steps.find((s) => s >= seconds);
  return fit ?? Math.ceil(seconds / 86400) * 86400;
}

/** Barras de una sola serie, con globo al pasar el ratón o con el teclado. */
export function BarChart({ title, bars, format, top, height = 160 }: Props) {
  const [active, setActive] = useState<number | null>(null);
  const max = top ?? Math.max(1, ...bars.map((b) => b.value));
  const shown = active === null ? null : bars[active];
  return (
    <figure className="bars" aria-label={title}>
      <div className="bars-plot" style={{ height }} onMouseLeave={() => setActive(null)}>
        <span className="bars-grid" style={{ bottom: "100%" }}>
          <small>{format(max)}</small>
        </span>
        <span className="bars-grid" style={{ bottom: "50%" }}>
          <small>{format(max / 2)}</small>
        </span>
        {bars.map((b, i) => (
          <button
            key={b.key}
            type="button"
            tabIndex={i === 0 || active === i ? 0 : -1}
            className={cx("bars-hit", active === i && "on")}
            aria-label={`${b.label}: ${format(b.value)}`}
            onMouseEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            onBlur={() => setActive(null)}
            onKeyDown={(e) => {
              const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
              const next = e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(".bars-hit")[i + step];
              if (step && next) {
                e.preventDefault();
                next.focus();
              }
            }}
          >
            <i style={{ height: b.value > 0 ? `max(3px, ${Math.min(100, (b.value / max) * 100)}%)` : 0 }} />
          </button>
        ))}
        {shown && active !== null && (
          <div
            className="bars-tip"
            role="status"
            style={{ left: `${Math.min(90, Math.max(10, ((active + 0.5) / bars.length) * 100))}%` }}
          >
            <b>{format(shown.value)}</b>
            <span>{shown.label}</span>
          </div>
        )}
      </div>
      <div className="bars-axis" aria-hidden>
        {bars.map((b) => (
          <span key={b.key}>{b.tick && <i>{b.tick}</i>}</span>
        ))}
      </div>
    </figure>
  );
}

/** Lista ordenada con barra proporcional: nombre, cifra y peso relativo. */
export function RankList({
  items,
  format,
}: {
  items: { key: string; label: string; value: number; detail?: string }[];
  format: (value: number) => string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="rank">
      {items.map((i) => (
        <li key={i.key}>
          <span className="rank-head">
            <span className="truncate">{i.label}</span>
            <b className="num">{format(i.value)}</b>
          </span>
          <span className="rank-track" aria-hidden>
            <i style={{ width: `${(i.value / max) * 100}%` }} />
          </span>
          {i.detail && <small>{i.detail}</small>}
        </li>
      ))}
    </ul>
  );
}
