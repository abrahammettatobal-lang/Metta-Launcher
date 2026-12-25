import { useState } from "react";
import { textSplashes, type Splashes } from "../../services/api/texts";
import { FieldTextarea } from "../../ui/Field";
import { Toggle } from "../../ui/Toggle";
import { tap, toastOk } from "../../utils/tap";
import { Rich } from "./Rich";

interface Props {
  instance: string;
  version: string;
  saved: Splashes;
  factory: string[];
  onSaved: () => void;
}

/** La frase amarilla de la pantalla de título. */
export function SplashEditor({ instance, version, saved, factory, onSaved }: Props) {
  const [text, setText] = useState(saved.own.join("\n"));
  const [only, setOnly] = useState(saved.only);
  const [busy, setBusy] = useState(false);
  const [turn, setTurn] = useState(0);
  const own = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const dirty = own.join("\n") !== saved.own.join("\n") || (own.length > 0 && only !== saved.only);
  const pool = own.length ? own : factory;
  const save = () =>
    tap("Guardar las frases", async () => {
      setBusy(true);
      try {
        await textSplashes(instance, version, { own, only });
        toastOk(own.length ? "Frases guardadas" : "Vuelven las frases originales");
        onSaved();
      } finally {
        setBusy(false);
      }
    });
  return (
    <div className="splash">
      <div className="space-y-4">
        <FieldTextarea label="Tus frases, una por línea" rows={9} value={text} placeholder={"¡Hoy toca construir!\n¡Cuidado con el creeper!"} onChange={(e) => setText(e.target.value)} />
        <label className="flex items-center justify-between gap-4 text-[13.5px]">
          <span>
            Solo las mías
            <small className="block text-[12.5px] text-ink-muted">Si no, se mezclan con las {factory.length} del juego.</small>
          </span>
          <Toggle checked={only} disabled={!own.length} onChange={setOnly} label="Solo las mías" />
        </label>
        <button type="button" className="btn-gold" disabled={busy || !dirty} onClick={() => void save()}>
          Guardar las frases
        </button>
      </div>
      <button type="button" className="splash-title" onClick={() => setTurn(turn + 1)} aria-label="Ver otra frase">
        <b>MINECRAFT</b>
        <span key={turn}>
          <Rich text={pool[turn % Math.max(1, pool.length)] ?? ""} />
        </span>
        <small>Pulsa para ver otra</small>
      </button>
    </div>
  );
}
