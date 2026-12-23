import "server-only";
import { getPostgresSql } from "@/lib/postgres/server";
import { buildSalesWhere } from "./query";
import { financialInputs } from "./trade";
import type { ReportInput } from "./workspace";
import { loadExposure } from "./exposure";

type StockLoss = {
  name: string;
  kind: string;
  reason: string;
  unit: string;
  quantity: number;
  value: number | null;
  estimated: boolean;
};
type PricePoint = { id: string; unit: string; before: number; after: number };
type Pause = { name: string; since: string; hours: number; potential: number | null; samples: number };
type Variance = {
  name: string;
  unit: string;
  expected: number;
  actual: number;
  excess: number;
  shortage: number;
  orders: number;
};
type ReceiptGroup = { name: string; discounts: number; refunds: number; count: number };
type Cause = { name: string; amount: number };

async function stockRows({ range }: ReportInput) {
  const sql = getPostgresSql();
  return sql<StockLoss[]>`
    with valued as (
      select coalesce(i.name,'Удалённый ингредиент') as name, m.movement_type as kind, m.unit, -m.quantity as quantity,
        case when m.movement_type='correction' then 'Инвентаризация'
          when m.reason ~* 'срок|просроч' then 'Истёк срок годности'
          when m.reason ~* 'порч|испорт|хранени' then 'Порча или хранение'
          when m.reason ~* 'ошиб|брак|приготов' then 'Приготовление'
          when m.reason ~* 'сотрудни|персонал' then 'Питание команды'
          else 'Другая причина' end as reason,
        case when h.unit=m.unit and h.cost_per_unit>0 then h.cost_per_unit
          when i.unit=m.unit and i.cost_per_unit>0 then i.cost_per_unit end as rate,
        not coalesce(h.unit=m.unit and h.cost_per_unit>0,false) as estimated
      from public.inventory_movements m
      left join public.ingredients i on i.id=m.ingredient_id
      left join lateral public.analytics_ingredient_cost_at(m.ingredient_id,m.created_at) h on true
      where m.created_at >= ${range.from} and m.created_at < ${range.to}
        and m.movement_type in ('write_off','correction') and m.quantity < 0
    )
    select name,kind,reason,unit,sum(quantity)::float8 as quantity,
      case when bool_and(rate is not null) then sum(quantity*rate)::float8 end as value, bool_or(estimated) as estimated
    from valued group by name,kind,reason,unit order by value desc nulls last,name
  `;
}

async function priceExposure(input: ReportInput) {
  const { range } = input;
  const [data, prices] = await Promise.all([
    loadExposure(input),
    getPostgresSql()<PricePoint[]>`
    select a.ingredient_id as id,a.unit,a.cost_per_unit::float8 as before,b.cost_per_unit::float8 as after
    from public.analytics_ingredient_costs_at(${range.from}) a
    join public.analytics_ingredient_costs_at(least(now(),${range.to}::timestamptz-interval '1 microsecond')) b
      on a.ingredient_id=b.ingredient_id and b.unit=a.unit
    where a.cost_per_unit>0 and b.cost_per_unit>0 and ${range.from}::timestamptz < now()`
  ]);
  const points = new Map(prices.map((p) => [p.id, p]));
  let comparable = 0;
  const rows = data.choices
    .flatMap((r) => {
      const p = points.get(r.id);
      if (!p || (p.unit === "g" ? "кг" : p.unit === "ml" ? "л" : p.unit === "pcs" ? "шт." : null) !== r.unit)
        return [];
      comparable++;
      if (p.after === p.before) return [];
      const scale = r.unit === "шт." ? 1 : 1000;
      return [
        {
          id: r.id,
          name: r.name,
          consumption: r.consumption,
          unit: r.unit,
          before: p.before * scale,
          after: p.after * scale,
          effect: (p.after - p.before) * scale * r.consumption
        }
      ];
    })
    .sort((a, b) => b.effect - a.effect);
  return { rows, comparable, total: data.choices.length, skipped: data.skipped };
}

// A missing deduction is unknown, never a saving. Compare at the order level so
// shortages do not cancel out other orders' over-consumption.
async function variance(input: ReportInput) {
  const where = buildSalesWhere(input.filters, input.range, input.scope, { includedOnly: true });
  return getPostgresSql().unsafe<Variance[]>(
    `
    with candidates as materialized (
      select s.source_record_id as order_id from public.canonical_analytics_sales s
      where ${where.text} and s.sale_id like 'web:%' and s.sale_count_eligible
        and exists (select 1 from public.inventory_movements m where m.order_id=s.source_record_id and m.movement_type='sale')
    ), valid as materialized (
      select oi.order_id from public.order_items oi join candidates using(order_id)
      group by oi.order_id having bool_and(oi.inventory_snapshot_ready is true)
        and bool_and(exists (select 1 from public.order_item_ingredient_usage u where u.order_item_id=oi.id))
    ), planned as (
      select oi.order_id,u.ingredient_id,u.unit, sum(u.quantity_per_item*oi.quantity) as expected
      from public.order_items oi join valid using(order_id) join public.order_item_ingredient_usage u on u.order_item_id=oi.id
      group by oi.order_id,u.ingredient_id,u.unit
    ), used as (
      select m.order_id,m.ingredient_id,m.unit,-sum(m.quantity) as actual
      from public.inventory_movements m join valid using(order_id) where m.movement_type='sale'
      group by m.order_id,m.ingredient_id,m.unit
    )
    select i.name,d.unit,count(*)::int as orders, sum(d.expected)::float8 as expected,sum(d.actual)::float8 as actual,
      sum(greatest(0,d.actual-d.expected))::float8 as excess, sum(greatest(0,d.expected-d.actual))::float8 as shortage
    from (select ingredient_id,unit,coalesce(expected,0) as expected,coalesce(actual,0) as actual
      from planned full join used using(order_id,ingredient_id,unit)) d
    join public.ingredients i on i.id=d.ingredient_id and i.unit=d.unit
    group by i.id,i.name,d.unit order by excess desc,shortage desc,i.name
  `,
    where.values as never[]
  );
}

async function receipts(input: ReportInput) {
  const where = buildSalesWhere(input.filters, input.range, input.scope, { includedOnly: true });
  const [result] = await getPostgresSql().unsafe<{ dishes: ReceiptGroup[]; causes: Cause[] }[]>(
    `
    with picked as materialized (
      select s.sale_id, s.source_record_id, s.refund_amount, s.sale_count_eligible, s.discount_data_available
      from public.canonical_analytics_sales s where ${where.text} and (s.refund_amount>0 or s.discount_amount>0)
    ), detail as (
      select i.product_name as name, count(distinct i.sale_id) as count, sum(i.refund_amount) as refunds,
        coalesce(sum(i.discount_amount) filter(where s.sale_count_eligible and s.discount_data_available and i.operation_type='sale'),0) as discounts
      from public.analytics_sale_items i join picked s using (sale_id)
      where i.refund_amount>0 or (i.discount_amount>0 and s.sale_count_eligible and s.discount_data_available)
      group by i.product_name
    ), reasons as (
      select case
        when r.reason ~* 'достав|опозд|курьер' then 'Доставка'
        when r.reason ~* 'состав|качеств|холод|брак' then 'Качество или состав'
        when r.reason ~* 'ошиб|дубл|повтор' then 'Ошибка или дубль'
        when r.reason ~* 'отмен|отказ' then 'Отмена заказа'
        when r.reason is not null then 'Другие причины' else 'Причина не указана' end as name,
        sum(s.refund_amount) as amount
      from picked s left join lateral (
        select string_agg(distinct reason,' ') as reason from public.refunds r
        where r.order_id=s.source_record_id and s.sale_id like 'web:%' and r.status='completed'
      ) r on true where s.refund_amount>0 group by 1
    )
    select coalesce((select jsonb_agg(detail order by refunds desc, discounts desc, name) from detail),'[]') as dishes,
           coalesce((select jsonb_agg(reasons order by amount desc) from reasons),'[]') as causes
  `,
    where.values as never[]
  );
  return result;
}

async function absence({ filters, range, scope }: ReportInput) {
  const [row] = await getPostgresSql()<{ count: number; guests: number; hours: number }[]>`
    select count(*)::integer as count,coalesce(sum(b.guests),0)::integer as guests,
      coalesce(sum(extract(epoch from b.ends_at-b.starts_at)/3600*b.guests),0)::float8 as hours
    from public.dining_reservations b join public.dining_rooms r on r.id=b.room_id
    where b.status='no_show' and b.starts_at >= ${range.from} and b.starts_at < ${range.to}
      and (${scope.locationIds === null} or 'order:location:'||r.location_id::text=any(${scope.locationIds ?? []}::text[]))
      and (${filters.location}::text is null or 'order:location:'||r.location_id::text=${filters.location})
  `;
  return row;
}

async function menuPauses(input: ReportInput) {
  const { range } = input;
  const where = buildSalesWhere(
    { ...input.filters, channel: "web" },
    { ...range, from: new Date(range.from.getTime() - 28 * 86400000) },
    input.scope,
    { includedOnly: true }
  );
  const start = "$" + (where.values.length + 1) + "::timestamptz";
  // A missing week of site activity is missing evidence, not zero demand.
  return getPostgresSql().unsafe<Pause[]>(
    `
    with periods as materialized (
      select id, product_id,product_name,greatest(hidden_at,${start}) as lo,
        least(restored_at,$2::timestamptz,now()) as hi
      from public.analytics_menu_pauses
      where hidden_at<least($2::timestamptz,now()) and coalesce(restored_at,now())>${start}
    ), web as materialized (
      select i.product_id, s.analytics_at, i.net_revenue
      from public.canonical_analytics_sales s join public.analytics_sale_items i using(sale_id)
      where ${where.text} and s.sale_count_eligible and i.operation_type='sale'
    ), sample as (
      select p.id,n.week,
        coalesce(sum(w.net_revenue) filter(where w.product_id=p.product_id),0) as amount
      from periods p cross join generate_series(0,4) n(week)
      left join web w on w.analytics_at>=p.lo-n.week*interval '7 days' and w.analytics_at<p.hi-n.week*interval '7 days'
      where n.week=0 or (p.hi-p.lo<=interval '7 days' and not exists(
        select 1 from public.analytics_menu_pauses other where other.product_id=p.product_id
          and other.hidden_at<p.hi-n.week*interval '7 days' and coalesce(other.restored_at,now())>p.lo-n.week*interval '7 days'
      )) group by p.id,n.week having n.week=0 or count(w.analytics_at)>0
    )
    select p.product_name as name,to_char(p.lo at time zone 'Europe/Moscow','DD.MM.YYYY HH24:MI') as since,
      extract(epoch from p.hi-p.lo)::float8/3600 as hours,
      (count(*)-1)::int as samples,
      case when count(*)>=3 then greatest(0,avg(s.amount) filter(where s.week>0) - max(s.amount) filter(where s.week=0))::float8 end as potential
    from periods p join sample s on s.id=p.id group by p.id,p.product_name,p.lo,p.hi order by p.lo desc
  `,
    [...where.values, range.from.toISOString()] as never[]
  );
}

export async function loadLosses(input: ReportInput) {
  const shared = input.scope.locationIds === null && !input.filters.location;
  const [financial, stock, prices, consumption, receipt, absent, pauses] = await Promise.all([
    financialInputs(input),
    shared ? stockRows(input) : null,
    priceExposure(input),
    variance(input),
    receipts(input),
    absence(input),
    shared ? menuPauses(input) : null
  ]);
  return { financial, stock, prices, consumption, receipt, absent, pauses };
}
