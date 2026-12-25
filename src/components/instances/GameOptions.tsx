import { useEffect, useMemo, useState } from "react";
import { keysReset, optionsRead, optionsWrite } from "../../services/api/library";
import { KeysPanel } from "./KeysPanel";
import {
  profileChanges,
  QUICK_PROFILES,
  sectionsFor,
  shownValue,
  storedValue,
  type OptionDef,
} from "../../services/options/schema";
import { useAsync } from "../../hooks/useAsync";
import { Card } from "../../ui/Card";
import { Empty } from "../../ui/Empty";
import { LoadError, Notice, Skeleton } from "../../ui/Status";
import { Toggle } from "../../ui/Toggle";
import { IconSliders } from "../../ui/icons";
import { cx } from "../../ui/cx";
import { tap, toastOk } from "../../utils/tap";

/** Ajustes de Minecraft de una instancia, sin abrir el juego. Se guardan al momento. */
export function GameOptions({ instanceId, instancePath, combos, locked }: { instanceId: string; instancePath: string; combos: boolean; locked: boolean }) {
  const { data, error, loading, reload, setData } = useAsync(() => optionsRead(instancePath), [instancePath]);
  const sections = useMemo(() => (data ? sectionsFor(data) : []), [data]);

  const write = (changes: [string, string][]) =>
    tap("Guardar ajustes", async () => {
      if (!changes.length) return;
      setData((prev) => ({ ...prev, ...Object.fromEntries(changes) }));
      try {
        await optionsWrite(instancePath, changes);
      } catch (e) {
        await reload();
        throw e;
      }
    });

  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return loading ? <Skeleton rows={3} className="h-40" /> : null;
  // Activar un paquete de recursos ya crea el archivo, con esa única línea.
  if (!sections.length)
    return (
      <Empty
        icon={<IconSliders width={22} height={22} />}
        title="Abre el juego una vez"
        description="Minecraft crea sus ajustes la primera vez que arranca. Después podrás cambiarlos aquí."
      />
    );
  return (
    <div className="space-y-4">
      {locked && <Notice tone="warn">Cierra el juego para cambiar esto: Minecraft guarda sus ajustes al salir y borraría los tuyos.</Notice>}
      <fieldset disabled={locked} className="space-y-4">
        <Card title="Ajuste rápido">
          <div className="grid gap-3 sm:grid-cols-3">
            {QUICK_PROFILES.map((p) => {
              const active = !profileChanges(p, data).length;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={cx("option-card", active && "on")}
                  aria-pressed={active}
                  onClick={() => void write(profileChanges(p, data)).then(() => toastOk(p.label))}
                >
                  <b>{p.label}</b>
                  <span>{p.description}</span>
                </button>
              );
            })}
          </div>
        </Card>
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {sections.map((s) => (
            <Card key={s.title} title={s.title}>
              <div className="space-y-4">
                {s.options.map((o) => (
                  <OptionRow key={o.key} def={o} raw={data[o.key]!} onChange={(v) => void write([[o.key, v]])} />
                ))}
              </div>
            </Card>
          ))}
        </div>
        <KeysPanel instanceId={instanceId} options={data} combos={combos} onWrite={write} onReset={(keys) => tap("Restablecer teclas", () => keysReset(instancePath, keys).then(reload))} />
      </fieldset>
    </div>
  );
}

function OptionRow({ def, raw, onChange }: { def: OptionDef; raw: string; onChange: (raw: string) => void }) {
  const text = (
    <span className="min-w-0">
      <span className="block text-[13.5px]">{def.label}</span>
      {def.hint && <small className="block text-[12px] text-ink-faint">{def.hint}</small>}
    </span>
  );
  if (def.kind === "toggle")
    return (
      <div className="flex items-center justify-between gap-4">
        {text}
        <Toggle checked={raw === "true"} label={def.label} onChange={(v) => onChange(String(v))} />
      </div>
    );
  if (def.kind === "choice")
    return (
      <label className="flex items-center justify-between gap-4">
        {text}
        <select className="field !h-9 w-auto !py-0" value={raw} onChange={(e) => onChange(e.target.value)}>
          {!def.choices.some(([v]) => v === raw) && <option value={raw}>{raw}</option>}
          {def.choices.map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
      </label>
    );
  return <RangeRow def={def} raw={raw} text={text} onChange={onChange} />;
}

function RangeRow({
  def,
  raw,
  text,
  onChange,
}: {
  def: OptionDef & { kind: "range" };
  raw: string;
  text: React.ReactNode;
  onChange: (raw: string) => void;
}) {
  const stored = shownValue(def, raw);
  const [value, setValue] = useState(stored);
  useEffect(() => setValue(stored), [stored]);
  // Se escribe al soltar, no en cada paso del deslizador.
  const commit = () => value !== stored && onChange(storedValue(def, value));
  return (
    <label className="block">
      <span className="flex items-center justify-between gap-4">
        {text}
        <b className="num whitespace-nowrap text-[13px] font-medium">{def.format(value)}</b>
      </span>
      <input
        type="range"
        className="slider"
        min={def.min}
        max={def.max}
        step={def.step}
        value={value}
        aria-valuetext={def.format(value)}
        style={{ "--fill": `${((value - def.min) / (def.max - def.min)) * 100}%` } as React.CSSProperties}
        onChange={(e) => setValue(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
    </label>
  );
}
