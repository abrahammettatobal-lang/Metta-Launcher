import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cx } from "./cx";

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

/** Botón «⋯» con menú. Los separadores se indican con `null`. */
export function Menu({ label, items }: { label: string; items: (MenuItem | null)[] }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const close = (focus = false) => {
    setAt(null);
    if (focus) button.current?.focus();
  };
  useEffect(() => {
    if (!at) return;
    list.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const out = (e: Event) => {
      if (!list.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setAt(null);
    };
    const gone = () => setAt(null);
    window.addEventListener("pointerdown", out);
    window.addEventListener("resize", gone);
    window.addEventListener("scroll", gone, true);
    return () => {
      window.removeEventListener("pointerdown", out);
      window.removeEventListener("resize", gone);
      window.removeEventListener("scroll", gone, true);
    };
  }, [at]);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="btn-ghost !px-2.5"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={() => {
          if (at) return close();
          const r = button.current!.getBoundingClientRect();
          const height = items.length * 36 + 16;
          const below = r.bottom + 6 + height < window.innerHeight;
          setAt({ x: Math.max(8, r.right - 220), y: below ? r.bottom + 6 : Math.max(8, r.top - height - 6) });
        }}
      >
        ⋯
      </button>
      {at &&
        createPortal(
          <div
            ref={list}
            role="menu"
            aria-label={label}
            className="menu"
            style={{ left: at.x, top: at.y }}
            onKeyDown={(e) => {
              if (e.key === "Escape" || e.key === "Tab") {
                e.preventDefault();
                return close(true);
              }
              const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
              if (!step) return;
              e.preventDefault();
              const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
              all[(all.indexOf(document.activeElement as HTMLButtonElement) + step + all.length) % all.length]?.focus();
            }}
          >
            {items.map((item, i) =>
              item ? (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  className={cx(item.danger && "danger")}
                  onClick={() => {
                    close();
                    item.onSelect();
                  }}
                >
                  {item.icon}
                  {item.label}
                </button>
              ) : (
                <hr key={i} />
              ),
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
