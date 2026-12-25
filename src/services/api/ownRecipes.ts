import { invoke } from "@tauri-apps/api/core";

export type OwnKind = "shaped" | "shapeless" | "smelting" | "blasting" | "smoking" | "campfire" | "stonecutting";

export interface OwnRecipe {
  kind: OwnKind;
  /** Nueve casillas en la mesa; para lo demás solo cuenta la primera. */
  cells: (string | null)[];
  result: string;
  count: number;
  /** Segundos en el horno. */
  seconds?: number | null;
  xp?: number | null;
}

export interface OwnRecipes {
  recipes: OwnRecipe[];
  /** Recetas del juego que se quitan, por el objeto que dan. */
  removed: string[];
}

export const ownRecipes = (world: string) => invoke<OwnRecipes>("own_recipes", { world });
export const ownRecipesSave = (world: string, version: string, recipes: OwnRecipes) => invoke<void>("own_recipes_save", { world, version, recipes });
export const ownRecipesExport = (world: string, dest: string) => invoke<void>("own_recipes_export", { world, dest });
