-- Synthetic names only. Staff-created and edited reservations and layouts are left intact.
\set ON_ERROR_STOP on
begin;
set local timezone = 'Europe/Moscow';
do $$
begin
  if current_database() <> 'acore_demo' or to_regclass('demo.history') is null then
    raise exception 'Expected a local ACORE demo with synthetic sales';
  end if;
  perform pg_advisory_xact_lock(hashtext('acore_demo.dining'));
end $$;

create temp table demo_rooms (room_key text, location_key text, name text, n int);
insert into demo_rooms values ('main','center','Основной зал',12), ('terrace','center','Терраса',8), ('park','park','Зал у парка',8);
create temp table fresh_rooms as
  with created as (
    insert into dining_rooms (id, location_id, name)
    select md5('room:' || d.room_key)::uuid, l.id, d.name from demo_rooms d join order_locations l using (location_key)
    on conflict do nothing returning id
  ) select * from created;
insert into dining_tables (room_id,label,capacity,shape,x,y)
select r.id,t.num::text,t.cap,t.shape,t.x,t.y from fresh_rooms r
  join demo_rooms d on md5('room:' || d.room_key)::uuid = r.id
  cross join (values
    (1,6,'booth',140,110), (2,6,'booth',370,110), (3,6,'booth',600,110), (4,4,'round',820,110),
    (5,2,'square',125,305), (6,4,'round',325,305), (7,4,'round',540,305), (8,8,'long',800,305),
    (9,2,'square',125,490), (10,2,'square',325,490), (11,6,'long',540,490), (12,6,'long',800,490)
  ) t(num,cap,shape,x,y) where t.num <= d.n;

create table if not exists demo.dining_days (day date primary key);
create temp table days_to_add as
  with created as (
    insert into demo.dining_days select current_date + i from generate_series(-4,35) i
    on conflict do nothing returning day
  ) select * from created;

-- Do not inject examples into a room after its layout has been changed.
do $$
declare
  slot record;
  visit uuid;
  arrive timestamptz;
  leave_at timestamptz;
  state text;
  dishes jsonb;
begin
  select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'price', price, 'quantity', 2))
  into dishes from (select id, name, price from products where is_active order by sort_order, name limit 2) p;
  for slot in
    select day, r.id as rid, t.id as tid, v.* from days_to_add
    cross join (values
      ('main', 1, '12:00', 90, 'Полина', 4, 'confirmed', 'Стол у окна', 'phone'),
      ('main', 7, '13:30', 90, 'Артур', 3, 'confirmed', '', 'message'),
      ('main', 5, '16:30', 75, 'Олег', 2, 'confirmed', '', 'visit'),
      ('main', 2, '17:15', 120, 'Анна', 5, 'confirmed', 'Нужен детский стул', 'phone'),
      ('main', 6, '18:00', 105, 'Алексей', 3, 'confirmed', 'Подать напитки к приходу', 'visit'),
      ('main', 8, '18:30', 120, 'София', 7, 'pending', 'Уточнить число гостей', 'message'),
      ('main', 10,'18:30', 90, 'Михаил', 2, 'confirmed', '', 'phone'),
      ('main', 0, '19:00', 90, 'Инна', 5, 'waiting', 'Предпочитают диван', 'visit'),
      ('main', 4, '19:15', 90, 'Денис', 4, 'confirmed', '', 'message'),
      ('main', 11,'19:30', 90, 'Мария', 5, 'pending', 'Перезвонить днём', 'phone'),
      ('terrace', 1,'12:30', 120, 'Владимир', 5, 'confirmed', '', 'phone'),
      ('terrace', 4,'18:00', 120, 'Елена', 2, 'confirmed', '', 'message'),
      ('park', 1,'13:00', 120, 'Сергей', 4, 'pending', '', 'phone'),
      ('park', 3,'18:00', 120, 'Надежда', 6, 'confirmed', '', 'visit')
    ) v(room_code,table_no,hour_text,minutes,guest,party,booking_status,comment_text,origin)
    join dining_rooms r on r.id=md5('room:' || room_code)::uuid and not r.archived and r.version=1
    left join dining_tables t on t.room_id=r.id and t.label=table_no::text and not t.archived
    where (day=current_date or (extract(doy from day)::int * 7 + table_no * 5) % 11 < 3 + extract(isodow from day)::int)
      and (table_no = 0 or t.id is not null)
  loop
    arrive := slot.day + slot.hour_text::time;
    leave_at := arrive + slot.minutes * interval '1 min';
    state := case when slot.table_no = 0 and arrive < now() then 'cancelled'
                  when slot.table_no = 0 then 'waiting'
                  when leave_at < now() then 'finished'
                  when arrive <= now() then 'seated'
                  else slot.booking_status end;
    visit := md5('demo:visit:'||slot.rid||':'||slot.day||':'||slot.table_no)::uuid;
    begin
      insert into dining_reservations (id,room_id,status,source,guest_name,guests,children,note,starts_at,ends_at,cleanup_minutes,seated_at,arrived,finished_at,preorder)
      values (visit,slot.rid,state,slot.origin,slot.guest,slot.party,case when slot.table_no=2 then 1 else 0 end,
        slot.comment_text,arrive,leave_at,10,case when state in ('finished','seated') then arrive end,
        case when state in ('finished','seated') then slot.party end,case when state='finished' then leave_at end,
        case when slot.table_no=6 then coalesce(dishes,'[]'::jsonb) else '[]'::jsonb end);
      if slot.tid is not null then
        insert into dining_assignments (reservation_id, room_id, table_id, occupied)
        values (visit, slot.rid, slot.tid, tstzrange(arrive, leave_at + interval '10 min', '[)'));
      end if;
    exception when exclusion_violation or unique_violation then
      null;
    end;
  end loop;
end $$;
-- Keep only untouched examples in sync with the clock on restart. A table must not
-- stay occupied for days because the demo was closed during a simulated visit.
with samples as (
  select b.id, case when b.status = 'waiting' then 'cancelled'
    when b.ends_at <= now() then 'finished' else 'seated' end as next_status
  from dining_reservations b
  join dining_rooms r on r.id = b.room_id and r.version = 1
  join demo_rooms d on r.id = md5('room:' || d.room_key)::uuid
  left join dining_assignments a on a.reservation_id = b.id
  left join dining_tables t on t.id = a.table_id
  where b.version = 1 and b.status in ('seated','confirmed','pending','waiting')
    and b.starts_at <= now()
    and b.id = md5('demo:visit:'||b.room_id||':'||b.starts_at::date||':'||coalesce(t.label,'0'))::uuid
)
update dining_reservations b set status = s.next_status,
  seated_at = case when s.next_status <> 'cancelled' then b.starts_at end,
  arrived = case when s.next_status <> 'cancelled' then b.guests end,
  finished_at = case when s.next_status = 'finished' then b.ends_at end
from samples s where b.id = s.id and b.version = 1 and b.status <> s.next_status;
commit;
