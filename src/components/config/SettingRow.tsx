import { useEffect, useId, useState, type CSSProperties } from "react";
import type { Setting } from "../../services/api/configs";
import { explainSetting } from "../../services/config/explain";
import { factoryValue, limits, numberProblem, words } from "../../services/config/groups";
import { Toggle } from "../../ui/Toggle";
import { cx } from "../../ui/cx";

interface Props {
  group: string;
  setting: Setting;
  /** Se ha llegado aquí buscando este ajuste. */
  marked: boolean;
  onChange: (value: string | string[]) => void;
}

export function SettingRow({ group, setting: s, marked, onChange }: Props) {
  const { title, help } = explainSetting(group, s);
  const factory = factoryValue(s);
  const wide = s.kind === "list" || (s.kind === "text" && s.value.length > 40);
  return (
    <li className={cx(wide && "wide", marked && "marked")} title={s.key}>
      <div className="min-w-0">
        <b>{title}</b>
        {help && <p className="whitespace-pre-line">{help}</p>}
        {factory !== null && (
          <button type="button" className="setting-reset" onClick={() => onChange(factory)}>
            Volver al valor de fábrica ({s.kind === "bool" ? (factory === "true" ? "sí" : "no") : factory || "vacío"})
          </button>
        )}
      </div>
      <Control setting={s} label={title} onChange={onChange} />
    </li>
  );
}

function Control({ setting: s, label, onChange }: { setting: Setting; label: string; onChange: Props["onChange"] }) {
  if (s.kind === "bool") return <Toggle label={label} checked={s.value === "true"} onChange={(v) => onChange(String(v))} />;
  if (s.kind === "list") return <ListControl setting={s} label={label} onChange={onChange} />;
  if (s.options.length)
    return (
      <select className="field setting-field" aria-label={label} value={s.options.find((o) => o.toLowerCase() === s.value.toLowerCase())} onChange={(e) => onChange(e.target.value)}>
        {s.options.map((o) => (
          <option key={o} value={o}>
            {words(o)}
          </option>
        ))}
      </select>
    );
  if (s.kind === "text") return <TextControl setting={s} label={label} onChange={onChange} />;
  return <NumberControl setting={s} label={label} onChange={onChange} />;
}

/** Lo escrito se guarda al salir del campo o con Intro; Escape lo deja como estaba. */
function useDraft(saved: string, commit: (text: string) => void) {
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(saved), [saved]);
  return {
    draft,
    setDraft,
    keys: {
      onBlur: () => draft !== saved && commit(draft),
      onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setDraft(saved);
      },
    },
  };
}

function TextControl({ setting: s, label, onChange }: { setting: Setting; label: string; onChange: Props["onChange"] }) {
  const { draft, setDraft, keys } = useDraft(s.value, onChange);
  return <input className="field setting-field text" type={s.secret ? "password" : "text"} autoComplete="off" spellCheck={false} aria-label={label} value={draft} onChange={(e) => setDraft(e.target.value)} {...keys} />;
}

function NumberControl({ setting: s, label, onChange }: { setting: Setting; label: string; onChange: Props["onChange"] }) {
  const clean = (t: string) => t.trim().replace(",", ".");
  const { draft, setDraft, keys } = useDraft(s.value, (t) => !numberProblem(s, t) && onChange(clean(t)));
  const hint = useId();
  const problem = draft === s.value ? null : numberProblem(s, draft);
  const { min, max, slider } = limits(s);
  const now = Number(clean(draft));
  const range = min !== null && max !== null ? `De ${min} a ${max}` : min !== null ? `Desde ${min}` : max !== null ? `Hasta ${max}` : "";
  return (
    <div className="setting-number">
      <div>
        {slider && (
          <input
            type="range"
            className="slider"
            aria-label={label}
            min={min!}
            max={max!}
            step={s.kind === "int" ? 1 : (max! - min!) / 100}
            value={Number.isFinite(now) ? now : min!}
            style={{ "--fill": `${((Math.min(max!, Math.max(min!, now || 0)) - min!) / (max! - min!)) * 100}%` } as CSSProperties}
            onChange={(e) => setDraft(String(Number(Number(e.target.value).toFixed(4))))}
            onPointerUp={keys.onBlur}
            onKeyUp={keys.onBlur}
          />
        )}
        <input className="field num" inputMode="decimal" aria-label={label} aria-invalid={!!problem} aria-describedby={hint} value={draft} onChange={(e) => setDraft(e.target.value)} {...keys} />
      </div>
      <small id={hint} className={cx(problem && "bad")}>
        {problem ?? range}
      </small>
    </div>
  );
}

function ListControl({ setting: s, label, onChange }: { setting: Setting; label: string; onChange: Props["onChange"] }) {
  const saved = s.list.join("\n");
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(saved), [saved]);
  const items = draft.split("\n").map((l) => l.trim()).filter(Boolean);
  return (
    <label className="block w-full">
      <textarea
        className="field"
        spellCheck={false}
        aria-label={label}
        rows={Math.min(10, Math.max(2, draft.split("\n").length + 1))}
        value={draft}
        placeholder="Vacía"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => items.join("\n") !== saved && onChange(items)}
      />
      <small className="text-[12px] text-ink-faint">Uno por línea.</small>
    </label>
  );
}
