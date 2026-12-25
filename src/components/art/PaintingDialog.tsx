import { useEffect, useRef, useState } from "react";
import { DETAILS, FITS, MAX_BLOCKS, pixels, place, sizesFor, type Fit } from "../../services/art/art";
import { useStored } from "../../hooks/useStored";
import { Modal } from "../../ui/dialogs/Modal";
import { cx } from "../../ui/cx";
import { Field, FieldSelect } from "../../ui/Field";
import { Num } from "../making/bits";

export interface Ready {
  name: string;
  author: string;
  width: number;
  height: number;
  image: string;
}

/** Reduce a mitades: de un salto, una foto grande queda llena de puntos sueltos. */
function shrink(image: CanvasImageSource, from: { x: number; y: number; w: number; h: number }, w: number, h: number): CanvasImageSource & { width: number; height: number } {
  let cw = Math.max(1, Math.round(from.w));
  let ch = Math.max(1, Math.round(from.h));
  const scale = Math.min(1, Math.max((w * 2) / cw, (h * 2) / ch));
  let now = document.createElement("canvas");
  now.width = Math.max(1, Math.round(cw * Math.max(scale, 0.5)));
  now.height = Math.max(1, Math.round(ch * Math.max(scale, 0.5)));
  now.getContext("2d")!.drawImage(image, from.x, from.y, from.w, from.h, 0, 0, now.width, now.height);
  [cw, ch] = [now.width, now.height];
  while (cw > w * 2 && ch > h * 2) {
    const next = document.createElement("canvas");
    [next.width, next.height] = [Math.ceil(cw / 2), Math.ceil(ch / 2)];
    next.getContext("2d")!.drawImage(now, 0, 0, next.width, next.height);
    now = next;
    [cw, ch] = [now.width, now.height];
  }
  return now;
}

export function PaintingDialog({ image, title, onClose, onDone }: { image: ImageBitmap; title: string; onClose: () => void; onDone: (r: Ready) => Promise<unknown> }) {
  const sizes = sizesFor(image.width, image.height);
  const [name, setName] = useState(title);
  const [author, setAuthor] = useStored("metta.art.author", "");
  const [[w, h], setSize] = useState(sizes.find((s) => Math.max(...s) >= 2) ?? sizes[0]!);
  const [fit, setFit] = useState<Fit>("cover");
  const [focus, setFocus] = useState(0.5);
  const [detail, setDetail] = useStored("metta.art.detail", 64);
  const [border, setBorder] = useState("#1b1b1d");
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const px = pixels(w, h, detail);
  const spot = place({ w: image.width, h: image.height }, px, fit, focus);
  const cut = fit === "cover" && (image.width - spot.from.w > 1 || image.height - spot.from.h > 1);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = border;
    ctx.fillRect(0, 0, px.w, px.h);
    const small = shrink(image, spot.from, spot.to.w, spot.to.h);
    ctx.drawImage(small, 0, 0, small.width, small.height, spot.to.x, spot.to.y, spot.to.w, spot.to.h);
  });
  // En la pared hay sitio para el cuadro y para una persona al lado, que mide casi dos bloques.
  const unit = Math.min(400 / (w + 2.2), 260 / Math.max(h, 2.4));
  const save = async () => {
    setBusy(true);
    await onDone({ name: name.trim() || "Sin nombre", author: author.trim(), width: w, height: h, image: canvas.current!.toDataURL("image/png") });
    setBusy(false);
  };
  return (
    <Modal
      title="Nuevo cuadro"
      size="lg"
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-ghost" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn-gold" disabled={busy} onClick={() => void save()}>
            {busy ? "Añadiendo…" : "Añadir al mundo"}
          </button>
        </>
      }
    >
      <div className="art-dialog">
        <div className="art-wall" style={{ backgroundSize: `${unit}px ${unit}px` }}>
          <canvas ref={canvas} width={px.w} height={px.h} style={{ width: w * unit, height: h * unit, marginBottom: h === 1 ? unit : 0, imageRendering: detail === 16 ? "pixelated" : undefined }} role="img" aria-label="Así quedará en la pared" />
          <svg style={{ width: unit * 0.9, height: unit * 1.85 }} viewBox="0 0 18 37" aria-hidden>
            <path d="M5 0h8v8H5zM0 9h18v13h-4v15H4V22H0z" fill="#46484e" />
          </svg>
        </div>
        <div className="space-y-4">
          <Field label="Título" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          <Field label="Autor" value={author} maxLength={80} placeholder="Opcional" onChange={(e) => setAuthor(e.target.value)} />
          <div>
            <span className="field-label">Tamaño en bloques</span>
            <div className="chips mb-3">
              {sizes.map((s) => (
                <button key={s.join("x")} type="button" className={cx("chip", s[0] === w && s[1] === h && "on")} aria-pressed={s[0] === w && s[1] === h} onClick={() => setSize(s)}>
                  {s.join(" × ")}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-3" key={`${w}x${h}`}>
              <Num label="Ancho" value={w} min={1} max={MAX_BLOCKS} onChange={(n) => setSize([Math.round(n), h])} /> ×
              <Num label="Alto" value={h} min={1} max={MAX_BLOCKS} onChange={(n) => setSize([w, Math.round(n)])} />
            </div>
          </div>
          <FieldSelect label="Cómo encaja" value={fit} onChange={(e) => setFit(e.target.value as Fit)}>
            {FITS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </FieldSelect>
          {cut && (
            <label className="block">
              <span className="field-label">Qué parte se ve</span>
              <input type="range" className="slider" min={0} max={1} step={0.01} value={focus} onChange={(e) => setFocus(Number(e.target.value))} />
            </label>
          )}
          {fit === "contain" && (
            <label className="flex items-center gap-3 text-[13.5px]">
              <input type="color" value={border} onChange={(e) => setBorder(e.target.value)} /> Color del borde
            </label>
          )}
          <FieldSelect label="Detalle" value={detail} onChange={(e) => setDetail(Number(e.target.value))}>
            {DETAILS.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </FieldSelect>
        </div>
      </div>
    </Modal>
  );
}
