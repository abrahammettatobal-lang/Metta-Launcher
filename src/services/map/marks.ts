/** Sitios que el usuario guarda en el mapa de cada mundo. */

export interface Mark {
  id: string;
  name: string;
  x: number;
  z: number;
  y: number | null;
  dimension: string;
  color: string;
}

export const MARK_COLORS = ["#e2574c", "#e0923f", "#e8c84b", "#4fb477", "#4c9be8", "#a77be0", "#ececec"];

const key = (world: string) => `metta-map:${world}`;

function valid(m: unknown): m is Mark {
  const v = m as Mark | null;
  return !!v && typeof v.id === "string" && typeof v.name === "string" && Number.isFinite(v.x) && Number.isFinite(v.z) && typeof v.dimension === "string" && typeof v.color === "string";
}

export function loadMarks(world: string): Mark[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(key(world)) ?? "[]");
    return Array.isArray(list) ? list.filter(valid) : [];
  } catch {
    return [];
  }
}

export function saveMarks(world: string, marks: Mark[]) {
  if (marks.length) localStorage.setItem(key(world), JSON.stringify(marks));
  else localStorage.removeItem(key(world));
}

/** Añade un sitio con el color que toca. */
export function addMark(world: string, place: Pick<Mark, "name" | "x" | "y" | "z" | "dimension">): Mark {
  const marks = loadMarks(world);
  const mark = { ...place, id: crypto.randomUUID(), color: MARK_COLORS[marks.length % MARK_COLORS.length]! };
  saveMarks(world, [...marks, mark]);
  return mark;
}
