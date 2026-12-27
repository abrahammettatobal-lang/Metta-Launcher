import { Component, StrictMode, useEffect, type ErrorInfo, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { createHashRouter, RouterProvider, useRouteError } from "react-router-dom";
import "./index.css";
import "./styles/shell.css";
import "./styles/lists.css";
import { App } from "./App";
import { startLanguage, useLanguage } from "./i18n";
import { startSky } from "./scenery/sky";
import { ToastProvider, ToastBridge } from "./ui/Toast";
import { UpdateProvider } from "./components/UpdateProvider";
import { preloadHostPlatform } from "./services/platform";

preloadHostPlatform();

class RootErrorBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };

  static getDerivedStateFromError(error: Error) {
    return { error: error.message || String(error) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[Metta] Fallo de la interfaz:", error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-full flex-col items-center justify-center gap-4 p-8 text-center">
          <h1 className="text-xl font-semibold text-ink">Metta Launcher</h1>
          <p className="max-w-lg text-[13px] text-red-300">
            No se pudo cargar la interfaz: {this.state.error}
          </p>
          <button
            type="button"
            className="btn-gold"
            onClick={() => window.location.reload()}
          >
            Reintentar
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function hideBootFallback() {
  const boot = document.getElementById("boot-fallback");
  if (boot) boot.style.display = "none";
}

function BootShell({ children }: { children: ReactNode }) {
  useEffect(() => {
    hideBootFallback();
  }, []);
  return children;
}

/** Los fallos de fuera de las pantallas los enseña RootErrorBoundary, no el enrutador. */
function Rethrow(): never {
  throw useRouteError();
}

// Las rutas se declaran en App; este enrutador permite además avisar antes de
// salir de una pantalla con cambios sin guardar.
const router = createHashRouter([
  {
    path: "*",
    errorElement: <Rethrow />,
    element: (
      <ToastProvider>
        <UpdateProvider>
          <ToastBridge />
          <App />
        </UpdateProvider>
      </ToastProvider>
    ),
  },
]);

/** Al cambiar de idioma se vuelve a montar todo: así no queda nada en el anterior. */
function Screens() {
  return <RouterProvider key={useLanguage()} router={router} />;
}

startSky();

const rootEl = document.getElementById("root");
if (!rootEl) {
  hideBootFallback();
  throw new Error("No se encontró #root");
}

void startLanguage().then(() => createRoot(rootEl).render(
  <StrictMode>
    <RootErrorBoundary>
      <BootShell>
        <Screens />
      </BootShell>
    </RootErrorBoundary>
  </StrictMode>,
));
