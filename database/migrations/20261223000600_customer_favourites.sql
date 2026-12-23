-- Guest menu bookmarks. The server derives ownership from the authenticated session.
create table if not exists public.customer_favourites (
  customer_id uuid not null references public.customers(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (customer_id, product_id)
);

create index if not exists customer_favourites_product_idx on public.customer_favourites(product_id);

alter table public.customer_favourites enable row level security;
revoke all on public.customer_favourites from public;

do $$
declare
  role_name text;
begin
  foreach role_name in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('revoke all on public.customer_favourites from %I', role_name);
    end if;
  end loop;
  foreach role_name in array array['karimoff_app', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('grant select, insert, delete on public.customer_favourites to %I', role_name);
      execute format('drop policy if exists %I on public.customer_favourites', 'server_' || role_name);
      execute format('create policy %I on public.customer_favourites for all to %I using (true) with check (true)', 'server_' || role_name, role_name);
    end if;
  end loop;
end $$;
