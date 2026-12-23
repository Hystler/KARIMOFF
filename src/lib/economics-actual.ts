import "server-only";

import { getPostgresSql } from "@/lib/postgres/server";
import { buildSalesWhere } from "@/lib/analytics/query";
import { getSaleFoodCostSql, type FoodCostBasis } from "@/lib/analytics/sale-food-cost";
import { foodCostCoveragePercent } from "@/lib/analytics/metrics";
import type { AnalyticsFilters, AnalyticsRange, AnalyticsScope } from "@/lib/analytics/types";

type RevenueRow = {
  revenue: string | number;
  pos_revenue: string | number;
  web_revenue: string | number;
  sales: string | number;
};

type CostRow = {
  covered_revenue: string | number;
  covered_absolute_revenue: string | number;
  historical_absolute_revenue: string | number;
  estimated_absolute_revenue: string | number;
  pos_covered_revenue: string | number;
  web_covered_revenue: string | number;
  food_cost: string | number;
  total_item_revenue: string | number;
};

export type ActualManagementResult = {
  coveredRevenue: number;
  foodCost: number;
  foodCostBasis: FoodCostBasis;
  foodCostCoveragePercent: number;
  historicalCostCoveragePercent: number;
  estimatedCostCoveragePercent: number;
  grossProfit: number;
  otherCoveredRevenue: number;
  posCoveredRevenue: number;
  posRevenue: number;
  revenue: number;
  sales: number;
  uncoveredRevenue: number;
  webCoveredRevenue: number;
  webRevenue: number;
};

function number(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function getActualManagementResult(params: {
  filters: AnalyticsFilters;
  range: AnalyticsRange;
  scope: AnalyticsScope;
}): Promise<ActualManagementResult> {
  const where = buildSalesWhere(params.filters, params.range, params.scope, {
    alias: "s",
    includedOnly: true,
    includeItemFilters: false
  });
  const sql = getPostgresSql();
  const foodCostBasis = params.filters.foodCostBasis ?? "historical";
  const valuation = getSaleFoodCostSql(foodCostBasis);
  const [revenueRows, costRows] = await Promise.all([
    sql.unsafe<RevenueRow[]>(`
      select
        coalesce(sum(s.net_revenue), 0)::numeric as revenue,
        coalesce(sum(s.net_revenue) filter (where s.source = 'pos_evotor'), 0)::numeric as pos_revenue,
        coalesce(sum(s.net_revenue) filter (where s.source = 'web'), 0)::numeric as web_revenue,
        count(*) filter (where s.sale_count_eligible)::integer as sales
      from public.canonical_analytics_sales s
      where ${where.text}
    `, where.values as never[]),
    sql.unsafe<CostRow[]>(`
      with ${valuation.cte}
      select
        coalesce(sum(i.net_revenue) filter (
          where coalesce(product_cost.is_complete, false)
        ), 0)::numeric as covered_revenue,
        coalesce(sum(abs(i.net_revenue)) filter (
          where coalesce(product_cost.is_complete, false)
        ), 0)::numeric as covered_absolute_revenue,
        coalesce(sum(abs(i.net_revenue)) filter (
          where product_cost.cost_basis = 'historical'
        ), 0)::numeric as historical_absolute_revenue,
        coalesce(sum(abs(i.net_revenue)) filter (
          where product_cost.cost_basis = 'estimate'
        ), 0)::numeric as estimated_absolute_revenue,
        coalesce(sum(i.net_revenue) filter (
          where s.source = 'pos_evotor'
            and coalesce(product_cost.is_complete, false)
        ), 0)::numeric as pos_covered_revenue,
        coalesce(sum(i.net_revenue) filter (
          where s.source = 'web'
            and coalesce(product_cost.is_complete, false)
        ), 0)::numeric as web_covered_revenue,
        coalesce(sum(i.net_quantity * product_cost.unit_food_cost) filter (
          where coalesce(product_cost.is_complete, false)
        ), 0)::numeric as food_cost,
        coalesce(sum(abs(i.net_revenue)), 0)::numeric as total_item_revenue
      from public.analytics_sale_items i
      join public.canonical_analytics_sales s on s.sale_id = i.sale_id
      ${valuation.join}
      where ${where.text}
    `, where.values as never[])
  ]);
  const revenue = number(revenueRows[0]?.revenue);
  const coveredRevenue = number(costRows[0]?.covered_revenue);
  const posCoveredRevenue = number(costRows[0]?.pos_covered_revenue);
  const webCoveredRevenue = number(costRows[0]?.web_covered_revenue);
  const totalItemRevenue = number(costRows[0]?.total_item_revenue);
  const coveredAbsoluteRevenue = number(costRows[0]?.covered_absolute_revenue);
  const foodCost = number(costRows[0]?.food_cost);

  return {
    coveredRevenue,
    foodCost,
    foodCostBasis,
    foodCostCoveragePercent: foodCostCoveragePercent(coveredAbsoluteRevenue, totalItemRevenue),
    historicalCostCoveragePercent: foodCostCoveragePercent(number(costRows[0]?.historical_absolute_revenue), totalItemRevenue),
    estimatedCostCoveragePercent: foodCostCoveragePercent(number(costRows[0]?.estimated_absolute_revenue), totalItemRevenue),
    grossProfit: coveredRevenue - foodCost,
    otherCoveredRevenue: coveredRevenue - posCoveredRevenue - webCoveredRevenue,
    posCoveredRevenue,
    posRevenue: number(revenueRows[0]?.pos_revenue),
    revenue,
    sales: number(revenueRows[0]?.sales),
    uncoveredRevenue: Math.max(0, totalItemRevenue - coveredAbsoluteRevenue),
    webCoveredRevenue,
    webRevenue: number(revenueRows[0]?.web_revenue)
  };
}
