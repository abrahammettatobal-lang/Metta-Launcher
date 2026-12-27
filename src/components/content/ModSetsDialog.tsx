import { useState } from "react";
import type { InstanceRow } from "../../services/bridge";
import { modsetDelete, modsetSave, modsetsList, modsetUse, type ModSet } from "../../services/api/modsets";
import { useAsync } from "../../hooks/useAsync";
import { ask } from "../../ui/dialogs/ask";
import { Modal } from "../../ui/dialogs/Modal";
import { Menu } from "../../ui/Menu";
import { LoadError, Skeleton } from "../../ui/Status";
import { tap, toastOk } from "../../utils/tap";

interface Props {
  instance: InstanceRow;
  locked: boolean;
  onClose: () => void;
  /** Los mods encendidos han cambiado. */
  onChange: () => void;
}

const few = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(", ")} y ${names.length - 3} más` : names.join(", "));

/** Qué cambiaría al usar un conjunto, en una frase. */
export function changesText(s: ModSet): string {
  if (s.active) return s.missing.length ? `Puesto ahora. Ya no tienes: ${few(s.missing)}.` : "Puesto ahora.";
  const parts = [s.turnOn.length && `Enciende ${few(s.turnOn)}.`, s.turnOff.length && `Apaga ${few(s.turnOff)}.`, s.missing.length && `Ya no tienes: ${few(s.missing)}.`];
  return parts.filter(Boolean).join(" ");
}

export function ModSetsDialog({ instance, locked, onClose, onChange }: Props) {
  const path = instance.instancePath;
  const { data, error, reload, setData } = useAsync(() => modsetsList(path), [path]);
  const [busy, setBusy] = useState(false);
  const run = (label: string, work: () => Promise<ModSet[]>, done?: string) =>
    tap(label, async () => {
      setBusy(true);
      try {
        const next = await work();
        setData(() => next);
        if (done) toastOk(done);
      } finally {
        setBusy(false);
      }
    });
  const create = async () => {
    const name = await ask.text({ title: "Guardar los mods de ahora", label: "Nombre del conjunto", placeholder: "Con shaders", confirmLabel: "Guardar" });
    if (!name) return;
    if (data?.some((s) => s.name === name.trim()) && !(await ask.confirm({ title: `Ya existe «${name.trim()}»`, message: "Se cambiará por los mods que tienes encendidos ahora.", confirmLabel: "Cambiarlo" }))) return;
    await run("Guardar el conjunto", () => modsetSave(path, name), "Conjunto guardado");
  };
  const use = async (s: ModSet) => {
    if (
      s.turnOff.length &&
      !(await ask.confirm({
        title: `¿Usar «${s.name}»?`,
        message: `${changesText(s)} Si un mundo tiene bloques u objetos de los mods que se apagan, los perderá al entrar.`,
        confirmLabel: "Usarlo",
      }))
    )
      return;
    await run("Usar el conjunto", () => modsetUse(path, s.name), `Ahora usas «${s.name}»`);
    onChange();
  };
  return (
    <Modal
      title="Conjuntos de mods"
      description="Guarda qué mods tienes encendidos y cambia de unos a otros con un clic."
      busy={busy}
      onClose={onClose}
      footer={
        <button type="button" className="btn-gold" disabled={busy} onClick={() => void create()}>
          Guardar los de ahora
        </button>
      }
    >
      {error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !data ? (
        <Skeleton rows={2} className="h-14" />
      ) : !data.length ? (
        <p className="py-4 text-[13.5px] text-ink-muted">Todavía no hay ninguno. Deja encendidos los mods que quieras y guárdalos: por ejemplo, «Con shaders» y «Ligero».</p>
      ) : (
        <ul className="divide-y divide-line">
          {data.map((s) => (
            <li key={s.name} className="flex items-center gap-4 py-3">
              <div className="min-w-0 flex-1">
                <b translate="no" className="text-[14px] font-medium">{s.name}</b>
                <p className="mt-0.5 text-[12.5px] text-ink-muted">
                  {s.on === 1 ? "1 mod" : `${s.on} mods`}. {changesText(s)}
                </p>
              </div>
              <button type="button" className="btn" disabled={busy || locked || s.active} onClick={() => void use(s)}>
                Usar
              </button>
              <Menu
                label={`Más acciones de ${s.name}`}
                items={[
                  { label: "Cambiarlo por los de ahora", disabled: busy || s.active, onSelect: () => void run("Actualizar el conjunto", () => modsetSave(path, s.name), "Conjunto actualizado") },
                  null,
                  { label: "Borrar", danger: true, disabled: busy, onSelect: () => void run("Borrar el conjunto", () => modsetDelete(path, s.name)) },
                ]}
              />
            </li>
          ))}
        </ul>
      )}
      {locked && <p className="mt-3 text-[13px] text-ink-faint">Cierra el juego para cambiar de conjunto.</p>}
    </Modal>
  );
}
