import { useState } from "react";
import type { HostTask, TaskAction, TaskWhen } from "../../services/api/hosting";
import { ACTIONS, DAYS, defaultAction, defaultWhen, isLong, taskProblem, tidyTask, WHENS } from "../../services/hosting/tasks";
import { cx } from "../../ui/cx";
import { Modal } from "../../ui/dialogs/Modal";
import { Field, FieldSelect } from "../../ui/Field";
import { Toggle } from "../../ui/Toggle";

interface Props {
  task: HostTask;
  isNew: boolean;
  onClose: () => void;
  onSave: (t: HostTask) => Promise<unknown>;
}

const UNITS = [
  { value: 1, label: "minutos" },
  { value: 60, label: "horas" },
  { value: 1440, label: "días" },
];

export function TaskDialog({ task, isNew, onClose, onSave }: Props) {
  const [draft, setDraft] = useState(task);
  const [busy, setBusy] = useState(false);
  const { when, action } = draft;
  const problem = taskProblem(draft);
  const change = (over: Partial<HostTask>) => setDraft((d) => ({ ...d, ...over }));
  const save = async () => {
    setBusy(true);
    await onSave(tidyTask(draft));
    setBusy(false);
  };
  return (
    <Modal
      title={isNew ? "Nueva tarea" : "Cambiar la tarea"}
      description="Funciona mientras el servidor esté encendido."
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn-gold" disabled={busy || !!problem} onClick={() => void save()}>
            Guardar
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <FieldSelect label="Qué hace" value={action.kind} onChange={(e) => change({ action: defaultAction(e.target.value as TaskAction["kind"], action) })}>
          {ACTIONS.map((a) => (
            <option key={a.value} value={a.value}>
              {a.label}
            </option>
          ))}
        </FieldSelect>
        {"lines" in action && (
          <label className="block">
            <span className="field-label">{action.kind === "say" ? "Mensajes, uno por línea" : "Órdenes, una por línea"}</span>
            <textarea
              className={cx("field min-h-[96px]", action.kind === "commands" && "font-mono text-[13px]")}
              value={action.lines.join("\n")}
              placeholder={action.kind === "say" ? "¡Bienvenidos!" : "weather clear"}
              onChange={(e) => change({ action: { ...action, lines: e.target.value.split("\n") } })}
            />
            <small className="mt-1.5 block text-[12.5px] text-ink-faint">{action.kind === "say" ? "Con varios, cada vez sale el siguiente." : "Se hacen todas seguidas, en orden."}</small>
          </label>
        )}
        {"warn" in action && (
          <Field label="Avisar a los jugadores antes (minutos)" hint="Si no hay nadie, no espera." type="number" min={0} max={25} value={action.warn} onChange={(e) => change({ action: { ...action, warn: Number(e.target.value) } })} />
        )}
        <FieldSelect label="Cuándo" value={when.kind} onChange={(e) => change({ when: defaultWhen(e.target.value as TaskWhen["kind"]), onlyWithPlayers: e.target.value !== "empty" && draft.onlyWithPlayers })}>
          {WHENS.filter((w) => w.value !== "ready" || !isLong(action) || when.kind === "ready").map((w) => (
            <option key={w.value} value={w.value}>
              {w.label}
            </option>
          ))}
        </FieldSelect>
        {when.kind === "every" && <Every minutes={when.minutes} onChange={(minutes) => change({ when: { ...when, minutes } })} />}
        {when.kind === "empty" && <Field label="Minutos sin nadie" type="number" min={1} max={1440} value={when.minutes} onChange={(e) => change({ when: { ...when, minutes: Number(e.target.value) } })} />}
        {when.kind === "daily" && (
          <>
            <Field label="Hora" type="time" value={when.at} onChange={(e) => change({ when: { ...when, at: e.target.value } })} />
            <div>
              <span className="field-label">Días</span>
              <div className="chips" role="group" aria-label="Días">
                {DAYS.map((d, i) => {
                  const on = !when.days.length || when.days.includes(i);
                  const toggle = () => {
                    const all = when.days.length ? when.days : DAYS.map((_, n) => n);
                    const next = on ? all.filter((x) => x !== i) : [...all, i].sort();
                    // Ninguno no tendría sentido: vuelve a ser todos.
                    change({ when: { ...when, days: next.length === 7 ? [] : next } });
                  };
                  return (
                    <button key={d} type="button" className={cx("chip capitalize", on && "on")} aria-pressed={on} onClick={toggle}>
                      {d}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
        {when.kind !== "empty" && (
          <div className="flex items-center justify-between gap-6">
            <span className="text-[13.5px]">Solo si hay alguien conectado</span>
            <Toggle label="Solo si hay alguien conectado" checked={draft.onlyWithPlayers} onChange={(onlyWithPlayers) => change({ onlyWithPlayers })} />
          </div>
        )}
        {problem && (
          <p role="status" className="text-[13px] text-amber-300">
            {problem}
          </p>
        )}
      </div>
    </Modal>
  );
}

function Every({ minutes, onChange }: { minutes: number; onChange: (minutes: number) => void }) {
  const [unit, setUnit] = useState(() => [...UNITS].reverse().find((u) => minutes && minutes % u.value === 0)?.value ?? 1);
  return (
    <div className="grid grid-cols-2 gap-4">
      <Field label="Cada" type="number" min={1} value={minutes ? minutes / unit : ""} onChange={(e) => onChange(Math.round(Number(e.target.value) * unit))} />
      <FieldSelect
        label="Unidad"
        value={unit}
        onChange={(e) => {
          const next = Number(e.target.value);
          onChange(Math.round((minutes / unit) * next));
          setUnit(next);
        }}
      >
        {UNITS.map((u) => (
          <option key={u.value} value={u.value}>
            {u.label}
          </option>
        ))}
      </FieldSelect>
    </div>
  );
}
