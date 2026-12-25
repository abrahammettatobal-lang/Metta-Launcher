import { useEffect, useState } from "react";
import type { NbtRow } from "../../services/api/nbt";
import { isBox, KIND_NAME, sizeText, ticksText, type Meaning } from "../../services/nbt/explain";
import { cx } from "../../ui/cx";
import { IconArrowRight } from "../../ui/icons";
import { Menu, type MenuItem } from "../../ui/Menu";
import { Toggle } from "../../ui/Toggle";

interface Props {
  row: NbtRow;
  meaning: Meaning | null;
  /** Nombre visible de lo que no lo tiene, como las cosas de una lista. */
  label: string;
  menu: (MenuItem | null)[];
  onOpen: () => void;
  onSet: (value: string) => void;
}

export function NbtRowView({ row, meaning, label, menu, onOpen, onSet }: Props) {
  const title = meaning?.title ?? label;
  const technical = meaning && typeof row.key === "string" ? row.key : null;
  const time = meaning?.ticks && row.value !== null ? ticksText(row.value) : null;
  const text = (
    <>
      <b>
        {title}
        {technical && <code>{technical}</code>}
      </b>
      {(meaning?.help || time) && <p>{[meaning?.help, time && `Ahora: ${time}.`].filter(Boolean).join(" ")}</p>}
      {meaning?.risky && <p className="nbt-risky">{meaning.risky}</p>}
    </>
  );
  if (isBox(row.kind)) {
    return (
      <li>
        <button type="button" className="nbt-open" onClick={onOpen}>
          <span className="min-w-0">{text}</span>
          <small>{sizeText(row.kind, row.size)}</small>
          <IconArrowRight width={15} height={15} />
        </button>
        <Menu label={`Más acciones de ${title}`} items={menu} />
      </li>
    );
  }
  return (
    <li>
      <div className="min-w-0 flex-1">{text}</div>
      <Value row={row} meaning={meaning} title={title} onSet={onSet} />
      <Menu label={`Más acciones de ${title}`} items={menu} />
    </li>
  );
}

function Value({ row, meaning, title, onSet }: Pick<Props, "row" | "meaning" | "onSet"> & { title: string }) {
  const [draft, setDraft] = useState(row.value ?? "");
  useEffect(() => setDraft(row.value ?? ""), [row.value]);
  if (row.value === null) return <small className="text-ink-faint">{sizeText(row.kind, row.size)}: demasiados para enseñarlos</small>;
  if (meaning?.yesNo && (row.value === "0" || row.value === "1")) return <Toggle label={title} checked={row.value === "1"} onChange={(v) => onSet(v ? "1" : "0")} />;
  if (meaning?.options?.some(([v]) => v === row.value)) {
    return (
      <select className="field !w-auto" aria-label={title} value={row.value} onChange={(e) => onSet(e.target.value)}>
        {meaning.options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    );
  }
  const wide = row.kind === "string" || row.kind.endsWith("Array");
  const send = () => {
    if (draft === row.value) return;
    onSet(draft);
    // Si no se acepta, el valor no cambia: vuelve a verse el bueno.
    setDraft(row.value ?? "");
  };
  return (
    <input
      className={cx("field nbt-value", wide && "wide")}
      aria-label={title}
      title={KIND_NAME[row.kind]}
      spellCheck={false}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={send}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setDraft(row.value ?? "");
      }}
    />
  );
}
