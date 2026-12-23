-- Personal procurement price assumptions, independent of actual inventory and menu prices.
create table if not exists public.analytics_purchase_scenarios (
  actor_key text not null check (length(actor_key) <= 128),
  location_key text not null check (length(location_key) = 64),
  ingredient_id uuid not null references public.ingredients(id) on delete cascade,
  price numeric(12,2) not null check (price between 0 and 1000000),
  unit text not null check (unit in ('кг', 'л', 'шт.')),
  updated_at timestamptz not null default now(),
  primary key (actor_key, location_key, ingredient_id)
);

alter table public.analytics_purchase_scenarios enable row level security;
revoke all on public.analytics_purchase_scenarios from public;

do $$
declare
  role_name text;
begin
  foreach role_name in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('revoke all on public.analytics_purchase_scenarios from %I', role_name);
    end if;
  end loop;
  foreach role_name in array array['karimoff_app', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('grant select, insert, update, delete on public.analytics_purchase_scenarios to %I', role_name);
      execute format('drop policy if exists %I on public.analytics_purchase_scenarios', 'server_' || role_name);
      execute format('create policy %I on public.analytics_purchase_scenarios for all to %I using (true) with check (true)', 'server_' || role_name, role_name);
    end if;
  end loop;
end $$;
