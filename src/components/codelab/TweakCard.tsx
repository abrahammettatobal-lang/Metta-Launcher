import { useEffect, useState } from "react";
import type { TweakValue } from "../../services/api/codelab";
import { baseValue } from "../../services/codelab/recipe";
import type { Tweak, TweakControl } from "../../services/codelab/tweaks";
import { locale } from "../../i18n";
import { Toggle } from "../../ui/Toggle";
import { cx } from "../../ui/cx";

export function describeValue(control: TweakControl, value: TweakValue | null): string {
  if (value === null) return "Variable";
  switch (control.kind) {
    case "toggle":
      return value ? "Activado" : "Desactivado";
    case "range":
    case "number":
      return control.format(Number(value));
    case "choice":
      return control.options.find(([v]) => v === value)?.[1] ?? String(value);
    case "text":
      return String(value);
  }
}

interface Props {
  tweak: Tweak;
  /** Valor elegido, o `undefined` si está como en el juego original. */
  value: TweakValue | undefined;
  onChange: (value: TweakValue | null) => void;
}

/** Un ajuste con su control, para qué sirve y qué cambia por dentro. */
export function TweakCard({ tweak, value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const base = baseValue(tweak);
  const changed = value !== undefined;
  const c = tweak.control;
  return (
    <article className={cx("tweak", changed && "on")}>
      <header>
        <h3>{tweak.name}</h3>
        {c.kind === "toggle" && <Toggle checked={value === true} label={tweak.name} onChange={(v) => onChange(v)} />}
      </header>
      <p>{tweak.what}</p>
      {c.kind === "range" && <RangeControl name={tweak.name} control={c} value={value as number | undefined} onChange={onChange} />}
      {c.kind === "choice" && (
        <div className="chips" role="group" aria-label={tweak.name}>
          {c.options.map(([v, label]) => {
            const active = (value ?? c.base) === v;
            return (
              <button key={v} type="button" className={cx("chip", active && "on")} aria-pressed={active} onClick={() => onChange(v)}>
                {label}
              </button>
            );
          })}
        </div>
      )}
      {c.kind === "number" && <NumberControl name={tweak.name} control={c} value={value as number | undefined} onChange={onChange} />}
      {c.kind === "text" && <TextControl name={tweak.name} control={c} value={value as string | undefined} onChange={onChange} />}
      <footer>
        <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Ocultar detalles" : "¿Qué cambia por dentro?"}
        </button>
        {changed && (
          <button type="button" className="link" onClick={() => onChange(null)}>
            Volver al original{c.kind !== "toggle" && ` (${describeValue(c, base).toLowerCase()})`}
          </button>
        )}
      </footer>
      {open && (
        <div className="tweak-how">
          <p>{tweak.how}</p>
          {tweak.note && <p>{tweak.note}</p>}
          <code>
            {[...new Set(tweak.targets.map((t) => `${t.class.split(".").pop()}.${t.method === "<init>" ? "constructor" : t.method === "<clinit>" ? "valores generales" : t.method}`))].join(" · ")}
          </code>
        </div>
      )}
      {!open && changed && tweak.note && <p className="tweak-note">{tweak.note}</p>}
    </article>
  );
}

function RangeControl({
  name,
  control: c,
  value,
  onChange,
}: {
  name: string;
  control: TweakControl & { kind: "range" };
  value: number | undefined;
  onChange: (v: number) => void;
}) {
  const start = value ?? c.base ?? c.min;
  const [shown, setShown] = useState(start);
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    setShown(start);
    setMoved(false);
  }, [start]);
  // Se guarda al soltar, no en cada paso.
  const commit = () => {
    if (moved && shown !== value) onChange(shown);
    setMoved(false);
  };
  const label = !moved && value === undefined && c.base === null ? "Como siempre" : c.format(shown);
  return (
    <div className="tweak-range">
      <input
        type="range"
        className="slider"
        aria-label={name}
        aria-valuetext={label}
        min={c.min}
        max={c.max}
        step={c.step}
        value={shown}
        style={{ "--fill": `${((shown - c.min) / (c.max - c.min)) * 100}%` } as React.CSSProperties}
        onChange={(e) => {
          // La suma de decimales deja restos (0,30000000000000004).
          setShown(Number(Number(e.target.value).toFixed(4)));
          setMoved(true);
        }}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      <b className="num">{label}</b>
    </div>
  );
}

function NumberControl({
  name,
  control: c,
  value,
  onChange,
}: {
  name: string;
  control: TweakControl & { kind: "number" };
  value: number | undefined;
  onChange: (v: number) => void;
}) {
  const current = value ?? c.base;
  const [raw, setRaw] = useState(String(current));
  useEffect(() => setRaw(String(current)), [current]);
  // «30 000 000» y «30.000.000» también valen.
  const next = /^\s*\d[\d\s.,]*$/.test(raw) ? Number(raw.replace(/[\s.,]/g, "")) : NaN;
  const ok = next >= c.min && next <= c.max;
  const commit = () => {
    if (ok && next !== current) onChange(next);
  };
  return (
    <div className="grid gap-1.5">
      <input
        className="field"
        inputMode="numeric"
        aria-label={name}
        aria-invalid={!ok}
        value={raw}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setRaw(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
      />
      <small className={cx("text-[12px]", ok ? "text-ink-faint" : "text-red-300")}>{ok ? c.format(next) : `Tiene que estar entre ${c.min.toLocaleString(locale())} y ${c.max.toLocaleString(locale())}.`}</small>
    </div>
  );
}

function TextControl({
  name,
  control: c,
  value,
  onChange,
}: {
  name: string;
  control: TweakControl & { kind: "text" };
  value: string | undefined;
  onChange: (v: string | null) => void;
}) {
  const current = value ?? c.base;
  const [shown, setShown] = useState(current);
  useEffect(() => setShown(current), [current]);
  const commit = () => {
    const next = shown.trim();
    if (next === current) return setShown(current);
    onChange(next || null);
    if (!next) setShown(c.base);
  };
  return (
    <input
      className="field"
      aria-label={name}
      maxLength={c.maxLength}
      value={shown}
      onChange={(e) => setShown(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
    />
  );
}
