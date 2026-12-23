import "server-only";
import { getPostgresSql } from "@/lib/postgres/server";
import { getAdminEconomicsSettings } from "@/lib/economics";
import { createManagementExpenseDefaults } from "@/lib/management-result";
import { buildSalesWhere, locationProjection } from "./query";
import { getSaleFoodCostSql } from "./sale-food-cost";
import { countAnalyticsCalendarDays } from "./periods";
import type { AnalyticsChannel } from "./types";
import type { ReportInput } from "./workspace";
import { summarizeTrade } from "./trade-math";

export type ChannelLedger = {
  channel: AnalyticsChannel;
  sales: number;
  deliveries: number;
  deliveryFees: number;
  revenue: number;
  itemRevenue: number;
  covered: number;
  cost: number;
  payments: number;
  returned: number;
  refunds: number;
  discounts: number;
  discountKnown: number;
  discounted: number;
  turnover: number;
  estimated: number;
  costed: number;
  missing: number;
};

// Aggregate lines before joining payments and operations. A mixed receipt and its fee count only once.
type LocatedLedger = ChannelLedger & { locationId: string; locationName: string };
export function loadTrade(input: ReportInput, byLocation: true): Promise<LocatedLedger[]>;
export function loadTrade(input: ReportInput): Promise<ChannelLedger[]>;
export async function loadTrade(input: ReportInput, byLocation = false) {
  const { filters, range, scope } = input;
  const where = buildSalesWhere(filters, range, scope, {
    alias: "s",
    includedOnly: true,
    includeItemFilters: false
  });
  const cost = getSaleFoodCostSql(filters.foodCostBasis);
  const point = locationProjection("s");
  return await getPostgresSql().unsafe<LocatedLedger[]>(
    `
    with ${cost.cte}, picked as materialized (
      select s.sale_id, s.source_record_id, s.source, s.sale_count_eligible, s.payment_method,
        s.refund_amount, s.net_revenue,s.discount_amount, s.discount_data_available, s.analytics_at
        ${byLocation ? `, ${point.id} as "locationId", ${point.name} as "locationName"` : ""}
      from public.canonical_analytics_sales s where ${where.text}
    ), items as (
      select i.sale_id, sum(i.net_revenue) as amount,
        sum(i.net_revenue) filter (where product_cost.is_complete) as covered,
        sum(i.net_quantity * product_cost.unit_food_cost) filter (where product_cost.is_complete) as cost,
        sum(abs(i.net_revenue)) as turnover,
        sum(abs(i.net_revenue)) filter (where product_cost.cost_basis='estimate') as estimated,
        sum(abs(i.net_revenue)) filter (where product_cost.is_complete) as costed,
        count(*) filter (where not coalesce(product_cost.is_complete,false)) as missing
      from public.analytics_sale_items i join picked s on s.sale_id=i.sale_id
      ${cost.join}
      group by i.sale_id
    )
    select s.source as channel, ${byLocation ? 's."locationId", s."locationName",' : ""} count(*) filter(where s.sale_count_eligible)::int as sales,
      count(*) filter(where s.sale_count_eligible and o.delivery_type='delivery')::int as deliveries,
      coalesce(sum(least(o.delivery_fee,greatest(0,s.net_revenue-i.amount))) filter(where s.sale_count_eligible and o.delivery_type='delivery'),0)::float8 as "deliveryFees",
      sum(s.net_revenue)::float8 as revenue,
      coalesce(sum(i.amount),0)::float8 as "itemRevenue",
      coalesce(sum(i.covered),0)::float8 as covered, coalesce(sum(i.cost),0)::float8 as cost,
      coalesce(sum(i.turnover),0)::float8 as turnover, coalesce(sum(i.estimated),0)::float8 as estimated,
      coalesce(sum(i.costed),0)::float8 as costed, sum(coalesce(i.missing,1))::int as missing,
      coalesce(sum(s.net_revenue) filter(where s.payment_method in ('bank_card','card','electron','online_acquiring','yookassa')),0)::float8 as payments,
      count(*) filter(where s.refund_amount>0)::int as returned,
      coalesce(sum(s.refund_amount),0)::float8 as refunds,
      coalesce(sum(s.discount_amount) filter(where s.discount_data_available and s.sale_count_eligible),0)::float8 as discounts,
      count(*) filter(where s.sale_count_eligible and s.discount_data_available)::int as "discountKnown",
      count(*) filter(where s.sale_count_eligible and s.discount_amount>0 and s.discount_data_available)::int as discounted
    from picked s left join items i using(sale_id)
    left join public.orders o on o.id=s.source_record_id and s.sale_id='web:'||o.id::text
    group by s.source ${byLocation ? ', s."locationId", s."locationName"' : ""} order by revenue desc
  `,
    where.values as never[]
  );
}

export async function financialInputs(input: ReportInput) {
  const shared = !input.filters.location && input.scope.locationIds === null;
  const [channels, economics] = await Promise.all([
    loadTrade(input),
    shared ? getAdminEconomicsSettings() : null
  ]);
  const days = countAnalyticsCalendarDays(input.range);
  const configured = economics && !economics.error && !economics.notConfigured;
  const expenses = configured ? createManagementExpenseDefaults(economics.settings, days) : null;
  return { channels, days, totals: summarizeTrade(channels), expenses, shared };
}
export type FinancialInputs = Awaited<ReturnType<typeof financialInputs>>;
