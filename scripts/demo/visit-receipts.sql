-- Historical seating examples and receipt associations concern synthetic ACORE data only.
\set ON_ERROR_STOP on
begin;
set local timezone = 'Europe/Moscow';
set local jit = off;
do $$
begin
  if current_database() <> 'acore_demo' or to_regclass('demo.history') is null or to_regclass('demo.dining_days') is null then
    raise exception 'Expected a local ACORE demo with existing sales and reservations';
  end if;
  perform pg_advisory_xact_lock(hashtext('acore_demo.dining'));
end $$;

create function pg_temp.roll(k text, salt text, n int) returns int
language sql immutable strict as $$
  select ('x'||left(md5(k||':'||salt),7))::bit(28)::int % n
$$;

-- The ordinary reservations seed owns the current and forward schedule. Fill
-- only earlier unseeded dates, without editing staff-managed rooms or bookings.
create temp table old_days as
with created as (
  insert into demo.dining_days(day)
  select day::date from generate_series((select min(started) from demo.history)::timestamp,
    (current_date - 5)::timestamp, interval '1 day') day
  on conflict do nothing returning day
) select * from created;

do $$
declare
  slot record;
  visit_id uuid;
  reserved_at timestamptz;
  sits_at timestamptz;
  leaves_at timestamptz;
  state text;
  origin text;
  party int;
  duration int;
begin
  for slot in
    select day, r.id as rid, t.id as tid, t.capacity,
           wave.start_time, day::text||':'||r.id||':'||t.label||':'||wave.start_time as sample_key
    from old_days cross join public.dining_rooms r
    join public.dining_tables t on t.room_id = r.id and not t.archived
    cross join (values (time '11:30', 29), (time '14:00', 43), (time '17:00', 58), (time '19:15', 48)) wave(start_time, busy)
    where r.id in (md5('room:main')::uuid, md5('room:terrace')::uuid, md5('room:park')::uuid)
      and not r.archived and r.version = 1
      and pg_temp.roll(day::text||':'||r.id||':'||t.label||':'||wave.start_time, 'traffic', 100)
          < wave.busy + case when extract(isodow from day) >= 5 then 12 else 0 end
    order by day, r.id, t.id, wave.start_time
  loop
    reserved_at := slot.day + slot.start_time + make_interval(mins=>pg_temp.roll(slot.sample_key,'start',16));
    duration := 35 + pg_temp.roll(slot.sample_key,'duration',65);
    sits_at := reserved_at + make_interval(mins=>pg_temp.roll(slot.sample_key,'lateness',7));
    leaves_at := sits_at + make_interval(mins=>duration);
    party := case when slot.capacity=1 then 1 else 2 + pg_temp.roll(slot.sample_key,'party',slot.capacity-1) end;
    state := case when pg_temp.roll(slot.sample_key,'status',100)<7 then 'cancelled'
      when pg_temp.roll(slot.sample_key,'status',100)<12 then 'no_show' else 'finished' end;
    origin := case when state='finished' and pg_temp.roll(slot.sample_key,'walkin',100)<34 then 'walk_in'
      else (array['phone','message','visit'])[1+pg_temp.roll(slot.sample_key,'source',3)] end;
    visit_id := md5('demo:hall:visit:'||slot.sample_key)::uuid;
    begin
      insert into public.dining_reservations(id,room_id,status,source,guest_name,guests,starts_at,ends_at,
        cleanup_minutes,seated_at,arrived,finished_at,created_at,updated_at)
      values (visit_id,slot.rid,state,origin,
        (array['Полина','Максим','Инна','Алексей','Анна','Михаил','Катя','Олег'])[1+pg_temp.roll(slot.sample_key,'guest',8)],
        party,reserved_at,reserved_at+make_interval(mins=>duration),10,
        case when state='finished' then sits_at end,case when state='finished' then party end,
        case when state='finished' then leaves_at end,reserved_at-interval '1 day',leaves_at);
      insert into public.dining_assignments(reservation_id,room_id,table_id,occupied)
      values (visit_id, slot.rid,slot.tid,case when state='finished' then
        tstzrange(reserved_at,leaves_at+interval '10 minutes','[)') end);
    exception when exclusion_violation or unique_violation then
      null;
    end;
  end loop;
end $$;

-- An analyst may remove or replace an example association. Each untouched
-- synthetic visit is considered only once; subsequent restarts respect that edit.
create table if not exists demo.dining_receipt_samples (reservation_id uuid primary key);
create temp table samples as
with marked as (
  insert into demo.dining_receipt_samples(reservation_id)
  select b.id from public.dining_reservations b
  join public.dining_rooms r on r.id=b.room_id and r.version=1
  join public.dining_assignments a on a.reservation_id=b.id
  join public.dining_tables t on t.id=a.table_id
  where b.version=1 and b.status='finished' and b.finished_at+interval '15 minutes'<=now()
    and (b.id = md5('demo:visit:'||b.room_id||':'||b.starts_at::date||':'||t.label)::uuid
      or exists (select from (values (time '11:30'), (time '14:00'), (time '17:00'), (time '19:15')) wave(start_time)
        where b.id=md5('demo:hall:visit:'||b.starts_at::date||':'||r.id||':'||t.label||':'||wave.start_time)::uuid))
  on conflict do nothing returning reservation_id
) select reservation_id from marked;

with candidates as (
  select s.sale_id, s.reservation_id, pg_temp.roll(s.reservation_id::text, 'split', 100)<9 as split,
    row_number() over(partition by s.sale_id order by abs(extract(epoch from b.finished_at-s.paid_at)),s.reservation_id) as choice
  from samples v
  join public.dining_visit_sales s on s.reservation_id=v.reservation_id
  join public.dining_reservations b on b.id=s.reservation_id
  where not exists (select from public.dining_visit_receipts l where l.sale_id=s.sale_id or l.reservation_id=s.reservation_id)
    and not exists (select from public.audit_logs a where a.entity_type='dining_reservation'
      and a.entity_id=s.reservation_id::text and a.action in ('dining.receipt.link','dining.receipt.unlink'))
    and (exists (select from public.orders o where 'web:'||o.id::text=s.sale_id and o.source_metadata->>'demo'='true')
      or exists (select from public.evotor_receipts e where 'pos_evotor:'||e.id::text=s.sale_id and e.connection_id=md5('demo')::uuid
        and e.external_receipt_id like 'demo-%'))
), per_visit as (
  select *, row_number() over(partition by reservation_id order by sale_id) as n
  from candidates where choice=1
)
insert into public.dining_visit_receipts(sale_id,reservation_id)
select sale_id,reservation_id from per_visit where n<=case when split then 2 else 1 end
on conflict do nothing;
commit;
