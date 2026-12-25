import { useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Modal } from "../../ui/dialogs/Modal";
import { tap } from "../../utils/tap";

/** Mojang exige que lo acepte la persona que monta el servidor: la casilla empieza vacía. */
export function EulaDialog({ onAccept, onClose }: { onAccept: () => void; onClose: () => void }) {
  const [agreed, setAgreed] = useState(false);
  return (
    <Modal
      size="sm"
      title="Condiciones de Minecraft"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn-gold" disabled={!agreed} onClick={onAccept}>
            Encender
          </button>
        </>
      }
    >
      <p className="text-[13.5px] leading-relaxed text-ink-muted">
        Para tener un servidor, Mojang pide aceptar su contrato de usuario final (EULA). Entre otras cosas, no permite cobrar por ventajas en el juego.
      </p>
      <button type="button" className="link mt-3 text-[13px]" onClick={() => void tap("Abrir las condiciones", () => openUrl("https://aka.ms/MinecraftEULA"))}>
        Leer las condiciones
      </button>
      <label className="mt-5 flex items-start gap-3 text-[13.5px]">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>He leído y acepto las condiciones de Minecraft.</span>
      </label>
    </Modal>
  );
}
