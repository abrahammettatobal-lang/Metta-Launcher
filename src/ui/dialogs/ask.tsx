/**
 * Preguntas al usuario sin `window.prompt`/`confirm`, que en algunos sistemas
 * no existen dentro de la app y devuelven «cancelar» sin mostrar nada.
 *
 *   if (await ask.confirm({ title: "¿Borrar el mundo?", danger: true })) …
 *   const name = await ask.text({ title: "Nombre", initial: "Mundo" });
 *   const id = await ask.choose({ title: "Copiar a…", options });
 */
import { useEffect, useState } from "react";
import { Modal } from "./Modal";

interface Base {
  title: string;
  message?: string;
  confirmLabel?: string;
}

export interface ConfirmQuestion extends Base {
  danger?: boolean;
}

export interface TextQuestion extends Base {
  label?: string;
  initial?: string;
  placeholder?: string;
  multiline?: boolean;
  /** Mensaje de error, o `null` si el valor es válido. */
  validate?: (value: string) => string | null;
}

export interface ChoiceOption {
  value: string;
  label: string;
  detail?: string;
}

export interface ChoiceQuestion extends Base {
  options: ChoiceOption[];
  initial?: string;
}

type Pending =
  | { kind: "confirm"; q: ConfirmQuestion; done: (v: boolean) => void }
  | { kind: "text"; q: TextQuestion; done: (v: string | null) => void }
  | { kind: "choice"; q: ChoiceQuestion; done: (v: string | null) => void };

let queue: Pending[] = [];
let notify: (() => void) | null = null;

function enqueue(p: Pending) {
  queue = [...queue, p];
  notify?.();
}

export const ask = {
  confirm: (q: ConfirmQuestion) => new Promise<boolean>((done) => enqueue({ kind: "confirm", q, done })),
  text: (q: TextQuestion) => new Promise<string | null>((done) => enqueue({ kind: "text", q, done })),
  choose: (q: ChoiceQuestion) => new Promise<string | null>((done) => enqueue({ kind: "choice", q, done })),
};

/** Se monta una sola vez, en la raíz de la app. */
export function DialogHost() {
  const [, bump] = useState(0);
  useEffect(() => {
    notify = () => bump((n) => n + 1);
    if (queue.length) notify();
    return () => {
      notify = null;
    };
  }, []);
  const current = queue[0];
  if (!current) return null;
  const finish = (action: () => void) => {
    queue = queue.slice(1);
    action();
    notify?.();
  };
  switch (current.kind) {
    case "confirm":
      return <ConfirmDialog q={current.q} onDone={(v) => finish(() => current.done(v))} />;
    case "text":
      return <TextDialog q={current.q} onDone={(v) => finish(() => current.done(v))} />;
    case "choice":
      return <ChoiceDialog q={current.q} onDone={(v) => finish(() => current.done(v))} />;
  }
}

function ConfirmDialog({ q, onDone }: { q: ConfirmQuestion; onDone: (v: boolean) => void }) {
  return (
    <Modal
      size="sm"
      title={q.title}
      description={q.message}
      onClose={() => onDone(false)}
      footer={
        <>
          <button type="button" className="btn" autoFocus={q.danger} onClick={() => onDone(false)}>
            Cancelar
          </button>
          <button
            type="button"
            className={q.danger ? "btn-danger" : "btn-gold"}
            autoFocus={!q.danger}
            onClick={() => onDone(true)}
          >
            {q.confirmLabel ?? "Aceptar"}
          </button>
        </>
      }
    />
  );
}

function TextDialog({ q, onDone }: { q: TextQuestion; onDone: (v: string | null) => void }) {
  const [value, setValue] = useState(q.initial ?? "");
  const [touched, setTouched] = useState(false);
  const error = q.validate ? q.validate(value) : q.multiline || value.trim() ? null : "Escribe un valor.";
  const submit = () => {
    setTouched(true);
    if (!error) onDone(q.multiline ? value : value.trim());
  };
  const shared = {
    className: "field",
    autoFocus: true,
    value,
    placeholder: q.placeholder,
    "aria-invalid": touched && !!error,
    onFocus: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => e.target.select(),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValue(e.target.value),
  };
  return (
    <Modal
      size={q.multiline ? "md" : "sm"}
      title={q.title}
      description={q.message}
      onClose={() => onDone(null)}
      footer={
        <>
          <button type="button" className="btn" onClick={() => onDone(null)}>
            Cancelar
          </button>
          <button type="button" className="btn-gold" onClick={submit}>
            {q.confirmLabel ?? "Guardar"}
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="block">
          {q.label && <span className="field-label">{q.label}</span>}
          {q.multiline ? <textarea rows={8} {...shared} /> : <input {...shared} />}
        </label>
        {touched && error && (
          <p role="alert" className="mt-2 text-[12px] text-red-300">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}

function ChoiceDialog({ q, onDone }: { q: ChoiceQuestion; onDone: (v: string | null) => void }) {
  return (
    <Modal size="sm" title={q.title} description={q.message} onClose={() => onDone(null)}>
      <div className="choice-list" role="listbox" aria-label={q.title}>
        {q.options.map((o, i) => (
          <button
            key={o.value}
            type="button"
            role="option"
            aria-selected={o.value === q.initial}
            autoFocus={q.initial ? o.value === q.initial : i === 0}
            onClick={() => onDone(o.value)}
          >
            <b>{o.label}</b>
            {o.detail && <span>{o.detail}</span>}
          </button>
        ))}
      </div>
    </Modal>
  );
}
