import { useRef, useState } from "react";
import { textSave, type GameText } from "../../services/api/texts";
import { COLORS, insertCode, slotHelp, slotsOf, STYLES } from "../../services/texts/texts";
import { Modal } from "../../ui/dialogs/Modal";
import { FieldTextarea } from "../../ui/Field";
import { tap, toastOk } from "../../utils/tap";
import { Rich } from "./Rich";

interface Props {
  instance: string;
  version: string;
  text: GameText;
  running: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function TextDialog({ instance, version, text, running, onClose, onSaved }: Props) {
  const [value, setValue] = useState(text.own ?? text.original);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const slots = slotsOf(text.original);
  const insert = (code: string) => {
    const area = box.current?.querySelector("textarea");
    if (!area) return;
    const next = insertCode(value, area.selectionStart, area.selectionEnd, code);
    setValue(next.text);
    requestAnimationFrame(() => {
      area.focus();
      area.setSelectionRange(next.cursor, next.cursor);
    });
  };
  const store = (own: string | null, done: string) =>
    tap("Guardar el texto", async () => {
      setBusy(true);
      try {
        await textSave(instance, version, text.key, own);
        toastOk(done, running ? "Pulsa F3 + T dentro del juego para verlo." : "Lo verás la próxima vez que juegues.");
        onSaved();
        onClose();
      } finally {
        setBusy(false);
      }
    });
  return (
    <Modal
      title="Cambiar este texto"
      description={`Original: «${text.original}»`}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          {text.own !== null && (
            <button type="button" className="btn-ghost mr-auto" disabled={busy} onClick={() => void store(null, "Texto original recuperado")}>
              Volver al original
            </button>
          )}
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn-gold" disabled={busy || value === (text.own ?? text.original)} onClick={() => void store(value, "Texto guardado")}>
            Guardar
          </button>
        </>
      }
    >
      <div className="space-y-4" ref={box}>
        <FieldTextarea
          label="Lo que dirá el juego"
          rows={Math.min(6, 2 + Math.floor(value.length / 70))}
          spellCheck
          value={value}
          onChange={(e) => setValue(e.target.value)}
          hint={slots.length ? `Deja ${slots.join(", ")} donde quieras. ${slotHelp(text.key)}` : undefined}
        />
        <div className="text-codes" role="group" aria-label="Color y estilo">
          {COLORS.map((c) => (
            <button key={c.code} type="button" className="text-color" style={{ background: c.hex }} aria-label={c.name} title={c.name} onClick={() => insert(c.code)} />
          ))}
          {STYLES.map((s) => (
            <button key={s.code} type="button" className="chip" onClick={() => insert(s.code)}>
              {s.name}
            </button>
          ))}
        </div>
        <p className="text-preview" aria-label="Cómo se verá">
          <Rich text={value || " "} />
        </p>
      </div>
    </Modal>
  );
}
