import "server-only";

import { formatMissingTableError } from "@/lib/database/errors";
import { createDatabaseServerClient } from "@/lib/database/server";
import { calculateRecipeNutrition } from "./product-nutrition";
import type { Product } from "./product-types";

export type Ingredient = {
  id: string;
  created_at: string;
  updated_at: string | null;
  name: string;
  category: string | null;
  unit: "g" | "ml" | "pcs";
  cost_per_unit: number;
  waste_percent: number;
  package_size: number | null;
  package_price: number | null;
  nutrition_basis_quantity: number;
  calories_kcal: number | null;
  proteins_g: number | null;
  fats_g: number | null;
  carbohydrates_g: number | null;
  is_active: boolean;
  sort_order: number;
};

export type ProductIngredientLine = {
  id: string;
  product_id: string;
  ingredient_id: string;
  ingredient_name: string;
  ingredient_category: string | null;
  ingredient_unit: "g" | "ml" | "pcs";
  quantity: number;
  unit: "g" | "ml" | "pcs";
  unit_matches: boolean;
  recorded_unit: string;
  cost_per_unit: number;
  effective_cost_per_unit: number;
  waste_percent: number;
  gross_quantity: number;
  line_cost: number | null;
  sort_order: number;
  is_removable: boolean;
  is_extra_available: boolean;
  extra_quantity: number;
  extra_price: number;
  max_extra_quantity: number;
  preparation_step: string | null;
  preparation_note: string | null;
  preparation_image_url: string | null;
  station: string | null;
  preparation_time_seconds: number | null;
  nutrition_basis_quantity: number;
  calories_kcal: number | null;
  proteins_g: number | null;
  fats_g: number | null;
  carbohydrates_g: number | null;
};

export type ProductFoodCost = {
  product: Product;
  lines: ProductIngredientLine[];
  is_complete: boolean;
  missing_price_ingredients: string[];
  mismatched_unit_ingredients: string[];
  food_cost: number | null;
  food_cost_percent: number | null;
  gross_profit: number | null;
  gross_margin_percent: number | null;
  nutrition: ReturnType<typeof calculateRecipeNutrition>;
};

function normalizeUnit(value: unknown): "g" | "ml" | "pcs" {
  return value === "ml" || value === "pcs" ? value : "g";
}

function normalizeIngredient(row: Record<string, unknown>): Ingredient {
  return {
    id: String(row.id),
    created_at: String(row.created_at ?? ""),
    updated_at: typeof row.updated_at === "string" ? row.updated_at : null,
    name: String(row.name ?? ""),
    category: typeof row.category === "string" && row.category.length > 0 ? row.category : null,
    unit: normalizeUnit(row.unit),
    cost_per_unit: Number(row.cost_per_unit ?? 0),
    waste_percent: Math.min(95, Math.max(0, Number(row.waste_percent ?? 0))),
    package_size: row.package_size === null || row.package_size === undefined ? null : Number(row.package_size),
    package_price: row.package_price === null || row.package_price === undefined ? null : Number(row.package_price),
    nutrition_basis_quantity: Number(row.nutrition_basis_quantity ?? (normalizeUnit(row.unit) === "pcs" ? 1 : 100)),
    calories_kcal: row.calories_kcal === null || row.calories_kcal === undefined ? null : Number(row.calories_kcal),
    proteins_g: row.proteins_g === null || row.proteins_g === undefined ? null : Number(row.proteins_g),
    fats_g: row.fats_g === null || row.fats_g === undefined ? null : Number(row.fats_g),
    carbohydrates_g: row.carbohydrates_g === null || row.carbohydrates_g === undefined ? null : Number(row.carbohydrates_g),
    is_active: row.is_active !== false,
    sort_order: Number(row.sort_order ?? 100)
  };
}

export function getWasteAdjustedQuantity(quantity: number, wastePercent: number) {
  const yieldRatio = 1 - Math.min(95, Math.max(0, wastePercent)) / 100;
  return quantity / yieldRatio;
}

export function getEffectiveIngredientCostPerUnit(costPerUnit: number, wastePercent: number) {
  return getWasteAdjustedQuantity(costPerUnit, wastePercent);
}

function calculateMetrics(product: Product, lines: ProductIngredientLine[]): ProductFoodCost {
  const mismatchedUnits = [...new Set(lines.filter((line) => !line.unit_matches).map((line) => line.ingredient_name))];
  const nutrition = calculateRecipeNutrition(lines.map((line) => ({
    ingredient_id: line.ingredient_id,
    name: line.ingredient_name,
    sort_order: line.sort_order,
    quantity: line.quantity,
    unit: line.unit,
    is_extra_available: line.is_extra_available,
    nutrition_basis_quantity: line.unit_matches ? line.nutrition_basis_quantity : 0,
    calories_kcal: line.calories_kcal,
    proteins_g: line.proteins_g,
    fats_g: line.fats_g,
    carbohydrates_g: line.carbohydrates_g
  })));

  if (!lines.some(line => line.quantity > 0)) {
    return {
      product,
      lines,
      is_complete: false,
      missing_price_ingredients: [],
      mismatched_unit_ingredients: mismatchedUnits,
      food_cost: null,
      food_cost_percent: null,
      gross_profit: null,
      gross_margin_percent: null,
      nutrition
    };
  }

  const missingPriceIngredients = Array.from(
    new Set(lines.filter((line) => line.quantity > 0 && line.cost_per_unit <= 0).map((line) => line.ingredient_name))
  );

  if (missingPriceIngredients.length || mismatchedUnits.length) {
    return {
      product,
      lines,
      is_complete: false,
      missing_price_ingredients: missingPriceIngredients,
      mismatched_unit_ingredients: mismatchedUnits,
      food_cost: null,
      food_cost_percent: null,
      gross_profit: null,
      gross_margin_percent: null,
      nutrition
    };
  }

  const foodCost = lines.reduce((sum, line) => sum + (line.line_cost ?? 0), 0);
  const foodCostPercent = product.price > 0 ? (foodCost / product.price) * 100 : null;
  const grossProfit = product.price - foodCost;
  const grossMarginPercent = product.price > 0 ? (grossProfit / product.price) * 100 : null;

  return {
    product,
    lines,
    is_complete: true,
    missing_price_ingredients: [],
    mismatched_unit_ingredients: [],
    food_cost: foodCost,
    food_cost_percent: foodCostPercent,
    gross_profit: grossProfit,
    gross_margin_percent: grossMarginPercent,
    nutrition
  };
}

export async function getAdminIngredients() {
  const database = createDatabaseServerClient();

  if (!database) {
    return {
      ingredients: [] as Ingredient[],
      notConfigured: true,
      error: null as string | null
    };
  }

  const { data, error } = await database
    .from("ingredients")
    .select("id, created_at, updated_at, name, category, unit, cost_per_unit, waste_percent, package_size, package_price, nutrition_basis_quantity, calories_kcal, proteins_g, fats_g, carbohydrates_g, is_active, sort_order")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  return {
    ingredients: (data ?? []).map((row) => normalizeIngredient(row)),
    notConfigured: false,
    error: formatMissingTableError(error?.message, "ingredients")
  };
}

export async function getAdminIngredientById(id: string) {
  const database = createDatabaseServerClient();

  if (!database) {
    return {
      ingredient: null as Ingredient | null,
      notConfigured: true,
      error: null as string | null
    };
  }

  const { data, error } = await database
    .from("ingredients")
    .select("id, created_at, updated_at, name, category, unit, cost_per_unit, waste_percent, package_size, package_price, nutrition_basis_quantity, calories_kcal, proteins_g, fats_g, carbohydrates_g, is_active, sort_order")
    .eq("id", id)
    .maybeSingle();

  return {
    ingredient: data ? normalizeIngredient(data) : null,
    notConfigured: false,
    error: formatMissingTableError(error?.message, "ingredients")
  };
}

export async function getProductFoodCost(product: Product) {
  const database = createDatabaseServerClient();

  if (!database) {
    return {
      foodCost: calculateMetrics(product, []),
      ingredients: [] as Ingredient[],
      notConfigured: true,
      error: null as string | null
    };
  }

  const [{ ingredients, error: ingredientsError }, { data: lineRows, error: linesError }] = await Promise.all([
    getAdminIngredients(),
    database
      .from("product_ingredients")
      .select("id, product_id, ingredient_id, quantity, unit, sort_order, is_removable, is_extra_available, extra_quantity, extra_price, max_extra_quantity, preparation_step, preparation_note, preparation_image_url, station, preparation_time_seconds")
      .eq("product_id", product.id)
      .order("sort_order", { ascending: true })
  ]);

  if (ingredientsError) {
    return {
      foodCost: calculateMetrics(product, []),
      ingredients,
      notConfigured: false,
      error: ingredientsError
    };
  }

  if (linesError) {
    return {
      foodCost: calculateMetrics(product, []),
      ingredients,
      notConfigured: false,
      error: formatMissingTableError(linesError.message, "product_ingredients")
    };
  }

  const ingredientsById = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  const lines = (lineRows ?? [])
    .map((line) => {
      const ingredient = ingredientsById.get(String(line.ingredient_id));

      if (!ingredient) {
        return null;
      }

      const quantity = Number(line.quantity ?? 0);
      const costPerUnit = ingredient.cost_per_unit;
      const grossQuantity = getWasteAdjustedQuantity(quantity, ingredient.waste_percent);
      const effectiveCostPerUnit = getEffectiveIngredientCostPerUnit(costPerUnit, ingredient.waste_percent);

      return {
        id: String(line.id),
        product_id: String(line.product_id),
        ingredient_id: String(line.ingredient_id),
        ingredient_name: ingredient.name,
        ingredient_category: ingredient.category,
        ingredient_unit: ingredient.unit,
        quantity,
        unit: normalizeUnit(line.unit),
        unit_matches: line.unit === ingredient.unit,
        recorded_unit: String(line.unit),
        cost_per_unit: costPerUnit,
        effective_cost_per_unit: effectiveCostPerUnit,
        waste_percent: ingredient.waste_percent,
        gross_quantity: grossQuantity,
        line_cost: line.unit === ingredient.unit ? grossQuantity * costPerUnit : null,
        sort_order: Number(line.sort_order ?? 100),
        is_removable: Boolean(line.is_removable),
        is_extra_available: Boolean(line.is_extra_available),
        extra_quantity: Number(line.extra_quantity ?? 0),
        extra_price: Number(line.extra_price ?? 0),
        max_extra_quantity: Number(line.max_extra_quantity ?? 1),
        preparation_step: typeof line.preparation_step === "string" ? line.preparation_step : null,
        preparation_note: typeof line.preparation_note === "string" ? line.preparation_note : null,
        preparation_image_url: typeof line.preparation_image_url === "string" ? line.preparation_image_url : null,
        station: typeof line.station === "string" ? line.station : null,
        preparation_time_seconds:
          line.preparation_time_seconds === null || line.preparation_time_seconds === undefined
            ? null
            : Number(line.preparation_time_seconds),
        nutrition_basis_quantity: ingredient.nutrition_basis_quantity,
        calories_kcal: ingredient.calories_kcal,
        proteins_g: ingredient.proteins_g,
        fats_g: ingredient.fats_g,
        carbohydrates_g: ingredient.carbohydrates_g
      } satisfies ProductIngredientLine;
    })
    .filter((line): line is ProductIngredientLine => Boolean(line));

  return {
    foodCost: calculateMetrics(product, lines),
    ingredients,
    notConfigured: false,
    error: null as string | null
  };
}

export async function getProductsFoodCosts(products: Product[]) {
  const database = createDatabaseServerClient();

  if (!database || !products.length) {
    return {
      items: products.map((product) => calculateMetrics(product, [])),
      notConfigured: !database,
      error: null as string | null
    };
  }

  const productIds = products.map((product) => product.id);
  const { ingredients, error: ingredientsError } = await getAdminIngredients();

  if (ingredientsError) {
    return {
      items: products.map((product) => calculateMetrics(product, [])),
      notConfigured: false,
      error: ingredientsError
    };
  }

  const { data: lineRows, error: linesError } = await database
    .from("product_ingredients")
    .select("id, product_id, ingredient_id, quantity, unit, sort_order, is_removable, is_extra_available, extra_quantity, extra_price, max_extra_quantity, preparation_step, preparation_note, preparation_image_url, station, preparation_time_seconds")
    .in("product_id", productIds)
    .order("sort_order", { ascending: true });

  if (linesError) {
    return {
      items: products.map((product) => calculateMetrics(product, [])),
      notConfigured: false,
      error: formatMissingTableError(linesError.message, "product_ingredients")
    };
  }

  const ingredientsById = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  const linesByProduct = new Map<string, ProductIngredientLine[]>();

  for (const line of lineRows ?? []) {
    const ingredient = ingredientsById.get(String(line.ingredient_id));

    if (!ingredient) {
      continue;
    }

    const productId = String(line.product_id);
    const quantity = Number(line.quantity ?? 0);
    const grossQuantity = getWasteAdjustedQuantity(quantity, ingredient.waste_percent);
    const row: ProductIngredientLine = {
      id: String(line.id),
      product_id: productId,
      ingredient_id: String(line.ingredient_id),
      ingredient_name: ingredient.name,
      ingredient_category: ingredient.category,
      ingredient_unit: ingredient.unit,
      quantity,
      unit: normalizeUnit(line.unit),
      unit_matches: line.unit === ingredient.unit,
      recorded_unit: String(line.unit),
      cost_per_unit: ingredient.cost_per_unit,
      effective_cost_per_unit: getEffectiveIngredientCostPerUnit(ingredient.cost_per_unit, ingredient.waste_percent),
      waste_percent: ingredient.waste_percent,
      gross_quantity: grossQuantity,
      line_cost: line.unit === ingredient.unit ? grossQuantity * ingredient.cost_per_unit : null,
      sort_order: Number(line.sort_order ?? 100),
      is_removable: Boolean(line.is_removable),
      is_extra_available: Boolean(line.is_extra_available),
      extra_quantity: Number(line.extra_quantity ?? 0),
      extra_price: Number(line.extra_price ?? 0),
      max_extra_quantity: Number(line.max_extra_quantity ?? 1),
      preparation_step: typeof line.preparation_step === "string" ? line.preparation_step : null,
      preparation_note: typeof line.preparation_note === "string" ? line.preparation_note : null,
      preparation_image_url: typeof line.preparation_image_url === "string" ? line.preparation_image_url : null,
      station: typeof line.station === "string" ? line.station : null,
      preparation_time_seconds:
        line.preparation_time_seconds === null || line.preparation_time_seconds === undefined
          ? null
          : Number(line.preparation_time_seconds),
      nutrition_basis_quantity: ingredient.nutrition_basis_quantity,
      calories_kcal: ingredient.calories_kcal,
      proteins_g: ingredient.proteins_g,
      fats_g: ingredient.fats_g,
      carbohydrates_g: ingredient.carbohydrates_g
    };

    linesByProduct.set(productId, [...(linesByProduct.get(productId) ?? []), row]);
  }

  return {
    items: products.map((product) => calculateMetrics(product, linesByProduct.get(product.id) ?? [])),
    notConfigured: false,
    error: null as string | null
  };
}
