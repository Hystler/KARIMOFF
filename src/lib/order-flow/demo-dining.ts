import "server-only";
import type { TransactionSql } from "postgres";
import { z } from "zod";
import type { CurrentStaff } from "@/lib/admin-auth";
import { demoRoles } from "@/lib/demo-roles";
import { getPostgresSql } from "@/lib/postgres/server";
import { clock, MINUTE, people } from "@/lib/reservations/model";
import { activeRooms, bookingsFor } from "@/lib/reservations/queries";
import { fail } from "@/lib/reservations/validation";
import type { OrderLocation } from "./types";
import type { DemoFloor, DemoRound } from "./demo-bill";
import { itemSchema } from "./pos-input";

export const commandSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("seat"),
    roomId: z.guid(),
    tableId: z.int().positive(),
    guests: z.int().min(1).max(24),
    duration: z.int().min(15).max(180)
  }),
  z.object({ kind: z.literal("finish"), visitId: z.guid(), version: z.int().positive() }),
  z.object({ kind: z.literal("serve"), visitId: z.guid(), orderId: z.guid() }),
  z.object({
    kind: z.literal("checkout"),
    visitId: z.guid().nullable(),
    version: z.int().positive().nullable(),
    idempotencyKey: z.uuid(),
    customerId: z.guid().nullable(),
    name: z.string().trim().max(40),
    comment: z.string().trim().max(500),
    items: z.array(itemSchema).max(50),
    method: z.enum(["later", "bank_card", "cash"]),
    dueIds: z.array(z.guid()).max(200),
    amountKopecks: z.int().positive()
  })
]);

export type DemoCommand = z.infer<typeof commandSchema>;

export async function readFloor(location: OrderLocation): Promise<DemoFloor> {
  return getPostgresSql().begin("isolation level repeatable read read only", async (sql) => {
    const now = Date.now();
    const rooms = await activeRooms(sql, location.id);
    const bookings = await bookingsFor(sql, location.id, {
      from: new Date(now),
      to: new Date(now + 300 * MINUTE)
    });
    const seated = bookings.filter((b) => b.status === "seated");
    const rounds = seated.length
      ? await sql<(DemoRound & { visitId: string })[]>`
      select o.id, o.source_metadata->>'acore_demo_visit' as "visitId",
        o.source_metadata->>'taken_by' as "takenBy",
        o.display_number as number,o.total::float8 as total,o.kitchen_status as status,
        (o.payment_status='paid') as paid,
        (select string_agg(i.product_name || ' × ' || i.quantity, ', ' order by i.id)
          from public.order_items i where i.order_id=o.id) as items
      from public.orders o
      where o.location_id=${location.id} and o.source='pos'
        and o.source_metadata->>'payment_provider'='acore_demo_table'
        and o.source_metadata->>'acore_demo_visit'=any(${seated.map((b) => b.id)}::text[])
      order by o.created_at, o.id
    `
      : [];
    return {
      locationId: location.id,
      visits: seated.map((b) => ({
        id: b.id,
        version: b.version,
        tableIds: b.tableIds,
        label: b.labels.join(", "),
        guests: b.arrived ?? b.guests,
        room: rooms.find((r) => r.id === b.roomId)?.name ?? "",
        since: clock(b.seatedAt ?? b.start, location.timezone),
        rounds: rounds.filter((r) => r.visitId === b.id)
      })),
      tables: rooms.flatMap((room) =>
        room.tables.map((t) => {
          const assigned = bookings.filter(
            (b) => b.tableIds.includes(t.id) && b.occupiedUntil !== null && b.occupiedUntil > now
          );
          const busy = seated.some((b) => b.tableIds.includes(t.id));
          const next = Math.min(...assigned.map((b) => b.occupiedFrom ?? b.start));
          const minutes = Math.min(180, Math.floor((next - now) / MINUTE) - room.cleanup);
          return {
            id: t.id,
            label: t.label,
            room: room.name,
            roomId: room.id,
            capacity: t.capacity,
            busy,
            minutes
          };
        })
      )
    };
  });
}

type Check = Extract<DemoCommand, { kind: "checkout" }>;
type Charge = { id: string; total: string | number; number: string };

async function takePayment(sql: TransactionSql, orders: Charge[], input: Check, staff: CurrentStaff) {
  for (const order of orders) {
    const key = "acore-demo-" + order.id;
    const [updated] = await sql`
      update public.orders set payment_status='paid', updated_at=now(),
        source_metadata=source_metadata || ${sql.json({ demo_payment: input.idempotencyKey, settled_by: staff.demoRole! })}::jsonb
      where id=${order.id} and payment_status='pending' and kitchen_status<>'cancelled'
        and source_metadata->>'payment_provider' in ('acore_demo_table','acore_demo_counter')
      returning id
    `;
    if (!updated) fail("Состав счёта изменился. Проверьте сумму ещё раз.");
    // Only local reporting records. No terminal intent, fiscal document or provider call.
    await sql`
      insert into public.payments(order_id, provider, provider_payment_id, idempotency_key,
        status,amount,paid_at,metadata)
      values (${order.id}, ${input.method}, ${key}, ${key}, 'paid', ${order.total}, now(),
        ${sql.json({ demo: true, group: input.idempotencyKey })})
    `;
  }
}

export async function checkout(staff: CurrentStaff, location: OrderLocation, input: Check) {
  if (input.method === "later" && (!input.visitId || !input.items.length))
    fail("Сначала выберите стол и добавьте блюда.");
  return getPostgresSql().begin(async (sql) => {
    // Share the lock with the floor plan. Two open POS windows cannot silently bill different checks.
    await sql`select pg_advisory_xact_lock(hashtextextended(${"acore:dining:" + location.id},0))`;
    const [existing] = await sql`
      select id from public.orders where idempotency_key=${input.idempotencyKey}::uuid limit 1
    `;
    if (existing) fail("Этот заказ уже отправлен. Проверьте стол перед повтором.");
    let heading = "";
    const charges: Charge[] = [];
    if (input.visitId) {
      const [visit] = await bookingsFor(sql, location.id, { id: input.visitId });
      if (!visit || visit.status !== "seated" || visit.version !== input.version)
        fail("Визит изменился. Заново выберите стол.");
      heading = "Стол " + visit.labels.join(", ") + " · " + people(visit.arrived ?? visit.guests);
      if (input.method !== "later") {
        const pending = await sql<Charge[]>`
          select id,total,display_number as number from public.orders
          where location_id=${location.id} and source='pos' and not is_test
            and source_metadata->>'acore_demo_visit'=${input.visitId}
            and source_metadata->>'payment_provider'='acore_demo_table'
            and payment_status='pending' and kitchen_status<>'cancelled'
          order by id for update
        `;
        if (pending.length !== input.dueIds.length || pending.some((o) => !input.dueIds.includes(o.id))) {
          fail("Счёт за столом изменился. Проверьте состав и сумму.");
        }
        charges.push(...pending);
      }
    }
    let number: string | null = null;
    if (input.items.length) {
      const [row] = await sql<Charge[]>`
        select order_id as id,total,display_number as number from public.create_pos_order_atomic(
          ${location.id}::uuid,${(heading || input.name || "Гость").slice(0, 40)}::text,
          ${[heading, input.comment].filter(Boolean).join(" · ").slice(0, 500) || null}::text,
          ${sql.json(input.items)}::jsonb,${input.idempotencyKey}::uuid,${staff.id}::uuid,${staff.role}::text,
          'asap'::text,null::timestamptz,false,${input.customerId}::uuid)
      `;
      if (!row) fail("Не удалось создать заказ.");
      number = row.number;
      const metadata = {
        demo: true,
        payment_provider: input.visitId ? "acore_demo_table" : "acore_demo_counter",
        acore_demo_visit: input.visitId,
        taken_by: demoRoles[staff.demoRole!].label
      };
      const [changed] =
        await sql`update public.orders set payment_status='pending', fiscal_status='not_required',
        source_metadata=source_metadata || ${sql.json(metadata)}::jsonb
        where id=${row.id} and location_id=${location.id} and source='pos' and not is_test
          and payment_status='not_required' and not (source_metadata ? 'payment_provider')
        returning id`;
      if (!changed) fail("Заказ уже обработан. Обновите счёт.");
      charges.push(row);
    }
    if (
      !charges.length ||
      charges.reduce((sum, r) => sum + Math.round(Number(r.total) * 100), 0) !== input.amountKopecks
    )
      fail("Сумма изменилась. Обновите меню и проверьте заказ.");
    if (input.method !== "later") await takePayment(sql, charges, input, staff);
    return number;
  });
}
