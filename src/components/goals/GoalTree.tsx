import type { Goal, Goals } from "../../services/api/goals";
import { layout } from "../../services/goals/goals";
import { cx } from "../../ui/cx";
import { IconPlus } from "../../ui/icons";
import { ItemPicture } from "../game/ItemSearch";

const W = 74;
const H = 62;
const PAD = 14;
const NODE = 46;

interface Props {
  goals: Goals;
  done: Record<string, number>;
  icon: (id: string) => string | null;
  onEdit: (goal: Goal) => void;
  onAdd: (after: string | null) => void;
}

/** Los retos dibujados como en la pantalla de logros del juego. */
export function GoalTree({ goals, done, icon, onEdit, onAdd }: Props) {
  const { placed, rows, columns, root } = layout(goals.list);
  const at = new Map(placed.map((p) => [p.goal.id, p]));
  const left = (x: number) => PAD + x * W;
  const top = (y: number) => PAD + y * H;
  const line = (x: number, y: number, tx: number, ty: number) => {
    const [ax, ay, bx, by] = [left(x) + NODE, top(y) + NODE / 2, left(tx), top(ty) + NODE / 2];
    const half = (ax + bx) / 2;
    return `M${ax} ${ay}H${half}V${by}H${bx}`;
  };
  // El botón de añadir cabe a la derecha del último.
  const width = left(columns) + NODE;
  const height = top(rows - 1) + NODE + PAD;
  return (
    <div className="goal-tree scrollbar-thin">
      <div style={{ width, height }}>
        <svg width={width} height={height} aria-hidden>
          {placed.map((p) => {
            const from = p.goal.after ? at.get(p.goal.after) : null;
            return <path key={p.goal.id} d={line(from?.x ?? 0, from?.y ?? root, p.x, p.y)} />;
          })}
        </svg>
        <span className="goal-node task root" style={{ left: left(0), top: top(root) }} title={goals.title}>
          <ItemPicture src={icon(goals.icon)} name={goals.title} />
        </span>
        {placed.map(({ goal: g, x, y }) => (
          <span key={g.id} className="goal-spot" style={{ left: left(x), top: top(y) }}>
            <button type="button" className={cx("goal-node", g.frame, g.hidden && "secret", done[g.id] && "done")} title={`${g.title}\n${g.text}`} aria-label={`Cambiar «${g.title}»`} onClick={() => onEdit(g)}>
              <ItemPicture src={icon(g.icon)} name={g.title} />
            </button>
            <button type="button" className="goal-add" title={`Añadir después de «${g.title}»`} aria-label={`Añadir un reto después de «${g.title}»`} onClick={() => onAdd(g.id)}>
              <IconPlus width={11} height={11} />
            </button>
          </span>
        ))}
      </div>
    </div>
  );
}
