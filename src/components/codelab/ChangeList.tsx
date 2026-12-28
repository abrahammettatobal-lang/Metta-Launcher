import type { CodeEdit, Recipe } from "../../services/api/codelab";
import { methodTitle, shortName, showValue } from "../../services/codelab/explain";
import { manualEdits } from "../../services/codelab/recipe";
import { tweakById, type Tweak } from "../../services/codelab/tweaks";
import { Card } from "../../ui/Card";
import { Empty } from "../../ui/Empty";
import { IconFlask, IconTrash } from "../../ui/icons";
import { describeValue } from "./TweakCard";

interface Props {
  recipe: Recipe;
  onRemoveTweak: (tweak: Tweak) => void;
  onRemoveEdit: (edit: CodeEdit) => void;
}

const describeEdit = ({ change }: CodeEdit) =>
  change.kind === "constant"
    ? `De ${showValue(change.original)} a ${showValue(change.value)}`
    : change.value === null
      ? "Ya no hace nada"
      : `Contesta siempre ${showValue(change.value)}`;

/** Todo lo que se ha tocado, con el antes, el después y cómo quitarlo. */
export function ChangeList({ recipe, onRemoveTweak, onRemoveEdit }: Props) {
  const tweaks = Object.entries(recipe.tweaks).flatMap(([id, value]) => {
    const tweak = tweakById.get(id);
    return tweak ? [{ tweak, value }] : [];
  });
  const manual = manualEdits(recipe);
  if (!tweaks.length && !manual.length)
    return (
      <Empty
        icon={<IconFlask width={22} height={22} />}
        title="Juegas con el Minecraft original"
        description="Lo que cambies aparecerá aquí, con el valor de antes y el de ahora."
      />
    );
  return (
    <div className="space-y-4">
      {tweaks.length > 0 && (
        <Card title="Ajustes listos">
          <ul className="lab-changes">
            {tweaks.map(({ tweak, value }) => (
              <li key={tweak.id}>
                <span>
                  <b>{tweak.name}</b>
                  <small>{describeValue(tweak.control, value)}</small>
                </span>
                <button type="button" className="btn-ghost !px-2.5" aria-label={`Quitar ${tweak.name}`} onClick={() => onRemoveTweak(tweak)}>
                  <IconTrash width={15} height={15} />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {manual.length > 0 && (
        <Card title="Hechos a mano">
          <ul className="lab-changes">
            {manual.map((e, i) => (
              <li key={i}>
                <span>
                  {e.label ? (
                    <b translate="no">{e.label}</b>
                  ) : (
                    <b>
                      {shortName(e.class)} › {methodTitle(e.method)}
                    </b>
                  )}
                  <small>{describeEdit(e)}</small>
                </span>
                <button type="button" className="btn-ghost !px-2.5" aria-label={`Quitar el cambio de ${e.label ?? e.method}`} onClick={() => onRemoveEdit(e)}>
                  <IconTrash width={15} height={15} />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
