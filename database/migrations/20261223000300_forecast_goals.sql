-- A monthly operating profit goal is a planning target. Saving it has no effect on orders or stock.
create table if not exists public.analytics_profit_goals (
  month_start date primary key check (extract(day from month_start) = 1),
  target_profit numeric(14,2) not null check (target_profit between 0 and 10000000000),
  updated_at timestamptz not null default now()
);

alter table public.analytics_profit_goals enable row level security;
revoke all on public.analytics_profit_goals from public;

do $$
declare
  role_name text;
begin
  foreach role_name in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('revoke all on public.analytics_profit_goals from %I', role_name);
    end if;
  end loop;
  foreach role_name in array array['karimoff_app', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('grant select, insert, update on public.analytics_profit_goals to %I', role_name);
      execute format('drop policy if exists %I on public.analytics_profit_goals', 'server_' || role_name);
      execute format('create policy %I on public.analytics_profit_goals for all to %I using (true) with check (true)', 'server_' || role_name, role_name);
    end if;
  end loop;
end $$;
