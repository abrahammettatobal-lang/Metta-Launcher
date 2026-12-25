import { useState } from "react";
import type { CodeValue } from "../../services/api/codelab";
import { explainValue, parseValue, showValue } from "../../services/codelab/explain";
import { Modal } from "../../ui/dialogs/Modal";
import { Notice } from "../../ui/Status";
import { cx } from "../../ui/cx";

const KINDS: Record<CodeValue["type"], string> = {
  int: "Un número entero",
  long: "Un número entero grande",
  float: "Un número con decimales",
  double: "Un número con decimales",
  string: "Un texto",
};

interface Props {
  title: string;
  where: string;
  /** Valor original, o `null` si se está fijando el resultado de un método. */
  original: CodeValue | null;
  /** Para qué se usa el valor, si se puede deducir. */
  use?: string | null;
  current: CodeValue | null;
  type: CodeValue["type"] | "boolean";
  /** Tipo exacto del método (`byte`, `short`…), que limita el número. */
  exact?: string;
  delicate: boolean;
  onSave: (value: CodeValue) => void;
  onReset?: () => void;
  onClose: () => void;
}

/** Cambia un valor del código explicando qué es y comprobando que cabe. */
export function ValueDialog({ title, where, original, use, current, type, exact, delicate, onSave, onReset, onClose }: Props) {
  const start = current ?? original;
  const [raw, setRaw] = useState(start ? String(start.value).replace(type === "string" ? "" : ".", type === "string" ? "" : ",") : type === "boolean" ? "1" : "");
  const [touched, setTouched] = useState(false);
  const parsed = type === "boolean" ? { value: { type: "int", value: Number(raw) } as CodeValue } : parseValue(type, raw, exact);
  const error = "error" in parsed ? parsed.error : null;
  const hint = original && explainValue(original);
  const save = () => {
    setTouched(true);
    if ("value" in parsed) onSave(parsed.value);
  };
  return (
    <Modal
      size="sm"
      title={title}
      description={where}
      onClose={onClose}
      footer={
        <>
          {onReset && (
            <button type="button" className="btn-ghost mr-auto" onClick={onReset}>
              Volver al original
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn-gold" onClick={save}>
            Guardar
          </button>
        </>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {original && (
          <div className="space-y-1 text-[13px] text-ink-muted">
            <p>Valor original: {showValue(original)}</p>
            {use && <p>{use}</p>}
            {hint && <p>{hint}</p>}
          </div>
        )}
        {type === "boolean" ? (
          <div className="grid grid-cols-2 gap-3">
            {[["1", "Siempre sí"], ["0", "Siempre no"]].map(([v, label]) => (
              <button key={v} type="button" className={cx("option-card", raw === v && "on")} aria-pressed={raw === v} onClick={() => setRaw(v!)}>
                <b>{label}</b>
              </button>
            ))}
          </div>
        ) : (
          <label className="block">
            <span className="field-label">{original ? "Valor nuevo" : "Resultado"}</span>
            <input
              className="field"
              autoFocus
              inputMode={type === "string" ? "text" : "decimal"}
              value={raw}
              aria-invalid={touched && !!error}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setRaw(e.target.value)}
            />
            <small className="mt-1.5 block text-[12px] text-ink-faint">{KINDS[type]}</small>
          </label>
        )}
        {touched && error && (
          <p role="alert" className="text-[12px] text-red-300">
            {error}
          </p>
        )}
        {delicate && <Notice tone="warn">Esta parte sostiene todo el juego o guarda tu mundo. Un cambio aquí puede impedir que arranque.</Notice>}
      </form>
    </Modal>
  );
}
