import type { ReactNode } from "react";

interface TopbarProps {
  eyebrow?: string;
  title: ReactNode;
  subtitle?: string;
  actions?: ReactNode;
}

/** `eyebrow` se acepta por compatibilidad pero ya no se muestra: el título habla solo. */
export function Topbar({ title, subtitle, actions }: TopbarProps) {
  return (
    <header className="page-header mb-8">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-0">
          <h1 className="page-title text-balance">{title}</h1>
          {subtitle && (
            <p className="page-subtitle mt-2 max-w-2xl text-pretty">{subtitle}</p>
          )}
        </div>
        {actions && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>
      <div className="page-header-line mt-5" aria-hidden />
    </header>
  );
}
