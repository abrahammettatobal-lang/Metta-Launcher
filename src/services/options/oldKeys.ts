/** Códigos numéricos de tecla que usaba Minecraft hasta la 1.12 (los de LWJGL 2). */
const NAMES: Record<number, string> = {
  0: "unknown", 12: "minus", 13: "equal", 14: "backspace", 15: "tab", 26: "left.bracket", 27: "right.bracket", 28: "enter", 29: "left.control",
  39: "semicolon", 40: "apostrophe", 41: "grave.accent", 42: "left.shift", 43: "backslash", 51: "comma", 52: "period", 53: "slash", 54: "right.shift",
  55: "keypad.multiply", 56: "left.alt", 57: "space", 58: "caps.lock", 69: "num.lock", 70: "scroll.lock", 71: "keypad.7", 72: "keypad.8", 73: "keypad.9",
  74: "keypad.subtract", 75: "keypad.4", 76: "keypad.5", 77: "keypad.6", 78: "keypad.add", 79: "keypad.1", 80: "keypad.2", 81: "keypad.3", 82: "keypad.0",
  83: "keypad.decimal", 87: "f11", 88: "f12", 100: "f13", 101: "f14", 102: "f15", 156: "keypad.enter", 157: "right.control", 181: "keypad.divide",
  183: "print.screen", 184: "right.alt", 197: "pause", 199: "home", 200: "up", 201: "page.up", 203: "left", 205: "right", 207: "end", 208: "down",
  209: "page.down", 210: "insert", 211: "delete", 219: "left.win", 220: "right.win",
};
const row = (first: number, keys: string) => [...keys].forEach((k, i) => (NAMES[first + i] = k));
row(2, "1234567890");
row(16, "qwertyuiop");
row(30, "asdfghjkl");
row(44, "zxcvbnm");
for (let f = 1; f <= 10; f++) NAMES[58 + f] = `f${f}`;

const CODES = new Map(Object.entries(NAMES).map(([code, name]) => [name, code]));
const BUTTONS = ["left", "right", "middle"];

/** `17` → `key.keyboard.w`; `null` si no es un código conocido. */
export function fromCode(value: string): string | null {
  if (!/^-?\d+$/.test(value)) return null;
  const n = Number(value);
  // El ratón va de −100 (izquierdo) en adelante.
  if (n < 0) return n >= -100 ? `key.mouse.${BUTTONS[n + 100] ?? n + 101}` : null;
  return NAMES[n] ? `key.keyboard.${NAMES[n]}` : null;
}

export function codeOf(named: string): string | null {
  const mouse = /^key\.mouse\.(.+)$/.exec(named)?.[1];
  if (mouse) {
    const at = BUTTONS.includes(mouse) ? BUTTONS.indexOf(mouse) : Number(mouse) - 1;
    return Number.isInteger(at) && at >= 0 ? String(at - 100) : null;
  }
  return CODES.get(named.replace(/^key\.keyboard\./, "")) ?? null;
}
