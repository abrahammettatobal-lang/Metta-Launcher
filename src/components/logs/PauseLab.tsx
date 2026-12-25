import { useState } from "react";
import { recipeRead, recipeSave } from "../../services/api/codelab";
import { useAsync } from "../../hooks/useAsync";
import { tap, toastOk } from "../../utils/tap";

/** Si el juego se cerró con cambios del Laboratorio puestos, ofrece pausarlos para descartar que sean la causa. */
export function PauseLab({ instancePath }: { instancePath: string }) {
  const { data: recipe } = useAsync(() => recipeRead(instancePath), [instancePath]);
  const [paused, setPaused] = useState(false);
  const count = recipe ? Object.keys(recipe.tweaks).length + recipe.edits.filter((e) => e.source === "manual").length : 0;
  if (!recipe?.enabled || !count) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3" role="status">
      <p className="text-[13px]">
        {paused
          ? "Cambios en pausa. Vuelve a jugar: si ahora funciona, uno de ellos era la causa."
          : `Esta instancia tiene ${count === 1 ? "1 cambio" : `${count} cambios`} del Laboratorio. Páusalos para saber si son la causa.`}
      </p>
      {!paused && (
        <button
          type="button"
          className="btn"
          onClick={() =>
            void tap("Pausar el Laboratorio", async () => {
              // Se lee otra vez: pudo cambiar mientras el aviso estaba en pantalla.
              await recipeSave(instancePath, { ...(await recipeRead(instancePath)), enabled: false });
              setPaused(true);
              toastOk("Cambios en pausa", "Puedes volver a activarlos en el Laboratorio.");
            })
          }
        >
          Pausar cambios
        </button>
      )}
    </div>
  );
}
