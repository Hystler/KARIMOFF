import "server-only";

import { getPostgresSql } from "@/lib/postgres/server";
import { buildItemWhere, buildSalesWhere } from "./query";
import type { AnalyticsFilters, AnalyticsRange, AnalyticsScope } from "./types";

export type FulfillmentRow = { method: "pickup" | "delivery" | "unknown"; sales: number };

export async function getFulfillmentOverview({ filters, range, scope }: {
  filters: AnalyticsFilters; range: AnalyticsRange; scope: AnalyticsScope;
}): Promise<FulfillmentRow[]> {
  const sales = buildSalesWhere(filters, range, scope, { includedOnly: true, alias: "s", includeItemFilters: false });
  const items = buildItemWhere(filters, { alias: "i", offset: sales.values.length });
  const itemCondition = items.values.length ? `and exists (
    select 1 from public.analytics_sale_items i where i.sale_id = s.sale_id and ${items.text}
  )` : "";
  return getPostgresSql().unsafe<FulfillmentRow[]>(`
    select case when o.delivery_type in ('pickup', 'delivery') then o.delivery_type else 'unknown' end as method,
      count(*)::int as sales
    from public.canonical_analytics_sales s
    left join public.orders o on s.sale_id = 'web:' || o.id::text
    where ${sales.text} and s.sale_count_eligible ${itemCondition}
    group by 1 order by sales desc
  `, [...sales.values, ...items.values] as never[]);
}
