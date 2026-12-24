begin;

do $test$
declare
  v_ingredient uuid;
  v_unpacked uuid;
  v_product uuid;
  v_constraint text;
begin
  insert into public.ingredients (name, unit, package_size, package_price, cost_per_unit, waste_percent)
  values ('QA inventory pack', 'pcs', 10, 2000, 200, 20)
  returning id into v_ingredient;

  -- Receive two packs for the new price and keep the configured package size.
  perform public.apply_inventory_movement_atomic(v_ingredient, 'receipt', 20, null, 'QA', null, 'admin', 2000, true);
  update public.ingredients set waste_percent = 21 where id = v_ingredient;
  if not exists (select 1 from public.ingredients where id = v_ingredient
      and package_size = 10 and package_price = 1000 and cost_per_unit = 100 and waste_percent = 21) then
    raise exception 'The price per item and per pack are inconsistent after changing waste.';
  end if;

  perform public.apply_inventory_movement_atomic(v_ingredient, 'receipt', 10, null, 'QA', null, 'admin', 800, false);
  if not exists (select 1 from public.ingredients where id = v_ingredient and package_price = 1000 and cost_per_unit = 100) then
    raise exception 'A receipt without price updates modified the catalog.';
  end if;

  begin
    perform public.apply_inventory_movement_atomic(v_ingredient, 'receipt', 10, null, 'QA', null, 'admin', 0, true);
    raise exception sqlstate 'P0002' using message = 'A receipt with no price updated the catalog.';
  exception when raise_exception then
    if not exists (select 1 from public.inventory_items where ingredient_id = v_ingredient and current_quantity = 30) then
      raise exception 'A rejected receipt left a quantity change.';
    end if;
  end;

  insert into public.ingredients (name, unit) values ('QA inventory loose', 'g') returning id into v_unpacked;
  perform public.apply_inventory_movement_atomic(v_unpacked, 'receipt', 100, null, 'QA', null, 'admin', 20, true);
  if not exists (select 1 from public.ingredients where id = v_unpacked
       and package_size is null and package_price is null and cost_per_unit = 0.2) then
    raise exception 'A receipt for loose ingredients incorrectly invented a pack.';
  end if;

  insert into public.products (name, slug, category, price)
  values ('QA inventory recipe', 'qa-inventory-recipe-' || gen_random_uuid()::text, 'Тест', 250)
  returning id into v_product;

  insert into public.product_ingredients (product_id, ingredient_id, quantity, unit)
  values (v_product, v_ingredient, 2, 'pcs');

  begin
    update public.product_ingredients set unit = 'g' where product_id = v_product;
    raise exception 'The recipe accepted grams for an ingredient tracked in pieces.';
  exception when check_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint is distinct from 'product_ingredients_matching_unit' then raise; end if;
  end;

  begin
    update public.ingredients set unit = 'g' where id = v_ingredient;
    raise exception 'An ingredient still referenced by the recipe and inventory changed its unit.';
  exception when check_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint is distinct from 'ingredients_unit_in_use' then raise; end if;
  end;
end
$test$;

rollback;
