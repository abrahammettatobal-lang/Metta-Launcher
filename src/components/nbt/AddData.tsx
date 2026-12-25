import { useState } from "react";
import type { NbtKind } from "../../services/api/nbt";
import { isBox, KIND_NAME } from "../../services/nbt/explain";
import { Modal } from "../../ui/dialogs/Modal";
import { Field, FieldSelect } from "../../ui/Field";

interface Props {
  /** En una lista con cosas, el tipo ya está decidido y no hay nombre. */
  fixed: NbtKind | null;
  named: boolean;
  onClose: () => void;
  onAdd: (name: string, kind: NbtKind, value: string) => Promise<boolean>;
}

export function AddData({ fixed, named, onClose, onAdd }: Props) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<NbtKind>(fixed ?? "int");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    const ok = await onAdd(name.trim(), kind, value);
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Modal
      title={named ? "Añadir un dato" : "Añadir a la lista"}
      size="sm"
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn-gold" disabled={busy || (named && !name.trim())} onClick={() => void add()}>
            Añadir
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {named && <Field label="Nombre" hint="Tal como lo escribe el juego, con sus mayúsculas." value={name} onChange={(e) => setName(e.target.value)} />}
        <FieldSelect label="Tipo" disabled={!!fixed} value={kind} onChange={(e) => setKind(e.target.value as NbtKind)}>
          {(Object.keys(KIND_NAME) as NbtKind[]).map((k) => (
            <option key={k} value={k}>
              {KIND_NAME[k]}
            </option>
          ))}
        </FieldSelect>
        {!isBox(kind) && <Field label="Valor" hint={kind.endsWith("Array") ? "Números separados por comas." : undefined} value={value} onChange={(e) => setValue(e.target.value)} />}
      </div>
    </Modal>
  );
}
