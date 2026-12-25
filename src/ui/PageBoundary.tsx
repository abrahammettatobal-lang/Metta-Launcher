import { Component, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { Empty } from "./Empty";
import { IconWarning } from "./icons";

interface Props {
  /** Al cambiar de pantalla se olvida el fallo de la anterior. */
  place: string;
  children: ReactNode;
}

class Boundary extends Component<Props, { error: string | null }> {
  state = { error: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  componentDidUpdate(prev: Props) {
    if (prev.place !== this.props.place && this.state.error) this.setState({ error: null });
  }

  render() {
    if (this.state.error === null) return this.props.children;
    return (
      <Empty
        icon={<IconWarning width={22} height={22} />}
        title="Esta pantalla ha fallado"
        description={`El resto del launcher sigue funcionando. Detalle: ${this.state.error}`}
        action={
          <button type="button" className="btn-gold" onClick={() => this.setState({ error: null })}>
            Volver a intentarlo
          </button>
        }
      />
    );
  }
}

/** Un fallo al dibujar una pantalla no se lleva por delante el menú ni las demás. */
export function PageBoundary({ children }: { children: ReactNode }) {
  return <Boundary place={useLocation().pathname}>{children}</Boundary>;
}
