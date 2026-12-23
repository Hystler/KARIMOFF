import "server-only";

import type { TransactionSql } from "postgres";
import { getPostgresSql } from "@/lib/postgres/server";
import { isMaintenanceMode } from "@/lib/maintenance";
import { isStagingUiMode } from "@/lib/staging-ui-mode";
import { analyticsCategorySql } from "./categories";
import { getSaleFoodCostSql } from "./sale-food-cost";
import { forecastCalendar, type ForecastCategoryObservation, type ForecastChannelObservation, type ForecastData, type ForecastDayObservation, type ForecastEconomics } from "./forecast-math";
import { startOfZonedDay } from "./periods";
import type { AnalyticsScope } from "./types";

const canonicalWindow = `s.analytics_included and s.analytics_at >= $1::timestamptz and s.analytics_at < $2::timestamptz`;

export const FORECAST_SALES_SQL = `
  with scoped_sales as materialized (
    select s.sale_id, s.source, s.analytics_at, s.net_revenue, s.gross_amount, s.discount_amount, s.sale_count_eligible
    from public.canonical_analytics_sales s where ${canonicalWindow}
  ), item_sales as materialized (
    select distinct i.sale_id from public.analytics_sale_items i
    join scoped_sales s on s.sale_id = i.sale_id
  )
  select (s.analytics_at at time zone 'Europe/Moscow')::date::text as date,
    s.source as id,
    coalesce(sum(s.net_revenue), 0)::float8 as revenue,
    coalesce(sum(s.gross_amount - s.discount_amount) filter (where s.sale_count_eligible), 0)::float8 as "saleRevenue",
    count(*) filter (where s.sale_count_eligible)::int as orders,
    count(*) filter (where s.sale_count_eligible and s.source = 'pos_evotor')::int as receipts,
    count(*) filter (where s.sale_count_eligible and
      (s.analytics_at at time zone 'Europe/Moscow')::time >= ($2::timestamptz at time zone 'Europe/Moscow')::time)::int as "ordersAfterAsOfTime",
    coalesce(sum(s.net_revenue) filter (where item_sales.sale_id is null), 0)::float8 as "revenueWithoutItems"
  from scoped_sales s left join item_sales on item_sales.sale_id = s.sale_id
  group by 1, 2 order by 1, 2
`;

export function forecastItemSql() {
  const category = analyticsCategorySql("i");
  const cost = getSaleFoodCostSql("historical");
  return `
    with ${cost.cte}
    select (s.analytics_at at time zone 'Europe/Moscow')::date::text as date,
      coalesce(${category}, 'Без категории') as name,
      coalesce(sum(i.net_revenue), 0)::float8 as revenue,
      coalesce(sum(i.net_quantity), 0)::float8 as quantity,
      coalesce(sum(i.quantity) filter (where s.sale_count_eligible and i.operation_type = 'sale'), 0)::float8 as "soldQuantity",
      coalesce(sum(i.gross_amount - i.discount_amount) filter (where s.sale_count_eligible and i.operation_type = 'sale'), 0)::float8 as "saleRevenue",
      coalesce(sum(i.net_quantity * product_cost.unit_food_cost) filter (where product_cost.cost_basis = 'historical'), 0)::float8 as "historicalFoodCost",
      coalesce(sum(i.net_quantity * product_cost.unit_food_cost) filter (where product_cost.cost_basis = 'estimate'), 0)::float8 as "estimatedFoodCost",
      coalesce(sum(i.net_revenue) filter (where product_cost.cost_basis not in ('historical', 'estimate')), 0)::float8 as "uncoveredItemRevenue",
      coalesce(sum(abs(i.net_revenue)) filter (where product_cost.cost_basis = 'historical'), 0)::float8 as "historicalItemRevenueAbs",
      coalesce(sum(abs(i.net_revenue)) filter (where product_cost.cost_basis = 'estimate'), 0)::float8 as "estimatedItemRevenueAbs",
      coalesce(sum(abs(i.net_revenue)), 0)::float8 as "totalItemRevenueAbs"
    from public.canonical_analytics_sales s
    join public.analytics_sale_items i on i.sale_id = s.sale_id
    ${cost.join}
    where ${canonicalWindow}
    group by 1, 2 order by 1, 2
  `;
}

type SaleRow = ForecastChannelObservation & { date: string; revenueWithoutItems: number };
type ItemRow = Omit<ForecastCategoryObservation, "id"> & Pick<ForecastDayObservation,
  "historicalFoodCost" | "estimatedFoodCost" | "uncoveredItemRevenue" | "historicalItemRevenueAbs" | "estimatedItemRevenueAbs" | "totalItemRevenueAbs"> & { date: string };

type EconomicsRow = {
  foodCostPercent: number; acquiringPercent: number; taxPercent: number; miscPercent: number;
  rent: number; payroll: number; utilities: number; marketing: number; other: number;
};

function asEconomics(row: EconomicsRow | undefined): ForecastEconomics | null {
  if (!row || Object.values(row).some((value) => !Number.isFinite(value) || value < 0)) return null;
  const { foodCostPercent, acquiringPercent, taxPercent, miscPercent, rent, payroll, utilities, marketing, other } = row;
  if ([foodCostPercent, acquiringPercent, taxPercent, miscPercent].some((value) => value > 100)) return null;
  return { foodCostPercent, acquiringPercent, taxPercent, miscPercent, expenses: { rent, payroll, utilities, marketing, other } };
}

function groupDays(sales: SaleRow[], items: ItemRow[]): ForecastDayObservation[] {
  const byDate = new Map<string, ForecastDayObservation>();
  const dayFor = (date: string) => {
    const existing = byDate.get(date);
    if (existing) return existing;
    const day: ForecastDayObservation = {
      date, channels: [], categories: [], historicalFoodCost: 0, estimatedFoodCost: 0,
      uncoveredItemRevenue: 0, revenueWithoutItems: 0, historicalItemRevenueAbs: 0, estimatedItemRevenueAbs: 0, totalItemRevenueAbs: 0
    };
    byDate.set(date, day);
    return day;
  };
  for (const { date, revenueWithoutItems, ...sale } of sales) {
    const day = dayFor(date);
    day.channels.push(sale);
    day.revenueWithoutItems += revenueWithoutItems;
  }
  for (const row of items) {
    const day = dayFor(row.date);
    day.categories.push({ id: `category:${row.name}`, name: row.name, revenue: row.revenue, quantity: row.quantity, soldQuantity: row.soldQuantity, saleRevenue: row.saleRevenue });
    day.historicalFoodCost += row.historicalFoodCost;
    day.estimatedFoodCost += row.estimatedFoodCost;
    day.uncoveredItemRevenue += row.uncoveredItemRevenue;
    day.historicalItemRevenueAbs += row.historicalItemRevenueAbs;
    day.estimatedItemRevenueAbs += row.estimatedItemRevenueAbs;
    day.totalItemRevenueAbs += row.totalItemRevenueAbs;
  }
  for (const day of byDate.values()) {
    const difference = day.channels.reduce((sum, row) => sum + row.revenue, 0) - day.categories.reduce((sum, row) => sum + row.revenue, 0);
    if (Math.abs(difference) >= 0.005) {
      day.categories.push({ id: "other:revenue", name: "Доставка и прочие корректировки", revenue: difference, quantity: 0, soldQuantity: 0, saleRevenue: 0 });
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export async function loadForecastData(sql: TransactionSql, now = new Date()): Promise<ForecastData> {
  const dates = forecastCalendar(now);
  const params = [startOfZonedDay(dates.planHistoryFrom).toISOString(), now.toISOString()];
  const sales = await sql.unsafe<SaleRow[]>(FORECAST_SALES_SQL, params);
  const items = await sql.unsafe<ItemRow[]>(forecastItemSql(), params);
  const [settings] = await sql<EconomicsRow[]>`
    select food_cost_percent::float8 as "foodCostPercent", acquiring_percent::float8 as "acquiringPercent",
      tax_percent::float8 as "taxPercent", misc_percent::float8 as "miscPercent", rent::float8, payroll::float8,
      utilities::float8, marketing::float8, other_expenses::float8 as other
    from public.economics_settings where id = 'main'
  `;
  const [relation] = await sql<{ exists: boolean }[]>`select to_regclass('public.analytics_profit_goals') is not null as exists`;
  const goalStorageAvailable = Boolean(relation?.exists);
  const goals = goalStorageAvailable ? await sql<{ target: number; updatedAt: Date }[]>`
    select target_profit::float8 as target, updated_at as "updatedAt" from public.analytics_profit_goals where month_start = ${dates.monthStart}::date
  ` : [];
  return {
    ...dates, days: groupDays(sales, items), economics: asEconomics(settings),
    savedGoal: goals[0]?.target ?? null, goalUpdatedAt: goals[0]?.updatedAt.toISOString() ?? null, goalStorageAvailable,
    canSaveGoal: goalStorageAvailable && !isStagingUiMode() && !isMaintenanceMode()
  };
}

export async function getForecastData(scope: AnalyticsScope, now = new Date()): Promise<ForecastData> {
  if (scope.locationIds !== null || !["owner", "admin"].includes(scope.role)) throw new Error("forecast_requires_unrestricted_scope");
  return getPostgresSql().begin(async (sql) => {
    await sql.unsafe("set transaction isolation level repeatable read, read only");
    await sql.unsafe("set local statement_timeout = '12s'");
    await sql.unsafe("set local jit = off");
    return loadForecastData(sql, now);
  });
}
