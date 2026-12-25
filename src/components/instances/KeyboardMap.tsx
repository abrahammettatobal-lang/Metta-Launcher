import { useMemo } from "react";
import { keyLabel, type Binding } from "../../services/options/keys";
import { cx } from "../../ui/cx";

/** Filas del teclado: nombre de la tecla y, si no mide uno, su ancho. */
type Key = string | [string, number] | null;
const letters = (s: string): Key[] => [...s];
const ROWS: Key[][] = [
  [["escape", 1.5], "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", ["f12", 1.5]],
  ["grave.accent", ...letters("1234567890"), "minus", "equal", ["backspace", 2]],
  [["tab", 1.5], ...letters("qwertyuiop"), "left.bracket", "right.bracket", ["backslash", 1.5]],
  [["caps.lock", 1.8], ...letters("asdfghjkl"), "semicolon", "apostrophe", ["enter", 2.2]],
  [["left.shift", 2.3], ...letters("zxcvbnm"), "comma", "period", "slash", ["right.shift", 2.7]],
  [["left.control", 1.6], ["left.win", 1.3], ["left.alt", 1.3], ["space", 6.2], ["right.alt", 1.3], ["right.win", 1.3], ["right.control", 2]],
];
const SHORT: Record<string, string> = {
  "left.shift": "Mayús", "right.shift": "Mayús", "left.control": "Ctrl", "right.control": "Ctrl", "left.alt": "Alt", "right.alt": "Alt Gr", "left.win": "Súper", "right.win": "Súper", "caps.lock": "Bloq", backspace: "←", space: "Espacio", enter: "Intro",
};

/** Qué teclas están libres, usadas o repetidas, de un vistazo. */
export function KeyboardMap({ list, picked, onPick }: { list: Binding[]; picked: string | null; onPick: (named: string) => void }) {
  const users = useMemo(() => {
    const map = new Map<string, Binding[]>();
    for (const b of list) {
      const base = b.named.split(":")[0]!;
      map.set(base, [...(map.get(base) ?? []), b]);
    }
    return map;
  }, [list]);
  const cap = (key: Key, i: number) => {
    if (!key) return <i key={i} />;
    const [name, width] = Array.isArray(key) ? key : [key, 1];
    const id = `key.keyboard.${name}`;
    const own = users.get(id) ?? [];
    const clash = own.some((b) => b.conflicts.length);
    const what = own.length ? own.map((b) => b.action).join(", ") : "Libre";
    return (
      <button
        key={name}
        type="button"
        style={{ flexGrow: width }}
        className={cx(own.length > 0 && "used", clash && "clash", picked === id && "on")}
        title={`${keyLabel(id)}: ${what}`}
        aria-label={`${keyLabel(id)}: ${what}`}
        aria-pressed={picked === id}
        onClick={() => onPick(id)}
      >
        {SHORT[name] ?? keyLabel(id)}
      </button>
    );
  };
  return (
    <div>
      <div className="keyboard">
        {ROWS.map((row, i) => (
          <div key={i}>{row.map(cap)}</div>
        ))}
      </div>
      <p className="keyboard-legend">
        <span>
          <i /> Libre
        </span>
        <span>
          <i className="used" /> En uso
        </span>
        <span>
          <i className="clash" /> Choca
        </span>
      </p>
    </div>
  );
}
