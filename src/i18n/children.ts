import { isValidElement, type ReactNode } from "react";
import { t } from ".";
import { MARK } from "./translate";

/** Lo que contiene se deja como está: código, estilos y campos de escritura. */
const RAW = new Set(["code", "pre", "style", "script", "textarea", "kbd"]);
const ATTRIBUTES = ["title", "placeholder", "alt", "label", "aria-label", "aria-description", "aria-valuetext", "aria-roledescription"];

const isText = (c: ReactNode): c is string | number => typeof c === "string" || typeof c === "number";
const isEmpty = (c: ReactNode) => c === null || c === undefined || typeof c === "boolean" || c === "";
const isMark = (code: number) => code >= MARK && code < MARK + 0x1000;

/**
 * Una frase repartida entre varios hijos («Quedan <b>3</b> mods») se traduce
 * entera. Los elementos conservan su posición siempre que se puede: si no,
 * React los volvería a crear.
 */
function sentence(list: ReactNode[]): ReactNode[] {
  let joined = "";
  list.forEach((c, i) => {
    if (isEmpty(c)) return;
    joined += isText(c) ? String(c) : String.fromCharCode(MARK + i);
  });
  const edge = /^[\uE000-\uEFFF\s]*/.exec(joined)![0];
  const tail = /[\uE000-\uEFFF\s]*$/.exec(joined.slice(edge.length))![0];
  const middle = joined.slice(edge.length, joined.length - tail.length);
  if (!/\p{L}{2}/u.test(middle)) return list;
  let done = t(middle);
  // Sin traducción para la frase entera: por trozos entre elementos.
  if (done === middle) done = middle.replace(/[^\uE000-\uEFFF]+/g, (part) => t(part));
  if (done === middle) return list;

  const whole = edge + done + tail;
  const parts: (string | number)[] = [];
  for (const part of whole.split(/([\uE000-\uEFFF])/)) {
    if (!part) continue;
    parts.push(part.length === 1 && isMark(part.charCodeAt(0)) ? part.charCodeAt(0) - MARK : part);
  }

  const out: ReactNode[] = list.map((c) => (isText(c) ? null : c));
  let at = 0;
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p]!;
    if (typeof part === "number") {
      if (part < at) return parts.map((x) => (typeof x === "number" ? list[x] : x));
      at = part + 1;
    } else {
      const next = parts[p + 1];
      const limit = typeof next === "number" ? next : list.length;
      let slot = at;
      while (slot < limit && !isEmpty(list[slot]) && !isText(list[slot])) slot++;
      if (slot >= limit) return parts.map((x) => (typeof x === "number" ? list[x] : x));
      out[slot] = part;
      at = slot + 1;
    }
  }
  return out;
}

const translateChildren = (children: ReactNode): ReactNode => {
  if (typeof children === "string") return t(children);
  if (!Array.isArray(children)) return children;
  const list = children.map((c: ReactNode) => (Array.isArray(c) ? c.map((x: ReactNode) => (typeof x === "string" ? t(x) : x)) : c));
  if (list.length > 0xfff || !list.some(isText)) return list;
  return sentence(list);
};

type Props = Record<string, unknown> & { children?: ReactNode };

/** Los componentes propios reciben el texto en español; se traduce al llegar a la etiqueta. */
export function translateProps(type: unknown, props: Props): Props {
  if (typeof type === "function" || (typeof type === "string" && RAW.has(type)) || props.translate === "no") return props;
  let out = props;
  const set = (key: string, value: unknown) => {
    if (value === props[key]) return;
    if (out === props) out = { ...props };
    out[key] = value;
  };
  for (const key of ATTRIBUTES) if (typeof props[key] === "string") set(key, t(props[key]));
  const { children } = props;
  if (children !== undefined && typeof children !== "function" && !isValidElement(children)) set("children", translateChildren(children));
  return out;
}
