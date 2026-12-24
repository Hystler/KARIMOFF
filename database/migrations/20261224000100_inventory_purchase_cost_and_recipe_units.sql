create or replace function public.apply_inventory_movement_atomic(
  p_ingredient_id uuid,
  p_movement_type text,
  p_quantity numeric,
  p_new_quantity numeric,
  p_reason text,
  p_comment text,
  p_created_by text,
  p_package_price numeric default null,
  p_update_cost boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_ingredient public.ingredients%rowtype;
  v_item public.inventory_items%rowtype;
  v_delta numeric;
  v_next numeric;
begin
  if p_movement_type not in ('receipt', 'write_off', 'correction', 'return') then
    raise exception using errcode = 'P0001', message = 'Некорректный тип движения.';
  end if;

  select * into v_ingredient
  from public.ingredients
  where id = p_ingredient_id
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'Ингредиент не найден.';
  end if;

  insert into public.inventory_items (ingredient_id, current_quantity, unit)
  values (p_ingredient_id, 0, v_ingredient.unit)
  on conflict (ingredient_id) do nothing;

  select * into v_item
  from public.inventory_items
  where ingredient_id = p_ingredient_id
  for update;

  if p_movement_type = 'correction' then
    if p_new_quantity is null or p_new_quantity < 0 then
      raise exception using errcode = 'P0001', message = 'Остаток не может быть отрицательным.';
    end if;
    v_delta := p_new_quantity - v_item.current_quantity;
    v_next := p_new_quantity;
  elsif p_movement_type in ('receipt', 'return') then
    if p_quantity is null or p_quantity <= 0 then
      raise exception using errcode = 'P0001', message = 'Количество должно быть больше нуля.';
    end if;
    v_delta := p_quantity;
    v_next := v_item.current_quantity + p_quantity;
  else
    if p_quantity is null or p_quantity <= 0 then
      raise exception using errcode = 'P0001', message = 'Количество должно быть больше нуля.';
    end if;
    if v_item.current_quantity < p_quantity then
      raise exception using errcode = 'P0001', message = 'Недостаточно остатка для списания.';
    end if;
    v_delta := -p_quantity;
    v_next := v_item.current_quantity - p_quantity;
  end if;

  update public.inventory_items
  set current_quantity = v_next, unit = v_ingredient.unit, updated_at = now()
  where id = v_item.id;

  if p_movement_type = 'receipt' and p_update_cost then
    if p_package_price is null or p_package_price <= 0 or p_package_price = 'NaN'::numeric
        or p_package_price = 'Infinity'::numeric then
      raise exception using errcode = 'P0001', message = 'Укажите сумму закупки больше нуля.';
    end if;

    -- Keep the configured package size. A receipt can contain several packages
    -- or a fraction of one, and an unpackaged ingredient still has no package.
    update public.ingredients
    set cost_per_unit = p_package_price / p_quantity,
        package_price = case when v_ingredient.package_size > 0
          then p_package_price * v_ingredient.package_size / p_quantity
          else null end,
        updated_at = now()
    where id = p_ingredient_id;
  end if;

  insert into public.inventory_movements (
    ingredient_id, movement_type, quantity, unit, reason, comment, created_by
  )
  values (
    p_ingredient_id, p_movement_type, v_delta, v_ingredient.unit,
    nullif(btrim(coalesce(p_reason, '')), ''),
    nullif(btrim(coalesce(p_comment, '')), ''),
    coalesce(nullif(btrim(p_created_by), ''), 'system')
  );

  insert into public.audit_logs (
    actor_type, action, entity_type, entity_id, metadata
  )
  values (
    case when p_created_by = 'admin' then 'admin' else 'system' end,
    'inventory.' || p_movement_type,
    'ingredient',
    p_ingredient_id::text,
    jsonb_build_object('delta', v_delta, 'new_quantity', v_next, 'unit', v_ingredient.unit)
  );

  return jsonb_build_object('ok', true, 'new_quantity', v_next, 'delta', v_delta);
end
$$;

-- New and edited quantities always use the unit tracked by the ingredient.
-- Lock the referenced row so a concurrent change of its unit cannot pass both checks.
create or replace function public.check_product_ingredient_unit()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_unit text;
begin
  select unit into v_unit from public.ingredients where id = new.ingredient_id for share;
  if found and new.unit is distinct from v_unit then
    raise exception using errcode = '23514', constraint = 'product_ingredients_matching_unit',
      message = 'Единица состава должна совпадать с единицей учёта ингредиента.';
  end if;
  return new;
end
$$;

drop trigger if exists check_product_ingredient_unit on public.product_ingredients;
create trigger check_product_ingredient_unit
before insert or update of ingredient_id, unit, quantity, extra_quantity on public.product_ingredients
for each row execute function public.check_product_ingredient_unit();

-- Changing dimension in place would reinterpret existing quantities and costs.
create or replace function public.check_ingredient_unit_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.unit is distinct from old.unit and (
    exists (select 1 from public.product_ingredients where ingredient_id = old.id)
    or exists (select 1 from public.inventory_items where ingredient_id = old.id)
    or exists (select 1 from public.inventory_movements where ingredient_id = old.id)
    or exists (select 1 from public.production_recipe_items where ingredient_id = old.id)
    or exists (select 1 from public.production_recipes where output_ingredient_id = old.id)
    or exists (select 1 from public.product_modifier_options
      where ingredient_id = old.id or replacement_ingredient_id = old.id)
  ) then
    raise exception using errcode = '23514', constraint = 'ingredients_unit_in_use',
      message = 'Единица уже используется в составе, производстве или на складе. Создайте ингредиент с нужной единицей.';
  end if;
  return new;
end
$$;

drop trigger if exists check_ingredient_unit_change on public.ingredients;
create trigger check_ingredient_unit_change
before update of unit on public.ingredients
for each row execute function public.check_ingredient_unit_change();
