alter table public.production_recipes
  add column if not exists portions_per_batch integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.production_recipes'::regclass
      and conname = 'production_recipes_portions_per_batch_check'
  ) then
    alter table public.production_recipes
      add constraint production_recipes_portions_per_batch_check
      check (
        portions_per_batch is null
        or (portions_per_batch between 1 and 1000000 and output_unit in ('g', 'kg', 'ml', 'l'))
      );
  end if;
end
$$;

create or replace function public.save_portioned_production_recipe_atomic(
  p_recipe_id uuid,
  p_name text,
  p_output_ingredient_id uuid,
  p_category text,
  p_output_quantity numeric,
  p_output_unit text,
  p_batch_duration_minutes integer,
  p_planned_batches_per_month numeric,
  p_sale_price_per_output_unit numeric,
  p_notes text,
  p_is_active boolean,
  p_sort_order integer,
  p_components jsonb,
  p_expenses jsonb,
  p_portions_per_batch integer
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_recipe_id uuid;
begin
  if p_portions_per_batch is not null then
    if p_portions_per_batch not between 1 and 1000000 then
      raise exception using errcode = 'P0001', message = 'Укажите целое количество порций от 1 до 1 000 000.';
    end if;
    if p_output_unit is null or p_output_unit not in ('g', 'kg', 'ml', 'l') then
      raise exception using errcode = 'P0001', message = 'Для порций укажите единицу веса или объёма.';
    end if;
  end if;

  -- Clear the count before changing the unit to pcs so the row constraint holds throughout the save.
  if p_output_unit = 'pcs' and p_recipe_id is not null then
    update public.production_recipes
    set portions_per_batch = null
    where id = p_recipe_id;
  end if;

  v_recipe_id := public.save_production_recipe_atomic(
    p_recipe_id, p_name, p_output_ingredient_id, p_category, p_output_quantity, p_output_unit,
    p_batch_duration_minutes, p_planned_batches_per_month, p_sale_price_per_output_unit,
    p_notes, p_is_active, p_sort_order, p_components, p_expenses
  );

  update public.production_recipes
  set portions_per_batch = p_portions_per_batch
  where id = v_recipe_id and portions_per_batch is distinct from p_portions_per_batch;

  return v_recipe_id;
end
$$;

revoke all on function public.save_portioned_production_recipe_atomic(
  uuid, text, uuid, text, numeric, text, integer, numeric, numeric, text, boolean, integer, jsonb, jsonb, integer
) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.save_portioned_production_recipe_atomic(
      uuid, text, uuid, text, numeric, text, integer, numeric, numeric, text, boolean, integer, jsonb, jsonb, integer
    ) to service_role;
  end if;
  if exists (select 1 from pg_roles where rolname = 'karimoff_app') then
    grant execute on function public.save_portioned_production_recipe_atomic(
      uuid, text, uuid, text, numeric, text, integer, numeric, numeric, text, boolean, integer, jsonb, jsonb, integer
    ) to karimoff_app;
  end if;
end
$$;
