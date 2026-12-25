import { packSetEnabled } from "../../services/api/content";
import { Notice } from "../../ui/Status";
import { tap } from "../../utils/tap";

/** Los cambios existen, pero alguien apagó el paquete en las opciones del juego. */
export function PackOff({ instance, folder, running, onDone }: { instance: string; folder: string; running: boolean; onDone: () => void }) {
  return (
    <Notice tone="warn">
      <span>{running ? "El juego no está usando tus cambios. Ciérralo y vuelve aquí para encenderlos." : "El juego no está usando tus cambios: el paquete está apagado en sus opciones."}</span>{" "}
      {!running && (
        <button type="button" className="link" onClick={() => void tap("Encender el paquete", () => packSetEnabled(instance, "resourcepack", folder, true).then(onDone))}>
          Encenderlo
        </button>
      )}
    </Notice>
  );
}
