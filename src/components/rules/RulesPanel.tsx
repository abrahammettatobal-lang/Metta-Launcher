import { useMemo, useState } from "react";
import { describeRules, presetChanges, rawValue, RULE_GROUPS, RULE_PRESETS, type RuleRow } from "../../services/rules/catalog";
import { Empty } from "../../ui/Empty";
import { Toggle } from "../../ui/Toggle";
import { t } from "../../i18n";

interface Props {
  rules: Record<string, string>;
  /** Recibe el nombre real y el valor que entiende el juego. */
  onChange: (changes: Record<string, string>) => void;
  empty?: string;
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export function RulesPanel({ rules, onChange, empty = "Este mundo todavía no guarda reglas." }: Props) {
  const [query, setQuery] = useState("");
  const rows = useMemo(() => describeRules(rules), [rules]);
  const q = fold(query.trim());
  const shown = q ? rows.filter((r) => fold(`${t(r.title)} ${t(r.help)} ${r.key}`).includes(q)) : rows;
  const groups = [...RULE_GROUPS, { id: "mods" as const, label: "De mods y otras" }]
    .map((g) => ({ ...g, rows: shown.filter((r) => r.group === g.id) }))
    .filter((g) => g.rows.length);
  if (!rows.length) return <Empty title="Sin reglas" description={empty} />;
  const send = (row: RuleRow, value: string) => onChange({ [row.key]: rawValue(row, value) });
  return (
    <div className="space-y-6">
      <div className="rule-presets">
        {RULE_PRESETS.map((p) => {
          const changes = presetChanges(p, rows);
          const count = Object.keys(changes).length;
          return (
            <button
              key={p.id}
              type="button"
              disabled={!count}
              aria-pressed={!count}
              onClick={() =>
                onChange(
                  Object.fromEntries(Object.entries(changes).map(([key, v]) => [key, rawValue(rows.find((r) => r.key === key)!, v)])),
                )
              }
            >
              <b>{p.title}</b>
              <span>{p.help}</span>
              <small>{count ? `Cambia ${count === 1 ? "1 regla" : `${count} reglas`}` : "Ya está así"}</small>
            </button>
          );
        })}
      </div>
      <input
        type="search"
        className="field"
        placeholder="Buscar una regla: inventario, creeper, dormir…"
        aria-label="Buscar una regla"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {!groups.length && <p className="text-[13px] text-ink-muted">Ninguna regla coincide con «{query}».</p>}
      {groups.map((g) => (
        <section key={g.id}>
          <h3 className="rule-group">{g.label}</h3>
          <ul className="rule-list">
            {g.rows.map((r) => (
              <li key={r.key}>
                <div className="min-w-0">
                  <b>{r.title}</b>
                  <p>{r.help}</p>
                </div>
                {r.kind === "toggle" ? (
                  <Toggle checked={r.value === "true"} label={r.title} onChange={(v) => send(r, String(v))} />
                ) : (
                  <NumberRule key={r.value} row={r} onCommit={(v) => send(r, v)} />
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Se guarda al salir o con Intro, no en cada tecla. */
function NumberRule({ row, onCommit }: { row: RuleRow; onCommit: (v: string) => void }) {
  const [text, setText] = useState(row.value);
  const n = Number(text);
  const valid = /^-?\d+$/.test(text.trim()) && n >= row.min && n <= row.max;
  const commit = () => {
    if (!valid) setText(row.value);
    else if (String(n) !== row.value) onCommit(String(n));
  };
  return (
    <label className="rule-number">
      <input
        className="field"
        inputMode="numeric"
        aria-label={row.title}
        aria-invalid={!valid}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setText(row.value);
        }}
      />
      {row.unit && <span>{row.unit}</span>}
    </label>
  );
}
