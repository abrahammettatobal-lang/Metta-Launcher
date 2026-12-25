import { useMemo, useState } from "react";
import type { SkinModel } from "../../services/skins/model";
import { BASIC, CLOTHES, dress, EYE_TONES, HAIR_TONES, SKIN_TONES, type Outfit } from "../../services/skins/skin";
import type { Color, Picture } from "../../services/textures/pixels";
import { Modal } from "../../ui/dialogs/Modal";
import { Tabs } from "../../ui/Tabs";
import { Swatches } from "../textures/controls";
import { SkinStage } from "./SkinStage";

const ROWS: { key: "skin" | "hair" | "eyes" | "shirt" | "trousers" | "shoes"; label: string; colors: Color[] }[] = [
  { key: "skin", label: "Piel", colors: SKIN_TONES },
  { key: "hair", label: "Pelo", colors: HAIR_TONES },
  { key: "eyes", label: "Ojos", colors: EYE_TONES },
  { key: "shirt", label: "Camiseta", colors: CLOTHES },
  { key: "trousers", label: "Pantalón", colors: CLOTHES },
  { key: "shoes", label: "Zapatos", colors: CLOTHES },
];
const any = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)]!;

/** Elige los colores de una persona sencilla para empezar a dibujar encima. */
export function NewSkin({ onClose, onReady }: { onClose: () => void; onReady: (p: Picture, model: SkinModel) => void }) {
  const [outfit, setOutfit] = useState<Outfit>(BASIC);
  const [model, setModel] = useState<SkinModel>("classic");
  const picture = useMemo(() => dress(outfit, model), [outfit, model]);
  const luck = () =>
    setOutfit({ skin: any(SKIN_TONES), hair: any(HAIR_TONES), eyes: any(EYE_TONES), shirt: any(CLOTHES), trousers: any(CLOTHES), shoes: any(CLOTHES), sleeves: Math.random() < 0.5, longHair: Math.random() < 0.5 });
  return (
    <Modal
      size="lg"
      title="Nueva skin"
      description="Elige por dónde empezar. Luego la pintas como quieras."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={luck}>
            Al azar
          </button>
          <button type="button" className="btn-gold" onClick={() => onReady(picture, model)}>
            Empezar a pintar
          </button>
        </>
      }
    >
      <div className="skin-new">
        <SkinStage picture={picture} model={model} width={200} height={330} walk label="Así queda" />
        <div>
          {ROWS.map((r) => (
            <div key={r.key} className="skin-row" role="group" aria-label={r.label}>
              <span>{r.label}</span>
              <Swatches color={outfit[r.key]} colors={r.colors} onChange={(c) => setOutfit({ ...outfit, [r.key]: c })} />
            </div>
          ))}
          <div className="skin-row">
            <span>Brazos</span>
            <Tabs
              label="Brazos"
              value={model}
              onChange={setModel}
              items={[
                { value: "classic", label: "Anchos" },
                { value: "slim", label: "Finos" },
              ]}
            />
          </div>
          <label className="studio-check">
            <input type="checkbox" checked={outfit.sleeves} onChange={(e) => setOutfit({ ...outfit, sleeves: e.target.checked })} />
            Manga larga
          </label>
          <label className="studio-check">
            <input type="checkbox" checked={outfit.longHair} onChange={(e) => setOutfit({ ...outfit, longHair: e.target.checked })} />
            Pelo largo
          </label>
        </div>
      </div>
    </Modal>
  );
}
