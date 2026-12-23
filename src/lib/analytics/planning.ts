import "server-only";

import type { TransactionSql } from "postgres";
import { getPostgresSql } from "@/lib/postgres/server";
import { aggregatePlanningSales, buildPurchasePlan, PLANNING_HORIZONS, type PlanningIngredient, type PlanningPreorder, type PlanningProductionRecipe, type PlanningRecipe } from "./planning-math";
import { resolvePlanningSales, type PlanningOption, type PlanningPosition, type PlanningProduct } from "./planning-composition";
import { addCalendarDays, getDateKey, startOfZonedDay } from "./periods";
import { getAnalyticsScope } from "./permissions";
import type { AnalyticsScope } from "./types";
import { calculateForecast, forecastDemandFactors, parseForecastTarget, remainingDemandFraction } from "./forecast-math";

export { PLANNING_HORIZONS } from "./planning-math";
export const PLANNING_HISTORY = [28, 56, 84] as const;

const planningWindow = `s.analytics_included and s.sale_count_eligible and i.operation_type = 'sale'
  and s.analytics_at >= $1::timestamptz and s.analytics_at < $2::timestamptz`;

// One canonical position remains one row. Receipt/snapshot joins cannot multiply sales.
export function planningPositionsSql(where: string) {
  return `
  select i.product_id::text as "productId", i.product_name as name,
    extract(dow from s.analytics_at at time zone 'Europe/Moscow')::integer as weekday,
    i.quantity::float8 as quantity, i.net_revenue::float8 as revenue, i.gross_amount::float8 as gross, i.source,
    i.mapping_status as "mappingStatus", receipt_item.evotor_product_id as sku,
    store.evotor_store_id as "storeId", receipt_item.name as "receiptName",
    receipt.closed_at::text as "closedAt",
    coalesce(receipt_item.raw_metadata->'sub_positions', '[]'::jsonb) <> '[]'::jsonb
      or coalesce(receipt_item.raw_metadata->'extra_keys', '[]'::jsonb) <> '[]'::jsonb as compound,
    coalesce(snapshot.lines, '[]'::jsonb) as snapshot
  from public.canonical_analytics_sales s
  join public.analytics_sale_items i on i.sale_id = s.sale_id
  left join public.evotor_receipt_items receipt_item on i.source = 'pos_evotor' and receipt_item.id = i.source_record_id
  left join public.evotor_receipts receipt on receipt.id = receipt_item.receipt_id
  left join public.evotor_stores store on store.id = receipt.store_id
  left join lateral (
    select jsonb_agg(jsonb_build_object('ingredientId', usage.ingredient_id::text,
      'quantity', usage.quantity_per_item, 'unit', usage.unit) order by usage.ingredient_id) as lines
    from public.order_item_ingredient_usage usage
    where i.source = 'web' and usage.order_item_id = i.source_record_id
  ) snapshot on true
  where ${where}
`;
}

export const PLANNING_POSITIONS_SQL = planningPositionsSql(planningWindow);

export const PLANNING_TOTALS_SQL = `
  select coalesce(sum(i.quantity), 0)::float8 as quantity, coalesce(sum(i.net_revenue), 0)::float8 as revenue
  from public.canonical_analytics_sales s
  join public.analytics_sale_items i on i.sale_id = s.sale_id where ${planningWindow}
`;

export async function loadPlanningInputs(sql: TransactionSql, from: string, today: string) {
  const values = [startOfZonedDay(from).toISOString(), startOfZonedDay(today).toISOString()];
  const positions = await sql.unsafe<PlanningPosition[]>(PLANNING_POSITIONS_SQL, values);
  const [totals] = await sql.unsafe<{ quantity: number; revenue: number }[]>(PLANNING_TOTALS_SQL, values);
  const counts = await sql<{ sales: number; active_days: number }[]>`
    select count(*)::integer as sales,
      count(distinct (s.analytics_at at time zone 'Europe/Moscow')::date)::integer as active_days
    from public.canonical_analytics_sales s
    where s.analytics_included and s.sale_count_eligible and s.operation_type = 'sale'
      and s.analytics_at >= ${values[0]}::timestamptz and s.analytics_at < ${values[1]}::timestamptz
  `;
  const catalog = await loadPlanningCatalog(sql);
  const summed = positions.reduce((sum, row) => ({ quantity: sum.quantity + row.quantity, revenue: sum.revenue + row.revenue }), { quantity: 0, revenue: 0 });
  if (Math.abs(summed.quantity - totals.quantity) > 1e-6 || Math.abs(summed.revenue - totals.revenue) > 0.005) {
    throw new Error("planning_canonical_totals_mismatch");
  }
  return { positions, ...catalog, counts: counts[0], totals };
}

export async function loadPlanningCatalog(sql: TransactionSql) {
  const products = await sql<PlanningProduct[]>`select id::text, slug, name, price::float8 as price, is_active as active from public.products`;
  const recipes = await sql<PlanningRecipe[]>`select product_id::text as "productId", ingredient_id::text as "ingredientId",
    quantity::float8, unit from public.product_ingredients order by product_id, ingredient_id, id`;
  const options = await sql<PlanningOption[]>`select g.product_id::text as "productId", g.name as "groupName",
    o.modifier_type as "modifierType", o.ingredient_id::text as "ingredientId",
    o.replacement_ingredient_id::text as "replacementIngredientId", o.quantity_delta::float8 as quantity, o.unit
    from public.product_modifier_groups g left join public.product_modifier_options o on o.group_id = g.id`;
  const ingredients = await sql<PlanningIngredient[]>`
    select i.id::text, i.name, i.unit, i.waste_percent::float8 as "wastePercent",
      i.cost_per_unit::float8 as cost, i.package_size::float8 as "packageSize", i.is_active as active,
      case when stock.is_active then stock.current_quantity::float8 end as stock,
      coalesce(stock.reserved_quantity, 0)::float8 as reserved, coalesce(stock.min_quantity, 0)::float8 as minimum
    from public.ingredients i left join public.inventory_items stock on stock.ingredient_id = i.id and stock.unit = i.unit
  `;
  return { products, recipes, options, ingredients };
}

export type PlanningOptions = { horizon: number; history: number; bufferDays: number; forecastBasis?: "baseline" | "goal"; forecastTarget?: number };

export function parsePlanningOptions(params: Record<string, string | string[] | undefined>): PlanningOptions {
  const raw = (key: string) => Array.isArray(params[key]) ? params[key][0] : params[key];
  const value = (key: string) => Number(raw(key));
  const target = parseForecastTarget(raw("forecastTarget"));
  const basis = raw("forecastBasis");
  return {
    horizon: PLANNING_HORIZONS.includes(value("days") as never) ? value("days") : 7,
    history: PLANNING_HISTORY.includes(value("history") as never) ? value("history") : 28,
    bufferDays: [0, 1, 2, 3, 7].includes(value("buffer")) ? value("buffer") : 1,
    ...(basis === "goal" && target !== null ? { forecastBasis: "goal" as const, forecastTarget: target }
      : basis === "baseline" ? { forecastBasis: "baseline" as const } : {})
  };
}

type PreorderRow = { productId: string; name: string; date: string; quantity: number };

export async function loadConfirmedPlanningPreorders(sql: TransactionSql, now: Date, until: string) {
  const [relation] = await sql<{ available: boolean }[]>`select to_regclass('public.dining_reservations') is not null as available`;
  if (!relation?.available) return { available: false, rows: [] as PreorderRow[] };
  const rows = await sql<PreorderRow[]>`
    select item->>'id' as "productId", min(item->>'name') as name,
      (b.starts_at at time zone 'Europe/Moscow')::date::text as date,
      sum((item->>'quantity')::numeric)::float8 as quantity
    from public.dining_reservations b
    join public.dining_rooms r on r.id = b.room_id
    cross join lateral jsonb_array_elements(b.preorder) as item
    where b.status = 'confirmed' and not r.archived
      and b.starts_at >= ${now.toISOString()}::timestamptz and b.starts_at < ${startOfZonedDay(until).toISOString()}::timestamptz
      and nullif(item->>'id', '') is not null
      and case when item->>'quantity' ~ '^[1-9][0-9]{0,2}$' then (item->>'quantity')::integer between 1 and 200 else false end
    group by 1, 3 order by 3, 1
  `;
  return { available: true, rows: [...rows] };
}

async function loadProductionRecipes(sql: TransactionSql) {
  const recipes = await sql<Omit<PlanningProductionRecipe, "components">[]>`
    select id::text, name, output_ingredient_id::text as "outputIngredientId", output_quantity::float8 as "outputQuantity",
      output_unit as "outputUnit", batch_duration_minutes as "minutesPerBatch", portions_per_batch::float8 as "portionsPerBatch"
    from public.production_recipes where is_active order by id
  `;
  const inputs = await sql<{ recipeId: string; ingredientId: string; quantity: number; unit: string }[]>`
    select item.recipe_id::text as "recipeId", item.ingredient_id::text as "ingredientId", item.quantity::float8, item.unit
    from public.production_recipe_items item join public.production_recipes recipe on recipe.id = item.recipe_id
    where recipe.is_active order by item.recipe_id, item.sort_order, item.id
  `;
  return recipes.map((recipe): PlanningProductionRecipe => ({
    ...recipe, components: inputs.filter((item) => item.recipeId === recipe.id).map(({ ingredientId, quantity, unit }) => ({ ingredientId, quantity, unit }))
  }));
}

function resolvePreorders(rows: PreorderRow[], catalog: Awaited<ReturnType<typeof loadPlanningCatalog>>, dates: string[]): PlanningPreorder[] {
  const productById = new Map(catalog.products.map((product) => [product.id, product]));
  return rows.map((row) => {
    const product = productById.get(row.productId);
    const composition = catalog.recipes.filter((recipe) => recipe.productId === row.productId);
    const options = catalog.options.filter((option) => option.productId === row.productId);
    const recipeIssue = !product ? "Блюдо предзаказа отсутствует в каталоге" : options.some((option) => option.groupName === "Размер порции" || option.modifierType === "replace")
      ? "Уточните размер или замену в предзаказе" : null;
    return { productId: row.productId, name: product?.name ?? row.name ?? "Блюдо предзаказа", dayIndex: dates.indexOf(row.date), quantity: row.quantity,
      active: Boolean(product?.active), composition, recipeIssue };
  }).filter((row) => row.dayIndex >= 0);
}

async function loadRemainingTodayFactor(sql: TransactionSql, history: number, from: string, today: string, now: Date) {
  const [row] = await sql<{ historical: number; after: number; actual: number }[]>`
    with daily_orders as (
      select (s.analytics_at at time zone 'Europe/Moscow')::date as day,
        (s.analytics_at at time zone 'Europe/Moscow')::time as sold_time
      from public.canonical_analytics_sales s
      where s.analytics_included and s.sale_count_eligible and s.operation_type = 'sale'
        and s.analytics_at >= ${startOfZonedDay(from).toISOString()}::timestamptz and s.analytics_at < ${now.toISOString()}::timestamptz
    )
    select count(*) filter (where day < ${today}::date and extract(dow from day) = extract(dow from ${today}::date))::int as historical,
      count(*) filter (where day < ${today}::date and extract(dow from day) = extract(dow from ${today}::date)
        and sold_time >= (${now.toISOString()}::timestamptz at time zone 'Europe/Moscow')::time)::int as after,
      count(*) filter (where day = ${today}::date)::int as actual
    from daily_orders
  `;
  return remainingDemandFraction({ expectedOrders: (row?.historical ?? 0) / (history / 7), actualOrders: row?.actual ?? 0,
    timeProfileOrders: row?.historical ?? 0, ordersAfterAsOfTime: row?.after ?? 0 });
}

export async function loadPlanningDataset(sql: TransactionSql, history: number, now: Date) {
  const today = getDateKey(now);
  const from = addCalendarDays(today, -history);
  const result = await loadPlanningInputs(sql, from, today);
  const remainingTodayFactor = await loadRemainingTodayFactor(sql, history, from, today, now);
  const futureDates = Array.from({ length: 366 }, (_, index) => addCalendarDays(today, index));
  const preorderResult = await loadConfirmedPlanningPreorders(sql, now, addCalendarDays(today, futureDates.length));
  const productionRecipes = await loadProductionRecipes(sql);
  return {
    ingredients: result.ingredients, recipes: result.recipes,
    sales: aggregatePlanningSales(resolvePlanningSales(result)),
    preorders: resolvePreorders(preorderResult.rows, result, futureDates), reservationCoverageAvailable: preorderResult.available,
    productionRecipes, remainingTodayFactor,
    weekdaySamples: Array<number>(7).fill(history / 7), futureDates,
    futureWeekdays: futureDates.map((date) => new Date(`${date}T12:00:00Z`).getUTCDay()),
    from, through: addCalendarDays(today, -1), today,
    averageOrders: (result.counts?.sales ?? 0) / history, activeDays: result.counts?.active_days ?? 0
  };
}

export type PlanningDataset = Awaited<ReturnType<typeof loadPlanningDataset>>;

export async function getForecastPlanningData(scope: AnalyticsScope, now = new Date()): Promise<PlanningDataset> {
  if (scope.locationIds !== null || !["owner", "admin"].includes(scope.role)) throw new Error("planning_requires_unrestricted_stock_scope");
  return getPostgresSql().begin(async (sql) => {
    await sql.unsafe("set transaction isolation level repeatable read, read only");
    await sql.unsafe("set local statement_timeout = '12s'");
    await sql.unsafe("set local jit = off");
    return loadPlanningDataset(sql, 28, now);
  });
}

export async function getPurchasePlanning(options: PlanningOptions, now = new Date()) {
  const scope = await getAnalyticsScope();
  // Stock is currently one shared pool, not a per-location ledger.
  if (scope.locationIds !== null) throw new Error("planning_requires_unrestricted_stock_scope");
  const result = await getPostgresSql().begin(async (sql) => {
    await sql.unsafe("set transaction isolation level repeatable read, read only");
    await sql.unsafe("set local statement_timeout = '12s'");
    await sql.unsafe("set local jit = off");
    const dataset = await loadPlanningDataset(sql, options.history, now);
    let futureFactors = dataset.futureDates.map((_, index) => index === 0 ? dataset.remainingTodayFactor : 1);
    let scenarioAvailable = dataset.activeDays > 0;
    if (options.forecastBasis === "goal") {
      const { loadForecastData } = await import("./forecast");
      const model = calculateForecast(await loadForecastData(sql, now), options.forecastTarget ?? null);
      scenarioAvailable = model.requiredRemainingRevenue !== null && model.goalDistributable;
      if (scenarioAvailable) futureFactors = forecastDemandFactors(model, dataset.futureDates, "goal");
    }
    return { dataset, futureFactors, scenarioAvailable };
  });
  const { dataset, futureFactors, scenarioAvailable } = result;
  return { ...buildPurchasePlan({ ...dataset, ...options, futureFactors }),
    from: dataset.from, through: dataset.through, today: dataset.today, options, scenarioAvailable,
    reservationCoverageAvailable: dataset.reservationCoverageAvailable,
    averageOrders: dataset.averageOrders, activeDays: dataset.activeDays };
}
