import "server-only";
import { getPostgresSql } from "@/lib/postgres/server";
import { getSaleFoodCostSql } from "./sale-food-cost";
import { buildSalesWhere } from "./query";
import { countAnalyticsCalendarDays } from "./periods";
import type { ReportInput } from "./workspace";
import type { MenuRow } from "./menu-math";

export async function loadMenu(input: ReportInput) {
  const { filters, range, scope } = input;
  const where = buildSalesWhere(filters, range, scope, {
    includedOnly: true,
    alias: "s",
    includeItemFilters: false
  });
  const costs = getSaleFoodCostSql(filters.foodCostBasis);
  const days = countAnalyticsCalendarDays(range);
  const bucket = days > 126 ? "month" : days > 16 ? "week" : "day";
  // A receipt contributes once to each pair even if both dishes occur on multiple lines.
  const rows = await getPostgresSql().unsafe<MenuRow[]>(
    `
    with ${costs.cte}, detail as materialized (
      select i.sale_id,coalesce(i.product_id::text,i.source||':'||coalesce(i.source_product_id,i.external_source_id,i.sale_item_id::text)) as key,
        i.product_id, i.product_name as name, coalesce(nullif(i.category,''),'Без категории') as category,
        date_trunc('${bucket}', s.analytics_at at time zone 'Europe/Moscow')::date as stamp,
        i.net_revenue as revenue, i.net_quantity * product_cost.unit_food_cost as cost,
        product_cost.is_complete as covered,product_cost.cost_basis as basis,
        case when i.operation_type='sale' and s.sale_count_eligible then i.quantity else 0 end as sold,
        case when k.ready_at>k.cooking_started_at and k.ready_at<=k.cooking_started_at+interval '8 hours'
          then extract(epoch from k.ready_at-k.cooking_started_at)/60 end as minutes
      from public.analytics_sale_items i join public.canonical_analytics_sales s on s.sale_id=i.sale_id
      ${costs.join}
      left join public.order_item_kitchen_state k on i.source='web' and k.order_item_id=i.source_record_id
      where ${where.text}
    ), receipts as materialized (
      select distinct sale_id, key from detail where sold>0
    ), pair_counts as (
      select a.key,b.key as other,count(*) as n from receipts a join receipts b using(sale_id)
      where a.key<>b.key group by a.key,b.key having count(*)>=2
    ), buckets as (
      select key,stamp,sum(sold) as units,
        (sum(revenue) filter (where sold>0)/nullif(sum(sold),0))::float8 as price,
        case when bool_and(coalesce(covered,false)) filter(where sold>0)
          then (sum(cost) filter(where sold>0)/nullif(sum(sold),0))::float8 end as unit_cost
      from detail group by key,stamp
    ), history as (
      select key,jsonb_agg(jsonb_build_object('date',stamp,'sold',units,'price',price,'cost',unit_cost) order by stamp) as trend
      from buckets group by key
    ), totals as materialized (
      select key,max(name) as name,max(category) as category,sum(sold)::float8 as sold,
        count(distinct sale_id) filter(where sold>0)::int as orders,
        sum(revenue)::float8 as revenue, sum(revenue) filter(where sold>0)::float8 as "saleRevenue",
        case when bool_and(coalesce(covered,false)) then (sum(revenue)-sum(cost))::float8 end as profit,
        case when bool_and(coalesce(covered,false)) filter(where sold>0)
          then (sum(revenue-cost) filter(where sold>0)/nullif(sum(sold),0))::float8 end as "unitProfit",
        bool_or(basis='estimate') as estimated,
        (percentile_cont(0.5) within group(order by minutes) filter(where sold>0))::float8 as minutes,
        count(minutes) filter(where sold>0)::int as timed
      from detail group by key
    )
    select t.*, h.trend, coalesce(p.pairs,'[]'::jsonb) as pairs from totals t join history h using(key)
    left join lateral (
      select jsonb_agg(jsonb_build_object('name',x.name,'orders',x.n) order by x.n desc,x.name) as pairs
      from (select u.name, pc.n from pair_counts pc join totals u on u.key=pc.other where pc.key=t.key
        order by pc.n desc,u.name limit 4) x
    ) p on true
    order by t.profit desc nulls last,t.name
  `,
    where.values as never[]
  );
  return { rows, bucket };
}
