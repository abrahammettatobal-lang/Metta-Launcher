/** El muñeco del jugador en 3D: dónde cae cada trozo de la skin y qué píxel hay bajo el ratón. */

export type SkinModel = "classic" | "slim";
export type PartId = "head" | "body" | "rightArm" | "leftArm" | "rightLeg" | "leftLeg";
/** Vistas desde el propio jugador: `right` es su derecha. */
export type Side = "front" | "back" | "right" | "left" | "top" | "bottom";
export type Layer = "base" | "outer";
export type Rect = [x: number, y: number, w: number, h: number];

export const PARTS: { id: PartId; label: string }[] = [
  { id: "head", label: "Cabeza" },
  { id: "body", label: "Cuerpo" },
  { id: "rightArm", label: "Brazo derecho" },
  { id: "leftArm", label: "Brazo izquierdo" },
  { id: "rightLeg", label: "Pierna derecha" },
  { id: "leftLeg", label: "Pierna izquierda" },
];
export const SIDES: Side[] = ["front", "back", "right", "left", "top", "bottom"];
export const LAYERS: Layer[] = ["base", "outer"];

interface Box {
  size: [w: number, h: number, d: number];
  center: [x: number, y: number, z: number];
  /** Esquina de su trozo en la imagen, por capa. */
  uv: Record<Layer, [number, number]>;
  /** Cuánto sobresale la capa de fuera. */
  puff: number;
}

export function boxOf(part: PartId, model: SkinModel): Box {
  const arm = model === "slim" ? 3 : 4;
  switch (part) {
    case "head":
      return { size: [8, 8, 8], center: [0, 28, 0], uv: { base: [0, 0], outer: [32, 0] }, puff: 0.5 };
    case "body":
      return { size: [8, 12, 4], center: [0, 18, 0], uv: { base: [16, 16], outer: [16, 32] }, puff: 0.25 };
    case "rightArm":
      return { size: [arm, 12, 4], center: [-4 - arm / 2, 18, 0], uv: { base: [40, 16], outer: [40, 32] }, puff: 0.25 };
    case "leftArm":
      return { size: [arm, 12, 4], center: [4 + arm / 2, 18, 0], uv: { base: [32, 48], outer: [48, 48] }, puff: 0.25 };
    case "rightLeg":
      return { size: [4, 12, 4], center: [-2, 6, 0], uv: { base: [0, 16], outer: [0, 32] }, puff: 0.25 };
    case "leftLeg":
      return { size: [4, 12, 4], center: [2, 6, 0], uv: { base: [16, 48], outer: [0, 48] }, puff: 0.25 };
  }
}

/** El trozo de la imagen que cubre una cara. */
export function rectOf(part: PartId, side: Side, layer: Layer, model: SkinModel): Rect {
  const { size, uv } = boxOf(part, model);
  const [w, h, d] = size;
  const [u, v] = uv[layer];
  switch (side) {
    case "top":
      return [u + d, v, w, d];
    case "bottom":
      return [u + d + w, v, w, d];
    case "right":
      return [u, v + d, d, h];
    case "front":
      return [u + d, v + d, w, h];
    case "left":
      return [u + d + w, v + d, d, h];
    case "back":
      return [u + d + w + d, v + d, w, h];
  }
}

type Vec = [number, number, number];

/** Esquina, hacia dónde crece la imagen a lo ancho y a lo alto, y hacia dónde mira la cara. */
function plane(side: Side, [w, h, d]: Vec): { corner: Vec; across: Vec; down: Vec; normal: Vec } {
  const [x, y, z] = [w / 2, h / 2, d / 2];
  switch (side) {
    case "front":
      return { corner: [-x, y, z], across: [w, 0, 0], down: [0, -h, 0], normal: [0, 0, 1] };
    case "back":
      return { corner: [x, y, -z], across: [-w, 0, 0], down: [0, -h, 0], normal: [0, 0, -1] };
    case "right":
      return { corner: [-x, y, -z], across: [0, 0, d], down: [0, -h, 0], normal: [-1, 0, 0] };
    case "left":
      return { corner: [x, y, z], across: [0, 0, -d], down: [0, -h, 0], normal: [1, 0, 0] };
    case "top":
      return { corner: [-x, y, -z], across: [w, 0, 0], down: [0, 0, d], normal: [0, 1, 0] };
    case "bottom":
      return { corner: [-x, -y, -z], across: [w, 0, 0], down: [0, 0, d], normal: [0, -1, 0] };
  }
}

export interface View {
  /** Giro del muñeco y altura de la cámara, en grados. */
  yaw: number;
  pitch: number;
  /** Balanceo de brazos y piernas, en grados. */
  swing: number;
  /** Píxeles por unidad. */
  scale: number;
  /** Dónde queda el centro del muñeco. */
  x: number;
  y: number;
}

export interface Face {
  part: PartId;
  side: Side;
  layer: Layer;
  rect: Rect;
  /** Lleva los píxeles de la cara a la pantalla, como `setTransform`. */
  matrix: [number, number, number, number, number, number];
  /** Luz que recibe, de 0 a 1. */
  light: number;
}

const rad = (deg: number) => (deg * Math.PI) / 180;
const LIGHT: Record<Side, number> = { top: 1, front: 0.96, back: 0.9, right: 0.8, left: 0.8, bottom: 0.62 };
const SWING: Record<PartId, number> = { head: 0, body: 0, rightArm: 1, leftArm: -1, rightLeg: -1, leftLeg: 1 };

/** Caras que se ven, en el orden en que hay que pintarlas. */
export function faces(model: SkinModel, view: View, hidden: ReadonlySet<PartId> = new Set(), layers: readonly Layer[] = LAYERS): Face[] {
  const [cy, sy, cp, sp] = [Math.cos(rad(view.yaw)), Math.sin(rad(view.yaw)), Math.cos(rad(view.pitch)), Math.sin(rad(view.pitch))];
  const camera = ([x, y, z]: Vec): Vec => {
    const [rx, rz] = [x * cy + z * sy, -x * sy + z * cy];
    return [rx, y * cp - rz * sp, y * sp + rz * cp];
  };
  const list = PARTS.filter((p) => !hidden.has(p.id)).map(({ id }) => {
    const box = boxOf(id, model);
    const angle = rad(view.swing * SWING[id]);
    const [ca, sa] = [Math.cos(angle), Math.sin(angle)];
    // Brazos y piernas giran por arriba.
    const pivot = box.center[1] + box.size[1] / 2 - (id.endsWith("Arm") ? 2 : 0);
    const turn = ([x, y, z]: Vec): Vec => [x, y * ca - z * sa, y * sa + z * ca];
    const place = ([x, y, z]: Vec): Vec => {
      const [tx, ty, tz] = turn([x + box.center[0], y + box.center[1] - pivot, z + box.center[2]]);
      return camera([tx, ty + pivot - 16, tz]);
    };
    return { id, box, turn, place, depth: place([0, 0, 0])[2] };
  });
  list.sort((a, b) => a.depth - b.depth);
  const out: Face[] = [];
  for (const { id, box, turn, place } of list)
    for (const layer of layers) {
      const puff = layer === "outer" ? box.puff * 2 : 0;
      const size = box.size.map((n) => n + puff) as Vec;
      for (const side of SIDES) {
        const p = plane(side, size);
        // De espaldas a la cámara no se ve.
        if (camera(turn(p.normal))[2] <= 0.001) continue;
        const rect = rectOf(id, side, layer, model);
        const [o, a, d] = [place(p.corner), camera(turn(p.across)), camera(turn(p.down))];
        const s = view.scale;
        out.push({
          part: id,
          side,
          layer,
          rect,
          light: LIGHT[side],
          matrix: [(a[0] / rect[2]) * s, (-a[1] / rect[2]) * s, (d[0] / rect[3]) * s, (-d[1] / rect[3]) * s, view.x + o[0] * s, view.y - o[1] * s],
        });
      }
    }
  return out;
}

export interface Hit {
  part: PartId;
  side: Side;
  layer: Layer;
  /** Píxel de la imagen. */
  x: number;
  y: number;
}

/** El píxel de esa capa que hay en ese punto de la pantalla. */
export function pick(list: Face[], px: number, py: number, layer: Layer): Hit | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const f = list[i]!;
    if (f.layer !== layer) continue;
    const [a, b, c, d, e, g] = f.matrix;
    const det = a * d - b * c;
    if (Math.abs(det) < 1e-9) continue;
    const [dx, dy] = [px - e, py - g];
    const tx = Math.floor((dx * d - dy * c) / det);
    const ty = Math.floor((dy * a - dx * b) / det);
    if (tx < 0 || ty < 0 || tx >= f.rect[2] || ty >= f.rect[3]) continue;
    return { part: f.part, side: f.side, layer, x: f.rect[0] + tx, y: f.rect[1] + ty };
  }
  return null;
}

const OTHER: Partial<Record<PartId, PartId>> = { rightArm: "leftArm", leftArm: "rightArm", rightLeg: "leftLeg", leftLeg: "rightLeg" };
const FLIP: Partial<Record<Side, Side>> = { right: "left", left: "right" };

/** El píxel que ocupa el mismo sitio al otro lado del cuerpo. */
export function mirrored(hit: Hit, model: SkinModel): Hit {
  const from = rectOf(hit.part, hit.side, hit.layer, model);
  const [part, side] = [OTHER[hit.part] ?? hit.part, FLIP[hit.side] ?? hit.side];
  const to = rectOf(part, side, hit.layer, model);
  return { ...hit, part, side, x: to[0] + to[2] - 1 - (hit.x - from[0]), y: to[1] + (hit.y - from[1]) };
}

/** A qué cara pertenece un píxel de la imagen; `null` en los huecos que no se usan. */
export function whereIs(x: number, y: number, model: SkinModel): Hit | null {
  for (const { id } of PARTS)
    for (const layer of LAYERS)
      for (const side of SIDES) {
        const [u, v, w, h] = rectOf(id, side, layer, model);
        if (x >= u && x < u + w && y >= v && y < v + h) return { part: id, side, layer, x, y };
      }
  return null;
}
