import type { HTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";

interface CardProps extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  title?: ReactNode;
  eyebrow?: ReactNode;
  action?: ReactNode;
  variant?: "glass" | "soft" | "deep";
  padding?: "default" | "tight" | "none";
  interactive?: boolean;
}

export function Card({
  title,
  eyebrow: _eyebrow,
  action,
  variant = "glass",
  padding = "default",
  interactive = false,
  className,
  children,
  ...rest
}: CardProps) {
  const variantCls =
    variant === "deep"
      ? "glass-deep"
      : variant === "soft"
        ? "glass-soft"
        : "glass";
  const padCls =
    padding === "none" ? "" : padding === "tight" ? "p-4" : "p-5";

  return (
    <div
      className={cx(
        variantCls,
        padCls,
        interactive && "surface-interactive",
        className,
      )}
      {...rest}
    >
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            {title && (
              <div className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
                {title}
              </div>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </div>
  );
}
