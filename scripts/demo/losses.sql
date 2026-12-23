-- Stock history and public-menu pauses for the synthetic restaurant only.
-- Match each historical consumption to an equal receipt, preserving live balances.
\set ON_ERROR_STOP on
begin;
set local timezone = 'Europe/Moscow';
set local jit = off;
do $$
begin
  if current_database() <> 'acore_demo' or to_regclass('demo.history') is null
      or not exists(select 1 from public.evotor_connections where id = md5('demo')::uuid and organization_key='demo') then
    raise exception 'Expected ACORE demo data';
  end if;
  perform pg_advisory_xact_lock(hashtext('acore_demo.losses'));
end $$;
create table if not exists demo.loss_history (version int primary key);
do $$
declare
  anchor date := current_date - 1;
begin
  if exists (select 1 from demo.loss_history where version=1) then return; end if;
  create temporary table sample_consumption on commit drop as
  select null::uuid as order_id, i.id as ingredient_id, i.unit, -w.qty as qty,
    (anchor-w.days+time '19:45') at time zone 'Europe/Moscow' as happened, w.kind, w.reason
  from (values
    (1,'beef',670,'write_off','Нарушение условий хранения'),
    (2,'bun',10,'correction','Инвентаризация'),
    (4,'tomato',1850,'write_off','Порча'),
    (5,'chicken',870,'write_off','Ошибка приготовления'),
    (8,'beef',2300,'correction','Инвентаризация'),
    (11,'cheese',920,'write_off','Истёк срок годности'),
    (16,'bun',25,'write_off','Порча'),
    (19,'tomato',1170,'write_off','Порча'),
    (24,'beef',1200,'write_off','Ошибка приготовления'),
    (42,'cheese',680,'write_off','Истёк срок годности')
  ) as w(days, code, qty, kind, reason)
  join public.ingredients i on i.id=md5('supply:'||w.code)::uuid;
  alter table sample_consumption alter column qty type numeric;
  with sample as (
    select distinct on (s.analytics_at::date) s.source_record_id as id, s.analytics_at
    from public.canonical_analytics_sales s
    join public.payments p on p.order_id=s.source_record_id and p.idempotency_key like 'demo-pay-%'
    where s.sale_id like 'web:%' and s.analytics_included and s.sale_count_eligible
      and s.analytics_at::date between anchor-41 and anchor
      and not exists (select 1 from public.inventory_movements im where im.order_id=s.source_record_id)
    order by s.analytics_at::date, s.analytics_at, s.sale_id
  )
  insert into sample_consumption
  select a.id, u.ingredient_id, u.unit,
    -sum(oi.quantity*u.quantity_per_item) - case when u.unit='g' and extract(day from a.analytics_at)::int%3=0 then 8 else 0 end,
    a.analytics_at, 'sale', 'Демо-списание по заказу'
  from sample a join public.order_items oi on oi.order_id=a.id
  join public.order_item_ingredient_usage u on u.order_item_id=oi.id
  where u.quantity_per_item>0 group by a.id, a.analytics_at, u.ingredient_id, u.unit;

  insert into public.inventory_movements(created_at,ingredient_id,order_id,movement_type,quantity,unit,reason,created_by)
  select happened,ingredient_id,order_id,kind,qty,unit,reason,'demo' from sample_consumption
  union all
  select happened-interval '1 hour',ingredient_id,null::uuid,'receipt',-qty,unit,'Демо-поставка','demo' from sample_consumption;

  -- Choose past slots without a site sale for that product. The four preceding
  -- same-weekday slots have at least two sales so the estimate can be illustrated.
  with sales as materialized (
    select i.product_id, s.analytics_at::date as day
    from public.canonical_analytics_sales s join public.analytics_sale_items i using(sale_id)
    where s.source='web' and s.analytics_included and s.sale_count_eligible and i.operation_type='sale'
      and s.analytics_at::date between anchor-56 and anchor
      and s.analytics_at::time >= time '13:00' and s.analytics_at::time < time '19:00'
  ), pauses as (
    select d.delta,p.id,p.name,anchor-d.delta as day, count(*) as matched
    from (values (2),(10),(18),(26)) as d(delta)
    cross join public.products p
    join sales v on v.product_id=p.id
    where p.slug like 'demo-%' and v.day in (anchor-d.delta-7,anchor-d.delta-14,anchor-d.delta-21,anchor-d.delta-28)
      and not exists (select 1 from sales a where a.product_id=p.id and a.day=anchor-d.delta)
    group by d.delta,p.id,p.name having count(*)>=2
  )
  insert into public.analytics_menu_pauses(product_id,product_name,hidden_at,restored_at)
  select distinct on (delta) id,name,day+time '13:00',day+time '19:00'
  from pauses order by delta, matched desc, id;
  insert into demo.loss_history values (1);
end $$;
commit;
