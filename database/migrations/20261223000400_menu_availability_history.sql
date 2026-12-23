-- Keep an audit interval when an existing dish is taken off the public menu.
-- This only observes availability. A hidden product is not necessarily sold out.
create table if not exists public.analytics_menu_pauses (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null,
  product_name text not null,
  hidden_at timestamptz not null,
  restored_at timestamptz check (restored_at >= hidden_at)
);
create unique index if not exists analytics_menu_pauses_open
  on public.analytics_menu_pauses (product_id) where restored_at is null;
create index if not exists analytics_menu_pauses_by_time
  on public.analytics_menu_pauses (hidden_at, restored_at);

create or replace function public.analytics_record_menu_pause()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  changed_at timestamptz := clock_timestamp();
begin
  if tg_op = 'DELETE' then
    update public.analytics_menu_pauses set restored_at = greatest(hidden_at, changed_at)
    where product_id = old.id and restored_at is null;
    return old;
  end if;
  if old.is_active and not new.is_active then
    insert into public.analytics_menu_pauses(product_id, product_name, hidden_at)
    values(new.id, new.name, changed_at) on conflict do nothing;
  elsif new.is_active and not old.is_active then
    update public.analytics_menu_pauses set restored_at = greatest(hidden_at, changed_at)
    where product_id = new.id and restored_at is null;
  end if;
  return new;
end $$;
drop trigger if exists analytics_record_menu_pause on public.products;
create trigger analytics_record_menu_pause after update of is_active or delete on public.products
  for each row execute function public.analytics_record_menu_pause();

alter table public.analytics_menu_pauses enable row level security;
revoke all on public.analytics_menu_pauses from public;
revoke all on function public.analytics_record_menu_pause() from public;
do $$
declare role_name text;
begin
  foreach role_name in array array['anon','authenticated','karimoff_app','service_role'] loop
    if exists (select 1 from pg_roles where rolname=role_name) then
      execute format('revoke all on public.analytics_menu_pauses from %I', role_name);
      if role_name in ('karimoff_app','service_role') then
        execute format('grant select on public.analytics_menu_pauses to %I',role_name);
        execute format('drop policy if exists %I on public.analytics_menu_pauses', 'read_' || role_name);
        execute format('create policy %I on public.analytics_menu_pauses for select to %I using (true)', 'read_' || role_name, role_name);
      end if;
    end if;
  end loop;
end $$;
