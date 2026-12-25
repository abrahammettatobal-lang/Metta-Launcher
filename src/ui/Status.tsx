import type { ReactNode } from "react";

/** Error de carga con reintento. */
export function LoadError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="feedback">
      <span className="min-w-0 break-words">{message}</span>
      {onRetry && (
        <button type="button" onClick={onRetry}>
          Reintentar
        </button>
      )}
    </div>
  );
}

/** Huecos con la forma de lo que va a aparecer. */
export function Skeleton({ rows = 4, className = "h-20" }: { rows?: number; className?: string }) {
  return (
    <div className="space-y-3" role="status" aria-label="Cargando">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={"skeleton " + className} />
      ))}
    </div>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "bad"; children: ReactNode }) {
  return <div className={"notice notice-" + tone}>{children}</div>;
}
