export type PlanningUnit = "g" | "ml" | "pcs";
export const PLANNING_HORIZONS = [1, 2, 3, 4, 5, 6, 7, 14, 30] as const;
export type PlanningComponent = { ingredientId: string; quantity: number; unit: string; wasteIncluded?: boolean };
export type PlanningSale = {
  productId: string | null; name: string; weekday: number; quantity: number; active: boolean;
  recipeIssue?: string | null; revenue?: number; key?: string; sku?: string | null;
  composition?: PlanningComponent[]; compositionSource?: string; mappingStatus?: string; baseRecipePresent?: boolean;
};
export type PlanningIngredient = {
  id: string; name: string; unit: string; wastePercent: number;
  cost: number | null; packageSize: number | null; stock: number | null;
  reserved: number; minimum: number; active: boolean;
};
export type PlanningRecipe = { productId: string; ingredientId: string; quantity: number; unit: PlanningUnit };

const finite = (value: number) => Number.isFinite(value) && value >= 0;

export function planningQuantity(quantity: number, unit: string, target: string): number | null {
  if (!finite(quantity)) return null;
  const units: Record<string, [string, number]> = { g: ["g", 1], kg: ["g", 1000], ml: ["ml", 1], l: ["ml", 1000], pcs: ["pcs", 1] };
  const from = Object.hasOwn(units, unit) ? units[unit] : undefined;
  const to = Object.hasOwn(units, target) ? units[target] : undefined;
  const amount = from && to && from[0] === to[0] ? quantity * from[1] / to[1] : NaN;
  return Number.isFinite(amount) ? amount : null;
}

export function normalizePlanningIngredient(ingredient: PlanningIngredient): PlanningIngredient {
  const factor = ingredient.unit === "kg" || ingredient.unit === "l" ? 1000 : 1;
  if (factor === 1) return ingredient;
  return { ...ingredient, unit: ingredient.unit === "kg" ? "g" : "ml",
    stock: ingredient.stock === null ? null : ingredient.stock * factor,
    reserved: ingredient.reserved * factor, minimum: ingredient.minimum * factor,
    packageSize: ingredient.packageSize === null ? null : ingredient.packageSize * factor,
    cost: ingredient.cost === null ? null : ingredient.cost / factor };
}

export type PlanningPreorder = {
  productId: string; name: string; dayIndex: number; quantity: number; active: boolean;
  recipeIssue?: string | null; composition: PlanningComponent[];
};
export type PlanningProductionRecipe = {
  id: string; name: string; outputIngredientId: string; outputQuantity: number; outputUnit: string;
  minutesPerBatch: number; portionsPerBatch: number | null; components: PlanningComponent[];
};

type DemandGroup = {
  name: string; quantity: number; revenue: number; weekdays: number[]; known: number[];
  active: boolean; productId: string | null; recipeIssue: string | null; lines: PlanningComponent[];
  source: string; sku: string | null; mappingStatus: string; key: string; recipePresent: boolean; preorder: boolean;
};

type ProductionPlanRow = {
  id: string; ingredientId: string; name: string; unit: string; quantityPerBatch: number | null;
  batches: number | null; batchesInHorizon: number | null; output: number | null;
  portions: number | null; minutes: number | null; issue: string | null;
  raw: Array<{ ingredientId: string; name: string; quantity: number; unit: string }>;
};

function netStock(ingredient: PlanningIngredient) {
  return ingredient.stock !== null && Number.isFinite(ingredient.stock) && finite(ingredient.reserved)
    ? ingredient.stock - ingredient.reserved : null;
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const roundUp = (value: number) => Math.ceil(Math.max(0, value - 1e-9));

function addDemand(map: Map<string, number[]>, ingredientId: string, quantity: number, day: number, length: number) {
  const values = map.get(ingredientId) ?? Array<number>(length).fill(0);
  values[day] += quantity;
  map.set(ingredientId, values);
}

function planProduction(input: {
  recipes: PlanningProductionRecipe[]; ingredients: Map<string, PlanningIngredient>;
  demand: Map<string, number[]>; days: number; horizon: number; targetHorizon: number;
}) {
  const recipeByOutput = new Map<string, PlanningProductionRecipe>();
  const invalid = new Map<string, string>();
  for (const recipe of input.recipes) {
    if (recipeByOutput.has(recipe.outputIngredientId)) invalid.set(recipe.outputIngredientId, "Несколько активных карт выпуска");
    else recipeByOutput.set(recipe.outputIngredientId, recipe);
  }
  const amountsByOutput = new Map<string, { yield: number; components: { ingredient: PlanningIngredient; amount: number }[] }>();
  const dependentsByInput = new Map<string, number>();
  for (const [outputId, recipe] of recipeByOutput) {
    dependentsByInput.set(outputId, dependentsByInput.get(outputId) ?? 0);
    const output = input.ingredients.get(outputId);
    const batchYield = output && planningQuantity(recipe.outputQuantity, recipe.outputUnit, output.unit);
    const componentIds = recipe.components.map((line) => line.ingredientId);
    if (!output?.active || !batchYield || !Number.isFinite(recipe.minutesPerBatch) || recipe.minutesPerBatch <= 0
      || !componentIds.length || new Set(componentIds).size !== componentIds.length) {
      invalid.set(outputId, "Проверьте карту, сырьё и выход партии");
      continue;
    }
    const components = [];
    for (const line of recipe.components) {
      const ingredient = input.ingredients.get(line.ingredientId);
      const amount = ingredient && planningQuantity(line.quantity, line.unit, ingredient.unit);
      if (!ingredient?.active || !amount || ingredient.id === outputId) {
        invalid.set(outputId, "Некорректный сырьевой состав карты");
        break;
      }
      components.push({ ingredient, amount });
    }
    if (invalid.has(outputId)) continue;
    amountsByOutput.set(outputId, { yield: batchYield, components });
    for (const { ingredient } of components) {
      if (recipeByOutput.has(ingredient.id)) dependentsByInput.set(ingredient.id, (dependentsByInput.get(ingredient.id) ?? 0) + 1);
    }
  }
  // Consumers precede their own intermediates. Shared material demand is accumulated
  // before deciding how many batches are needed, so stock is used only once.
  const ready = [...recipeByOutput.keys()].filter((id) => !dependentsByInput.get(id));
  const ordered: string[] = [];
  for (let index = 0; index < ready.length; index++) {
    const id = ready[index];
    ordered.push(id);
    for (const { ingredient } of amountsByOutput.get(id)?.components ?? []) {
      if (!recipeByOutput.has(ingredient.id)) continue;
      const left = (dependentsByInput.get(ingredient.id) ?? 1) - 1;
      dependentsByInput.set(ingredient.id, left);
      if (left === 0) ready.push(ingredient.id);
    }
  }
  for (const id of recipeByOutput.keys()) {
    if (!ordered.includes(id)) {
      invalid.set(id, "Проверьте взаимозависимые карты производства");
      ordered.push(id);
    }
  }
  const rows: ProductionPlanRow[] = [];
  for (const id of ordered) {
    const recipe = recipeByOutput.get(id)!;
    const daily = input.demand.get(id);
    const ingredient = input.ingredients.get(id);
    if (!daily || !ingredient || (sum(daily.slice(0, input.targetHorizon)) <= 0 && nonnegativeNumber(ingredient.minimum) <= 0)) continue;
    const batch = amountsByOutput.get(id);
    const available = netStock(ingredient);
    const issue = invalid.get(id) ?? (available === null ? "Уточните остаток выходного ингредиента" : null);
    if (issue || !batch || available === null) {
      rows.push({ id: recipe.id, ingredientId: id, name: recipe.name, unit: ingredient.unit,
        quantityPerBatch: batch?.yield ?? null, batches: null, batchesInHorizon: null, output: null,
        portions: null, minutes: null, issue: issue ?? "Не удалось рассчитать выпуск", raw: [] });
      continue;
    }
    let cumulativeDemand = 0;
    let allBatches = 0;
    let horizonBatches = 0;
    let targetBatches = 0;
    for (let day = 0; day < input.days; day++) {
      cumulativeDemand += daily[day];
      const minimum = day === input.targetHorizon - 1 ? nonnegativeNumber(ingredient.minimum) : 0;
      const batches = roundUp((cumulativeDemand + minimum - available - allBatches * batch.yield) / batch.yield);
      allBatches += batches;
      if (day < input.horizon) horizonBatches += batches;
      if (day < input.targetHorizon) targetBatches += batches;
      if (!batches) continue;
      for (const { ingredient: raw, amount } of batch.components) {
        // The production card stores raw quantities as consumed per batch; unlike
        // dish recipe quantities, they already represent the production input.
        addDemand(input.demand, raw.id, batches * amount, day, input.days);
      }
    }
    rows.push({ id: recipe.id, ingredientId: id, name: recipe.name, unit: ingredient.unit,
      quantityPerBatch: batch.yield, batches: targetBatches, batchesInHorizon: horizonBatches, output: targetBatches * batch.yield,
      portions: recipe.portionsPerBatch !== null && finite(recipe.portionsPerBatch) ? targetBatches * recipe.portionsPerBatch : null,
      minutes: targetBatches * recipe.minutesPerBatch, issue: null,
      raw: batch.components.map(({ ingredient: raw, amount }) => ({ ingredientId: raw.id, name: raw.name, quantity: amount * targetBatches, unit: raw.unit })) });
  }
  return { rows, recipeByOutput };
}

const nonnegativeNumber = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0;

export function aggregatePlanningSales(sales: PlanningSale[]) {
  const totals = new Map<string, PlanningSale>();
  for (const row of sales) {
    const { quantity, revenue, ...identity } = row;
    const key = JSON.stringify(identity);
    const previous = totals.get(key);
    if (previous) { previous.quantity += quantity; previous.revenue = (previous.revenue ?? 0) + (revenue ?? 0); }
    else totals.set(key, { ...row });
  }
  return [...totals.values()];
}

export function buildPurchasePlan(input: {
  sales: PlanningSale[]; ingredients: PlanningIngredient[]; recipes: PlanningRecipe[];
  weekdaySamples: number[]; futureWeekdays: number[]; horizon: number; bufferDays: number;
  preorders?: PlanningPreorder[]; futureFactors?: number[]; productionRecipes?: PlanningProductionRecipe[];
}) {
  if (input.weekdaySamples.length !== 7 || input.weekdaySamples.some((n) => !Number.isInteger(n) || n < 1)) {
    throw new Error("planning_requires_complete_weeks");
  }
  if (!PLANNING_HORIZONS.includes(input.horizon as never)
    || !Number.isInteger(input.bufferDays) || input.bufferDays < 0 || input.bufferDays > 7
    || input.futureWeekdays.length < input.horizon + input.bufferDays
    || input.futureWeekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
    || (input.futureFactors && (input.futureFactors.length !== input.futureWeekdays.length || input.futureFactors.some((factor) => !finite(factor))))) {
    throw new Error("invalid_planning_horizon");
  }
  const days = sum(input.weekdaySamples);
  const futureDays = input.futureWeekdays.length;
  const ingredients = new Map(input.ingredients.map((item) => [item.id, normalizePlanningIngredient(item)]));
  const recipes = new Map<string, PlanningRecipe[]>();
  for (const line of input.recipes) recipes.set(line.productId, [...(recipes.get(line.productId) ?? []), line]);
  const demand = new Map<string, DemandGroup>();
  for (const sale of input.sales) {
    if (!finite(sale.quantity) || !Number.isInteger(sale.weekday) || sale.weekday < 0 || sale.weekday > 6) throw new Error("invalid_planning_sale");
    if (sale.revenue !== undefined && !finite(sale.revenue)) throw new Error("invalid_planning_revenue");
    const lines: PlanningComponent[] = sale.composition ?? (sale.productId ? recipes.get(sale.productId) ?? [] : []);
    const signature = JSON.stringify(lines.map((line) => [line.ingredientId, line.quantity, line.unit, Boolean(line.wasteIncluded)]).sort());
    const key = `${sale.key ?? sale.productId ?? `unmapped:${sale.name}`}:${sale.recipeIssue ?? "base"}:${sale.active}:${signature}`;
    const product: DemandGroup = demand.get(key) ?? { name: sale.name, quantity: 0, revenue: 0, weekdays: Array<number>(7).fill(0), known: [],
      active: sale.active, productId: sale.productId, recipeIssue: sale.recipeIssue ?? null, lines,
      source: sale.compositionSource ?? "Базовая техкарта", sku: sale.sku ?? null, mappingStatus: sale.mappingStatus ?? "", key,
      recipePresent: Boolean(sale.baseRecipePresent) || lines.some((line) => line.quantity > 0), preorder: false };
    product.quantity += sale.quantity;
    product.revenue += sale.revenue ?? 0;
    product.weekdays[sale.weekday] += sale.quantity;
    demand.set(key, product);
  }
  const expectedByProduct = new Map<string, number[]>();
  for (const product of demand.values()) {
    if (!product.productId) continue;
    const daily = expectedByProduct.get(product.productId) ?? Array<number>(futureDays).fill(0);
    input.futureWeekdays.forEach((weekday, index) => { daily[index] += product.weekdays[weekday] / input.weekdaySamples[weekday] * (input.futureFactors?.[index] ?? 1); });
    expectedByProduct.set(product.productId, daily);
  }
  const knownByProduct = new Map<string, number[]>();
  for (const preorder of input.preorders ?? []) {
    if (!finite(preorder.quantity) || !Number.isInteger(preorder.dayIndex) || preorder.dayIndex < 0 || preorder.dayIndex >= futureDays) throw new Error("invalid_planning_preorder");
    if (preorder.quantity === 0) continue;
    const key = `preorder:${preorder.productId}`;
    const product: DemandGroup = demand.get(key) ?? { name: preorder.name, quantity: 0, revenue: 0, weekdays: Array<number>(7).fill(0),
      known: Array<number>(futureDays).fill(0), active: preorder.active, productId: preorder.productId,
      recipeIssue: preorder.recipeIssue ?? null, lines: preorder.composition,
      source: "Подтверждённый предзаказ", sku: null, mappingStatus: "preorder", key,
      recipePresent: preorder.composition.some((line) => line.quantity > 0), preorder: true };
    product.known[preorder.dayIndex] += preorder.quantity;
    demand.set(key, product);
    knownByProduct.set(preorder.productId, product.known);
  }
  const ingredientDemand = new Map<string, number[]>();
  const ingredientHistory = new Map<string, number[]>();
  const products = [...demand.values()].map((product) => {
    const lines = product.lines;
    const nonzeroIds = lines.filter((line) => line.quantity !== 0).map((line) => line.ingredientId);
    const duplicate = new Set(nonzeroIds).size !== nonzeroIds.length;
    const complete = !duplicate && lines.some((line) => line.quantity > 0) && lines.every((line) => {
      if (line.quantity === 0) return true;
      const ingredient = ingredients.get(line.ingredientId);
      return ingredient?.active && planningQuantity(line.quantity, line.unit, ingredient.unit) !== null
        && (line.wasteIncluded || (finite(ingredient.wastePercent) && ingredient.wastePercent < 100));
    });
    const invalidLine = lines.find((line) => line.quantity !== 0 && (!ingredients.get(line.ingredientId)?.active
      || planningQuantity(line.quantity, line.unit, ingredients.get(line.ingredientId)?.unit ?? "") === null));
    const issue = product.recipeIssue ?? (!product.productId && !product.source.startsWith("SKU") ? "Не сопоставлен"
      : !product.active ? "Снят с продажи" : duplicate ? "Дубли компонентов требуют проверки" : !complete ? "Неполная рецептура" : null);
    const detail = issue ? invalidLine ? `Проверьте ингредиент ${ingredients.get(invalidLine.ingredientId)?.name ?? invalidLine.ingredientId}, количество и единицу ${invalidLine.unit}`
      : !lines.some((line) => line.quantity > 0) ? "Нет подтверждённых ненулевых компонентов" : issue : null;
    const rates = product.weekdays.map((q, day) => q / input.weekdaySamples[day]);
    const known = product.productId ? knownByProduct.get(product.productId) : undefined;
    const productExpected = product.productId ? expectedByProduct.get(product.productId) : undefined;
    const dailyForecast = input.futureWeekdays.map((day, index) => {
      if (product.preorder) return product.known[index];
      const baseline = rates[day] * (input.futureFactors?.[index] ?? 1);
      const productTotal = productExpected?.[index] ?? 0;
      // Replace the part of ordinary demand covered by known orders. Historical
      // variants keep their proportional share of the uncommitted demand.
      return known && productTotal > 0 ? baseline * Math.max(0, 1 - known[index] / productTotal) : baseline;
    });
    const forecast = sum(dailyForecast.slice(0, input.horizon));
    const confirmed = product.preorder ? forecast : 0;
    const confirmedWithBuffer = product.preorder ? sum(dailyForecast.slice(0, input.horizon + input.bufferDays)) : 0;
    if (!issue) {
      for (const line of lines) {
        if (line.quantity === 0) continue;
        const ingredient = ingredients.get(line.ingredientId)!;
        const amount = planningQuantity(line.quantity, line.unit, ingredient.unit)!;
        const gross = line.wasteIncluded ? amount : amount / (1 - ingredient.wastePercent / 100);
        dailyForecast.forEach((quantity, index) => addDemand(ingredientDemand, ingredient.id, quantity * gross, index, futureDays));
        rates.forEach((quantity, index) => addDemand(ingredientHistory, ingredient.id, quantity * gross, index, 7));
      }
    }
    return { id: product.productId, key: product.key, name: product.name, sold: product.quantity, revenue: product.revenue,
      perDay: product.quantity / days, forecast, confirmed, confirmedWithBuffer, preorder: product.preorder, issue, detail, recipePresent: product.recipePresent,
      compositionSource: product.source, sku: product.sku, mappingStatus: product.mappingStatus,
      components: !issue ? lines.filter((line) => line.quantity > 0).map((line) => {
        const ingredient = ingredients.get(line.ingredientId)!;
        const amount = planningQuantity(line.quantity, line.unit, ingredient.unit)!;
        return { ingredientId: ingredient.id, name: ingredient.name, unit: ingredient.unit,
          gross: line.wasteIncluded ? amount : amount / (1 - ingredient.wastePercent / 100) };
      }) : [] };
  }).filter((product) => !product.preorder || product.confirmedWithBuffer > 0).sort((a, b) => b.sold - a.sold || b.confirmed - a.confirmed);
  const production = planProduction({ recipes: input.productionRecipes ?? [], ingredients, demand: ingredientDemand,
    days: futureDays, horizon: input.horizon, targetHorizon: input.horizon + input.bufferDays });
  const productionRows = new Map(production.rows.map((row) => [row.ingredientId, row]));
  const rows = [...ingredientDemand].map(([id, daily]) => {
    const ingredient = ingredients.get(id)!;
    const demandFor = (count: number) => sum(daily.slice(0, count));
    const demand = demandFor(input.horizon);
    const target = demandFor(input.horizon + input.bufferDays) + nonnegativeNumber(ingredient.minimum);
    const net = netStock(ingredient);
    const available = net === null ? null : Math.max(0, net);
    const stockDeficit = net === null ? null : Math.max(0, -net);
    const shortage = net === null ? null : Math.max(0, target - net);
    const size = ingredient.packageSize !== null && finite(ingredient.packageSize) && ingredient.packageSize > 0 ? ingredient.packageSize : null;
    const outputRecipe = production.recipeByOutput.get(id);
    const productionRow = productionRows.get(id);
    const produced = Boolean(outputRecipe);
    const productionIssue = produced && shortage !== 0 ? productionRow?.issue ?? (productionRow ? null : "Уточните план выпуска") : null;
    const packages = produced || shortage === null || size === null ? null : roundUp(shortage / size);
    const purchase = produced ? productionIssue ? null : 0 : shortage === null ? null : packages !== null && size !== null ? packages * size : ingredient.unit === "pcs" ? roundUp(shortage) : shortage;
    const cost = ingredient.cost !== null && finite(ingredient.cost) && ingredient.cost > 0 ? ingredient.cost : null;
    let daysLeft: number | null = null;
    if (available !== null && daily.some((rate) => rate > 0)) {
      let left = available;
      for (let day = 0; day < daily.length; day++) {
        const consumption = daily[day];
        if (consumption > left) { daysLeft = day + left / consumption; break; }
        left -= consumption;
      }
    }
    return { id, name: ingredient.name, unit: ingredient.unit, demand, target, available, recordedStock: ingredient.stock,
      reserved: ingredient.reserved, minimum: ingredient.minimum, stockDeficit, unitCost: cost, packageSize: size,
      perDay: sum(ingredientHistory.get(id) ?? []) / 7, forecastPerDay: demand / input.horizon, daysLeft, shortage, packages, purchase,
      productionRecipeId: outputRecipe?.id ?? null, productionIssue, plannedOutput: productionRow?.output ?? null, productionBatches: productionRow?.batches ?? null,
      budget: purchase === 0 ? 0 : purchase !== null && cost !== null ? purchase * cost : null };
  }).sort((a, b) => (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity) || a.name.localeCompare(b.name, "ru"));
  const totalUnits = sum(products.map((p) => p.sold));
  const coveredUnits = sum(products.filter((p) => !p.issue).map((p) => p.sold));
  const totalRevenue = sum(products.map((p) => p.revenue));
  const coveredRevenue = sum(products.filter((p) => !p.issue).map((p) => p.revenue));
  const confirmedUnits = sum(products.map((p) => p.confirmed));
  const coveredConfirmedUnits = sum(products.filter((p) => !p.issue).map((p) => p.confirmed));
  const confirmedUnitsWithBuffer = sum(products.map((p) => p.confirmedWithBuffer));
  const coveredConfirmedUnitsWithBuffer = sum(products.filter((p) => !p.issue).map((p) => p.confirmedWithBuffer));
  const preorderUplift = [...knownByProduct].reduce((total, [id, known]) => total + sum(known.slice(0, input.horizon).map((quantity, index) => Math.max(0, quantity - (expectedByProduct.get(id)?.[index] ?? 0)))), 0);
  const missingStock = rows.filter((row) => row.available === null).length;
  const missingPrices = rows.filter((row) => row.purchase !== null && row.purchase > 0 && row.budget === null).length;
  const missingPackages = rows.filter((row) => row.purchase !== null && row.purchase > 0 && row.packageSize === null).length;
  return { rows, products, production: production.rows, productionRecipeCount: production.recipeByOutput.size, days, totalUnits, coveredUnits, totalRevenue, coveredRevenue,
    confirmedUnits, coveredConfirmedUnits, confirmedUnitsWithBuffer, coveredConfirmedUnitsWithBuffer, preorderUplift,
    revenueCoverage: totalRevenue > 0 ? coveredRevenue / totalRevenue * 100 : null,
    budgetComplete: products.every((p) => !p.issue) && !missingStock && !missingPrices && !missingPackages && rows.every((row) => !row.productionIssue),
    coverage: totalUnits > 0 ? coveredUnits / totalUnits * 100 : null,
    knownBudget: sum(rows.map((row) => row.budget ?? 0)), missingStock,
    negativeStock: rows.filter((row) => row.recordedStock !== null && row.recordedStock < 0).length,
    stockDeficits: rows.filter((row) => row.stockDeficit !== null && row.stockDeficit > 0).length,
    missingPrices, missingPackages };
}
