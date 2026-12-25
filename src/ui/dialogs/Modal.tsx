import { useEffect, useId, useRef, type ReactNode } from "react";
import { cx } from "../cx";
import { IconX } from "../icons";

interface ModalProps {
  title: string;
  description?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
  /** Impide cerrar mientras hay una operación en marcha. */
  busy?: boolean;
}

/** Ventana modal sobre `<dialog>`: atrapa el foco y Escape la cierra. */
export function Modal({ title, description, onClose, children, footer, size = "md", busy = false }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={cx("modal", `modal-${size}`)}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current && !busy) onClose();
      }}
    >
      <div className="modal-inner">
        <header className="modal-head">
          <div className="min-w-0">
            <h2 id={titleId}>{title}</h2>
            {description && <p className="whitespace-pre-line">{description}</p>}
          </div>
          <button type="button" className="btn-ghost !p-1.5" aria-label="Cerrar" disabled={busy} onClick={onClose}>
            <IconX width={14} height={14} />
          </button>
        </header>
        {children && <div className="modal-body scrollbar-thin">{children}</div>}
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </dialog>
  );
}
