import { useId, useRef } from "react";
import { motion } from "framer-motion";
import { cx } from "./cx";

export interface TabItem<T extends string> {
  value: T;
  label: string;
  count?: number;
}

interface Props<T extends string> {
  label: string;
  items: TabItem<T>[];
  value: T;
  onChange: (v: T) => void;
}

export function Tabs<T extends string>({ label, items, value, onChange }: Props<T>) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={box}
      className="seg"
      role="tablist"
      aria-label={label}
      onKeyDown={(e) => {
        const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const at = items.findIndex((i) => i.value === value);
        const next = (at + step + items.length) % items.length;
        onChange(items[next]!.value);
        box.current?.querySelectorAll("button")[next]?.focus();
      }}
    >
      {items.map((i) => (
        <button
          key={i.value}
          type="button"
          role="tab"
          aria-selected={i.value === value}
          tabIndex={i.value === value ? 0 : -1}
          className={cx(i.value === value && "on")}
          onClick={() => onChange(i.value)}
        >
          {i.value === value && <motion.span layoutId={id} className="seg-on" transition={{ duration: 0.16 }} />}
          <span>
            {i.label}
            {i.count !== undefined && <small> {i.count}</small>}
          </span>
        </button>
      ))}
    </div>
  );
}
