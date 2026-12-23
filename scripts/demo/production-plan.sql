-- Synthetic production card for the demo garlic sauce; no actual output or stock movement.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if current_database() <> 'acore_demo' or to_regclass('demo.history') is null then
    raise exception 'Expected a local ACORE demo with synthetic sales';
  end if;
  perform pg_advisory_xact_lock(hashtext('acore_demo.production_plan'));
end $$;
create table if not exists demo.production_plan_seed (id integer primary key check (id = 1));

do $$
declare
  sauce uuid := md5('supply:garlic')::uuid;
  card uuid := md5('demo:production:garlic-sauce')::uuid;
begin
  if exists (select 1 from demo.production_plan_seed) then return; end if;

  -- Respect a changed/deleted demo ingredient and a staff-created production card.
  if not exists (select 1 from public.ingredients where id = sauce and name = 'Соус чесночный' and unit = 'g' and is_active)
     or exists (select 1 from public.production_recipes where output_ingredient_id = sauce or id = card)
     or exists (select 1 from public.ingredients where id in (
       md5('demo:raw:mayonnaise')::uuid, md5('demo:raw:yogurt')::uuid, md5('demo:raw:garlic')::uuid, md5('demo:raw:herbs')::uuid
     )) then
    insert into demo.production_plan_seed values (1);
    return;
  end if;

  insert into public.ingredients (id, name, category, unit, package_size, package_price, cost_per_unit, sort_order)
  values
    (md5('demo:raw:mayonnaise')::uuid, 'Майонез для соусов', 'Сырьё заготовок', 'g', 1000, 245, 0.245, 201),
    (md5('demo:raw:yogurt')::uuid, 'Йогурт натуральный', 'Сырьё заготовок', 'g', 1000, 190, 0.19, 202),
    (md5('demo:raw:garlic')::uuid, 'Чеснок очищенный', 'Сырьё заготовок', 'g', 500, 245, 0.49, 203),
    (md5('demo:raw:herbs')::uuid, 'Зелень сушёная', 'Сырьё заготовок', 'g', 100, 95, 0.95, 204);
  insert into public.inventory_items (ingredient_id, current_quantity, min_quantity, unit, location)
  values
    (md5('demo:raw:mayonnaise')::uuid, 1600, 1000, 'g', 'Основной склад'),
    (md5('demo:raw:yogurt')::uuid, 950, 1000, 'g', 'Основной склад'),
    (md5('demo:raw:garlic')::uuid, 360, 200, 'g', 'Основной склад'),
    (md5('demo:raw:herbs')::uuid, 80, 50, 'g', 'Основной склад');
  insert into public.production_recipes (id, name, output_ingredient_id, category, output_quantity, output_unit,
    portions_per_batch, batch_duration_minutes, planned_batches_per_month, sale_price_per_output_unit, notes)
  values (card, 'Чесночный соус', sauce, 'Соусы', 1200, 'g', 40, 25, 40, 0,
    'Демо-карта. 40 порций по 30 г из одной партии.');
  insert into public.production_recipe_items (recipe_id, ingredient_id, quantity, unit, is_primary, sort_order)
  values
    (card, md5('demo:raw:mayonnaise')::uuid, 820, 'g', true, 1),
    (card, md5('demo:raw:yogurt')::uuid, 365, 'g', false, 2),
    (card, md5('demo:raw:garlic')::uuid, 45, 'g', false, 3),
    (card, md5('demo:raw:herbs')::uuid, 25, 'g', false, 4);
  insert into demo.production_plan_seed values (1);
end $$;
commit;
