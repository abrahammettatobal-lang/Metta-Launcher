import { useEffect, useState } from "react";
import { fromHex, sameColor, toHex, type Color } from "../../services/textures/pixels";
import { cx } from "../../ui/cx";

/** Color, código y muestras para volver a uno ya usado. */
export function ColorPicker({ color, colors, onChange }: { color: Color; colors: Color[]; onChange: (c: Color) => void }) {
  return (
    <>
      <div className="studio-color">
        <input type="color" aria-label="Color" value={toHex(color)} onChange={(e) => onChange(fromHex(e.target.value, color[3]) ?? color)} />
        <HexField color={color} onChange={onChange} />
      </div>
      <Swatches color={color} colors={colors} onChange={onChange} />
    </>
  );
}

export function Swatches({ color, colors, onChange }: { color: Color; colors: Color[]; onChange: (c: Color) => void }) {
  return (
    <div className="studio-swatches">
      {colors.map((c) => (
        <button key={c.join()} type="button" className={cx(sameColor(c, color) && "on")} style={{ background: `rgb(${c[0]} ${c[1]} ${c[2]} / ${c[3] / 255})` }} aria-label={`Color ${toHex(c)}`} aria-pressed={sameColor(c, color)} title={toHex(c)} onClick={() => onChange(c)} />
      ))}
    </div>
  );
}

function HexField({ color, onChange }: { color: Color; onChange: (c: Color) => void }) {
  const hex = toHex(color);
  const [text, setText] = useState(hex);
  useEffect(() => setText(hex), [hex]);
  return (
    <input
      className="field"
      aria-label="Código del color"
      spellCheck={false}
      maxLength={7}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const c = fromHex(e.target.value, color[3]);
        if (c) onChange(c);
      }}
      onBlur={() => setText(hex)}
    />
  );
}

export function Slider({ label, min, max, value, unit = "", onChange }: { label: string; min: number; max: number; value: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <label className="studio-slider">
      <span>
        {label}
        <output>
          {value}
          {unit}
        </output>
      </span>
      <input type="range" className="slider" min={min} max={max} value={value} style={{ "--fill": `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}
