-- Historical valuation begins when this migration acquires the catalog locks. Existing
-- sales have no trustworthy historical price/recipe history and must remain estimates.
-- Catalog revisions and source-line valuations are append-only business evidence.
lock table public.ingredients, public.products, public.product_ingredients,
  public.product_modifier_groups, public.product_modifier_options,
  public.evotor_products, public.evotor_product_mappings,
  public.order_items, public.order_item_ingredient_usage,
  public.evotor_receipts, public.evotor_receipt_items in share row exclusive mode;

create table if not exists public.analytics_cost_history_start (
  singleton boolean primary key default true check (singleton),
  installed_at timestamptz not null
);
insert into public.analytics_cost_history_start (singleton, installed_at)
values (true, clock_timestamp()) on conflict do nothing;

-- Revision rows have no foreign keys to mutable catalog records. Deletions are
-- tombstones, so a late receipt can still resolve its original catalog composition.
create table if not exists public.analytics_food_cost_catalog_history (
  revision_id bigint generated always as identity primary key,
  kind text not null check (kind in (
    'ingredient', 'product', 'recipe', 'modifier_group', 'modifier_option',
    'evotor_product', 'evotor_mapping', 'evotor_identity'
  )),
  parent_key text not null default '',
  entity_key text not null,
  valid_from timestamptz not null,
  deleted boolean not null default false,
  data jsonb not null check (jsonb_typeof(data) = 'object')
);
create index if not exists analytics_food_cost_catalog_as_of_idx
  on public.analytics_food_cost_catalog_history
  (kind, parent_key, entity_key, valid_from desc, revision_id desc);

create table if not exists public.analytics_sale_food_costs (
  source text not null check (source in ('web', 'pos_evotor')),
  source_parent_key text not null,
  source_item_key text not null,
  source_parent_id uuid not null,
  source_record_id uuid not null,
  cost_at timestamptz not null,
  recorded_at timestamptz not null default clock_timestamp(),
  unit_food_cost numeric check (unit_food_cost >= 0),
  is_mapped boolean not null,
  cost_basis text not null check (cost_basis in ('historical', 'estimate', 'unavailable')),
  unavailable_reason text,
  source_fingerprint jsonb,
  evidence jsonb not null check (jsonb_typeof(evidence) = 'object'),
  primary key (source, source_parent_key, source_item_key),
  check ((unit_food_cost is null) = (cost_basis = 'unavailable')),
  check ((cost_basis = 'historical') = (unavailable_reason is null))
);
create index if not exists analytics_food_cost_source_record_idx
  on public.analytics_sale_food_costs (source, source_record_id);

-- Persist only fields relevant to composition or costing, not full operational rows.
create or replace function public.analytics_food_cost_catalog_data(p_kind text, p_row jsonb)
returns jsonb
language sql immutable strict
set search_path = pg_catalog, public
as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
  from jsonb_each(p_row)
  where key = any(case p_kind
    when 'ingredient' then array['unit', 'cost_per_unit', 'waste_percent']
    when 'product' then array['slug']
    when 'recipe' then array['ingredient_id', 'quantity', 'unit']
    when 'modifier_group' then array['name']
    when 'modifier_option' then array['modifier_type', 'ingredient_id',
      'replacement_ingredient_id', 'quantity_delta', 'unit']
    when 'evotor_product' then array['evotor_product_id']
    when 'evotor_mapping' then array['karimoff_product_id', 'status']
    else array[]::text[]
  end)
$$;

-- Every row of a catalog edit is versioned in the same transaction as the change.
-- Deferred triggers use the timestamp of the committing statement for the effective
-- time. A multi-row recipe edit is therefore visible as one committed revision set.
create or replace function public.capture_analytics_food_cost_catalog()
returns trigger
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_kind text := tg_argv[0];
  v_parent_column text := tg_argv[1];
  v_old_row jsonb;
  v_new_row jsonb;
  v_old_parent text;
  v_new_parent text;
  v_old_data jsonb;
  v_new_data jsonb;
  v_valid_from timestamptz := statement_timestamp();
begin
  if tg_op <> 'INSERT' then
    v_old_row := to_jsonb(old);
    v_old_parent := coalesce(v_old_row->>v_parent_column, '');
    v_old_data := public.analytics_food_cost_catalog_data(v_kind, v_old_row);
  end if;
  if tg_op <> 'DELETE' then
    v_new_row := to_jsonb(new);
    v_new_parent := coalesce(v_new_row->>v_parent_column, '');
    v_new_data := public.analytics_food_cost_catalog_data(v_kind, v_new_row);
  end if;
  if v_old_row is not null and (
    v_new_row is null or v_old_parent is distinct from v_new_parent
    or v_old_row->>'id' is distinct from v_new_row->>'id'
  ) then
    insert into public.analytics_food_cost_catalog_history
      (kind, parent_key, entity_key, valid_from, deleted, data)
    values (v_kind, v_old_parent, v_old_row->>'id', v_valid_from, true, '{}'::jsonb);
  end if;
  if v_new_row is not null and (
    v_new_parent is distinct from v_old_parent or v_new_data is distinct from v_old_data
    or v_old_row->>'id' is distinct from v_new_row->>'id'
  ) then
    insert into public.analytics_food_cost_catalog_history
      (kind, parent_key, entity_key, valid_from, data)
    values (v_kind, v_new_parent, v_new_row->>'id', v_valid_from, v_new_data);
  end if;
  return null;
end
$$;

-- The locked baseline captures today's known catalog only; it establishes no earlier value.
with catalog(kind, parent_key, entity_key, row_data) as (
  select 'ingredient', '', id::text, to_jsonb(i) from public.ingredients i
  union all select 'product', '', id::text, to_jsonb(p) from public.products p
  union all select 'recipe', coalesce(product_id::text, ''), id::text, to_jsonb(r)
    from public.product_ingredients r
  union all select 'modifier_group', product_id::text, id::text, to_jsonb(g)
    from public.product_modifier_groups g
  union all select 'modifier_option', group_id::text, id::text, to_jsonb(o)
    from public.product_modifier_options o
  union all select 'evotor_product', store_id::text, id::text, to_jsonb(e)
    from public.evotor_products e
  union all select 'evotor_mapping', evotor_product_id::text, id::text, to_jsonb(m)
    from public.evotor_product_mappings m
)
insert into public.analytics_food_cost_catalog_history
  (kind, parent_key, entity_key, valid_from, data)
select c.kind, c.parent_key, c.entity_key, start.installed_at,
  public.analytics_food_cost_catalog_data(c.kind, c.row_data)
from catalog c cross join public.analytics_cost_history_start start
where not exists (
  select 1 from public.analytics_food_cost_catalog_history history
  where history.kind = c.kind and history.parent_key = c.parent_key
    and history.entity_key = c.entity_key
);

-- The identity rules below are generated from data/analytics/evotor-food-cost-identities.json
-- via foodCostIdentityRows(). A manifest change must append its revised rule(s) with
-- their effective date in a follow-up migration, preserving old revisions for late imports.
insert into public.analytics_food_cost_catalog_history
  (kind, parent_key, entity_key, valid_from, data)
select 'evotor_identity', rule->>'store_id', rule->>'sku', start.installed_at, rule
from jsonb_array_elements($identity_rules$[
  {"sku":"ebb1161e-3ecb-4180-93b8-e6d793d8330a","names":["картофель по-деревенски 150 гр."],"kind":"portion","product_slug":"kartofel-po-derevenski","ingredient_id":"fe514676-cd2f-4b80-9171-44c8dcfa21e6","quantity":150,"unit":"g","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"ebf2f604-0bad-41c2-8a9f-a80da7bfc050","names":["картофель по-деревенски 200 гр."],"kind":"portion","product_slug":"kartofel-po-derevenski","ingredient_id":"fe514676-cd2f-4b80-9171-44c8dcfa21e6","quantity":200,"unit":"g","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"8c446400-8f03-4e33-abb5-0bd94dbd3498","names":["картофель фри 150 гр."],"kind":"portion","product_slug":"kartoshka-fri","ingredient_id":"2305b9c4-08fb-4e62-87bc-d20e50c85882","quantity":150,"unit":"g","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"80b15fce-2883-4999-be95-1fd78d3f236b","names":["картофель фри 200 гр."],"kind":"portion","product_slug":"kartoshka-fri","ingredient_id":"2305b9c4-08fb-4e62-87bc-d20e50c85882","quantity":200,"unit":"g","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"2215ee8f-f897-4471-b4cb-35af138c60a5","names":["королевские креветки в панировке 6 шт."],"kind":"portion","product_slug":"krevetki-v-panirovke","ingredient_id":"2b315ebc-cd46-48e9-a188-d39c9ddffabf","quantity":6,"unit":"pcs","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"a006e476-7ce9-44c6-a90d-135235fd4b6d","names":["королевские креветки в панировке 12 шт."],"kind":"portion","product_slug":"krevetki-v-panirovke","ingredient_id":"2b315ebc-cd46-48e9-a188-d39c9ddffabf","quantity":12,"unit":"pcs","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"c74b0900-17da-4b80-8977-15da82fa0336","names":["крылышки барбекю 8 шт."],"kind":"portion","product_slug":"krylyshki-barbekyu","ingredient_id":"7d1a1972-16c7-4f43-b852-e4e0c30f6f5b","quantity":8,"unit":"pcs","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"5860b55d-5efb-4e00-8a3f-321a314d6e2f","names":["крылышки барбекю 16 шт."],"kind":"portion","product_slug":"krylyshki-barbekyu","ingredient_id":"7d1a1972-16c7-4f43-b852-e4e0c30f6f5b","quantity":16,"unit":"pcs","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"9d2f1691-3051-4cf9-a948-7df1049ece05","names":["наггетсы 6 шт."],"kind":"portion","product_slug":"naggetsy","ingredient_id":"ea8b041a-7efd-4f82-859b-972c3ce2dfc5","quantity":6,"unit":"pcs","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"cddd60f0-ea02-4643-a94b-87371cc44631","names":["наггетсы 12 шт."],"kind":"portion","product_slug":"naggetsy","ingredient_id":"ea8b041a-7efd-4f82-859b-972c3ce2dfc5","quantity":12,"unit":"pcs","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"36bf2cee-80ae-4898-a44e-fe314eec7159","names":["сырные палочки 6 шт."],"kind":"portion","product_slug":"syrnye-palochki","ingredient_id":"657fdd55-7cf8-4ecc-85d3-07a968e311c2","quantity":6,"unit":"pcs","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"c4c9945e-32d2-4e43-9915-2a474d09b3cd","names":["сырные палочки 12 шт."],"kind":"portion","product_slug":"syrnye-palochki","ingredient_id":"657fdd55-7cf8-4ecc-85d3-07a968e311c2","quantity":12,"unit":"pcs","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"86933c56-c863-485b-95eb-29263582f7d4","names":["мини шаурма"],"kind":"recipe","product_slug":"mini-shaurma","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"4af7d942-1521-4c10-9acd-08e1f44eafc4","names":["биф ролл"],"kind":"recipe","product_slug":"beef-roll","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"2c929b5e-2922-4f48-8b10-960c4633395d","names":["татарин"],"kind":"recipe","product_slug":"tatarin","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"03ac2e63-f8f2-442b-bfa2-6ccecdf07651","names":["чикен ролл"],"kind":"recipe","product_slug":"chicken-roll","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"158e3d05-799c-4d85-9904-ddcc1beb9c90","names":["чикен бургер"],"kind":"recipe","product_slug":"chickenburger","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"9ee927e0-2479-4ed5-b63c-25c1b5fb6461","names":["курица 90гр"],"kind":"component","ingredient_id":"7c857ea4-1b67-4f90-a223-667cc694553c","quantity":90,"unit":"g","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"59b53ba4-bc39-4b9b-87e4-0baf546f9659","names":["свинина 90гр"],"kind":"component","ingredient_id":"03823e02-5f82-4ff9-8a45-9067979b7bb0","quantity":90,"unit":"g","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"ba111d9d-b683-4a15-87c3-a85983d73f69","names":["ломтик сыра"],"kind":"component","ingredient_id":"eca4a2d2-043b-437a-9d55-e490c8f96a50","quantity":1,"unit":"pcs","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"04de4719-6f31-4105-92c1-a11d081a56a0","names":["сырные палочки"],"kind":"component","ingredient_id":"657fdd55-7cf8-4ecc-85d3-07a968e311c2","quantity":1,"unit":"pcs","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"7a592dad-61f7-4deb-ad46-5729af75ce19","names":["котлета из говядины"],"kind":"component","ingredient_id":"5479d61f-ea8d-4654-a034-8e74f737ab8c","quantity":110,"unit":"g","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"sku":"d607435d-2dbd-4c10-bb2d-6a1436605136","names":["лаваш"],"kind":"component","ingredient_id":"d6483dcf-5eab-421c-a0ee-b29f993ddc70","quantity":1,"unit":"pcs","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"aydahobox","original_ingredient_id":"7c857ea4-1b67-4f90-a223-667cc694553c","quantity":90,"unit":"g","sku":"6990e9a1-2999-48b3-807a-d1cbe77af4df","names":["айдахо бокс с курицей"],"ingredient_id":"7c857ea4-1b67-4f90-a223-667cc694553c","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"aydahobox","original_ingredient_id":"7c857ea4-1b67-4f90-a223-667cc694553c","quantity":90,"unit":"g","sku":"ca08de1b-6a69-4f93-b94d-14540a8f8887","names":["айдахо бокс со свининой"],"ingredient_id":"03823e02-5f82-4ff9-8a45-9067979b7bb0","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"aydahobox","original_ingredient_id":"7c857ea4-1b67-4f90-a223-667cc694553c","quantity":90,"unit":"g","sku":"daaab4dd-7468-4a99-afa6-7e51b175493a","names":["айдахо бокс с говядиной"],"ingredient_id":"0a985a10-71aa-4fd9-a047-04d5e240f8b7","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"boxfood","original_ingredient_id":"7c857ea4-1b67-4f90-a223-667cc694553c","quantity":90,"unit":"g","sku":"1efe3a31-4def-4c16-9acb-c66054ced0b0","names":["бокс фуд с курицей"],"ingredient_id":"7c857ea4-1b67-4f90-a223-667cc694553c","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"boxfood","original_ingredient_id":"7c857ea4-1b67-4f90-a223-667cc694553c","quantity":90,"unit":"g","sku":"b708d0dc-50f8-4eb6-b587-51349277a24c","names":["бокс фуд со свининой"],"ingredient_id":"03823e02-5f82-4ff9-8a45-9067979b7bb0","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"boxfood","original_ingredient_id":"7c857ea4-1b67-4f90-a223-667cc694553c","quantity":90,"unit":"g","sku":"3c8bf670-1efd-4b34-99f1-d3765ed01b94","names":["бокс фуд с говядиной"],"ingredient_id":"0a985a10-71aa-4fd9-a047-04d5e240f8b7","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"hot-dog-barbekyu","original_ingredient_id":"a84bf3a1-912f-48a3-8508-0c4d9dd16e34","quantity":1,"unit":"pcs","sku":"b09c86cc-6ef9-4127-9f7f-a362eff166c0","names":["хот-дог барбекю курица"],"ingredient_id":"3cdf1255-89b9-44b2-8000-3b05a203be81","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"hot-dog-barbekyu","original_ingredient_id":"a84bf3a1-912f-48a3-8508-0c4d9dd16e34","quantity":1,"unit":"pcs","sku":"f7a6d1aa-acd5-4cf1-bda8-82195bf4e935","names":["хот-дог барбекю свинина"],"ingredient_id":"a84bf3a1-912f-48a3-8508-0c4d9dd16e34","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"hot-dog-barbekyu","original_ingredient_id":"a84bf3a1-912f-48a3-8508-0c4d9dd16e34","quantity":1,"unit":"pcs","sku":"888c7b03-acfa-4164-9e57-5f6c295d3195","names":["хот-дог барбекю говядина"],"ingredient_id":"31a83671-8e69-4dbd-b037-4a1533dd6786","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"hot-dog-datskiy","original_ingredient_id":"a84bf3a1-912f-48a3-8508-0c4d9dd16e34","quantity":1,"unit":"pcs","sku":"4627f888-b519-434d-8a2e-c8c5994ab722","names":["хот-дог датский курица"],"ingredient_id":"3cdf1255-89b9-44b2-8000-3b05a203be81","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"hot-dog-datskiy","original_ingredient_id":"a84bf3a1-912f-48a3-8508-0c4d9dd16e34","quantity":1,"unit":"pcs","sku":"fc647b81-bd91-4601-b11c-949e26b2a617","names":["хот-дог датский свинина"],"ingredient_id":"a84bf3a1-912f-48a3-8508-0c4d9dd16e34","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"hot-dog-datskiy","original_ingredient_id":"a84bf3a1-912f-48a3-8508-0c4d9dd16e34","quantity":1,"unit":"pcs","sku":"91ff72ed-5ec1-41cc-9a41-4acba1b088e6","names":["хот-дог датский говядина"],"ingredient_id":"31a83671-8e69-4dbd-b037-4a1533dd6786","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"hot-dog-itali","original_ingredient_id":"a84bf3a1-912f-48a3-8508-0c4d9dd16e34","quantity":1,"unit":"pcs","sku":"d7edf6d8-53e6-424c-993e-7dc9e302d401","names":["хот-дог итали курица"],"ingredient_id":"3cdf1255-89b9-44b2-8000-3b05a203be81","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"hot-dog-itali","original_ingredient_id":"a84bf3a1-912f-48a3-8508-0c4d9dd16e34","quantity":1,"unit":"pcs","sku":"84330c26-4de5-4b01-bcf7-badd9058244a","names":["хот-дог итали свинина"],"ingredient_id":"a84bf3a1-912f-48a3-8508-0c4d9dd16e34","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"hot-dog-itali","original_ingredient_id":"a84bf3a1-912f-48a3-8508-0c4d9dd16e34","quantity":1,"unit":"pcs","sku":"447be292-7ef0-4df1-8735-5dd50bc4d668","names":["хот-дог итали говядина"],"ingredient_id":"31a83671-8e69-4dbd-b037-4a1533dd6786","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"frenchdog","original_ingredient_id":"a84bf3a1-912f-48a3-8508-0c4d9dd16e34","quantity":1,"unit":"pcs","sku":"90d78d55-70a2-4a21-88f0-8c21d003c3f1","names":["френчдог курица"],"ingredient_id":"3cdf1255-89b9-44b2-8000-3b05a203be81","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"frenchdog","original_ingredient_id":"a84bf3a1-912f-48a3-8508-0c4d9dd16e34","quantity":1,"unit":"pcs","sku":"6ecd22b9-99e2-468a-9dcb-4a1a4281b6a9","names":["френчдог свинина"],"ingredient_id":"a84bf3a1-912f-48a3-8508-0c4d9dd16e34","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"},
  {"product_slug":"frenchdog","original_ingredient_id":"a84bf3a1-912f-48a3-8508-0c4d9dd16e34","quantity":1,"unit":"pcs","sku":"9885255c-481f-4a2e-a0d4-cd8cc887cc9e","names":["френчдог говядина"],"ingredient_id":"31a83671-8e69-4dbd-b037-4a1533dd6786","kind":"replacement","store_id":"20210531-CD63-40C9-8068-51E33151C208","valid_from":"2026-09-11T00:00:00+03:00"}
]$identity_rules$::jsonb) rule
cross join public.analytics_cost_history_start start
where not exists (select 1 from public.analytics_food_cost_catalog_history history
  where history.kind = 'evotor_identity' and history.parent_key = rule->>'store_id'
    and history.entity_key = rule->>'sku');

do $$
declare
  v_table text;
  v_kind text;
  v_parent text;
begin
  for v_table, v_kind, v_parent in values
    ('ingredients', 'ingredient', ''),
    ('products', 'product', ''),
    ('product_ingredients', 'recipe', 'product_id'),
    ('product_modifier_groups', 'modifier_group', 'product_id'),
    ('product_modifier_options', 'modifier_option', 'group_id'),
    ('evotor_products', 'evotor_product', 'store_id'),
    ('evotor_product_mappings', 'evotor_mapping', 'evotor_product_id')
  loop
    execute format('drop trigger if exists analytics_food_cost_catalog_revision on public.%I', v_table);
    execute format(
      'create constraint trigger analytics_food_cost_catalog_revision
        after insert or update or delete on public.%I
        deferrable initially deferred for each row
        execute function public.capture_analytics_food_cost_catalog(%L, %L)',
      v_table, v_kind, v_parent
    );
  end loop;
end
$$;

create or replace function public.analytics_food_cost_catalog_rows_at(
  p_kind text, p_parent_key text, p_as_of timestamptz
)
returns table (entity_key text, revision_id bigint, valid_from timestamptz, data jsonb)
language sql stable
set search_path = pg_catalog, public
as $$
  select revision.entity_key, revision.revision_id, revision.valid_from, revision.data
  from (
    select distinct on (history.entity_key) history.*
    from public.analytics_food_cost_catalog_history history
    where history.kind = p_kind and history.parent_key = p_parent_key
      and history.valid_from <= p_as_of
    order by history.entity_key, history.valid_from desc, history.revision_id desc
  ) revision
  where not revision.deleted
$$;

create or replace function public.analytics_ingredient_cost_at(
  p_ingredient_id uuid, p_as_of timestamptz
)
returns table (
  ingredient_id uuid, valid_from timestamptz, unit text, cost_per_unit numeric,
  waste_percent numeric, revision_id bigint
)
language sql stable
set search_path = pg_catalog, public
as $$
  select p_ingredient_id, revision.valid_from, revision.data->>'unit',
    (revision.data->>'cost_per_unit')::numeric, (revision.data->>'waste_percent')::numeric,
    revision.revision_id
  from (
    select history.*
    from public.analytics_food_cost_catalog_history history
    where history.kind = 'ingredient' and history.parent_key = ''
      and history.entity_key = p_ingredient_id::text and history.valid_from <= p_as_of
    order by history.valid_from desc, history.revision_id desc
    limit 1
  ) revision
  where not revision.deleted
$$;

create or replace function public.analytics_ingredient_costs_at(p_as_of timestamptz)
returns table (
  ingredient_id uuid, valid_from timestamptz, unit text, cost_per_unit numeric,
  waste_percent numeric, revision_id bigint
)
language sql stable
set search_path = pg_catalog, public
as $$
  select revision.entity_key::uuid, revision.valid_from, revision.data->>'unit',
    (revision.data->>'cost_per_unit')::numeric, (revision.data->>'waste_percent')::numeric,
    revision.revision_id
  from public.analytics_food_cost_catalog_rows_at('ingredient', '', p_as_of) revision
$$;

-- Historically correct waste, units and price for each recipe component.
create or replace function public.analytics_food_cost_recipe_components_at(
  p_product_id uuid, p_as_of timestamptz
)
returns table (
  ingredient_id uuid, quantity numeric, unit text, ingredient_unit text,
  cost_per_unit numeric, waste_percent numeric, is_complete boolean,
  unit_food_cost numeric, recipe_revision_id bigint, ingredient_revision_id bigint
)
language sql stable
set search_path = pg_catalog, public
as $$
  select (recipe.data->>'ingredient_id')::uuid, (recipe.data->>'quantity')::numeric,
    recipe.data->>'unit', ingredient.unit, ingredient.cost_per_unit, ingredient.waste_percent,
    coalesce(ingredient.cost_per_unit > 0 and recipe.data->>'unit' = ingredient.unit
      and (recipe.data->>'quantity')::numeric >= 0, false),
    (recipe.data->>'quantity')::numeric
      / (1 - least(95, greatest(0, coalesce(ingredient.waste_percent, 0))) / 100)
      * ingredient.cost_per_unit,
    recipe.revision_id, ingredient.revision_id
  from public.analytics_food_cost_catalog_rows_at('recipe', p_product_id::text, p_as_of) recipe
  left join lateral public.analytics_ingredient_cost_at((recipe.data->>'ingredient_id')::uuid, p_as_of)
    ingredient on true
$$;

create or replace function public.analytics_food_cost_modifiers_at(
  p_product_id uuid, p_as_of timestamptz
)
returns table (group_name text, group_revision_id bigint, option_revision_id bigint, option_data jsonb)
language sql stable
set search_path = pg_catalog, public
as $$
  select groups.data->>'name', groups.revision_id, options.revision_id, options.data
  from public.analytics_food_cost_catalog_rows_at('modifier_group', p_product_id::text, p_as_of) groups
  left join lateral public.analytics_food_cost_catalog_rows_at('modifier_option', groups.entity_key, p_as_of)
    options on true
$$;

create or replace function public.analytics_evotor_food_cost_fingerprint(
  p_receipt public.evotor_receipts, p_item public.evotor_receipt_items
)
returns jsonb
language sql stable
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'store_id', p_receipt.store_id,
    'receipt_type', p_receipt.receipt_type,
    'sku', p_item.evotor_product_id,
    'name', lower(trim(p_item.name)),
    'without_sub_positions', coalesce(p_item.raw_metadata->'sub_positions', '[]'::jsonb) = '[]'::jsonb,
    'without_extra_keys', coalesce(p_item.raw_metadata->'extra_keys', '[]'::jsonb) = '[]'::jsonb
  )
$$;

-- Calculate from the receipt's own proof and the catalog that existed when it
-- closed. These are the same explicit SKU/name/variant rules as current pricing.
create or replace function public.resolve_analytics_evotor_food_cost(
  p_receipt public.evotor_receipts, p_item public.evotor_receipt_items
)
returns table (
  unit_food_cost numeric, is_mapped boolean, cost_basis text,
  unavailable_reason text, evidence jsonb
)
language plpgsql stable
set search_path = pg_catalog, public
as $$
declare
  v_at timestamptz := p_receipt.closed_at;
  v_store text;
  v_evotor_product_key text;
  v_evotor_product_revision bigint;
  v_mapping_status text;
  v_mapping_revision bigint;
  v_mapped_product_id uuid;
  v_rule jsonb;
  v_rule_revision bigint;
  v_identity_proven boolean := false;
  v_no_extras boolean;
  v_product_id uuid;
  v_product_revision bigint;
  v_recipe_complete boolean;
  v_recipe_cost numeric;
  v_components jsonb;
  v_modifiers jsonb;
  v_original_id uuid;
  v_original_complete boolean;
  v_original_cost numeric;
  v_special_id uuid;
  v_special_quantity numeric;
  v_special_unit text;
  v_special_ingredient record;
  v_special_evidence jsonb;
  v_special_cost numeric;
  v_replacement_proven boolean;
  v_portion_proven boolean;
  v_kind text;
  v_has_variant boolean;
  v_has_replacement boolean;
begin
  unit_food_cost := null;
  cost_basis := 'unavailable';
  unavailable_reason := 'recipe_cost_incomplete_at_sale';
  is_mapped := false;

  select store.evotor_store_id into v_store
  from public.evotor_stores store where store.id = p_receipt.store_id;

  select product.entity_key, product.revision_id
  into v_evotor_product_key, v_evotor_product_revision
  from public.analytics_food_cost_catalog_rows_at('evotor_product', p_receipt.store_id::text, v_at) product
  where product.data->>'evotor_product_id' = p_item.evotor_product_id;

  select mapping.data->>'status', mapping.revision_id,
    case when mapping.data->>'status' = 'confirmed' then (mapping.data->>'karimoff_product_id')::uuid end
  into v_mapping_status, v_mapping_revision, v_mapped_product_id
  from public.analytics_food_cost_catalog_rows_at('evotor_mapping', v_evotor_product_key, v_at) mapping;

  v_mapping_status := coalesce(v_mapping_status, 'unmapped');
  v_no_extras := coalesce(p_item.raw_metadata->'sub_positions', '[]'::jsonb) = '[]'::jsonb
    and coalesce(p_item.raw_metadata->'extra_keys', '[]'::jsonb) = '[]'::jsonb;

  select rule.data, rule.revision_id into v_rule, v_rule_revision
  from public.analytics_food_cost_catalog_rows_at('evotor_identity', v_store, v_at) rule
  where rule.entity_key = p_item.evotor_product_id;

  if v_rule is not null then
    v_kind := v_rule->>'kind';
    v_original_id := (v_rule->>'original_ingredient_id')::uuid;
    v_special_id := (v_rule->>'ingredient_id')::uuid;
    v_special_quantity := (v_rule->>'quantity')::numeric;
    v_special_unit := v_rule->>'unit';
    v_identity_proven := coalesce(
      lower(trim(p_item.name)) = any(array(select jsonb_array_elements_text(v_rule->'names')))
      and v_mapping_status <> 'rejected'
      and v_at >= (v_rule->>'valid_from')::timestamptz and v_no_extras, false
    );
    select product.entity_key::uuid, product.revision_id
    into v_product_id, v_product_revision
    from public.analytics_food_cost_catalog_rows_at('product', '', v_at) product
    where product.data->>'slug' = v_rule->>'product_slug';
  else
    v_product_id := v_mapped_product_id;
    select product.revision_id into v_product_revision
    from public.analytics_food_cost_catalog_rows_at('product', '', v_at) product
    where product.entity_key = v_product_id::text;
  end if;
  is_mapped := v_mapping_status = 'confirmed' or v_identity_proven;

  select count(*) > 0 and coalesce(bool_and(component.is_complete), false),
    sum(component.unit_food_cost),
    coalesce(jsonb_agg(to_jsonb(component) order by component.recipe_revision_id), '[]'::jsonb),
    count(*) filter (where component.ingredient_id = v_original_id) = 1
      and coalesce(bool_and(component.is_complete) filter (
        where component.ingredient_id = v_original_id
      ), false),
    sum(component.unit_food_cost) filter (where component.ingredient_id = v_original_id)
  into v_recipe_complete, v_recipe_cost, v_components, v_original_complete, v_original_cost
  from public.analytics_food_cost_recipe_components_at(v_product_id, v_at) component;

  select
    coalesce(jsonb_agg(to_jsonb(modifier) order by modifier.group_revision_id, modifier.option_revision_id), '[]'::jsonb),
    coalesce(bool_or(modifier.group_name = 'Размер порции' or modifier.option_data->>'modifier_type' = 'replace'), false),
    coalesce(bool_or(modifier.option_data->>'modifier_type' = 'replace'), false),
    coalesce(bool_or(
      modifier.option_data->>'modifier_type' = 'replace'
      and (modifier.option_data->>'ingredient_id')::uuid = v_original_id
      and (modifier.option_data->>'replacement_ingredient_id')::uuid = v_special_id
      and (modifier.option_data->>'quantity_delta')::numeric = v_special_quantity
      and modifier.option_data->>'unit' = v_special_unit
    ), false),
    coalesce(bool_or(
      modifier.group_name = 'Размер порции'
      and modifier.option_data->>'modifier_type' = 'replace'
      and coalesce(
        (modifier.option_data->>'replacement_ingredient_id')::uuid,
        (modifier.option_data->>'ingredient_id')::uuid
      ) = v_special_id
      and (modifier.option_data->>'quantity_delta')::numeric = v_special_quantity
      and modifier.option_data->>'unit' = v_special_unit
    ), false)
  into v_modifiers, v_has_variant, v_has_replacement, v_replacement_proven, v_portion_proven
  from public.analytics_food_cost_modifiers_at(v_product_id, v_at) modifier;

  if v_special_id is not null then
    select ingredient.* into v_special_ingredient
    from public.analytics_ingredient_cost_at(v_special_id, v_at) ingredient;
    v_special_evidence := to_jsonb(v_special_ingredient);
    if v_special_ingredient.cost_per_unit > 0 and v_special_ingredient.unit = v_special_unit then
      v_special_cost := v_special_quantity
        / (1 - least(95, greatest(0, coalesce(v_special_ingredient.waste_percent, 0))) / 100)
        * v_special_ingredient.cost_per_unit;
    end if;
  end if;

  if p_receipt.receipt_type not in ('sale', 'return') then
    unavailable_reason := 'unsupported_operation';
  elsif not v_no_extras then
    unavailable_reason := 'unresolved_receipt_modifiers';
  elsif v_rule is not null then
    unavailable_reason := 'identity_not_proven';
    if v_identity_proven then
      if v_kind = 'recipe' and v_recipe_complete
        and (v_mapped_product_id is null or v_mapped_product_id = v_product_id)
        and not v_has_replacement then
        unit_food_cost := v_recipe_cost;
      elsif v_kind = 'replacement' and v_recipe_complete and v_original_complete
        and v_special_cost is not null and v_mapping_status = 'confirmed'
        and v_mapped_product_id = v_product_id and v_replacement_proven then
        unit_food_cost := v_recipe_cost - v_original_cost + v_special_cost;
      elsif v_kind in ('portion', 'component') and v_special_cost is not null
        and ((v_kind = 'component' and v_mapped_product_id is null) or (
          v_mapping_status = 'confirmed' and v_mapped_product_id = v_product_id
          and exists (
            select 1 from jsonb_array_elements(v_components) component
            where (component->>'ingredient_id')::uuid = v_special_id
              and component->>'unit' = v_special_unit
          )
          and not exists (
            select 1 from jsonb_array_elements(v_components) component
            where (component->>'ingredient_id')::uuid <> v_special_id
              and (component->>'quantity')::numeric <> 0
          )
          and v_portion_proven
        )) then
        unit_food_cost := v_special_cost;
      end if;
    end if;
  elsif v_mapping_status <> 'confirmed' or v_mapped_product_id is null then
    unavailable_reason := 'mapping_not_confirmed_at_sale';
  elsif v_has_variant then
    unavailable_reason := 'unresolved_recipe_variant';
  elsif v_recipe_complete and v_product_revision is not null then
    unit_food_cost := v_recipe_cost;
  end if;

  if unit_food_cost is not null then
    if p_receipt.receipt_type = 'return' then
      -- The importer does not yet provide an evidenced link to the original
      -- sale line. Preserve the operation-date rate as an estimate, rather than
      -- presenting it as the original cost of the returned product.
      cost_basis := 'estimate';
      unavailable_reason := 'refund_original_unlinked';
    else
      cost_basis := 'historical';
      unavailable_reason := null;
    end if;
  end if;

  evidence := jsonb_build_object(
    'evotor_store_id', v_store,
    'evotor_product_revision_id', v_evotor_product_revision,
    'mapping_status', v_mapping_status,
    'mapping_revision_id', v_mapping_revision,
    'mapped_product_id', v_mapped_product_id,
    'identity_rule_revision_id', v_rule_revision,
    'identity_rule', v_rule,
    'identity_proven', v_identity_proven,
    'recipe_product_id', v_product_id,
    'product_revision_id', v_product_revision,
    'recipe_components', v_components,
    'modifier_options', v_modifiers,
    'special_ingredient', v_special_evidence
  );
  return next;
end
$$;

-- Native POS/site/mobile/aggregator orders already save per-item ingredient usage
-- including selected extras and waste. Resolve each price as of order creation
-- and persist the complete immutable valuation and its evidence.
create or replace function public.capture_analytics_native_sale_food_cost(p_item_id uuid)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_item public.order_items%rowtype;
  v_at timestamptz;
  v_history_start timestamptz;
  v_complete boolean;
  v_cost numeric;
  v_components jsonb;
begin
  select item.* into v_item from public.order_items item where item.id = p_item_id;
  if not found or v_item.item_type <> 'food' then return; end if;
  select orders.created_at into v_at from public.orders where orders.id = v_item.order_id;
  select installed_at into v_history_start from public.analytics_cost_history_start;
  if v_at is null or v_history_start is null or v_at < v_history_start then return; end if;

  if exists (
    select 1 from public.analytics_sale_food_costs snapshot
    where snapshot.source = 'web' and snapshot.source_parent_key = v_item.order_id::text
      and snapshot.source_item_key = p_item_id::text
  ) then return; end if;

  select count(*) > 0 and coalesce(bool_and(coalesce(
    ingredient.cost_per_unit > 0 and usage.unit = ingredient.unit and usage.quantity_per_item >= 0,
    false
  )), false),
    sum(usage.quantity_per_item * ingredient.cost_per_unit),
    coalesce(jsonb_agg(jsonb_build_object(
      'usage_id', usage.id, 'ingredient_id', usage.ingredient_id,
      'quantity_per_item', usage.quantity_per_item, 'unit', usage.unit,
      'ingredient_unit', ingredient.unit, 'cost_per_unit', ingredient.cost_per_unit,
      'ingredient_revision_id', ingredient.revision_id
    ) order by usage.id), '[]'::jsonb)
  into v_complete, v_cost, v_components
  from public.order_item_ingredient_usage usage
  left join lateral public.analytics_ingredient_cost_at(usage.ingredient_id, v_at) ingredient on true
  where usage.order_item_id = p_item_id;

  insert into public.analytics_sale_food_costs (
    source, source_parent_key, source_item_key, source_parent_id, source_record_id,
    cost_at, unit_food_cost, is_mapped, cost_basis, unavailable_reason, evidence
  ) values (
    'web', v_item.order_id::text, p_item_id::text, v_item.order_id, p_item_id,
    v_at, case when v_complete then v_cost end, v_item.product_id is not null,
    case when v_complete then 'historical' else 'unavailable' end,
    case when not v_complete then 'native_usage_or_price_incomplete_at_sale' end,
    jsonb_build_object('product_id', v_item.product_id, 'usage_components', v_components)
  ) on conflict (source, source_parent_key, source_item_key) do nothing;
end
$$;

create or replace function public.capture_analytics_evotor_sale_food_cost(p_item_id uuid)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_item public.evotor_receipt_items%rowtype;
  v_receipt public.evotor_receipts%rowtype;
  v_history_start timestamptz;
  v_parent_key text;
  v_result record;
begin
  select item.* into v_item from public.evotor_receipt_items item where item.id = p_item_id;
  if not found then return; end if;
  select receipt.* into v_receipt from public.evotor_receipts receipt where receipt.id = v_item.receipt_id;
  if not found then return; end if;
  select installed_at into v_history_start from public.analytics_cost_history_start;
  if v_receipt.closed_at is null or v_history_start is null or v_receipt.closed_at < v_history_start then return; end if;
  v_parent_key := v_receipt.connection_id::text || ':' || v_receipt.external_receipt_id;

  if exists (
    select 1 from public.analytics_sale_food_costs snapshot
    where snapshot.source = 'pos_evotor' and snapshot.source_parent_key = v_parent_key
      and snapshot.source_item_key = v_item.source_key
  ) then return; end if;

  select * into v_result from public.resolve_analytics_evotor_food_cost(v_receipt, v_item);
  insert into public.analytics_sale_food_costs (
    source, source_parent_key, source_item_key, source_parent_id, source_record_id,
    cost_at, unit_food_cost, is_mapped, cost_basis, unavailable_reason, source_fingerprint, evidence
  ) values (
    'pos_evotor', v_parent_key, v_item.source_key, v_receipt.id, p_item_id,
    v_receipt.closed_at, v_result.unit_food_cost, v_result.is_mapped, v_result.cost_basis,
    v_result.unavailable_reason, public.analytics_evotor_food_cost_fingerprint(v_receipt, v_item), v_result.evidence
  ) on conflict (source, source_parent_key, source_item_key) do nothing;
end
$$;

create or replace function public.capture_analytics_native_sale_food_cost_trigger()
returns trigger
language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'INSERT' or old.item_type is distinct from new.item_type then
    perform public.capture_analytics_native_sale_food_cost(new.id);
  end if;
  return null;
end
$$;

create or replace function public.capture_analytics_evotor_sale_food_cost_trigger()
returns trigger
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_item_id uuid;
begin
  if tg_table_name = 'evotor_receipt_items' then
    perform public.capture_analytics_evotor_sale_food_cost(new.id);
  elsif old.closed_at is distinct from new.closed_at then
    for v_item_id in select item.id from public.evotor_receipt_items item where item.receipt_id = new.id loop
      perform public.capture_analytics_evotor_sale_food_cost(v_item_id);
    end loop;
  end if;
  return null;
end
$$;

-- Evaluate the complete saved line at commit, after modifier usage has been
-- added/merged. Repeated sync imports are harmless even if a line is deleted
-- and reinserted with a different internal UUID but the same receipt/source key.
drop trigger if exists analytics_freeze_native_food_cost on public.order_items;
create constraint trigger analytics_freeze_native_food_cost
after insert or update on public.order_items
deferrable initially deferred for each row
execute function public.capture_analytics_native_sale_food_cost_trigger();

drop trigger if exists analytics_freeze_evotor_food_cost on public.evotor_receipt_items;
create constraint trigger analytics_freeze_evotor_food_cost
after insert or update on public.evotor_receipt_items
deferrable initially deferred for each row
execute function public.capture_analytics_evotor_sale_food_cost_trigger();

drop trigger if exists analytics_freeze_closed_evotor_food_cost on public.evotor_receipts;
create constraint trigger analytics_freeze_closed_evotor_food_cost
after update on public.evotor_receipts
deferrable initially deferred for each row
execute function public.capture_analytics_evotor_sale_food_cost_trigger();

create or replace function public.protect_analytics_food_cost_history()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Historical food-cost evidence is append-only';
end
$$;

do $$
declare
  v_table text;
  v_role text;
  v_function regprocedure;
begin
  foreach v_table in array array['analytics_food_cost_catalog_history', 'analytics_sale_food_costs'] loop
    execute format('drop trigger if exists analytics_food_cost_history_immutable on public.%I', v_table);
    execute format('create trigger analytics_food_cost_history_immutable before update or delete on public.%I
      for each row execute function public.protect_analytics_food_cost_history()', v_table);
    execute format('drop trigger if exists analytics_food_cost_history_no_truncate on public.%I', v_table);
    execute format('create trigger analytics_food_cost_history_no_truncate before truncate on public.%I
      for each statement execute function public.protect_analytics_food_cost_history()', v_table);
  end loop;

  foreach v_table in array array[
    'analytics_cost_history_start', 'analytics_food_cost_catalog_history', 'analytics_sale_food_costs'
  ] loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from public', v_table);
    foreach v_role in array array['anon', 'authenticated', 'karimoff_app', 'service_role'] loop
      if exists (select 1 from pg_roles where rolname = v_role) then
        execute format('revoke all on public.%I from %I', v_table, v_role);
        if v_role in ('karimoff_app', 'service_role') then
          execute format('grant select on public.%I to %I', v_table, v_role);
          execute format('drop policy if exists %I on public.%I', 'analytics_food_cost_read_' || v_role, v_table);
          execute format('create policy %I on public.%I for select to %I using (true)',
            'analytics_food_cost_read_' || v_role, v_table, v_role);
        end if;
      end if;
    end loop;
  end loop;

  for v_function in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any(array[
      'analytics_food_cost_catalog_data', 'capture_analytics_food_cost_catalog',
      'analytics_food_cost_catalog_rows_at', 'analytics_ingredient_cost_at', 'analytics_ingredient_costs_at',
      'analytics_food_cost_recipe_components_at', 'analytics_food_cost_modifiers_at',
      'analytics_evotor_food_cost_fingerprint', 'resolve_analytics_evotor_food_cost',
      'capture_analytics_native_sale_food_cost', 'capture_analytics_evotor_sale_food_cost',
      'capture_analytics_native_sale_food_cost_trigger', 'capture_analytics_evotor_sale_food_cost_trigger',
      'protect_analytics_food_cost_history'
    ])
  loop
    execute format('revoke all on function %s from public', v_function);
    foreach v_role in array array['anon', 'authenticated', 'karimoff_app', 'service_role'] loop
      if exists (select 1 from pg_roles where rolname = v_role) then
        execute format('revoke all on function %s from %I', v_function, v_role);
        if v_role in ('karimoff_app', 'service_role') and
          (select proname from pg_proc where oid = v_function::oid) = any(array[
            'analytics_food_cost_catalog_rows_at', 'analytics_ingredient_cost_at',
            'analytics_ingredient_costs_at', 'analytics_evotor_food_cost_fingerprint'
          ]) then
          execute format('grant execute on function %s to %I', v_function, v_role);
        end if;
      end if;
    end loop;
  end loop;
end
$$;
