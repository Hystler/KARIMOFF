import "server-only";
import type { TransactionSql } from "postgres";
import { getPostgresSql } from "@/lib/postgres/server";
import { getAccessibleOrderLocations } from "@/lib/order-flow/access";
import type { CurrentStaff } from "@/lib/admin-auth";
import type { OrderLocation } from "@/lib/order-flow/types";
import { isStagingFixtureMode } from "@/lib/staging-ui-mode";
import { addCalendarDays, startOfZonedDay } from "../analytics/periods";
import { calendarDays, dayBounds, dayKey, validDate, type Room, type Table, type Reservation, type Board, type Dish } from "./model";
import { calculateNeeds, type Material } from "./preparation";
import { fail } from "./validation";

export function canManageRooms(staff: CurrentStaff) {
  return staff.role === "owner" || staff.role === "admin";
}
export async function diningLocations(staff: CurrentStaff | null) {
  if (!staff || !["owner", "admin", "manager", "cashier"].includes(staff.role) || isStagingFixtureMode()) return [];
  return getAccessibleOrderLocations(staff);
}
export async function allowedLocation(staff: CurrentStaff | null, locationId: string) {
  const allowed = (await diningLocations(staff)).find(l => l.id === locationId);
  if (!allowed) fail("Нет доступа к залам этой точки. Проверьте права или войдите заново.");
  return allowed;
}

export async function activeRooms(sql: TransactionSql, locationId: string): Promise<Room[]> {
  const rooms = await sql<Omit<Room, "tables">[]>`
    select id, name, cleanup_minutes as cleanup, version
    from public.dining_rooms where location_id = ${locationId} and not archived
    order by name, id
  `;
  const tables = await sql<(Table & { roomId: string })[]>`
    select t.id, t.room_id as "roomId", t.label, t.capacity, t.shape, t.x, t.y, t.rotated
    from public.dining_tables t join public.dining_rooms r on t.room_id = r.id
    where r.location_id = ${locationId} and not r.archived and not t.archived
    order by length(t.label), t.label, t.id
  `;
  const order = new Intl.Collator("ru", { numeric: true });
  return rooms.sort((a, b) => order.compare(a.name, b.name))
    .map(room => ({ ...room, tables: tables.filter(t => t.roomId === room.id).sort((a, b) => order.compare(a.label, b.label)) }));
}
export async function currentMenu(sql: TransactionSql) {
  return [...await sql<Dish[]>`
    select id, name, price::float8 as price
    from public.products where is_active and price >= 0 order by sort_order, name
  `];
}

type Row = Omit<Reservation, "start" | "end" | "seatedAt" | "finishedAt" | "occupiedFrom" | "occupiedUntil"> & {
  start: Date; end: Date; seatedAt: Date | null; finishedAt: Date | null; occupiedFrom: Date | null; occupiedUntil: Date | null;
};
export async function bookingsFor(
  sql: TransactionSql, locationId: string, filter: { id: string } | { from: Date; to: Date }
): Promise<Reservation[]> {
  const rows = await sql<Row[]>`
    select b.id, b.room_id as "roomId", b.status, b.source, b.version, b.guest_name as "guestName",
           b.guests, b.children, b.phone, b.note, b.preorder, b.arrived,
           b.starts_at as start, b.ends_at as "end", b.cleanup_minutes as cleanup,
           b.seated_at as "seatedAt", b.finished_at as "finishedAt",
           min(lower(a.occupied)) as "occupiedFrom", max(upper(a.occupied)) as "occupiedUntil",
           coalesce(array_agg(t.id order by a.position) filter (where t.id is not null), '{}') as "tableIds",
           coalesce(array_agg(t.label order by a.position) filter (where t.id is not null), '{}') as labels
    from public.dining_reservations b join public.dining_rooms r on r.id = b.room_id
    left join public.dining_assignments a on a.reservation_id = b.id
    left join public.dining_tables t on t.id = a.table_id
    where r.location_id = ${locationId} and not r.archived
      and ${"id" in filter ? sql`b.id = ${filter.id}` :
        sql`((b.starts_at < ${filter.to} and b.ends_at + interval '2 hours' > ${filter.from})
            or b.status = 'seated' or a.occupied && tstzrange(${filter.from}, ${filter.to}, '[)'))`}
    group by b.id order by b.starts_at, b.created_at
  `;
  return rows.map(b => ({
    ...b, start: b.start.getTime(), end: b.end.getTime(),
    seatedAt: b.seatedAt?.getTime() ?? null, finishedAt: b.finishedAt?.getTime() ?? null,
    occupiedFrom: b.occupiedFrom?.getTime() ?? null, occupiedUntil: b.occupiedUntil?.getTime() ?? null
  }));
}

export async function boardFor(location: OrderLocation, requestedDay?: string): Promise<Board> {
  const now = Date.now();
  const day = requestedDay ?? dayKey(now, location.timezone);
  if (!validDate(day)) fail("Укажите корректную дату.");
  const days = calendarDays(day);
  const from = startOfZonedDay(days[0], location.timezone);
  // Allow overnight visits and suggestions past the last day of the visible month.
  const to = startOfZonedDay(addCalendarDays(days[41], 3), location.timezone);
  return getPostgresSql().begin("isolation level repeatable read read only", async sql => ({
    location, day, now, rooms: await activeRooms(sql, location.id),
    bookings: await bookingsFor(sql, location.id, { from, to }),
    menu: await currentMenu(sql)
  }));
}

export async function dailyDiningSummary(locations: OrderLocation[]) {
  if (!locations.length || isStagingFixtureMode()) return null;
  const sql = getPostgresSql();
  try {
    const [row] = await sql<{ total: number; guests: number; pending: number; seated: number }[]>`
      select count(*) filter (where b.source <> 'walk_in' and b.status in ('confirmed','pending','seated','finished'))::int as total,
        coalesce(sum(b.guests) filter (where b.source <> 'walk_in' and b.status in ('confirmed','pending','seated','finished')), 0)::int as guests,
        count(*) filter (where b.status = 'pending')::int as pending,
        coalesce(sum(b.arrived) filter (where b.status = 'seated'), 0)::int as seated
      from public.dining_reservations b join public.dining_rooms r on r.id = b.room_id
      join public.order_locations l on l.id = r.location_id
      where l.id = any(${locations.map(l => l.id)}::uuid[]) and not r.archived
        and (b.starts_at at time zone l.timezone)::date = (now() at time zone l.timezone)::date
    `;
    return row ?? null;
  } catch {
    return null;
  }
}

async function preparationMaterials(sql: TransactionSql, ids: string[]) {
  if (!ids.length) return [];
  return [...await sql<Material[]>`
    with batches as (
      select output_ingredient_id, min(output_quantity)::float8 as quantity,
        min(output_unit) as unit, min(batch_duration_minutes)::int as minutes
      from public.production_recipes where is_active
      group by output_ingredient_id having count(*) = 1
    )
    select pi.product_id as "productId", pi.ingredient_id as "ingredientId", i.name, i.is_active as active,
      pi.quantity::float8 as amount, pi.unit as "recipeUnit", i.unit, i.waste_percent::float8 as waste,
      i.package_size::float8 as pack, (stock.current_quantity - coalesce(stock.reserved_quantity, 0))::float8 as available,
      b.quantity as "batchQuantity", b.unit as "batchUnit", b.minutes as "batchMinutes"
    from public.product_ingredients pi join public.ingredients i on i.id = pi.ingredient_id
    left join public.inventory_items stock on stock.ingredient_id = i.id and stock.unit = i.unit and stock.is_active
    left join batches b on b.output_ingredient_id = i.id
    where pi.product_id = any(${ids}::uuid[])
    order by i.name
  `];
}

export async function preparationFor(location: OrderLocation, day: string) {
  if (!validDate(day)) fail("Укажите корректную дату.");
  const [from, to] = dayBounds(day, location.timezone);
  return getPostgresSql().begin("isolation level repeatable read read only", async sql => {
    const dishes = await sql<{ id: string; name: string; quantity: number }[]>`
      select item->>'id' as id, min(item->>'name') as name, sum((item->>'quantity')::int)::int as quantity
      from public.dining_reservations b join public.dining_rooms r on r.id = b.room_id
      cross join lateral jsonb_array_elements(b.preorder) as item
      where r.location_id = ${location.id} and not r.archived and b.status in ('confirmed','seated')
        and b.starts_at >= ${new Date(from)} and b.starts_at < ${new Date(to)}
      group by item->>'id'
    `;
    return calculateNeeds(dishes, await preparationMaterials(sql, dishes.map(d => d.id)));
  });
}
