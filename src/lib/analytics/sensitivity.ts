import {
  normalizePlanningIngredient,
  planningQuantity,
  type PlanningIngredient,
  type PlanningSale
} from "./planning-math";

export type RecipeExposure = {
  id: string;
  name: string;
  price: number;
  sold: number;
  units: number;
  retained: number;
};
export type Exposure = {
  id: string;
  name: string;
  unit: string;
  price: number;
  consumption: number;
  dishes: RecipeExposure[];
};
export type PriceStrategy = "same" | "flat" | "recipe" | "manual";

export function ingredientExposure(
  sales: PlanningSale[],
  ingredients: PlanningIngredient[],
  prices: Map<string, number>,
  gross: number[]
) {
  const catalog = new Map(ingredients.map((raw) => [raw.id, normalizePlanningIngredient(raw)]));
  const exposures = new Map<string, Map<string, RecipeExposure>>();
  let skipped = 0;
  let total = 0;
  for (const [index, sale] of sales.entries()) {
    total += sale.quantity;
    const id = sale.productId;
    const price = id ? prices.get(id) : undefined;
    const net = sale.revenue;
    if (
      !id ||
      !sale.active ||
      sale.recipeIssue ||
      !price ||
      !sale.composition?.length ||
      !(gross[index] > 0) ||
      net === undefined ||
      net < 0 ||
      net > gross[index] ||
      sale.quantity <= 0
    ) {
      skipped += sale.quantity;
      continue;
    }
    const units = new Map<string, number>();
    let valid = true;
    for (const line of sale.composition) {
      if (line.quantity === 0) continue;
      const ingredient = catalog.get(line.ingredientId);
      if (!ingredient?.active || !ingredient.cost || ingredient.cost <= 0 || units.has(ingredient.id)) {
        valid = false;
        break;
      }
      const base = planningQuantity(line.quantity, line.unit, ingredient.unit);
      const yieldRate = line.wasteIncluded ? 1 : 1 - ingredient.wastePercent / 100;
      if (base === null || !(yieldRate > 0 && yieldRate <= 1)) {
        valid = false;
        break;
      }
      const scale = ingredient.unit === "pcs" ? 1 : 1000;
      units.set(ingredient.id, (base * sale.quantity) / (yieldRate * scale));
    }
    if (!valid || !units.size) {
      skipped += sale.quantity;
      continue;
    }
    for (const [raw, amount] of units) {
      const bucket = exposures.get(raw) ?? new Map<string, RecipeExposure>();
      const dish = bucket.get(id) ?? { id, name: sale.name, price, sold: 0, units: 0, retained: 0 };
      dish.sold += sale.quantity;
      dish.units += amount;
      dish.retained += (sale.quantity * net) / gross[index];
      bucket.set(id, dish);
      exposures.set(raw, bucket);
    }
  }
  const choices: Exposure[] = Array.from(exposures, ([id, dishes]) => {
    const raw = catalog.get(id)!;
    const unit = raw.unit === "g" ? "кг" : raw.unit === "ml" ? "л" : "шт.";
    return {
      id,
      name: raw.name,
      unit,
      price: raw.cost! * (unit === "шт." ? 1 : 1000),
      consumption: [...dishes.values()].reduce((sum, d) => sum + d.units, 0),
      dishes: [...dishes.values()].sort((a, b) => b.units - a.units)
    };
  });
  choices.sort((a, b) => b.price * b.consumption - a.price * a.consumption);
  return { choices, skipped, total };
}

function compensate(expense: number, retained: number) {
  return expense <= 0 ? 0 : retained > 0 ? Math.ceil(expense / retained - 1e-9) : null;
}

export function simulateIngredient(raw: Exposure, next: number, strategy: PriceStrategy, manual = 0) {
  const delta = next - raw.price;
  const total = delta * raw.consumption;
  const flat = compensate(
    total,
    raw.dishes.reduce((sum, row) => sum + row.retained, 0)
  );
  const lines = raw.dishes.map((row) => {
    const expense = row.units * delta;
    const needed = compensate(expense, row.retained);
    const extra =
      strategy === "manual" ? manual : strategy === "flat" ? flat : strategy === "recipe" ? needed : 0;
    const revenue = row.retained * (extra ?? 0);
    return { ...row, extra, revenue, expense, change: revenue - expense, unitCost: expense / row.sold };
  });
  const added = lines.reduce((sum, row) => sum + row.revenue, 0);
  return { total, added, change: added - total, lines, flat };
}
