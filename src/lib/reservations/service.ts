import "server-only";
import type { TransactionSql } from "postgres";
import type { CurrentStaff } from "@/lib/admin-auth";
import type { OrderLocation } from "@/lib/order-flow/types";
import { getPostgresSql } from "@/lib/postgres/server";
import { isStagingUiMode } from "@/lib/staging-ui-mode";
import { isMaintenanceMode } from "@/lib/maintenance";
import { at, clock, dayKey, MINUTE, phoneNumber, isOpen, seats, type Command, type Reservation, type ReservationDraft, type Room } from "./model";
import { commandSchema, fail } from "./validation";
import { activeRooms, allowedLocation, bookingsFor, canManageRooms, currentMenu } from "./queries";
import { applyLayout, stale } from "./layout";

async function current(sql: TransactionSql, locationId: string, id: string, version?: number) {
  const [old] = await bookingsFor(sql, locationId, { id });
  if (!old || old.version !== version || !isOpen(old.status)) fail(stale);
  return old;
}

function checkCapacity(room: Room, ids: number[], guests: number) {
  const count = ids.reduce((n, id) => {
    const table = room.tables.find(t => t.id === id);
    if (!table) fail("Схема зала изменилась. Выберите стол заново.");
    return n + table.capacity;
  }, 0);
  if (guests > count) fail("На выбранных столах " + seats(count) + ". Добавьте стол или измените число гостей.");
}

async function checkTime(
  sql: TransactionSql, tableIds: number[], except: string | null, from: number, until: number, now: number, zone: string
) {
  const [conflict] = await sql<{ label: string; until: Date; status: string }[]>`
    select t.label, upper(a.occupied) as until, b.status
    from public.dining_assignments a join public.dining_tables t on a.table_id = t.id
    join public.dining_reservations b on b.id = a.reservation_id
    where a.table_id = any(${tableIds}::int[]) and a.reservation_id is distinct from ${except}::uuid
      and (a.occupied && tstzrange(${new Date(from)}, ${new Date(until)}, '[)')
           or (b.status = 'seated' and ${from <= now}))
    order by lower(a.occupied) limit 1
  `;
  if (!conflict) return;
  if (conflict.status === "seated" && conflict.until.getTime() <= now) fail("За столом " + conflict.label + " ещё сидят гости. Сначала завершите визит.");
  fail("Стол " + conflict.label + " занят в этом интервале с учётом уборки. Освобождается в " + clock(conflict.until.getTime(), zone) + ".");
}

async function resolveLines(sql: TransactionSql, draft: ReservationDraft, old?: Reservation) {
  if (!draft.preorder.length) return [];
  const dishes = new Map((await currentMenu(sql)).map(d => [d.id, d]));
  // Keep the agreed price for existing items, even if a dish has left the menu.
  return draft.preorder.map(({ id, quantity }) => {
    const existing = old?.preorder.find(line => line.id === id);
    const dish = existing ?? dishes.get(id);
    if (!dish || (!dishes.has(id) && quantity > (existing?.quantity ?? 0))) fail("Блюдо больше недоступно. Проверьте предзаказ.");
    return { id, name: dish.name, price: dish.price, quantity };
  });
}

async function reserve(
  sql: TransactionSql, location: OrderLocation, rooms: Room[], draft: ReservationDraft, now: number
) {
  const old = draft.id ? await current(sql, location.id, draft.id, draft.version) : undefined;
  const room = rooms.find(r => r.id === draft.roomId);
  if (!room) fail("Выберите доступный зал.");
  const seated = draft.status === "seated";
  const waiting = draft.status === "waiting";
  if (seated && old?.status !== "seated" && (old || draft.source !== "walk_in")) fail("Для посадки откройте бронь и нажмите «Посадить».");
  if (old?.status === "seated" && !seated) fail("Сначала завершите текущий визит.");
  if (draft.source === "walk_in" && !seated) fail("Для брони выберите способ обращения.");
  const zone = location.timezone;
  const start = seated ? old?.start ?? Math.floor(now / MINUTE) * MINUTE : at(draft.day, draft.time, zone);
  if (!seated && (clock(start, zone) !== draft.time || dayKey(start, zone) !== draft.day)) fail("Это время недоступно в часовом поясе заведения.");
  const end = start + draft.duration * MINUTE;
  if (end <= now || (start < now - MINUTE && start !== old?.start)) fail("Укажите предстоящее время визита.");
  const cleanup = old && old.roomId === room.id && start === old.start ? old.cleanup : room.cleanup;
  const seatedAt = seated ? old?.seatedAt ?? now : null;
  const from = Math.min(start, seatedAt ?? start);
  const until = end + cleanup * MINUTE;
  if (!waiting) {
    checkCapacity(room, draft.tableIds, Math.max(draft.guests, draft.arrived ?? 0));
    await checkTime(sql, draft.tableIds, old?.id ?? null, from, until, now, zone);
  }
  const phone = phoneNumber(draft.phone) ?? "";
  if (phone && (!old || old.phone !== phone || old.start !== start || old.end !== end)) {
    const [duplicate] = await sql`select 1 from public.dining_reservations b join public.dining_rooms r on r.id = b.room_id
      where r.location_id = ${location.id} and b.phone = ${phone} and b.id is distinct from ${old?.id ?? null}::uuid
        and b.status in ('pending','confirmed','waiting','seated')
        and b.starts_at < ${new Date(end)} and b.ends_at > ${new Date(start)} limit 1`;
    if (duplicate) fail("На этот телефон уже есть бронь на то же время. Её можно найти в списке и добавить столы.");
  }
  const lines = await resolveLines(sql, draft, old);
  const fields = {
    room_id: room.id, status: draft.status, source: draft.source,
    guest_name: draft.guestName, phone, guests: draft.guests, children: draft.children,
    note: draft.note, starts_at: new Date(start), ends_at: new Date(end), cleanup_minutes: cleanup,
    seated_at: seatedAt === null ? null : new Date(seatedAt), arrived: draft.arrived, preorder: sql.json(lines)
  };
  let id = old?.id;
  if (id) {
    await sql`delete from public.dining_assignments where reservation_id = ${id}`;
    await sql`update public.dining_reservations set ${sql(fields)}, version = version + 1, updated_at = now() where id = ${id}`;
  } else {
    const [created] = await sql<{ id: string }[]>`insert into public.dining_reservations ${sql(fields)} returning id`;
    id = created.id;
  }
  if (!waiting) {
    await sql`insert into public.dining_assignments (room_id, reservation_id, table_id, position, occupied)
      select ${room.id}, ${id}, x.table_id, x.i - 1, tstzrange(${new Date(from)}, ${new Date(until)}, '[)')
      from unnest(${draft.tableIds}::int[]) with ordinality as x(table_id, i)`;
  }
  return { id, roomId: room.id, day: dayKey(start, zone) };
}

async function transition(
  sql: TransactionSql, location: OrderLocation, rooms: Room[], command: Extract<Command, {kind: "transition"}>, now: number, staffId: string | null
) {
  const { id, to } = command;
  const b = await current(sql, location.id, id, command.version);
  const room = rooms.find(r => r.id === b.roomId);
  if (!room) fail(stale);
  const scheduled = b.status === "confirmed" || b.status === "pending";
  if (to === "seated") {
    if (!scheduled || !command.arrived) fail("Уточните стол и количество гостей.");
    if (b.start > now + 90 * MINUTE || b.end <= now) fail("Сначала перенесите бронь на текущее время.");
    checkCapacity(room, b.tableIds, command.arrived);
    const from = Math.min(b.start, now);
    const until = b.end + b.cleanup * MINUTE;
    await checkTime(sql, b.tableIds, id, from, until, now, location.timezone);
    await sql`update public.dining_assignments set occupied = tstzrange(${new Date(from)}, ${new Date(until)}, '[)') where reservation_id = ${id}`;
  } else if (to === "finished") {
    if (b.status !== "seated") fail("Визит ещё не начался.");
    if (process.env.ACORE_DEMO === "1") {
      const [open] = await sql`
        select 1 from public.orders where source = 'pos' and location_id = ${location.id}
        and source_metadata->>'acore_demo_visit' = ${id} and kitchen_status <> 'cancelled'
        and (payment_status <> 'paid' or kitchen_status <> 'handed_out') limit 1
      `;
      if (open) fail("У стола есть незакрытый заказ. Сначала подайте блюда и примите оплату на кассе.");
      // Prepaid rounds only become eligible sales once the kitchen completes them.
      // By checkout every non-cancelled round has both payment and service evidence.
      await sql`
        insert into public.dining_visit_receipts(sale_id, reservation_id, linked_by)
        select 'web:' || o.id, ${id}::uuid, ${staffId}::uuid
        from public.orders o
        where o.location_id = ${location.id} and o.source = 'pos' and not o.is_test
          and o.source_metadata->>'payment_provider' = 'acore_demo_table'
          and o.source_metadata->>'acore_demo_visit' = ${id}
          and o.payment_status = 'paid' and o.kitchen_status = 'handed_out'
          and not exists (select 1 from public.dining_visit_receipts r
            where r.sale_id = 'web:' || o.id and r.reservation_id = ${id})
      `;
    }
    // A late departure must never silently move or delete the next party's reservation.
    await sql`update public.dining_assignments a set occupied = tstzrange(lower(a.occupied),
      least(${new Date(now + b.cleanup * MINUTE)}, (
        select min(lower(n.occupied)) from public.dining_assignments n where n.table_id = a.table_id
          and n.reservation_id <> a.reservation_id and lower(n.occupied) >= upper(a.occupied)
      )), '[)') where a.reservation_id = ${id}`;
  } else if (to === "confirmed") {
    if (b.status !== "pending" || b.end <= now) fail("Уточните статус и время брони.");
  } else {
    if (b.status === "seated") fail("Завершите визит, чтобы освободить стол.");
    if (to === "no_show" && (!scheduled || b.start > now)) fail("Гостей ещё ожидают.");
    await sql`update public.dining_assignments set occupied = null where reservation_id = ${id}`;
  }
  await sql`update public.dining_reservations set status = ${to}, version = version + 1, updated_at = now(),
    seated_at = ${to === "seated" ? new Date(now) : b.seatedAt ? new Date(b.seatedAt) : null},
    arrived = ${to === "seated" ? command.arrived! : b.arrived},
    finished_at = ${to === "finished" ? new Date(now) : null} where id = ${id}`;
  return { id, roomId: b.roomId, day: dayKey(b.start, location.timezone) };
}

export async function saveDiningChange(staff: CurrentStaff | null, locationId: string, input: Command) {
  if (!staff || isStagingUiMode() || isMaintenanceMode()) fail("Запись сейчас недоступна. Проверьте вход в систему.");
  const location = await allowedLocation(staff, locationId);
  const parsed = commandSchema.safeParse(input);
  if (!parsed.success) {
    const message = parsed.error.issues[0].message;
    fail(/[А-Яа-я]/.test(message) ? message : "Проверьте обязательные поля, даты и количество гостей.");
  }
  const cmd = parsed.data;
  const layout = cmd.kind === "layout" || cmd.kind === "archive";
  if (layout && !canManageRooms(staff)) fail("Менять план зала может только владелец или администратор.");
  return getPostgresSql().begin(async sql => {
    // One location lock covers capacity edits, multi-table moves and duplicate checks together.
    await sql`select pg_advisory_xact_lock(hashtextextended(${"acore:dining:" + location.id}, 0))`;
    const rooms = await activeRooms(sql, location.id);
    const now = Date.now();
    const result = layout
      ? { roomId: await applyLayout(sql, location.id, rooms, cmd), id: null, day: null }
      : cmd.kind === "reserve" ? await reserve(sql, location, rooms, cmd.booking, now)
      : await transition(sql, location, rooms, cmd, now, staff.id);
    const action = cmd.kind === "transition" ? cmd.to : cmd.kind;
    await sql`insert into public.audit_logs (actor_type, actor_id, action, entity_type, entity_id, metadata, source_path)
      values (${staff.legacy ? "admin" : "staff"}, ${staff.id}, ${"dining." + action},
        ${layout ? "dining_room" : "dining_reservation"}, ${result.id ?? result.roomId},
        ${sql.json({ locationId: location.id, roomId: result.roomId })}, '/admin/reservations')`;
    return result;
  });
}
