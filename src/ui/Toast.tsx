import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import { cx } from "./cx";
import { IconCheck, IconX } from "./icons";

export type ToastKind = "success" | "error" | "warning" | "info";

export interface ToastItem {
  id: string;
  kind: ToastKind;
  title: string;
  message?: string;
  action?: { label: string; onClick: () => void };
}

interface ToastContextValue {
  push: (item: Omit<ToastItem, "id">) => void;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (item: Omit<ToastItem, "id">) => {
      const id = crypto.randomUUID();
      setItems((prev) => [...prev.slice(-4), { ...item, id }]);
      window.setTimeout(() => dismiss(id), item.kind === "error" ? 8000 : 5000);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ push, dismiss }), [push, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none toasts fixed right-6 z-[100] flex w-[min(100vw-2rem,380px)] flex-col gap-2">
        <AnimatePresence initial={false}>
          {items.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className={cx("toast pointer-events-auto", `toast-${t.kind}`)}
            >
              <div className="flex items-start gap-3 p-4">
                <span className="toast-mark"
                >
                  {t.kind === "error" ? (
                    <IconX width={13} height={13} />
                  ) : (
                    <IconCheck width={13} height={13} />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold text-ink">{t.title}</div>
                  {t.message && (
                    <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">
                      {t.message}
                    </p>
                  )}
                  {t.action && (
                    <button
                      type="button"
                      className="btn-ghost mt-2 !px-0 !text-[13px] !text-gold-300"
                      onClick={() => {
                        t.action?.onClick();
                        dismiss(t.id);
                      }}
                    >
                      {t.action.label}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="btn-ghost !p-1 !text-ink-faint hover:!text-ink"
                  onClick={() => dismiss(t.id)}
                  aria-label="Cerrar"
                >
                  <IconX width={12} height={12} />
                </button>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast debe usarse dentro de ToastProvider");
  return ctx;
}

export function toastGlobal(
  kind: ToastKind,
  title: string,
  message?: string,
  action?: { label: string; onClick: () => void },
): void {
  window.dispatchEvent(
    new CustomEvent("metta-toast", {
      detail: { kind, title, message, action },
    }),
  );
}

export function ToastBridge() {
  const { push } = useToast();
  useEffect(() => {
    const handler = (e: Event) => {
      const d = (e as CustomEvent).detail as {
        kind: ToastKind;
        title: string;
        message?: string;
        action?: { label: string; onClick: () => void };
      };
      push(d);
    };
    window.addEventListener("metta-toast", handler);
    return () => window.removeEventListener("metta-toast", handler);
  }, [push]);
  return null;
}
