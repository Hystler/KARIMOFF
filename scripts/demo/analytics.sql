-- psql -X -d acore_demo -f scripts/demo/analytics.sql
-- Load only into an empty schema clone. Later runs append sales through the current time.
\set ON_ERROR_STOP on
begin;
set local timezone = 'Europe/Moscow';
set local jit = off;
set local client_min_messages = warning;
do $$
begin
  if current_database() <> 'acore_demo' then
    raise exception 'This script is restricted to acore_demo';
  end if;
  perform pg_advisory_xact_lock(hashtext('acore_demo.analytics'));
  if to_regclass('demo.history') is null and
     (exists (select from orders) or exists (select from customers)
      or exists (select from products) or exists (select from evotor_receipts)) then
    raise exception 'Expected empty schema in acore_demo';
  end if;
end $$;

create schema if not exists demo;
create table if not exists demo.history (
  started date primary key, through timestamptz not null
);
select not exists(select from demo.history) as first_run \gset

-- Stable per ticket. Running again later in the day must not resample older orders.
create function pg_temp.roll(k text, salt text, n int) returns int
language sql immutable strict as $$
  select ('x'||left(md5(k||':'||salt),7))::bit(28)::int % n
$$;

\if :first_run
insert into demo.history values (current_date - 183, current_date - 183);
insert into site_settings(site_name, address, working_hours, payments_enabled, delivery_enabled, loyalty_percent)
values ('ACORE', 'Демо-квартал, 1', 'Ежедневно с 11:00 до 21:00', false, false, 5);
insert into economics_settings(average_check, orders_per_day, working_days_per_month, food_cost_percent,
  rent, payroll, utilities, marketing, other_expenses, acquiring_percent, tax_percent)
values (680, 58, 30, 32, 110000, 360000, 36000, 28000, 21000, 1.8, 6);
insert into order_locations(id, location_key, name, is_default)
values ('00000000-0000-4000-8000-000000000001', 'center', 'Центр', true),
       (md5('park')::uuid, 'park', 'У парка', false);
insert into cash_registers(id, name, provider, location)
values (md5('register')::uuid, 'Касса у парка', 'manual', 'У парка');

-- Package sizes, stock and recipes use the same base units (grams, ml or pieces).
create temp table supplies(code text primary key, name text, category text, unit text, pack int, price numeric, stock int);
insert into supplies values
  ('bun','Булочка бриошь','Выпечка','pcs',24,528,55),
  ('roll','Булочка для хот-дога','Выпечка','pcs',24,408,92),
  ('wrap','Лаваш','Выпечка','pcs',20,310,24),
  ('beef','Фарш говяжий','Мясо','g',5000,3150,1950),
  ('chicken','Куриное филе','Мясо','g',3000,1140,12800),
  ('sausage','Сосиска гриль','Мясо','pcs',20,840,18),
  ('cheese','Сыр чеддер','Молочные продукты','g',1000,780,1460),
  ('tomato','Томаты','Овощи','g',1000,185,870),
  ('lettuce','Салат айсберг','Овощи','g',1000,240,2850),
  ('onion','Лук красный','Овощи','g',1000,74,2400),
  ('pickle','Огурцы маринованные','Овощи','g',1800,405,5600),
  ('fries','Картофель фри','Заморозка','g',2500,525,1900),
  ('wedges','Картофельные дольки','Заморозка','g',2500,590,4500),
  ('nuggets','Наггетсы','Заморозка','pcs',50,775,80),
  ('sticks','Сырные палочки','Заморозка','pcs',50,1025,180),
  ('oil','Масло для фритюра','Бакалея','ml',5000,790,3750),
  ('garlic','Соус чесночный','Соусы','g',1000,330,560),
  ('cheddar','Соус сырный','Соусы','g',1000,440,1380),
  ('bbq','Соус барбекю','Соусы','g',1000,390,2700),
  ('cola','Кола 0,5 л','Напитки','pcs',12,576,18),
  ('orange','Апельсин 0,5 л','Напитки','pcs',12,564,72),
  ('zero','Кола без сахара 0,5 л','Напитки','pcs',12,588,30);
insert into ingredients(id, name, category, unit, package_size, package_price, cost_per_unit, sort_order)
select md5('supply:'||code)::uuid, name, category, unit, pack, price, price/pack,
       row_number() over(order by category, name)
from supplies;
insert into inventory_items(ingredient_id, current_quantity, min_quantity, unit, location)
select md5('supply:'||code)::uuid, stock, pack, unit, 'Основной склад' from supplies;

create temp table menu(sku int primary key, name text, category text, photo text, price int, weight text, recipe jsonb);
insert into menu values
  (1,'Классический бургер','Бургеры','burgers/kantribif',399,'265 г','{"bun":1,"beef":110,"cheese":20,"onion":10,"pickle":20,"bbq":25}'),
  (2,'Двойной чизбургер','Бургеры','burgers/kantrigrand',559,'390 г','{"bun":1,"beef":210,"cheese":40,"onion":10,"pickle":20,"cheddar":30}'),
  (3,'Чикенбургер','Бургеры','burgers/chickenburger',329,'260 г','{"bun":1,"chicken":120,"tomato":30,"lettuce":20,"garlic":20}'),
  (4,'Бургер барбекю','Бургеры','burgers/rokki',459,'300 г','{"bun":1,"beef":135,"cheese":25,"tomato":30,"lettuce":15,"bbq":25}'),
  (5,'Шаурма с курицей','Шаурма','shaurma/shaurma-kurinaya',349,'340 г','{"wrap":1,"chicken":145,"tomato":45,"lettuce":35,"pickle":25,"garlic":35}'),
  (6,'Шаурма сырная','Шаурма','shaurma/firmennaya-shaurma',399,'365 г','{"wrap":1,"chicken":150,"cheese":30,"tomato":45,"lettuce":30,"cheddar":35}'),
  (7,'Мини-шаурма','Шаурма','shaurma/mini-shaurma',249,'215 г','{"wrap":1,"chicken":85,"tomato":30,"lettuce":15,"garlic":20}'),
  (8,'Хот-дог гриль','Хот-Доги','hotdogs/frenchdog',229,'180 г','{"roll":1,"sausage":1,"pickle":15,"garlic":20}'),
  (9,'Хот-дог барбекю','Хот-Доги','hotdogs/hot-dog-barbekyu',269,'210 г','{"roll":1,"sausage":1,"onion":15,"cheese":20,"bbq":20}'),
  (10,'Картофель фри','Горячие закуски','snacks/kartoshka-fri-200-gr',179,'180 г','{"fries":200,"oil":18}'),
  (11,'Картофель по-деревенски','Горячие закуски','snacks/kartofel-po-derevenski',199,'180 г','{"wedges":200,"oil":16}'),
  (12,'Наггетсы','Горячие закуски','snacks/naggetsy-6-sht',239,'6 шт.','{"nuggets":6,"oil":12}'),
  (13,'Сырные палочки','Горячие закуски','snacks/syrnye-palochki-12-sht',299,'6 шт.','{"sticks":6,"oil":15}'),
  (14,'Кола','Напитки','drinks/dobryy-kola-0-5',139,'0,5 л','{"cola":1}'),
  (15,'Апельсин','Напитки','drinks/dobryy-apelsin-0-5',139,'0,5 л','{"orange":1}'),
  (16,'Кола без сахара','Напитки','drinks/dobryy-kola-0-5-bez-sahara',149,'0,5 л','{"zero":1}'),
  (17,'Сырный соус','Соусы','sauces/syrnyy',49,'30 г','{"cheddar":30}'),
  (18,'Чесночный соус','Соусы','sauces/chesnochnyy',49,'30 г','{"garlic":30}'),
  (19,'Барбекю','Соусы','sauces/barbekyu',49,'30 г','{"bbq":30}');
insert into products(id, name, slug, category, price, image_url, weight, sort_order)
select md5('dish:'||sku)::uuid, name, 'demo-'||sku, category, price, '/assets/products/'||photo||'.webp', weight, sku from menu;
insert into product_ingredients(product_id, ingredient_id, quantity, unit, sort_order)
select md5('dish:'||m.sku)::uuid, i.id, r.value::numeric, i.unit, i.sort_order
from menu m cross join lateral jsonb_each_text(m.recipe) r
join ingredients i on i.id = md5('supply:'||r.key)::uuid;

-- Imported receipt history without a working integration or a real device.
insert into evotor_connections(id, organization_key, evotor_user_id, encrypted_token, token_fingerprint, status)
values (md5('demo')::uuid, 'demo', 'demo', 'disabled', 'disabled', 'uninstalled');
insert into evotor_stores(id, connection_id, evotor_store_id, name, location_id)
values (md5('store')::uuid, md5('demo')::uuid, 'demo-center', 'Центр', '00000000-0000-4000-8000-000000000001');
insert into evotor_devices(id, connection_id, store_id, evotor_device_id, name)
select md5('device:'||n)::uuid, md5('demo')::uuid, md5('store')::uuid, 'demo-'||n, 'Центр · касса '||n
from generate_series(1,2) n;
insert into evotor_employees(connection_id, evotor_employee_id, display_name, role_name)
select md5('demo')::uuid, 'demo-'||n, label, 'Кассир'
from unnest(array['Анна К.','Максим С.','София М.','Артём Л.']) with ordinality t(label,n);
insert into evotor_products(connection_id, store_id, evotor_product_id, name, price)
select md5('demo')::uuid, md5('store')::uuid, slug, name, price from products;
insert into evotor_product_mappings(evotor_product_id, karimoff_product_id, status, match_method, confidence, confirmed_at)
select e.id, p.id, 'confirmed', 'manual', 1, now() from evotor_products e join products p on p.slug=e.evotor_product_id;
\endif

-- The busy periods shift on weekends. A ticket belongs to exactly one sales source.
\if :{?bistro}
create temp table days as
select b.through,b.through::date+i as day,b.through::date+i-h.started as age,true as expanded
from demo.bistro b cross join demo.history h cross join lateral generate_series(0,current_date-b.through::date) i;
\else
create temp table days as
select through,through::date+i as day,through::date+i-started as age,false as expanded
from demo.history cross join lateral generate_series(0,current_date-through::date) i;
\endif
create temp table tickets as
with slots as (
  select day,through,(case when expanded then 'bistro-' else '' end)||day::text||'-'||lpad(n::text,2,'0') as k,n,
    extract(isodow from day) >= 5 as weekend
  from days cross join lateral generate_series(1,case when expanded then
    15 + least(6,age/30) + (array[0,2,1,3,6,9,6])[extract(isodow from day)::int]
    + pg_temp.roll(day::text,'bistro-traffic',5)
  else 34 + least(14,age/14)
    + (array[0,2,4,5,14,21,13])[extract(isodow from day)::int]
    + pg_temp.roll(day::text,'traffic',11) end) n
), schedule as materialized (
  select k, n, through,
    (day + make_time(
      (array[11,12,12,12,13,13,13,14,14,15,16,17,18,18,19,19,19,20,20])[
        1 + pg_temp.roll(k,'hour',19)],
      5 + pg_temp.roll(k,'minute',50), pg_temp.roll(k,'second',60)
    )) at time zone 'Europe/Moscow' as happened,
    pg_temp.roll(k,'source',100) as channel,
    pg_temp.roll(k,'buyer',100) as buyer,
    pg_temp.roll(k,'tender',100) as tender,
    weekend, day
  from slots
), visits as (
  select *, case when channel<34 then 'receipt' when channel<43 then 'pos'
                 when channel<72 then 'web' when channel<90 then 'mobile' else 'aggregator' end as source,
    case when buyer < 40 then 'regular-'||pg_temp.roll(k,'regular',85)
         when buyer < 77 then 'group-'||(day-date '2024-01-01')/28||'-'||pg_temp.roll(k,'visitor',135)
         else 'once-'||k end as guest
  from schedule where happened > through and happened <= now()
)
select k, md5('order:'||k)::uuid as id, happened, source, weekend,
  case when source not in ('receipt','aggregator') and (source <> 'pos' or buyer<48)
    then md5('guest:'||guest)::uuid end as customer_id,
  source='aggregator' or (source in ('web','mobile') and pg_temp.roll(k,'delivery',100)<42) as delivery,
  source<>'receipt' and pg_temp.roll(k,'cancel',100)<3 as cancelled,
  case when source='receipt' and pg_temp.roll(k,'discount',100)<18 then 0.10 else 0 end as discount,
  case when tender<21 then 'cash' when tender<40 then 'sbp' else 'bank_card' end as method
from visits;
create unique index on tickets(k);

\if :{?bistro}
-- Stable daypart preferences and complementary dishes. No duplicate SKU per ticket.
create temp table lines as
with baskets as materialized (
  select k, discount,
    case when pg_temp.roll(k,'pair',100)<case when delivery then 45 else 19 end then 2 else 1 end as portions,
    case when extract(hour from happened)<13 and pg_temp.roll(k,'brunch',100)<73 then 56+pg_temp.roll(k,'breakfast',5)
         when extract(hour from happened)<16 then
           (array[20,20,21,22,23,24,25,26,27,28,29,29,30,31,32,33,34,44,45,46,47,49,50,52])[1+pg_temp.roll(k,'lunch',24)]
         else (array[29,30,32,33,38,38,39,40,41,42,43,44,45,46,47,47,48,49,50,51,52])[1+pg_temp.roll(k,'dinner',21)]
    end as main
  from tickets
)
select b.k,p.id as product_id,p.slug,p.name,p.price,line.qty,
       p.price*line.qty as subtotal,round(p.price*line.qty*b.discount,2) as discount
from baskets b cross join lateral (values
  (b.main,b.portions),
  (case when b.main between 47 and 52 and pg_temp.roll(k,'side',100)<78 then
      (array[35,36,37,53,54,55])[1+pg_temp.roll(k,'garnish',6)]
    when b.main between 26 and 46 and pg_temp.roll(k,'greens',100)<34 then 20+pg_temp.roll(k,'salad',6) end,1),
  (case when pg_temp.roll(k,'drink',100)<65 then 67+pg_temp.roll(k,'drink-kind',6) end,b.portions),
  (case when pg_temp.roll(k,'sweet',100)<27 then 61+pg_temp.roll(k,'dessert',4) end,1),
  (case when b.main between 29 and 52 and pg_temp.roll(k,'sauce',100)<25 then
    case when b.main between 38 and 46 then 66 else 65 end end,1)
) line(sku,qty)
join products p on p.id=md5('dish:'||line.sku)::uuid;
\else
-- Families often order several mains and choose fries and a sauce together.
create temp table lines as
with baskets as materialized (
  select k, discount,
    case when weekend and pg_temp.roll(k,'family',5)=0 then 3
         when pg_temp.roll(k,'pair',100)<case when delivery then 51 else 21 end then 2 else 1 end as portions,
    case when extract(hour from happened)<16 then
      (array[1,1,2,3,3,4,5,5,5,6,6,7,7,8,9])[1+pg_temp.roll(k,'main',15)]
    else (array[1,1,1,2,2,2,3,4,4,5,5,6,6,8,9])[1+pg_temp.roll(k,'main',15)] end as main,
    pg_temp.roll(k,'combo',100) as combo
  from tickets
)
select b.k, p.id as product_id, p.slug, p.name, p.price, line.qty,
       p.price*line.qty as subtotal, round(p.price*line.qty*b.discount,2) as discount
from baskets b cross join lateral (values
  (b.main, b.portions),
  (case when b.combo < 56 then (array[10,10,10,11,12,13])[1+pg_temp.roll(k,'side',6)] end, 1),
  (case when pg_temp.roll(k,'drink',100)<65 then (array[14,14,14,15,15,16])[1+pg_temp.roll(k,'flavour',6)] end, b.portions),
  (case when b.combo < 39 then (array[17,17,18,19])[1+pg_temp.roll(k,'sauce',4)] end, 1)
) line(sku,qty)
join products p on p.id=md5('dish:'||line.sku)::uuid;
\endif
create index on lines(k);
create temp table bills as
select t.*, a.subtotal, a.discount as saving, case when delivery and a.subtotal<990 then 149 else 0 end as fee,
  happened - make_interval(mins=>case when cancelled then 4 when delivery then 32+pg_temp.roll(k,'duration',28)
                                     else 10+pg_temp.roll(k,'duration',14) end) as placed,
  happened - make_interval(mins=>case when delivery then 14+pg_temp.roll(k,'drive',12) else 2 end) as ready
from tickets t join (select k,sum(subtotal) subtotal,sum(discount) discount from lines group by k) a using(k);
analyze bills;
analyze lines;

-- The demo phone prefix is intentionally non-routable. No contact records are copied.
create temp table guests as
select customer_id as id, customer_id::text as key, min(placed)-interval '10 minutes' as joined,
       max(happened) as last_used
from bills where customer_id is not null group by customer_id;
insert into customers(id, name, phone, birthday, created_at, updated_at, phone_verified_at)
select id, (array['Лиза','Матвей','Саша','Олег','Инна','Михаил','Полина','Катя','Оля','Никита','Марк','Ирина'])[1+pg_temp.roll(key,'name',12)],
  '7000'||lpad(((select count(*) from customers)+row_number() over(order by id))::text,7,'0'),
  case when pg_temp.roll(key,'profile',5)>0 then
    (joined::date-make_interval(years=>(array[16,20,23,26,27,31,34,38,45,51,62])[1+pg_temp.roll(key,'age',11)]))::date
    -pg_temp.roll(key,'birthday',365) end,
  joined, last_used, joined
from guests g where not exists(select from customers c where c.id=g.id);
insert into user_identities(user_id, provider, provider_user_id, linked_at, created_at, updated_at)
select g.id, (array['phone','phone','telegram','max'])[1+pg_temp.roll(g.key,'identity',4)],
  'demo-'||g.key, g.joined, g.joined, g.joined
from guests g join customers c using(id) where not exists(select from user_identities u where u.user_id=g.id);
-- Old fixtures duplicated the synthetic customer's name on the provider record.
-- Only reconcile those exact demo rows. The customer and profile stay unchanged.
update user_identities u set display_name=null
from customers c where u.user_id=c.id and u.provider_user_id='demo-'||c.id::text
  and u.provider in ('telegram','max') and u.display_name=c.name and c.phone like '7000%';
insert into legal_consents(subject_type,subject_id,consent_type,document_version,granted,granted_at,created_at,source_path)
select 'customer',id,'marketing','demo',true,joined,joined,'/demo'
from guests g where pg_temp.roll(key,'consent',100)<58 and not exists
  (select from legal_consents l where l.subject_id=g.id and consent_type='marketing');
insert into loyalty_cards(customer_id,public_code,issued_at,last_used_at)
select id,upper(left(md5(key),12)),joined,last_used from guests where pg_temp.roll(key,'card',100)<74
on conflict (customer_id) do update set last_used_at=greatest(loyalty_cards.last_used_at,excluded.last_used_at);

insert into orders(id, created_at, updated_at, customer_id, customer_name, customer_phone,
  source, location_id, cash_register_id, total, status, payment_status, kitchen_status,
  accepted_at, cooking_started_at, kitchen_started_at, ready_at, kitchen_completed_at, handed_out_at,
  cancelled_at, is_operational, operational_started_at, source_metadata,
  delivery_type, delivery_fee, courier_handed_at, delivery_street, delivery_house,
  delivery_latitude, delivery_longitude, delivery_address_snapshot, delivery_distance_meters,
  delivery_eta_minutes, delivery_zone_validation, delivery_validated_at)
select b.id, placed, happened, customer_id, coalesce(c.name,'Гость'), c.phone,
  source, md5('park')::uuid, case when source='pos' then md5('register')::uuid end, subtotal+fee,
  case when cancelled then 'cancelled' else 'completed' end,
  case when cancelled then 'cancelled' else 'paid' end,
  case when cancelled then 'cancelled' else 'handed_out' end,
  case when not cancelled then placed+interval '2 minutes' end,
  case when not cancelled then placed+interval '3 minutes' end,
  case when not cancelled then placed+interval '3 minutes' end,
  case when not cancelled then ready end, case when not cancelled then happened end,
  case when not cancelled then happened end, case when cancelled then happened end,
  not cancelled, case when not cancelled then placed+interval '1 minute' end, '{"demo":true}',
  case when delivery then 'delivery' else 'pickup' end, fee,
  case when delivery and not cancelled then ready+interval '2 minutes' end,
  case when delivery then 'Демо-квартал' end, case when delivery then house end,
  case when delivery then 55.75 end, case when delivery then 37.61 end,
  case when delivery then jsonb_build_object('street','Демо-квартал','house',house,'demo',true) end,
  case when delivery then 350+pg_temp.roll(k,'route',2600) end, case when delivery then 60 end,
  case when delivery then 'available' end, case when delivery then placed end
from bills b left join customers c on c.id=b.customer_id
cross join lateral (select (1+pg_temp.roll(k,'house',20))::text as house) addr
where source<>'receipt' order by placed;

insert into order_items(order_id, product_id, product_name, unit_price, quantity, line_total, inventory_snapshot_ready)
select b.id, l.product_id, l.name, l.price, l.qty, l.subtotal, true
from bills b join lines l using(k) where b.source<>'receipt';
insert into order_items(order_id, product_name, unit_price, quantity, line_total, item_type)
select id, 'Доставка', fee, 1, fee, 'delivery_fee' from bills where fee>0;
insert into order_item_ingredient_usage(order_item_id, ingredient_id, ingredient_name, quantity_per_item, unit, created_at)
select oi.id, i.id, i.name, r.quantity, r.unit, b.placed
from bills b join order_items oi on oi.order_id=b.id
join product_ingredients r on r.product_id=oi.product_id and r.quantity>0 join ingredients i on i.id=r.ingredient_id;
insert into payments(order_id, provider, provider_payment_id, idempotency_key, status, amount, created_at, paid_at, updated_at,
  provider_status, receipt_registration, provider_created_at, captured_at)
select id, case when delivery then 'yookassa' else method end, 'demo-'||k, 'demo-pay-'||k, 'paid', subtotal+fee,
  placed, placed+interval '1 minute', placed+interval '1 minute',
  case when delivery then 'succeeded' end, case when delivery then 'succeeded' end,
  case when delivery then placed end, case when delivery then placed+interval '1 minute' end
from bills where source<>'receipt' and not cancelled;

-- Payment funnel and fiscal reports read different records. Never enqueue a real payment.
insert into payments(order_id, provider, provider_payment_id, idempotency_key, status, amount, created_at,
  updated_at, provider_created_at, cancelled_at, provider_status)
select id, 'yookassa', 'demo-'||k, 'demo-pay-'||k, 'cancelled', subtotal+fee, placed,
  happened, placed, happened, 'canceled'
from bills where delivery and cancelled;
insert into fiscal_receipts(order_id,payment_id,receipt_type,status,provider_receipt_id,idempotency_key,amount,
  provider,provider_status,receipt_phase,receipt_registration,created_at,updated_at,fiscalized_at)
select b.id, p.id, 'sale', 'issued', 'demo-'||k||'-'||phase, 'demo-fiscal-'||k||'-'||phase, p.amount,
  'yookassa','succeeded',phase,'succeeded',started,started+delay,started+delay
from bills b join payments p on p.order_id=b.id
cross join lateral (values
  ('payment_prepayment',p.paid_at),
  ('prepayment_settlement',b.happened-interval '12 seconds')
) v(phase,started)
cross join lateral (select make_interval(secs=>2+pg_temp.roll(k,phase,9)) as delay) timing
where b.delivery and not b.cancelled;

-- Date automatic creation events back to the order, and close the local kitchen queue.
update order_status_events e set occurred_at=b.placed
from bills b where e.order_id=b.id and e.to_status='new';
update order_outbox e set created_at=b.placed, available_at=b.placed, published_at=b.placed
from bills b where e.aggregate_id=b.id and e.event_type='order.created';
update order_item_kitchen_state s set status='ready', cooking_started_at=b.placed+interval '3 minutes',
  ready_at=b.ready, updated_at=b.ready
from bills b join order_items oi on oi.order_id=b.id
where oi.id=s.order_item_id and not b.cancelled;


insert into loyalty_transactions(customer_id, order_id, type, points, description, created_at, idempotency_key)
select b.customer_id, b.id, 'earn', floor(b.subtotal/20), 'Бонусы за заказ', b.happened, 'demo-earn-'||k
from bills b join loyalty_cards c using(customer_id) where not b.cancelled;
\if :{?bistro}
-- Illustrate linked identities and the ledger only, never redeem points against real orders.
insert into user_identities(user_id,provider,provider_user_id,linked_at,created_at,updated_at)
select c.id,'phone','demo-phone-'||c.id,c.created_at,c.created_at,c.created_at
from customers c join user_identities m on c.id=m.user_id and m.provider='max'
where m.provider_user_id='demo-'||c.id::text and c.phone like '7000%'
  and pg_temp.roll(c.id::text,'dual',3)=0
  and not exists(select 1 from user_identities u where u.user_id=c.id and u.provider='phone');
with eligible as (
  select t.customer_id,max(t.created_at) as last_visit,
    pg_temp.roll(t.customer_id::text,'ledger',2)=0 as redemption
  from loyalty_transactions t join guests g on t.customer_id=g.id
  join customers c on c.id=g.id and c.phone like '7000%'
  where t.idempotency_key like 'demo-earn-%' and pg_temp.roll(t.customer_id::text,'sample',4)=0
  group by t.customer_id having sum(t.points)>=150
)
insert into loyalty_transactions(customer_id,type,points,description,created_at,idempotency_key)
select customer_id,case when redemption then 'spend' else 'adjust' end,
  case when redemption then -100 else 50 end,
  case when redemption then 'Демо · обмен на напиток' else 'Демо · подарок постоянному гостю' end,
  least(now(),last_visit+interval '2 minutes'),'demo-ledger-'||customer_id
from eligible on conflict (idempotency_key) do nothing;
\endif
insert into loyalty_accounts(customer_id, points_balance, total_earned, total_spent)
select customer_id,sum(points),sum(case when type='earn' then points else 0 end),
  -sum(case when type='spend' then points else 0 end)
from loyalty_transactions where customer_id in (select id from guests)
group by customer_id on conflict(customer_id) do update
set points_balance=excluded.points_balance,total_earned=excluded.total_earned,total_spent=excluded.total_spent;

-- Returns reverse the entire basket of a real demo sale, including its discount.
create temp table receipts as
select b.*, k||suffix as receipt_key, kind, happened+delay as closed_at,
  md5('device:'||(1+pg_temp.roll(k,'device',2)))::uuid as device,
  'demo-'||(1+pg_temp.roll(k,'staff',2)+case when extract(hour from happened)>=16 then 2 else 0 end) as employee
from bills b cross join lateral (values
  ('sale','',interval '0 minutes'),
  ('return','-R',interval '4 minutes')
) v(kind,suffix,delay)
where b.source='receipt' and (kind='sale' or (pg_temp.roll(k,'refund',100)<3 and happened+delay<=now()));
insert into evotor_documents(id, connection_id, store_id, device_id, evotor_document_id, document_type,
  document_number, close_date, evotor_employee_id)
select md5('doc:'||receipt_key)::uuid, md5('demo')::uuid, md5('store')::uuid, device, 'demo-'||receipt_key,
  case when kind='sale' then 'SELL' else 'PAYBACK' end, receipt_key, closed_at, employee
from receipts;
insert into evotor_receipts(id, connection_id, document_id, store_id, device_id, external_receipt_id, receipt_type,
  receipt_number, evotor_employee_id, closed_at, subtotal, discount, total, payment_types, synchronized_at)
select md5('receipt:'||receipt_key)::uuid, md5('demo')::uuid, md5('doc:'||receipt_key)::uuid, md5('store')::uuid,
  device, 'demo-'||receipt_key, kind, receipt_key, employee, closed_at, subtotal, saving, subtotal-saving,
  jsonb_build_array(jsonb_build_object('type',upper(method),'sum',subtotal-saving)), closed_at
from receipts;
insert into evotor_receipt_items(receipt_id,source_key,evotor_product_id,name,quantity,unit_price,discount,line_total)
select md5('receipt:'||r.receipt_key)::uuid, r.receipt_key||'-'||l.slug, l.slug, l.name,
  l.qty, l.price, l.discount, l.subtotal-l.discount
from receipts r join lines l using(k);

\if :{?bistro}
update demo.bistro set through=now();
\else
update demo.history set through=now();
\endif
commit;
\if :first_run
analyze;
\endif
