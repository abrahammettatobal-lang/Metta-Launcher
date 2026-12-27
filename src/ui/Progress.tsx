import { motion } from "framer-motion";
import { cx } from "./cx";

interface ProgressProps {
  value: number | null;
  label?: string;
  detail?: string;
  className?: string;
}

export function Progress({ value, label, detail, className }: ProgressProps) {
  const indet = value === null;
  return (
    <div className={cx("w-full", className)}>
      {(label || value !== null) && (
        <div className="mb-1.5 flex items-center justify-between text-[11.5px] font-semibold">
          {label && <span className="text-ink-faint">{label}</span>}
          {value !== null && <span className="text-ink">{value}%</span>}
        </div>
      )}
      <div className="relative h-[9px] w-full overflow-hidden rounded-full bg-canvas-lift">
        {indet ? (
          <motion.div
            className="absolute inset-y-0 w-1/3 rounded-full bg-xp"
            animate={{ x: ["-100%", "300%"] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
          />
        ) : (
          <motion.div
            className="h-full rounded-full bg-xp"
            initial={{ width: 0 }}
            animate={{ width: `${value}%` }}
            transition={{ duration: 0.4 }}
          />
        )}
      </div>
      {detail && (
        <p className="mt-1.5 truncate text-[11.5px] text-ink-faint">{detail}</p>
      )}
    </div>
  );
}
