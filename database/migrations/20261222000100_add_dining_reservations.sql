-- A booking is independent of a sale. No orders, payments or stock changes are created here.
create table public.dining_rooms (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.order_locations(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 48),
  cleanup_minutes smallint not null default 10 check (cleanup_minutes between 0 and 120),
  version integer not null default 1 check (version > 0),
  archived boolean not null default false
);
create unique index dining_rooms_active_names on public.dining_rooms (location_id, lower(btrim(name))) where not archived;

create table public.dining_tables (
  id integer generated always as identity primary key,
  room_id uuid not null references public.dining_rooms(id) on delete restrict,
  label text not null check (char_length(btrim(label)) between 1 and 8),
  capacity smallint not null check (capacity between 1 and 24),
  shape text not null check (shape in ('round', 'square', 'long', 'booth')),
  x smallint not null check (x between 0 and 960),
  y smallint not null check (y between 0 and 600),
  rotated boolean not null default false,
  archived boolean not null default false,
  unique (id, room_id)
);
create unique index dining_tables_active_names on public.dining_tables (room_id, lower(btrim(label))) where not archived;

create table public.dining_reservations (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.dining_rooms(id) on delete restrict,
  status text not null check (status in ('pending', 'confirmed', 'waiting', 'seated', 'finished', 'cancelled', 'no_show')),
  source text not null check (source in ('phone', 'visit', 'message', 'walk_in')),
  guest_name text not null check (char_length(btrim(guest_name)) between 1 and 80),
  phone text not null default '' check (phone = '' or phone ~ '^\+[0-9]{7,15}$'),
  guests smallint not null check (guests between 1 and 200),
  children smallint not null default 0 check (children between 0 and guests),
  note text not null default '' check (char_length(note) <= 1000),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  cleanup_minutes smallint not null check (cleanup_minutes between 0 and 120),
  seated_at timestamptz,
  arrived smallint check (arrived between 1 and 200),
  finished_at timestamptz,
  preorder jsonb not null default '[]'::jsonb check (jsonb_typeof(preorder) = 'array'),
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, room_id),
  check (ends_at > starts_at and ends_at <= starts_at + interval '24 hours'),
  check ((status in ('seated', 'finished')) = (seated_at is not null and arrived is not null)),
  check ((status = 'finished') = (finished_at is not null))
);
create index dining_reservations_room_date on public.dining_reservations (room_id, starts_at);
create index dining_reservations_seated on public.dining_reservations (room_id) where status = 'seated';

-- Each selected table has its own half-open interval including turnover.
-- Singleton int4range keys use PostgreSQL's built-in GiST operators without btree_gist.
create table public.dining_assignments (
  reservation_id uuid not null,
  room_id uuid not null,
  table_id integer not null,
  position smallint not null default 0,
  occupied tstzrange,
  primary key (reservation_id, table_id),
  foreign key (reservation_id, room_id) references public.dining_reservations(id, room_id) on delete cascade,
  foreign key (table_id, room_id) references public.dining_tables(id, room_id) on delete restrict,
  constraint dining_no_double_booking exclude using gist
    (int4range(table_id, table_id, '[]') with &&, occupied with &&) where (occupied is not null)
);
create index dining_assignments_by_table on public.dining_assignments (table_id);

-- Only the trusted server role sees staff data. Location and role checks are in the application.
do $$
declare
  relation_name text;
  role_name text;
begin
  foreach relation_name in array array['dining_rooms', 'dining_tables', 'dining_reservations', 'dining_assignments'] loop
    execute format('alter table public.%I enable row level security', relation_name);
    execute format('revoke all on public.%I from public', relation_name);
    foreach role_name in array array['anon','authenticated'] loop
      if exists (select 1 from pg_roles where rolname = role_name) then
        execute format('revoke all on public.%I from %I', relation_name, role_name);
      end if;
    end loop;
    foreach role_name in array array['karimoff_app','service_role'] loop
      if exists (select 1 from pg_roles where rolname = role_name) then
        execute format('grant select, insert, update on public.%I to %I', relation_name, role_name);
        if relation_name = 'dining_assignments' then
          execute format('grant delete on public.dining_assignments to %I', role_name);
        end if;
        if relation_name = 'dining_tables' then
          execute format('grant usage on sequence public.dining_tables_id_seq to %I', role_name);
        end if;
        execute format('create policy %I on public.%I for all to %I using (true) with check (true)', 'server_' || role_name, relation_name, role_name);
      end if;
    end loop;
  end loop;
end $$;
