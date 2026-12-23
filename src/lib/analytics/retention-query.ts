import { buildSalesWhere } from "./query";
import type { AnalyticsFilters, AnalyticsRange, AnalyticsScope } from "./types";

export type RetentionRate = { days: number; eligible: number; returned: number };
export type RetentionStep = { order: number; reached: number; eligible: number; returned: number };
export type RetentionPreference = { key: string; name: string; customers: number; units: number };
export type RetentionDiscount = { group: "discount" | "full" | "unknown"; eligible: number; returned: number };
export type RetentionDashboard = {
  summary: { knownGuests: number; activeGuests: number; firstTimeGuests: number; returningGuests: number;
    repeatGuests: number; lifetimeValue: number | null; repeatLifetimeValue: number | null;
    oneOrderLifetimeValue: number | null; historyStart: string | null; asOf: string };
  rates: RetentionRate[];
  cohorts: Array<{ month: string; acquired: number; rates: RetentionRate[] }>;
  steps: RetentionStep[];
  preferences: { new: RetentionPreference[]; loyal: RetentionPreference[] };
  risk: { guests: number; revenue: number; sleeping: number; singleLapsed: number };
  discounts: { matureFirstPurchases: number; knownFirstPurchases: number; groups: RetentionDiscount[];
    periodIdentifiedOrders: number; periodDiscountKnownOrders: number; discountedOrders: number; discountedRepeatOrders: number;
    fullPriceOrders: number; fullPriceRepeatOrders: number };
};

export function buildRetentionQuery({ filters, range, scope, now = new Date() }: {
  filters: AnalyticsFilters; range: AnalyticsRange; scope: AnalyticsScope; now?: Date;
}) {
  const cutoff = new Date(Math.min(range.to.getTime(), now.getTime()));
  const historyRange: AnalyticsRange = { ...range, from: new Date("2000-01-01T00:00:00Z"), fromDateKey: "2000-01-01", to: cutoff };
  const where = buildSalesWhere(filters, historyRange, scope, { alias: "s", includedOnly: true });
  const from = `$${where.values.length + 1}::timestamptz`;
  const asOf = `$${where.values.length + 2}::timestamptz`;
  const timezone = `$${where.values.length + 3}::text`;
  return {
    values: [...where.values, range.from.toISOString(), cutoff.toISOString(), range.timezone],
    text: `
      with history as materialized (
        select s.sale_id, s.customer_id, s.analytics_at, s.net_revenue,
          case when s.discount_data_available then s.discount_amount else matched_receipt.discount end as discount_amount,
          (s.discount_data_available or matched_receipt.discount is not null) as discount_data_available
        from public.canonical_analytics_sales s
        left join public.evotor_receipts matched_receipt
          on matched_receipt.id = (s.source_metadata->>'reconciled_evotor_receipt_id')::uuid and matched_receipt.receipt_type='sale'
        where ${where.text} and s.sale_count_eligible and s.customer_id is not null
      ), ordered as materialized (
        select *, row_number() over(partition by customer_id order by analytics_at, sale_id) as order_no,
          lead(analytics_at) over(partition by customer_id order by analytics_at, sale_id) as next_at
        from history
      ), profiles as materialized (
        select customer_id, count(*) as orders, sum(net_revenue) as lifetime_revenue,
          min(analytics_at) as first_at, max(analytics_at) as last_at,
          min(analytics_at) filter(where order_no=2) as second_at,
          bool_or(discount_data_available) filter(where order_no=1) as first_discount_known,
          max(discount_amount) filter(where order_no=1) as first_discount,
          floor(extract(epoch from (${asOf} - max(analytics_at))) / 86400)::integer as recency_days
        from ordered group by customer_id
      ), horizons(days) as (values (7),(30),(60),(90)),
      return_rates as (
        select h.days, count(p.customer_id) filter(where p.first_at + h.days * interval '24 hours' < ${asOf}) as eligible,
          count(p.customer_id) filter(where p.first_at + h.days * interval '24 hours' < ${asOf}
            and p.second_at <= p.first_at + h.days * interval '24 hours') as returned
        from horizons h left join profiles p on true group by h.days
      ), acquisition as (
        select date_trunc('month', p.first_at at time zone ${timezone})::date as month, p.*
        from profiles p
        where p.first_at >= (date_trunc('month', (${asOf} - interval '1 microsecond') at time zone ${timezone}) - interval '5 months') at time zone ${timezone}
      ), monthly_rates as (
        select p.month, h.days, count(*) as acquired,
          count(*) filter(where p.first_at + h.days * interval '24 hours' < ${asOf}) as eligible,
          count(*) filter(where p.first_at + h.days * interval '24 hours' < ${asOf}
            and p.second_at <= p.first_at + h.days * interval '24 hours') as returned
        from acquisition p cross join horizons h group by p.month,h.days
      ), cohorts as (
        select month, max(acquired) as acquired,
          jsonb_agg(jsonb_build_object('days',days,'eligible',eligible,'returned',returned) order by days) as rates
        from monthly_rates group by month
      ), stages(order_no) as (values (1),(2),(3),(4),(5)),
      order_steps as (
        select stage.order_no, count(o.customer_id) as reached,
          count(o.customer_id) filter(where o.analytics_at + interval '720 hours' < ${asOf}) as eligible,
          count(o.customer_id) filter(where o.analytics_at + interval '720 hours' < ${asOf}
            and o.next_at <= o.analytics_at + interval '720 hours') as returned
        from stages stage left join ordered o on o.order_no=stage.order_no group by stage.order_no
      ), preferences as (
        select case when o.order_no=1 then 'new' else 'loyal' end as guest_group,
          coalesce(i.product_id::text, i.source || ':' || coalesce(i.source_product_id, i.external_source_id)) as product_key,
          max(i.product_name) as product_name, count(distinct o.customer_id) as customers, sum(i.net_quantity) as units
        from ordered o join public.analytics_sale_items i on i.sale_id=o.sale_id
        where o.analytics_at >= ${from} and (o.order_no=1 or o.order_no>=5)
          and i.operation_type='sale' and i.net_quantity>0
        group by 1, 2
      ), ranked_dishes as (
        select *, row_number() over(partition by guest_group order by customers desc, units desc, product_key) as ranking
        from preferences
      ), mature_firsts as (
        select *, case when not coalesce(first_discount_known,false) or first_discount is null or first_discount<0 then 'unknown'
          when first_discount>0 then 'discount' else 'full' end as discount_group
        from profiles where first_at + interval '720 hours' < ${asOf}
      ), discount_groups(name) as (values ('discount'), ('full'), ('unknown')),
      discount_returns as (
        select d.name, count(p.customer_id) as eligible,
          count(p.customer_id) filter(where p.second_at <= p.first_at + interval '720 hours') as returned
        from discount_groups d left join mature_firsts p on p.discount_group=d.name group by d.name
      )
      select jsonb_build_object(
        'summary', (select jsonb_build_object(
          'knownGuests',count(*), 'activeGuests',count(*) filter(where last_at >= ${from}),
          'firstTimeGuests',count(*) filter(where first_at >= ${from}),
          'returningGuests',count(*) filter(where first_at < ${from} and last_at >= ${from}),
          'repeatGuests',count(*) filter(where orders>=2), 'lifetimeValue',avg(lifetime_revenue),
          'repeatLifetimeValue',avg(lifetime_revenue) filter(where orders>=2),
          'oneOrderLifetimeValue',avg(lifetime_revenue) filter(where orders=1),
          'historyStart',min(first_at), 'asOf',${asOf}) from profiles),
        'rates', (select jsonb_agg(jsonb_build_object('days',days,'eligible',eligible,'returned',returned) order by days) from return_rates),
        'cohorts', coalesce((select jsonb_agg(jsonb_build_object('month',month,'acquired',acquired,'rates',rates) order by month desc) from cohorts), '[]'::jsonb),
        'steps', (select jsonb_agg(jsonb_build_object('order',order_no,'reached',reached,'eligible',eligible,'returned',returned) order by order_no) from order_steps),
        'preferences', jsonb_build_object(
          'new', coalesce((select jsonb_agg(jsonb_build_object('key',product_key,'name',product_name,'customers',customers,'units',units) order by ranking)
            from ranked_dishes where guest_group='new' and ranking<=7), '[]'::jsonb),
          'loyal', coalesce((select jsonb_agg(jsonb_build_object('key',product_key,'name',product_name,'customers',customers,'units',units) order by ranking)
            from ranked_dishes where guest_group='loyal' and ranking<=7), '[]'::jsonb)),
        'risk', (select jsonb_build_object(
          'guests',count(*) filter(where orders>=2 and recency_days between 61 and 120),
          'revenue',coalesce(sum(lifetime_revenue) filter(where orders>=2 and recency_days between 61 and 120),0),
          'sleeping',count(*) filter(where orders>=2 and recency_days>120),
          'singleLapsed',count(*) filter(where orders=1 and recency_days>30)) from profiles),
        'discounts', (
          select jsonb_build_object('matureFirstPurchases',(select count(*) from mature_firsts),
            'knownFirstPurchases',(select count(*) from mature_firsts where discount_group<>'unknown'),
            'groups',(select jsonb_agg(jsonb_build_object('group',name,'eligible',eligible,'returned',returned)) from discount_returns),
            'periodIdentifiedOrders',count(*),
            'periodDiscountKnownOrders',count(*) filter(where discount_data_available and discount_amount>=0),
            'discountedOrders',count(*) filter(where discount_data_available and discount_amount>0),
            'discountedRepeatOrders',count(*) filter(where discount_data_available and discount_amount>0 and order_no>=2),
            'fullPriceOrders',count(*) filter(where discount_data_available and discount_amount=0),
            'fullPriceRepeatOrders',count(*) filter(where discount_data_available and discount_amount=0 and order_no>=2))
          from ordered where analytics_at >= ${from}
        )
      ) as data
    `
  };
}
