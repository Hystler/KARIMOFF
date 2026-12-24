import "server-only";

import type { TransactionSql } from "postgres";
import type { CurrentStaff } from "@/lib/admin-auth";
import { getPostgresSql } from "@/lib/postgres/server";
import { isMaintenanceMode } from "@/lib/maintenance";
import { isStagingUiMode } from "@/lib/staging-ui-mode";
import { buildHallDashboard, hallForecastEnd, HALL_RECEIPT_GRACE_MINUTES, type HallReceiptLink,
  type HallRoom, type HallVisit, type HallVisitReceipts } from "./hall-model";
import type { AnalyticsFilters, AnalyticsRange, AnalyticsScope } from "./types";
import { readOperatingWindow, siteOperatingWindow } from "./operating-hours";

type RoomRow = Omit<HallRoom, "tables" | "schedule"> & { configured: unknown; shared: string | null; tableId: number | null; tableLabel: string | null; capacity: number | null; tableActive: boolean | null };
type VisitRow = Omit<HallVisit, "startsAt" | "seatedAt" | "finishedAt" | "preorder"> & {
  startsAt: Date; seatedAt: Date | null; finishedAt: Date | null; preorder: unknown;
};
type ReceiptRow = {
  reservationId: string; saleId: string; number: string | null; terminal: string | null; paidAt: Date | null; netRevenue: number | null;
};

function preorderLines(value: unknown): HallVisit["preorder"] {
  if (!Array.isArray(value)) return [];
  return value.filter((line): line is HallVisit["preorder"][number] => Boolean(line && typeof line.id === "string"
    && typeof line.name === "string" && Number.isFinite(line.quantity) && line.quantity > 0))
    .map(({ id, name, quantity }) => ({ id, name, quantity }));
}

export async function getHallDashboard({ filters, range, scope }: {
  filters: AnalyticsFilters; range: AnalyticsRange; scope: AnalyticsScope;
}) {
  return getPostgresSql().begin("isolation level repeatable read read only", async sql => {
    const now = Date.now();
    const rows = await sql<RoomRow[]>`
      select r.id, r.name, r.location_id as "locationId", l.name as "locationName", l.timezone,
        (not r.archived and l.is_active) as active,
        l.metadata -> 'operating_hours' as configured,
        (select working_hours from public.site_settings where id = 'main') as shared,
        t.id as "tableId", t.label as "tableLabel", t.capacity, not t.archived as "tableActive"
      from public.dining_rooms r join public.order_locations l on l.id = r.location_id
      left join public.dining_tables t on t.room_id = r.id
      where (${scope.locationIds === null} or 'order:location:' || l.id::text = any(${scope.locationIds ?? []}::text[]))
        and (${filters.location}::text is null or 'order:location:' || l.id::text = ${filters.location})
      order by r.id, t.id
    `;
    const grouped = new Map<string, HallRoom>();
    for (const { id, name, locationId, locationName, timezone, active, configured, shared, tableId, tableLabel, capacity, tableActive } of rows) {
      const room: HallRoom = grouped.get(id) ?? {
        id, name, locationId, locationName, timezone, active, tables: [],
        schedule: readOperatingWindow(configured) ?? siteOperatingWindow(shared)
      };
      if (tableId !== null && tableLabel !== null && capacity !== null) {
        room.tables.push({ id: tableId, label: tableLabel, capacity, active: Boolean(tableActive) });
      }
      grouped.set(id, room);
    }
    const rooms = [...grouped.values()];
    const roomIds = [...grouped.keys()];
    if (!roomIds.length) return buildHallDashboard({ rooms, visits: [], links: [], range, now });
    const pastUntil = new Date(Math.min(now, range.to.getTime()));
    const forecastUntil = new Date(Math.max(...rooms.map(room => hallForecastEnd(now, room.timezone))));
    const linkGraceFrom = new Date(range.from.getTime() - HALL_RECEIPT_GRACE_MINUTES * 60_000);
    const linkGraceUntil = new Date(Math.min(now, pastUntil.getTime() + HALL_RECEIPT_GRACE_MINUTES * 60_000));
    const visitRows = await sql<VisitRow[]>`
      select b.id, b.room_id as "roomId", b.status, b.source, b.guests, b.arrived, b.preorder,
        b.starts_at as "startsAt", b.seated_at as "seatedAt", b.finished_at as "finishedAt",
        coalesce(array_agg(a.table_id order by a.position) filter (where a.table_id is not null), '{}') as "tableIds"
      from public.dining_reservations b left join public.dining_assignments a on a.reservation_id = b.id
      where b.room_id = any(${roomIds}::uuid[]) and (
        (b.starts_at >= ${range.from} and b.starts_at < ${pastUntil})
        or (b.seated_at < ${linkGraceUntil} and coalesce(b.finished_at, ${pastUntil}) >= ${linkGraceFrom})
        or (b.status = 'confirmed' and b.starts_at >= ${new Date(now)} and b.starts_at < ${forecastUntil})
      )
      group by b.id order by b.seated_at, b.starts_at, b.id
    `;
    const visits: HallVisit[] = visitRows.map(row => ({ ...row, startsAt: row.startsAt.getTime(), seatedAt: row.seatedAt?.getTime() ?? null,
      finishedAt: row.finishedAt?.getTime() ?? null, preorder: preorderLines(row.preorder) }));
    const actualVisitIds = visits.filter(visit => visit.seatedAt !== null).map(visit => visit.id);
    const linkedRows = actualVisitIds.length ? await sql<ReceiptRow[]>`
      select reservation_id as "reservationId", sale_id as "saleId", paid_at as "paidAt",
        net_revenue::float8 as "netRevenue", null::text as number, null::text as terminal
      from public.dining_linked_receipts where reservation_id = any(${actualVisitIds}::uuid[])
    ` : [];
    const links: HallReceiptLink[] = linkedRows.map(row => ({ reservationId: row.reservationId, saleId: row.saleId,
      paidAt: row.paidAt?.getTime() ?? null, netRevenue: row.netRevenue }));
    return buildHallDashboard({ rooms, visits, links, range, now });
  });
}

export class HallReceiptError extends Error {}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const saleKey = /^(web|pos_evotor):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CANDIDATE_LIMIT = 80;

async function scopedVisit(sql: TransactionSql, scope: AnalyticsScope, visitId: string) {
  if (!uuid.test(visitId)) throw new HallReceiptError("Визит не найден. Обновите список.");
  const [visit] = await sql<{ id: string; locationId: string }[]>`
    select b.id, r.location_id as "locationId" from public.dining_reservations b
    join public.dining_rooms r on r.id = b.room_id
    where b.id = ${visitId}::uuid and b.status in ('seated', 'finished')
      and (${scope.locationIds === null} or 'order:location:' || r.location_id::text = any(${scope.locationIds ?? []}::text[]))
  `;
  if (!visit) throw new HallReceiptError("Нет доступа к этому визиту или визит больше недоступен.");
  return visit;
}

async function choicesFor(sql: TransactionSql, visitId: string, rawSearch: string): Promise<HallVisitReceipts> {
  const search = rawSearch.trim().slice(0, 80);
  const links = await sql<ReceiptRow[]>`
    select reservation_id as "reservationId", sale_id as "saleId", order_number as number, terminal_name as terminal,
      paid_at as "paidAt", net_revenue::float8 as "netRevenue"
    from public.dining_linked_receipts
    where reservation_id = ${visitId}::uuid order by paid_at desc nulls last, sale_id
  `;
  const candidates = await sql<ReceiptRow[]>`
    select s.reservation_id as "reservationId", s.sale_id as "saleId", s.order_number as number, s.terminal_name as terminal,
      s.paid_at as "paidAt", s.net_revenue::float8 as "netRevenue"
    from public.dining_visit_sales s
    where s.reservation_id = ${visitId}::uuid
      and not exists (select from public.dining_visit_receipts l where l.sale_id = s.sale_id)
      and (${search} = '' or position(lower(${search}) in lower(s.order_number)) > 0)
    order by s.paid_at desc, s.sale_id limit ${CANDIDATE_LIMIT + 1}
  `;
  const choice = (row: ReceiptRow, linked: boolean) => ({ saleId: row.saleId, number: row.number, terminal: row.terminal,
    paidAt: row.paidAt?.toISOString() ?? null, netRevenue: row.netRevenue, linked });
  return { receipts: [...links.map(row => choice(row, true)), ...candidates.slice(0, CANDIDATE_LIMIT).map(row => choice(row, false))],
    moreAvailable: candidates.length > CANDIDATE_LIMIT };
}

export async function getHallReceiptChoices(scope: AnalyticsScope, visitId: string, search: string) {
  return getPostgresSql().begin("isolation level repeatable read read only", async sql => {
    const visit = await scopedVisit(sql, scope, visitId);
    return choicesFor(sql, visit.id, search);
  });
}

export function hallReadOnly() {
  return isStagingUiMode() || isMaintenanceMode();
}

export async function mutateHallReceipt({ staff, scope, visitId, saleId, attach, search }: {
  staff: CurrentStaff; scope: AnalyticsScope; visitId: string; saleId: string; attach: boolean; search: string;
}) {
  if (hallReadOnly() || !["owner", "admin", "manager"].includes(staff.role)) {
    throw new HallReceiptError("Изменение связей сейчас недоступно.");
  }
  if (!saleKey.test(saleId)) throw new HallReceiptError("Чек не найден. Обновите список.");
  return getPostgresSql().begin(async sql => {
    const location = await scopedVisit(sql, scope, visitId);
    // Same physical-location lock as the operational reservations workspace.
    await sql`select pg_advisory_xact_lock(hashtextextended(${"acore:dining:" + location.locationId}, 0))`;
    const visit = await scopedVisit(sql, scope, visitId);
    if (visit.locationId !== location.locationId) throw new HallReceiptError("Визит был изменён. Выберите его заново.");
    let changed = false;
    if (attach) {
      const [matching] = await sql`select 1 from public.dining_visit_sales where reservation_id = ${visit.id}::uuid and sale_id = ${saleId}`;
      if (!matching) throw new HallReceiptError("Чек больше не подходит к этому визиту. Обновите список.");
      const inserted = await sql`
        insert into public.dining_visit_receipts (sale_id, reservation_id, linked_by)
        values (${saleId}, ${visit.id}, ${staff.id}) on conflict (sale_id) do nothing returning sale_id
      `;
      changed = inserted.length > 0;
      if (!changed) {
        const [existing] = await sql`select 1 from public.dining_visit_receipts where sale_id = ${saleId} and reservation_id = ${visit.id}::uuid`;
        if (!existing) throw new HallReceiptError("Чек уже привязан к другому визиту. Выберите другой чек.");
      }
    } else {
      const removed = await sql`delete from public.dining_visit_receipts where sale_id = ${saleId} and reservation_id = ${visit.id}::uuid returning sale_id`;
      changed = removed.length > 0;
    }
    if (changed) {
      await sql`insert into public.audit_logs (actor_type, actor_id, action, entity_type, entity_id, metadata, source_path)
        values (${staff.legacy ? "admin" : "staff"}, ${staff.id}, ${attach ? "dining.receipt.link" : "dining.receipt.unlink"},
          'dining_reservation', ${visit.id}, ${sql.json({ saleId, locationId: visit.locationId })}, '/admin/analytics/hall')`;
    }
    return choicesFor(sql, visit.id, search);
  });
}
