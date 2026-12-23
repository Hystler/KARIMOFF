import "server-only";
import type { TransactionSql } from "postgres";
import type { Command, Room } from "./model";
import { fail, layoutError } from "./validation";

export const stale = "Данные изменил другой сотрудник. Закройте окно и откройте запись заново.";

async function protectBookings(sql: TransactionSql, roomId: string, room?: Room) {
  const rows = await sql<{ ids: number[]; guests: number }[]>`
    select coalesce(array_agg(a.table_id) filter (where a.table_id is not null), '{}') as ids,
           greatest(b.guests, b.arrived) as guests
    from public.dining_reservations b left join public.dining_assignments a on a.reservation_id = b.id
    where b.room_id = ${roomId}
      and (b.status = 'seated' or (b.status in ('pending','confirmed','waiting') and b.ends_at > now())
           or upper(a.occupied) > now())
    group by b.id
  `;
  if (!room && rows.length) fail("Есть действующие брони, гости или уборка. Перенесите брони и дождитесь освобождения зала.");
  if (!room) return;
  const sizes = new Map(room.tables.map(t => [t.id, t.capacity]));
  for (const b of rows) {
    if (!b.ids.length) continue;
    if (b.ids.some(id => !sizes.has(id))) fail("У стола есть бронь, гости или уборка. Пока его нельзя убрать.");
    if (b.ids.reduce((sum, id) => sum + (sizes.get(id) ?? 0), 0) < b.guests) {
      fail("После изменения не хватит мест для одной из броней. Сначала перенесите гостей.");
    }
  }
}

export async function applyLayout(
  sql: TransactionSql, locationId: string, rooms: Room[], command: Extract<Command, {kind: "layout" | "archive"}>
) {
  const draft = command.kind === "layout" ? command.room : command;
  const current = rooms.find(r => r.id === draft.id);
  if (draft.id && (!current || current.version !== draft.version)) fail(stale);
  if (command.kind === "archive") {
    await protectBookings(sql, command.id);
    await sql`update public.dining_rooms set archived = true, version = version + 1 where id = ${command.id}`;
    return command.id;
  }
  const room = command.room;
  const error = layoutError(room);
  if (error) fail(error);
  if (room.tables.some(t => t.id > 0 && !current?.tables.some(existing => existing.id === t.id))) fail(stale);
  let roomId = room.id;
  if (current) {
    await protectBookings(sql, roomId, room);
    await sql`update public.dining_rooms set name = ${room.name}, version = version + 1,
      cleanup_minutes = ${room.cleanup} where id = ${roomId}`;
    // Re-activate only the retained tables below. This also permits swapping two labels atomically.
    await sql`update public.dining_tables set archived = true where room_id = ${roomId} and not archived`;
  } else {
    const [saved] = await sql<{ id: string }[]>`insert into public.dining_rooms (name, location_id, cleanup_minutes)
      values (${room.name}, ${locationId}, ${room.cleanup}) returning id`;
    roomId = saved.id;
  }
  for (const t of room.tables) {
    if (t.id < 0) {
      await sql`insert into public.dining_tables (room_id, label, capacity, shape, x, y, rotated)
        values (${roomId}, ${t.label}, ${t.capacity}, ${t.shape}, ${t.x}, ${t.y}, ${t.rotated})`;
    } else {
      await sql`update public.dining_tables set label = ${t.label}, capacity = ${t.capacity}, shape = ${t.shape},
        x = ${t.x}, y = ${t.y}, rotated = ${t.rotated}, archived = false
        where id = ${t.id} and room_id = ${roomId}`;
    }
  }
  return roomId;
}
