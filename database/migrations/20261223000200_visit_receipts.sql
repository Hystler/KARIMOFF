-- A manual association is independent of payment, stock and order mutations.
-- Canonical sale ids are globally unique, including reconciled online/POS records.
create table public.dining_visit_receipts (
  sale_id text primary key check (sale_id ~ '^(web|pos_evotor):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  reservation_id uuid not null references public.dining_reservations(id) on delete cascade,
  linked_by uuid references public.staff_users(id) on delete set null,
  linked_at timestamptz not null default now()
);
create index dining_visit_receipts_reservation on public.dining_visit_receipts (reservation_id);

-- Canonical native sales already use order location keys. Unreconciled imported
-- POS receipts use store keys and can be associated only by the explicit store mapping.
create view public.dining_paid_sales with (security_invoker = true) as
select s.sale_id, coalesce(o.location_id, store.location_id) as location_id,
       s.order_number, s.paid_at, s.net_revenue, s.terminal_name
from public.canonical_analytics_sales s
left join public.orders o on o.id = s.source_record_id and s.sale_id = 'web:' || o.id::text
left join public.evotor_stores store on s.location_id = 'pos_evotor:store:' || store.id::text
where s.source = 'pos_evotor' and s.analytics_included and s.sale_count_eligible
  and s.currency = 'RUB' and s.paid_at is not null and s.net_revenue >= 0
  and coalesce(o.location_id, store.location_id) is not null
  and (o.id is null or o.delivery_type is distinct from 'delivery');

-- Checks may be closed up to 15 minutes before seating or after departure.
-- A live seating is eligible only for already paid sales, including its current minute.
create view public.dining_visit_sales with (security_invoker = true) as
select b.id as reservation_id, s.sale_id, s.order_number, s.paid_at, s.net_revenue, s.terminal_name
from public.dining_reservations b
join public.dining_rooms r on r.id = b.room_id
join public.dining_paid_sales s on s.location_id = r.location_id
  and s.paid_at >= b.seated_at - interval '15 minutes'
  and s.paid_at <= least(statement_timestamp(), coalesce(b.finished_at + interval '15 minutes', statement_timestamp()))
where b.status in ('seated', 'finished') and b.seated_at is not null;

-- Joining known links directly by sale id avoids expanding the full candidate
-- set across every historical seating. Both views use the same matching rules.
create view public.dining_linked_receipts with (security_invoker = true) as
select l.reservation_id, l.sale_id, s.order_number, s.paid_at, s.net_revenue, s.terminal_name
from public.dining_visit_receipts l
join public.dining_reservations b on b.id = l.reservation_id
join public.dining_rooms r on r.id = b.room_id
left join public.dining_paid_sales s on s.sale_id = l.sale_id and s.location_id = r.location_id
  and b.status in ('seated', 'finished') and b.seated_at is not null
  and s.paid_at >= b.seated_at - interval '15 minutes'
  and s.paid_at <= least(statement_timestamp(), coalesce(b.finished_at + interval '15 minutes', statement_timestamp()));

-- The operational sale can later be reconciled or corrected. The report checks
-- the current canonical match and omits stale associations until staff review them.
create function public.check_dining_visit_receipt() returns trigger
language plpgsql set search_path = pg_catalog, public as $$
begin
  if not exists (
    select 1 from public.dining_visit_sales s
    where s.reservation_id = new.reservation_id and s.sale_id = new.sale_id
  ) then
    raise exception using errcode = '23514', message = 'Receipt does not match this actual visit.';
  end if;
  return new;
end;
$$;
create trigger dining_visit_receipt_validate before insert or update of sale_id, reservation_id
on public.dining_visit_receipts for each row execute function public.check_dining_visit_receipt();

alter table public.dining_visit_receipts enable row level security;
revoke all on public.dining_visit_receipts, public.dining_paid_sales, public.dining_visit_sales, public.dining_linked_receipts from public;
revoke all on function public.check_dining_visit_receipt() from public;
do $$
declare role_name text;
begin
  foreach role_name in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('revoke all on public.dining_visit_receipts, public.dining_paid_sales, public.dining_visit_sales, public.dining_linked_receipts from %I', role_name);
      execute format('revoke all on function public.check_dining_visit_receipt() from %I', role_name);
    end if;
  end loop;
  foreach role_name in array array['karimoff_app', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('grant select, insert, delete on public.dining_visit_receipts to %I', role_name);
      execute format('grant select on public.dining_paid_sales, public.dining_visit_sales, public.dining_linked_receipts to %I', role_name);
      execute format('create policy %I on public.dining_visit_receipts for all to %I using (true) with check (true)', 'server_' || role_name, role_name);
    end if;
  end loop;
end $$;
