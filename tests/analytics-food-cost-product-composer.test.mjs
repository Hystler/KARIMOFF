import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadTypeScript } from "./helpers/load-typescript.mjs";
import test from "node:test";

const root = process.cwd();
const read = (path) => readFileSync(join(root, path), "utf8");

test("ingredient nutrition is complete, non-negative, and uses a unit-aware basis", () => {
  const migration = read("database/migrations/20260901120000_add_ingredient_nutrition.sql");
  const schema = read("src/lib/ingredient-schema.ts");
  const actions = read("src/app/admin/ingredients/actions.ts");
  const form = read("src/components/admin/IngredientForm.tsx");
  const runtimeMigrations = read("scripts/apply-runtime-schema-migrations.mjs");
  const dockerfile = read("Dockerfile");
  const dockerignore = read(".dockerignore");

  for (const column of ["nutrition_basis_quantity", "calories_kcal", "proteins_g", "fats_g", "carbohydrates_g"]) {
    assert.match(migration, new RegExp(`add column if not exists ${column}`));
    assert.match(actions + form, new RegExp(column));
  }
  assert.match(migration, /unit = 'pcs' then 1 else 100/);
  assert.match(migration, /ingredients_nutrition_values_check/);
  assert.match(migration, /num_nonnulls\(calories_kcal, proteins_g, fats_g, carbohydrates_g\) = 4/);
  assert.match(migration, /validate constraint ingredients_nutrition_values_check/);
  assert.doesNotMatch(migration, /disable row level security/i);
  assert.match(schema, /Заполните все четыре значения КБЖУ/);
  assert.match(actions, /nutrition_basis_quantity: parsed\.data\.unit === "pcs" \? 1 : 100/);
  assert.match(runtimeMigrations, /20260901120000_add_ingredient_nutrition/);
  assert.match(runtimeMigrations, /ingredients_nutrition_values_check/);
  assert.match(dockerfile, /database\/migrations/);
  assert.match(dockerignore, /!database\/migrations\/\*\.sql/);
});

test("recipe nutrition scales grams and pieces without applying kitchen waste twice", () => {
    const { calculateRecipeNutrition } = loadTypeScript("src/lib/product-nutrition.ts");
    const complete = calculateRecipeNutrition([
      { ingredient_id: "a", name: "Курица", sort_order: 10, quantity: 150, unit: "g", nutrition_basis_quantity: 100, calories_kcal: 200, proteins_g: 20, fats_g: 10, carbohydrates_g: 0 },
      { ingredient_id: "b", name: "Булочка", sort_order: 20, quantity: 1, unit: "pcs", nutrition_basis_quantity: 1, calories_kcal: 250, proteins_g: 8, fats_g: 4, carbohydrates_g: 45 }
    ]);
    const incomplete = calculateRecipeNutrition([
      { ingredient_id: "c", name: "Соус", sort_order: 10, quantity: 20, unit: "g", nutrition_basis_quantity: 100, calories_kcal: null, proteins_g: null, fats_g: null, carbohydrates_g: null }
    ]);
  const result = { complete, incomplete };

  assert.equal(result.complete.available, true);
  assert.equal(result.complete.items.find((item) => item.key === "calories").value, 550);
  assert.equal(result.complete.items.find((item) => item.key === "protein").value, 38);
  assert.equal(result.incomplete.available, false);
  assert.deepEqual(result.incomplete.missingIngredients, ["Соус"]);
});

test("new product and recipe are created atomically and manual product nutrition is retired", () => {
  const actions = read("src/app/admin/products/actions.ts");
  const form = read("src/components/admin/ProductForm.tsx");
  const composer = read("src/components/admin/ProductRecipeComposer.tsx");

  assert.match(actions, /sql\.begin\(async \(transaction\)/);
  assert.match(actions, /insert into public\.products/);
  assert.match(actions, /insert into public\.product_ingredients/);
  assert.match(actions, /productCompositionDraftSchema/);
  assert.match(actions, /ingredient_count: composition\.data\.length/);
  assert.doesNotMatch(form, /name="(?:calories|protein|fat|carbs)"/);
  assert.match(form, /КБЖУ рассчитывается автоматически/);
  assert.match(composer, /name="composition_json"/);
  assert.match(composer, /Соберите рецептуру до создания товара/);
});

test("analytics exposes covered gross profit and does not invent food cost for unmapped items", () => {
  const dashboard = read("src/lib/analytics/dashboard.ts");
  const overview = read("src/components/admin/analytics/AnalyticsOverview.tsx");
  const foodCostSql = read("src/lib/analytics/sale-food-cost.ts");

  assert.match(foodCostSql, /product_food_costs as/);
  assert.match(foodCostSql, /ingredient\.waste_percent/);
  assert.match(dashboard, /i\.net_quantity \* product_cost\.unit_food_cost/);
  assert.match(dashboard, /coalesce\(product_cost\.is_complete, false\)/);
  assert.doesNotMatch(dashboard, /i\.product_id is not null and coalesce\(product_cost\.is_complete, false\)/);
  assert.match(dashboard, /grossProfitAvailable/);
  assert.match(overview, /label="Валовая прибыль блюд" value=\{kpis\.grossProfit\}[\s\S]*?available=\{kpis\.grossProfitAvailable\}/);
  assert.match(overview, /Себестоимость блюд [^\n]*formatRub\(kpis\.foodCost\.current\)/);
  assert.match(overview, /Покрытие расчёта [^\n]*formatPercent\(kpis\.foodCostCoveragePercent\)/);
  assert.match(read("src/components/admin/analytics/AnalyticsIntelligenceHub.tsx"), /gross_profit" \}\).*?>Валовая прибыль/);
  assert.match(read("src/lib/analytics/intelligence.ts"), /getSaleFoodCostSql\(filters\.foodCostBasis\)\.join/);
  assert.doesNotMatch(overview, /Чистая прибыль/);
});

test("hourly charts derive their buckets from the venue schedule, including midnight and split hours", () => {
  const { siteOperatingWindow, readOperatingWindow, operatingHours, formatHours, combineHours } =
    loadTypeScript("src/lib/analytics/operating-hours.ts");
  const { buildBucketKeys, getAnalyticsRange } = loadTypeScript("src/lib/analytics/periods.ts");
  const original = operatingHours(siteOperatingWindow("Ежедневно с 11:00 до 21:00"));
  const extended = operatingHours(siteOperatingWindow("10:00–23:00"));
  assert.deepEqual(original, [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  assert.equal(extended.length, 13);
  assert.equal(formatHours(extended), "10:00–23:00");
  const night = operatingHours(readOperatingWindow({ from: "22:30", to: "02:15" }));
  assert.deepEqual(night, [22, 23, 0, 1, 2]);
  assert.equal(formatHours(combineHours([extended, night])), "10:00–03:00");
  assert.equal(formatHours(combineHours([[10, 11], [17, 18]])), "10:00–12:00, 17:00–19:00");
  for (const label of ["круглосуточно", "00:00–24:00", "09:00–09:00", "по договорённости"]) {
    assert.equal(operatingHours(siteOperatingWindow(label)).length, 24);
  }
  assert.equal(readOperatingWindow({ from: "25:00", to: "18:00" }), null);
  const range = getAnalyticsRange({ period: "today", now: new Date("2026-12-10T16:00Z") });
  assert.deepEqual(buildBucketKeys(range, "hour", night).map(key => key.slice(-2)), ["22", "23", "00", "01", "02"]);
});

test("intraday filters preserve midnight and distinguish overnight ranges from a missing bound", () => {
  const { hourEnds, withinHours } = loadTypeScript("src/lib/analytics/operating-hours.ts");
  const { parseAnalyticsFilters, analyticsFiltersToParams } = loadTypeScript("src/lib/analytics/filters.ts");
  assert.equal(parseAnalyticsFilters({ hourTo: "5" }).hourFrom, null);
  assert.equal(parseAnalyticsFilters({ hourFrom: "0", hourTo: "5" }).hourFrom, 0);
  assert.deepEqual(hourEnds([22, 23, 0, 1], 22), [23, 24, 25, 26]);
  assert.deepEqual(hourEnds([10, 11, 17, 18], 10), [11, 12]);
  assert.deepEqual(hourEnds([22, 23, 0, 1, 10, 11], 23), [24, 25, 26]);
  const filter = parseAnalyticsFilters({ hourFrom: "22", hourTo: "26" });
  assert.equal(parseAnalyticsFilters(analyticsFiltersToParams(filter)).hourTo, 26);
  assert.deepEqual([21, 22, 23, 0, 1, 2].filter(hour => withinHours(hour, filter.hourFrom, filter.hourTo)), [22, 23, 0, 1]);
  assert.equal(parseAnalyticsFilters({ hourFrom: "8", hourTo: "33" }).hourFrom, null);
  const intelligenceUi = read("src/components/admin/analytics/AnalyticsIntelligenceHub.tsx");
  assert.match(intelligenceUi, /Спрос по рабочему времени/);
  assert.match(intelligenceUi, /Нажатие применяет категорию ко всему отчёту/);
});

test("explicit Evotor aliases confirm only recipe-equivalent products", () => {
  const mappings = JSON.parse(read("data/analytics/evotor-product-mappings.json"));
  const techCard = JSON.parse(read("data/tech-cards/karimoff-tech-card-2026-08-11.json"));
  const menuPricing = JSON.parse(read("data/catalog/menu-prices-2026-09-16.json"));
  const hotdogs = JSON.parse(read("data/catalog/hotdog-variants-2026-09-16.json"));
  const catalog = JSON.parse(read("data/import/juikaifui-products.json"));
  const sync = read("src/lib/integrations/evotor/sync.ts");
  const runtimeMigration = read("scripts/apply-runtime-data-migrations.mjs");
  const dockerfile = read("Dockerfile");
  const knownSlugs = new Set([
    ...catalog.map((product) => product.slug),
    ...techCard.recipes.flatMap((recipe) => recipe.product_slugs),
    ...menuPricing.new_products.map((product) => product.slug),
    hotdogs.frenchdog.slug
  ]);
  const normalizedNames = mappings.flatMap((mapping) => mapping.evotor_names)
    .map((name) => name.normalize("NFKC").replaceAll("ё", "е").trim().toLowerCase());

  assert.equal(new Set(normalizedNames).size, normalizedNames.length);
  for (const mapping of mappings) {
    assert.ok(mapping.product_slugs.some((slug) => knownSlugs.has(slug)), mapping.product_slugs[0]);
  }

  for (const expected of [
    "Шаурма в лаваше с курицей",
    "Кантри Биф",
    "Айдахо Бокс с курицей",
    "Хот-дог Датский Свинина",
    "Хот-дог Датский Курица",
    "Хот-дог Датский Говядина",
    "Хот-дог Барбекю Курица",
    "Хот-дог Итали Говядина",
    "Френчдог Свинина",
    "Френчдог Курица",
    "Френчдог Говядина",
    "Королевские креветки в панировке 6 шт.",
    "Королевские креветки в панировке 12 шт.",
    "Картофель фри 150 гр.",
    "Картофель фри 200 гр.",
    "Сырные палочки 6 шт.",
    "Шаурма Курица/Говядина",
    "Айдахо Бокс с говядиной",
    "Бокс Фуд со свининой"
  ]) {
    assert.ok(mappings.some((mapping) => mapping.evotor_names.includes(expected)), expected);
  }

  assert.match(sync, /EXPLICIT_EVOTOR_PRODUCT_MAPPINGS/);
  assert.match(sync, /system:explicit-catalog-alias/);
  assert.match(sync, /status = 'suggested'/);
  assert.match(runtimeMigration, /applyExplicitEvotorMappings/);
  assert.match(runtimeMigration, /confirmedMappings/);
  assert.match(dockerfile, /data\/analytics/);
});

test("Evotor food cost resolves sausage variants by verified receipt SKU and ingredient IDs", () => {
  const foodCostSql = read("src/lib/analytics/sale-food-cost.ts");

  assert.match(foodCostSql, /cost_identity\.sku = cost_receipt_item\.evotor_product_id/);
  assert.match(foodCostSql, /identity_option\.replacement_ingredient_id = cost_identity\.ingredient_id/);
  assert.match(foodCostSql, /original_component\.unit_food_cost/);
  assert.doesNotMatch(foodCostSql, /like '%курин%'|like '%говядин%'/);
});

test("unmapped Evotor products still receive useful analytics categories without false recipe mappings", () => {
  const rules = JSON.parse(read("data/analytics/evotor-category-rules.json"));
  const categorySource = read("src/lib/analytics/categories.ts");
  const analyticsSources = [
    "src/lib/analytics/query.ts",
    "src/lib/analytics/dashboard.ts",
    "src/lib/analytics/intelligence.ts",
    "src/lib/analytics/reports.ts",
    "src/lib/analytics/performance.ts",
    "src/lib/analytics/sales.ts"
  ].map(read).join("\n");
  const intelligenceUi = read("src/components/admin/analytics/AnalyticsIntelligenceHub.tsx");
  const overviewUi = read("src/components/admin/analytics/AnalyticsOverview.tsx");
  const byCategory = new Map(rules.map((rule) => [rule.category, rule.contains_any]));

  assert.ok(byCategory.get("Хот-Доги").includes("френчдог"));
  assert.ok(byCategory.get("Горячие закуски").includes("наггетс"));
  assert.ok(byCategory.get("Горячие закуски").includes("айдахо"));
  assert.ok(byCategory.get("Шаурма").includes("шаурма"));
  assert.match(categorySource, /analyticsCategorySql/);
  assert.match(categorySource, /coalesce\(case/);
  assert.equal((analyticsSources.match(/analyticsCategorySql/g) ?? []).length >= 12, true);
  assert.match(intelligenceUi, /нет продаж в прошлом периоде/i);
  assert.match(overviewUi, /Нет продаж в прошлом периоде/);
  assert.doesNotMatch(intelligenceUi + overviewUi, /нет базы/i);
});

test("ingredient removal archives records and preserves historical order usage", () => {
  const actions = read("src/app/admin/ingredients/actions.ts");
  const page = read("src/app/admin/ingredients/page.tsx");
  const pricesPage = read("src/app/admin/ingredients/prices/page.tsx");

  assert.match(actions, /export async function archiveIngredientAction/);
  assert.match(actions, /update\(\{ is_active: false \}\)/);
  assert.match(actions, /action: "ingredient\.archive"/);
  assert.doesNotMatch(actions, /from\("ingredients"\)\.delete\(/);
  assert.doesNotMatch(actions, /ingredient\.delete/);
  assert.match(page, /История заказов и расчётов сохранена/);
  assert.match(page, /Вернуть в работу/);
  assert.match(page, /view=archived/);
  assert.match(pricesPage, /ingredients\.filter\(\(ingredient\) => ingredient\.is_active\)/);
  assert.match(pricesPage, /activeIngredients\.map/);
});
