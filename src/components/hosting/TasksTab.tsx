import { useState } from "react";
import { hostTaskRun, hostTasksSave, type HostInfo, type HostTask } from "../../services/api/hosting";
import { refreshHosts } from "../../services/hosting/hostStore";
import { actionText, IDEAS, whenText } from "../../services/hosting/tasks";
import { ask } from "../../ui/dialogs/ask";
import { Card } from "../../ui/Card";
import { Menu } from "../../ui/Menu";
import { Toggle } from "../../ui/Toggle";
import { tap, toastOk } from "../../utils/tap";
import { TaskDialog } from "./TaskDialog";

const fresh = (task: Omit<HostTask, "id">): HostTask => ({ id: crypto.randomUUID(), ...task });
const BLANK: Omit<HostTask, "id"> = { enabled: true, onlyWithPlayers: false, when: { kind: "every", minutes: 60 }, action: { kind: "say", lines: [] } };

/** Lo que el servidor hace solo: avisos, órdenes, copias y reinicios. */
export function TasksTab({ host }: { host: HostInfo }) {
  const [editing, setEditing] = useState<HostTask | null>(null);
  const running = host.state.phase === "running";
  const save = async (tasks: HostTask[]) => {
    await hostTasksSave(host.id, tasks);
    await refreshHosts();
  };
  const put = (t: HostTask) => save(host.tasks.some((o) => o.id === t.id) ? host.tasks.map((o) => (o.id === t.id ? t : o)) : [...host.tasks, t]);
  const remove = async (t: HostTask) => {
    const yes = await ask.confirm({ title: "¿Quitar esta tarea?", message: `${actionText(t.action)}. ${whenText(t.when)}.`, confirmLabel: "Quitar", danger: true });
    if (yes) await tap("Quitar la tarea", () => save(host.tasks.filter((o) => o.id !== t.id)));
  };
  const run = (t: HostTask) =>
    tap("Hacer la tarea", async () => {
      await hostTaskRun(host.id, t.id);
      toastOk("Hecho", "Mira la consola para ver el resultado.");
    });
  const ideas = IDEAS.filter((i) => !host.tasks.some((t) => JSON.stringify([t.when, t.action]) === JSON.stringify([i.task.when, i.task.action])));
  return (
    <div className="space-y-6">
      <Card
        title="Lo que hace solo"
        action={
          <button type="button" className="btn-gold" onClick={() => setEditing(fresh(BLANK))}>
            Nueva tarea
          </button>
        }
      >
        {host.tasks.length ? (
          <ul className="rule-list">
            {host.tasks.map((t) => (
              <li key={t.id}>
                <div className="min-w-0 flex-1">
                  <b className="truncate">{actionText(t.action)}</b>
                  <p>
                    {whenText(t.when)}
                    {t.onlyWithPlayers && ", si hay alguien"}
                    {"warn" in t.action && t.action.warn > 0 && ` · avisa ${t.action.warn === 1 ? "1 minuto" : `${t.action.warn} minutos`} antes`}
                  </p>
                </div>
                <Toggle label={`Activar: ${actionText(t.action)}`} checked={t.enabled} onChange={(enabled) => void tap("Cambiar la tarea", () => put({ ...t, enabled }))} />
                <Menu
                  label={`Más acciones de ${actionText(t.action)}`}
                  items={[
                    { label: "Cambiar", onSelect: () => setEditing(t) },
                    { label: "Hacer ahora", disabled: !running, onSelect: () => void run(t) },
                    null,
                    { label: "Quitar", danger: true, onSelect: () => void remove(t) },
                  ]}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13.5px] text-ink-muted">Todavía nada. Elige una idea de abajo o crea la tuya: funcionan mientras el servidor esté encendido.</p>
        )}
      </Card>
      {ideas.length > 0 && (
        <Card title="Ideas">
          <ul className="rule-list">
            {ideas.map((i) => (
              <li key={i.title}>
                <div className="min-w-0">
                  <b>{i.title}</b>
                  <p>{i.help}</p>
                </div>
                <button type="button" className="btn" aria-label={`Añadir: ${i.title}`} onClick={() => setEditing(fresh(i.task))}>
                  Añadir
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {editing && (
        <TaskDialog
          task={editing}
          isNew={!host.tasks.some((t) => t.id === editing.id)}
          onClose={() => setEditing(null)}
          onSave={(t) =>
            tap("Guardar la tarea", async () => {
              await put(t);
              setEditing(null);
              toastOk("Tarea guardada", `${actionText(t.action)}. ${whenText(t.when)}.`);
            })
          }
        />
      )}
    </div>
  );
}
