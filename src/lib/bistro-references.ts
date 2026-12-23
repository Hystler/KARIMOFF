import ingredients from "../../data/demo/ingredients.json";
import sources from "../../data/demo/sources.json";
import type { NutritionDisplayIngredient } from "./ingredient-nutrition-display";

type Citation = { name: string; url: string };
const pantry = new Map(ingredients.map(row => [row.id, row]));
const labels: Record<string, Citation> = sources.nutrition;
const prices: Record<string, Citation> = sources.prices;

function matchingPantryIngredient(ingredient: Pick<NutritionDisplayIngredient, "id" | "name" | "unit"> | null, unit: string) {
  if (process.env.ACORE_DEMO !== "1" || !ingredient || ingredient.unit !== unit) return;
  const row = pantry.get(ingredient.id);
  if (!row || row.name !== ingredient.name || row.unit !== unit) return;
  return row;
}

export function bistroGramsPerUnit(ingredient: Pick<NutritionDisplayIngredient, "id" | "name" | "unit">) {
  const grams = matchingPantryIngredient(ingredient, ingredient.unit)?.grams;
  return typeof grams === "number" && Number.isFinite(grams) && grams > 0 ? grams : undefined;
}

export function bistroReferences(ingredient: NutritionDisplayIngredient | null, unit: string) {
  const row = matchingPantryIngredient(ingredient, unit);
  if (!row || !ingredient) return;

  const nutrition = typeof row.food === "number"
    ? { name: "USDA FoodData Central", url: `https://fdc.nal.usda.gov/food-details/${row.food}/nutrients` }
    : labels[row.food];
  const original = row.basis === ingredient.nutrition_basis_quantity &&
    [ingredient.calories_kcal, ingredient.proteins_g, ingredient.fats_g, ingredient.carbohydrates_g]
      .every((value, i) => value === row.kbju[i]);
  const price = row.page
    ? { name: `Фуд Фреш · стр. ${row.page}`, url: `${prices.F.url}#page=${row.page}` }
    : /^A\d+$/.test(row.source)
      ? { name: `Азиама · строка ${row.source.slice(1)} (XLSX)`, url: prices.A.url }
      : prices[row.source];

  return {
    grams: row.grams,
    price,
    source: original && nutrition ? { ...nutrition, ingredient: ingredient.name, estimated: true } : null,
    fromRecipe: row.code === "garlic" && original
  };
}
