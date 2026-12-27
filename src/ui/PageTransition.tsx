import { useLocation } from "react-router-dom";
import type { ReactNode } from "react";

/** Cada sección se monta de cero al entrar, sin animación de por medio. */
export function PageTransition({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <div key={pathname}>{children}</div>;
}
