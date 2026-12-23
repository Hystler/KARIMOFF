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
export type PurchasePriceChange = { id: string; price: number; unit: string };
type RecipeCohort = Omit<RecipeExposure, "units"> & { amounts: Record<string, number> };

export function ingredientExposure(
  sales: PlanningSale[],
  ingredients: PlanningIngredient[],
  prices: Map<string, number>,
  gross: number[]
) {
  const catalog = new Map(ingredients.map((raw) => [raw.id, normalizePlanningIngredient(raw)]));
  const exposures = new Map<string, Map<string, RecipeExposure>>();
  const cohorts = new Map<string, RecipeCohort>();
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
    // Portions with the same product and affected ingredient set can share a
    // cohort. The same portion contributes to sales and retained revenue once.
    const key = JSON.stringify([id, [...units.keys()].sort()]);
    const cohort = cohorts.get(key) ?? { id, name: sale.name, price, sold: 0, retained: 0, amounts: {} };
    cohort.sold += sale.quantity;
    cohort.retained += (sale.quantity * net) / gross[index];
    for (const [raw, amount] of units) {
      cohort.amounts[raw] = (cohort.amounts[raw] ?? 0) + amount;
      const bucket = exposures.get(raw) ?? new Map<string, RecipeExposure>();
      const dish = bucket.get(id) ?? { id, name: sale.name, price, sold: 0, units: 0, retained: 0 };
      dish.sold += sale.quantity;
      dish.units += amount;
      dish.retained += (sale.quantity * net) / gross[index];
      bucket.set(id, dish);
      exposures.set(raw, bucket);
    }
    cohorts.set(key, cohort);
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
  return { choices, cohorts: [...cohorts.values()], skipped, total };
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

export function simulatePurchaseChanges(
  exposure: ReturnType<typeof ingredientExposure>,
  changes: PurchasePriceChange[],
  strategy: PriceStrategy,
  manual = 0
) {
  const choices = new Map(exposure.choices.map((row) => [row.id, row]));
  const deltas = new Map<string, number>();
  for (const change of changes) {
    const raw = choices.get(change.id);
    if (raw && raw.unit === change.unit && Number.isFinite(change.price) && change.price >= 0 && change.price !== raw.price) {
      deltas.set(change.id, change.price - raw.price);
    }
  }
  const dishes = new Map<string, Omit<RecipeExposure, "units"> & { expense: number; ingredients: string[] }>();
  for (const cohort of exposure.cohorts) {
    const affected = Object.keys(cohort.amounts).filter((id) => deltas.has(id));
    if (!affected.length) continue;
    const dish = dishes.get(cohort.id) ?? { id: cohort.id, name: cohort.name, price: cohort.price, sold: 0, retained: 0, expense: 0, ingredients: [] };
    dish.sold += cohort.sold;
    dish.retained += cohort.retained;
    for (const id of affected) {
      dish.expense += cohort.amounts[id] * deltas.get(id)!;
      if (!dish.ingredients.includes(id)) dish.ingredients.push(id);
    }
    dishes.set(cohort.id, dish);
  }
  const rows = [...dishes.values()];
  const total = rows.reduce((sum, row) => sum + row.expense, 0);
  const flat = compensate(total, rows.reduce((sum, row) => sum + row.retained, 0));
  const lines = rows.map((row) => {
    const extra = strategy === "manual" ? manual : strategy === "flat" ? flat : strategy === "recipe" ? compensate(row.expense, row.retained) : 0;
    const revenue = row.retained * (extra ?? 0);
    return { ...row, extra, revenue, change: revenue - row.expense, unitCost: row.expense / row.sold };
  }).sort((a, b) => Math.abs(b.expense) - Math.abs(a.expense));
  const added = lines.reduce((sum, row) => sum + row.revenue, 0);
  return { total, added, change: added - total, lines, flat, activeCount: deltas.size };
}
