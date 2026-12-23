-- Run with psql from the repository root after the baseline demo seeds.
-- Three resumable stages: catalog, additional tickets, opening stock.
\set ON_ERROR_STOP on
begin;
set local timezone = 'Europe/Moscow';
set local jit = off;
set local client_min_messages = warning;
do $$
begin
  if current_database() <> 'acore_demo' or to_regclass('demo.history') is null
     or to_regclass('demo.production_plan_seed') is null
     or not exists (select 1 from evotor_connections where id = md5('demo')::uuid and status='uninstalled') then
    raise exception 'Expected the isolated local ACORE demo';
  end if;
  perform pg_advisory_xact_lock(hashtext('acore_demo.analytics'));
end $$;

create table if not exists demo.bistro (
  version int primary key check (version=1), through timestamptz not null,
  stock_ready boolean not null default false
);
select not exists(select 1 from demo.bistro) as install \gset

-- Load checked-in JSON directly. No server-side file privilege or network access.
create temp table fixture_lines(n bigint generated always as identity, line text);
\copy fixture_lines(line) from 'data/demo/ingredients.json' with (format csv, delimiter E'\x01', quote E'\x02')
create temp table pantry as
select p.* from (select string_agg(line, E'\n' order by n)::jsonb as data from fixture_lines) raw
cross join lateral jsonb_to_recordset(raw.data) p(
  id uuid, code text, name text, category text, unit text, pack numeric, rub numeric,
  loss numeric, basis numeric, kbju numeric[], extra numeric[], base_pack numeric, base_rub numeric
);
create unique index on pantry(id);
create unique index on pantry(code);

\if :install
truncate fixture_lines;
\copy fixture_lines(line) from 'data/demo/dishes.json' with (format csv, delimiter E'\x01', quote E'\x02')
create temp table dishes as
select md5('dish:'||d.sku)::uuid as id, d.*, '/assets/products/bistro/'||d.sku||'.webp' as photo,
  coalesce(array_position(array[20,32,38,47,56,1,45,50,36,61,28,71],d.sku),100+d.sku) as position
from (select string_agg(line,E'\n' order by n)::jsonb as data from fixture_lines) raw
cross join lateral jsonb_to_recordset(raw.data) d(
  sku int, name text, category text, price numeric, weight text, description text, recipe jsonb, extras text[],
  base_price numeric, base_photo text
);
create unique index on dishes(id);
do $$
begin
  if (select count(*) from dishes) <> 72 or (select count(*) from pantry) <> 104
    or exists (select 1 from pantry where pack<=0 or rub<=0 or basis<=0 or cardinality(kbju)<>4)
    or exists (select 1 from dishes d cross join lateral jsonb_each_text(d.recipe) r
      left join pantry p on p.code=r.key where p.id is null or r.value::numeric<=0)
    or exists (select 1 from dishes d cross join lateral unnest(d.extras) e
      left join pantry p on p.code=e where p.extra is null) then
    raise exception 'Invalid bistro fixture';
  end if;
end $$;

insert into ingredients(id,name,category,unit,package_size,package_price,cost_per_unit,sort_order,
  waste_percent,nutrition_basis_quantity,calories_kcal,proteins_g,fats_g,carbohydrates_g)
select id,name,category,unit,pack,rub,rub/pack,220+row_number() over(order by category,name),
  loss,basis,kbju[1],kbju[2],kbju[3],kbju[4]
from pantry where base_pack is null;
-- Only replace the original demo price, never a price entered in the editor.
update ingredients i set package_size=p.pack,package_price=p.rub,cost_per_unit=p.rub/p.pack,
  waste_percent=case when i.waste_percent=0 then p.loss else i.waste_percent end, updated_at=now()
from pantry p where i.id=p.id and i.unit=p.unit and i.name=p.name
  and i.package_size=p.base_pack and i.package_price=p.base_rub
  and abs(i.cost_per_unit-p.base_rub/p.base_pack)<0.000001;
update ingredients i set nutrition_basis_quantity=p.basis, calories_kcal=p.kbju[1],proteins_g=p.kbju[2],
  fats_g=p.kbju[3],carbohydrates_g=p.kbju[4],updated_at=now()
from pantry p where i.id=p.id and i.unit=p.unit and i.name=p.name and i.calories_kcal is null;

insert into products(id,name,slug,category,price,image_url,weight,description,sort_order)
select id,name,'demo-'||sku,category,price,photo,weight,description,position from dishes where sku>=20;
update products p set image_url=case when p.image_url=d.base_photo then d.photo else p.image_url end,
  description=coalesce(nullif(p.description,''),d.description),sort_order=case when p.sort_order=d.sku then d.position else p.sort_order end,
  price=case when p.price=d.base_price then d.price else p.price end,updated_at=now()
from dishes d where p.id=d.id and p.name=d.name and p.slug='demo-'||d.sku and d.sku<=19;

-- An optional addition has zero base quantity unless the recipe already uses it.
create temp table components as
select d.id as product_id, i.id as ingredient_id, i.unit, i.sort_order,
  -- Only the two potato sides gain seasonings in existing recipes. Leave user removals intact.
  d.sku>=20 or (d.sku in (10,11) and p.code in ('salt','herbs')) as new_line,
  coalesce((d.recipe->>p.code)::numeric,0) as qty, p.code=any(d.extras) as offer,
  p.extra[1] as portion,p.extra[2] as surcharge,
  p.code in ('onion','pickle','tomato','lettuce','cilantro','chili') and d.recipe ? p.code as removable,
  case when d.category='Напитки' then 'drinks' when d.sku in (10,11,12,13) then 'fryer'
       when d.category in ('Горячее','Паста','Бургеры','Завтраки','Супы','Гарниры') then 'grill'
       else 'assembly' end as station
from dishes d join products item on item.id=d.id and item.name=d.name
join pantry p on d.recipe ? p.code or p.code=any(d.extras)
join ingredients i on i.id=p.id and i.unit=p.unit and i.name=p.name;
update product_ingredients r set is_extra_available=true,extra_quantity=c.portion,
  extra_price=c.surcharge,max_extra_quantity=3
from components c where r.product_id=c.product_id and r.ingredient_id=c.ingredient_id and r.unit=c.unit
  and c.offer and not r.is_extra_available and r.extra_price=0;
insert into product_ingredients(product_id,ingredient_id,quantity,unit,sort_order,is_extra_available,
  extra_quantity,extra_price,max_extra_quantity,is_removable,station)
select product_id,ingredient_id,qty,unit,sort_order,offer,case when offer then portion else 0 end,
  case when offer then surcharge else 0 end,3,removable,station
from components c where (c.new_line or c.qty=0) and not exists (select 1 from product_ingredients r
  where r.product_id=c.product_id and r.ingredient_id=c.ingredient_id);

with nutrition as (
  select r.product_id, round(sum(i.calories_kcal*q),1) as kcal, round(sum(i.proteins_g*q),1) as protein,
    round(sum(i.fats_g*q),1) as fat,round(sum(i.carbohydrates_g*q),1) as carbs
  from dishes d join product_ingredients r on r.product_id=d.id and r.quantity>0
  join ingredients i on i.id=r.ingredient_id
  cross join lateral (select r.quantity/i.nutrition_basis_quantity as q) amount
  group by r.product_id having bool_and(i.calories_kcal is not null and r.unit=i.unit)
)
update products p set calories=n.kcal,protein=n.protein,fat=n.fat,carbs=n.carbs from nutrition n
where p.id=n.product_id and num_nonnulls(p.calories,p.protein,p.fat,p.carbs)=0;

update evotor_products e set price=p.price
from products p join dishes d on p.id=d.id
where e.store_id=md5('store')::uuid and e.evotor_product_id=p.slug and e.price=d.base_price;
insert into evotor_products(connection_id, store_id, evotor_product_id, name, price)
select md5('demo')::uuid,md5('store')::uuid,p.slug,p.name,p.price
from products p join dishes d on d.id=p.id where d.sku>=20;
insert into evotor_product_mappings(evotor_product_id, karimoff_product_id, status, match_method, confidence, confirmed_at)
select e.id,p.id,'confirmed','manual',1,now() from evotor_products e
join products p on p.slug=e.evotor_product_id join dishes d on d.id=p.id
where d.sku>=20 and e.store_id=md5('store')::uuid;

-- Include four production inputs that postdate the old seed. Keep all frozen costs intact.
set constraints all immediate;
with new_dishes as (select id::text as key from dishes where sku>=20),
new_till as (
  select e.id::text as key from evotor_products e join dishes d on e.evotor_product_id='demo-'||d.sku
  where e.store_id=md5('store')::uuid and d.sku>=20
), revisions as (
  select distinct on (kind,parent_key,entity_key) kind,parent_key,entity_key,data
  from analytics_food_cost_catalog_history where not deleted and (
    (kind='ingredient' and entity_key in (select id::text from pantry where base_pack is null or code in ('mayo','yogurt','clove','herbs')))
    or (kind='product' and entity_key in (select key from new_dishes))
    or (kind='recipe' and parent_key in (select key from new_dishes))
    or (kind='evotor_product' and entity_key in (select key from new_till))
    or (kind='evotor_mapping' and parent_key in (select key from new_till))
  ) order by kind,parent_key,entity_key,revision_id desc
)
insert into analytics_food_cost_catalog_history(kind,parent_key,entity_key,valid_from,data)
select r.kind,r.parent_key,r.entity_key,h.started+phase.days,
  case when r.kind='ingredient' then jsonb_set(r.data,'{cost_per_unit}',
    to_jsonb(round((r.data->>'cost_per_unit')::numeric*phase.multiplier,8))) else r.data end
from revisions r cross join demo.history h
cross join (values (0,0.93),(62,0.96),(123,0.985),(170,1)) phase(days,multiplier)
where r.kind='ingredient' or phase.days=0;

analyze analytics_food_cost_catalog_history;
analyze product_ingredients;
insert into demo.bistro(version,through) select 1,started from demo.history;
\endif
commit;

-- Reuse the full sale, payment, loyalty, refund and receipt pipeline.
\set bistro true
\ir analytics.sql

begin;
set local timezone = 'Europe/Moscow';
set local jit = off;
select pg_advisory_xact_lock(hashtext('acore_demo.analytics'));
select not stock_ready as initialize from demo.bistro where version=1 \gset
\if :initialize
-- 28 completed trading days. Round up units, include trim and sauce production.
create temp table targets as
with sold as (
  select product_id,sum(net_quantity) as qty from analytics_sale_items
  where analytics_at>=current_date-28 and analytics_at<current_date
  group by product_id
), direct as (
  select p.code,sum(s.qty*r.quantity/(1-i.waste_percent/100)) as used, max(r.quantity) as portion
  from sold s join product_ingredients r on r.product_id=s.product_id and r.quantity>0
  join pantry p on p.id=r.ingredient_id join ingredients i on i.id=p.id
  group by p.code
), demand as (
  select code,used,portion from direct
  union all
  select raw.code,d.used*raw.weight/1200,raw.weight/40 from direct d
  cross join (values ('mayo',820.),('yogurt',365.),('clove',45.),('herbs',25.)) raw(code,weight)
  where d.code='garlic'
)
select p.id,p.unit,p.pack,p.base_pack,p.code,
  ceil(greatest(1,max(portion),sum(used)/28*
    case when p.category in ('Овощи','Зелень','Фрукты','Ягоды','Молочные продукты') then 1.5
         when p.category in ('Бакалея','Заморозка','Напитки','Специи') then 3 else 2 end)) as minimum
from pantry p left join demand d on p.code=d.code group by p.id,p.unit,p.pack,p.base_pack,p.code,p.category;
insert into inventory_items(ingredient_id,current_quantity,min_quantity,unit,location)
select t.id,ceil(case when pg_temp.roll(t.code,'short',8)=0 then minimum*0.65
                     else greatest(minimum*1.8,pack*(0.4+pg_temp.roll(t.code,'stock',14)/10.)) end),
  minimum,t.unit,'Основной склад'
from targets t where t.base_pack is null and not exists(select 1 from inventory_items s where s.ingredient_id=t.id);
update inventory_items s set min_quantity=t.minimum from targets t
where s.ingredient_id=t.id and s.unit=t.unit and s.location='Основной склад' and t.base_pack is not null
  and s.min_quantity=case t.code when 'herbs' then 50 when 'clove' then 200 else t.base_pack end;
update demo.bistro set stock_ready=true;
\endif
commit;
