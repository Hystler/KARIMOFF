import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import postgres from "postgres";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { buildHallDashboard } = loadTypeScript("src/lib/analytics/hall-model.ts");
const { getAnalyticsRange } = loadTypeScript("src/lib/analytics/periods.ts");
const { parseAnalyticsFilters } = loadTypeScript("src/lib/analytics/filters.ts");
const { buildRetentionQuery } = loadTypeScript("src/lib/analytics/retention-query.ts");
const at = value => new Date(value).getTime();
const point = id => `order:location:${id}`;
const managerScope = id => ({ role: "manager", locationIds: [point(id)], cacheKey: `qa:${id}` });

function rangeFor(day, end = day) {
  return getAnalyticsRange({ period: "custom", dateFrom: day, dateTo: end, now: new Date("2026-12-23T12:00:00Z") });
}
function visit(id, fields) {
  return { id, roomId: "r", status: "finished", source: "phone", guests: 2, arrived: 2,
    startsAt: fields.seatedAt, seatedAt: null, finishedAt: null, tableIds: [1], preorder: [], ...fields };
}

const rooms = [
  { id: "r", name: "Зал", locationName: "Точка", locationId: "l", schedule: { from: "11:00", to: "21:00" }, active: true, timezone: "Europe/Moscow",
    tables: [{ id: 1, label: "1", capacity: 6, active: true }, { id: 2, label: "2", capacity: 4, active: true }] },
  { id: "archive", name: "Архив", locationName: "Точка", locationId: "l", schedule: { from: "11:00", to: "21:00" }, active: false, timezone: "Europe/Moscow",
    tables: [{ id: 3, label: "1", capacity: 4, active: false }] }
];

function local(day, time) { return at(`${day}T${time}:00+03:00`); }

test("hall counts actual guest hours, multi-table seating, multiple paid checks and grace-window payments once", () => {
  const day = "2026-12-20";
  const before = "2026-12-19";
  const tomorrow = "2026-12-21";
  const visits = [
    visit("previous", { seatedAt: local(before, "23:50"), finishedAt: local(day, "11:30"), arrived: 1 }),
    visit("a", { seatedAt: local(day, "12:30"), finishedAt: local(day, "14:00"), arrived: 3, tableIds: [1, 2, 1] }),
    visit("b", { seatedAt: local(day, "20:45"), finishedAt: local(day, "21:30"), source: "walk_in", arrived: 2 }),
    visit("archived", { roomId: "archive", seatedAt: local(day, "17:30"), finishedAt: local(day, "18:30"), arrived: 2, tableIds: [3] }),
    visit("cancel", { startsAt: local(day, "15:00"), status: "cancelled", arrived: null }),
    visit("noshow", { startsAt: local(day, "16:00"), status: "no_show", arrived: null }),
    visit("pending", { startsAt: local(day, "18:00"), status: "pending", arrived: null }),
    visit("next", { startsAt: local(tomorrow, "18:00"), status: "confirmed", guests: 3, arrived: null,
      preorder: [{ id: "dish", name: "Бургер", quantity: 2 }, { id: "side", name: "Картофель", quantity: 4 }] }),
    visit("next-pending", { startsAt: local(tomorrow, "19:00"), status: "pending", guests: 6, arrived: null })
  ];
  const links = [
    { reservationId: "previous", saleId: "prior", paidAt: local(day, "11:25"), netRevenue: 90 },
    { reservationId: "a", saleId: "one", paidAt: local(day, "13:45"), netRevenue: 200 },
    { reservationId: "a", saleId: "two", paidAt: local(day, "14:03"), netRevenue: 300 },
    { reservationId: "a", saleId: "stale", paidAt: null, netRevenue: null },
    { reservationId: "b", saleId: "three", paidAt: local(day, "20:50"), netRevenue: 180 }
  ];
  const data = buildHallDashboard({ rooms, visits, links, range: rangeFor(day), now: local(tomorrow, "09:00") });
  assert.equal(data.visits, 3);
  assert.equal(data.guests, 7);
  assert.equal(data.averageParty, 7 / 3);
  assert.equal(data.averageDurationMinutes, 65);
  assert.equal(data.walkIns, 1);
  assert.deepEqual([data.booked, data.cancelled, data.noShows, data.openBookings], [5, 1, 1, 1]);
  assert.equal(data.availableSeatHours, 100);
  assert.equal(data.seatFill, 5.5);
  assert.equal(data.turnsPerTableDay, 1.5);
  assert.equal(data.archivedLayoutVisits, 1);
  assert.equal(data.linkedVisits, 2);
  assert.equal(data.linkedGuests, 5);
  assert.equal(data.linkedReceipts, 3);
  assert.equal(data.staleLinks, 1);
  assert.equal(data.revenuePerGuest, 136);
  assert.equal(data.paidRevenueInPeriod, 770);
  assert.equal(data.revpash, 7.7);
  assert.equal(data.heatmap.find(cell => cell.weekday === 7 && cell.hour === 12).visits, 1);
  assert.equal(data.heatmap.find(cell => cell.weekday === 7 && cell.hour === 12).fill, 15);
  assert.equal(data.heatmap.find(cell => cell.weekday === 7 && cell.hour === 13).fill, 30);
  assert.deepEqual(data.forecastTotals, { visits: 1, guests: 3, preorderUnits: 6, preorderVisits: 1 });
  assert.equal(data.forecastDishes[0].id, "side");
  assert.equal(data.visitRows.find(row => row.id === "a").linked, 2);
  assert.equal(data.visitRows.find(row => row.id === "a").stale, 1);
  const byTable = new Map(data.tables.map(table => [table.key, table]));
  const first = byTable.get(1);
  const second = byTable.get(2);
  const archived = byTable.get(3);
  assert.deepEqual([first.revenue, second.revenue, archived.revenue], [430, 250, null]);
  assert.equal(first.averageCheck, 215);
  assert.equal(second.averageCheck, 250);
  assert.equal(first.revenuePerGuest, 430 / 3.5);
  assert.equal(second.revenuePerGuest, 250 / 1.5);
  assert.equal(first.linkedVisits, 2);
  assert.equal(first.sharedVisits, 1);
  assert.equal(first.coverage, 100);
  assert.equal(archived.averageCheck, null);
  assert.equal(archived.revenuePerGuest, null);
  assert.equal(archived.coverage, 0);
  assert.equal(data.tables.reduce((sum, table) => sum + (table.revenue ?? 0), 0), data.linkedRevenue);

});

test("partial working day clips availability, occupancy and revenue to the report cutoff", () => {
  const day = "2026-12-20";
  const now = local(day, "12:30");
  const visits = [visit("live", { status: "seated", seatedAt: local(day, "11:30"), finishedAt: null })];
  const links = [{ reservationId: "live", saleId: "later", paidAt: local(day, "12:35"), netRevenue: 100 }];
  const data = buildHallDashboard({ rooms, visits, links, range: rangeFor(day), now });
  assert.equal(data.availableSeatHours, 15);
  assert.equal(data.seatFill, 2 / 15 * 100);
  assert.equal(data.averageDurationMinutes, null);
  assert.equal(data.linkedReceipts, 0);
  assert.equal(data.tables[0].revenue, null);
  assert.equal(data.tables[0].coverage, 0);
  assert.equal(data.revpash, null);
  assert.equal(data.heatmap.find(cell => cell.weekday === 7 && cell.hour === 12).availableSeatHours, 5);
  assert.equal(data.heatmap.find(cell => cell.weekday === 7 && cell.hour === 13).fill, null);
  assert.equal(buildHallDashboard({ rooms: [], visits: [], links: [], range: rangeFor(day), now }).seatFill, null);
});

test("two locations in one time zone use separate schedules, including a partial hour after midnight", () => {
  const day = "2026-12-20";
  const night = { ...rooms[0], id: "night", locationId: "club", schedule: { from: "22:30", to: "02:15" },
    tables: [{ id: 9, label: "А", capacity: 4, active: true }] };
  const data = buildHallDashboard({
    rooms: [rooms[0], night], range: rangeFor(day), now: local("2026-12-21", "12:00"), links: [],
    visits: [
      visit("early", { roomId: "night", tableIds: [9], seatedAt: local(day, "01:30"), finishedAt: local(day, "02:45") }),
      visit("closed", { roomId: "night", tableIds: [9], seatedAt: local(day, "12:00"), finishedAt: local(day, "13:00") })
    ]
  });
  assert.equal(data.availableSeatHours, 10 * 10 + 3.75 * 4);
  assert.equal(data.outsideHoursVisits, 1);
  assert.equal(data.heatmap.find(cell => cell.weekday === 7 && cell.hour === 2).availableSeatHours, 1);
  assert.equal(data.heatmap.find(cell => cell.weekday === 7 && cell.hour === 2).guestHours, 0.5);
  assert.equal(data.heatmap.find(cell => cell.weekday === 7 && cell.hour === 12).visits, 0);
});

const database = process.env.HALL_RETENTION_TEST_DATABASE;
const dbOptions = { skip: !database && "Requires a disposable local ACORE hall/guests QA database" };
const rollback = new Error("rollback analytics QA fixtures");
async function databaseTest(run) {
  assert.match(database, /^acore_guests_qa_\d+$/, "Only a disposable hall/guests QA database may be used");
  assert.ok(process.env.PGHOST?.startsWith("/"), "Use a local Unix socket");
  const sql = postgres({ host: process.env.PGHOST, port: Number(process.env.PGPORT), username: process.env.PGUSER,
    database, max: 1, prepare: false });
  try {
    await sql.begin(async tx => { await run(tx); throw rollback; });
  } catch (error) {
    if (error !== rollback) throw error;
  } finally {
    await sql.end();
  }
}
async function locationFor(tx, label) {
  const id = randomUUID();
  await tx`insert into public.order_locations(id,location_key,name) values (${id},${`qa-${id}`},${label})`;
  return id;
}
async function roomFor(tx, location, label) {
  const id = randomUUID();
  await tx`insert into public.dining_rooms(id,location_id,name) values (${id},${location},${label})`;
  return id;
}
async function finishedVisit(tx, room, start, end) {
  const id = randomUUID();
  await tx`insert into public.dining_reservations(id,room_id,status,source,guest_name,guests,starts_at,ends_at,cleanup_minutes,seated_at,arrived,finished_at)
    values (${id},${room},'finished','walk_in','Синтетический гость',2,${start},${end},10,${start},2,${end})`;
  return id;
}
async function nativeSale(tx, location, paidAt, { customer = null, source = "pos", delivery = "pickup" } = {}) {
  const id = randomUUID();
  const value = 100;
  await tx`insert into public.orders(id,location_id,customer_id,source,delivery_type,created_at,kitchen_completed_at,status,payment_status,kitchen_status,total)
    values (${id},${location},${customer},${source},${delivery},${paidAt},${paidAt},'completed','paid','handed_out',${value})`;
  await tx`insert into public.payments(order_id,provider,idempotency_key,status,amount,paid_at) values (${id},'cash',${`qa-payment-${id}`},'paid',${value},${paidAt})`;
  return id;
}
async function storeFor(tx, location) {
  const id = randomUUID();
  const [connection] = await tx`select id from public.evotor_connections limit 1`;
  assert.ok(connection, "QA clone requires an Evotor connection");
  await tx`insert into public.evotor_stores(id,connection_id,evotor_store_id,name,location_id)
    values (${id},${connection.id},${id},'Синтетическая касса',${location})`;
  return { id, connectionId: connection.id };
}
async function importedSale(tx, store, paidAt, discount = 0) {
  const id = randomUUID();
  const document = randomUUID();
  await tx`insert into public.evotor_documents(id,connection_id,store_id,evotor_document_id,document_type,close_date)
    values (${document},${store.connectionId},${store.id},${id},'SELL',${paidAt})`;
  await tx`insert into public.evotor_receipts(id,connection_id,document_id,store_id,external_receipt_id,receipt_type,receipt_number,closed_at,subtotal,discount,total)
    values (${id},${store.connectionId},${document},${store.id},${id},'sale',${id.slice(0,8)},${paidAt},${100 + discount},${discount},100)`;
  return id;
}
function hallServices(tx, readOnly = false) {
  return loadTypeScript("src/lib/analytics/hall.ts", {
    "server-only": {},
    "@/lib/postgres/server": { getPostgresSql: () => ({ begin: (options, callback) => tx.savepoint(callback ?? options) }) },
    "@/lib/maintenance": { isMaintenanceMode: () => false },
    "@/lib/staging-ui-mode": { isStagingUiMode: () => readOnly }
  });
}

test("database: Hall links only eligible same-point checks, supports split checks and idempotent audited edits", dbOptions, () => databaseTest(async tx => {
  const [locationA, locationB] = await Promise.all([locationFor(tx, "QA Hall A"), locationFor(tx, "QA Hall B")]);
  const roomA = await roomFor(tx, locationA, "QA A");
  const roomB = await roomFor(tx, locationB, "QA B");
  const base = new Date(Date.now() - 10 * 86400000);
  base.setUTCHours(10, 30, 0, 0);
  const date = minutes => new Date(base.getTime() + minutes * 60000);
  const visitA = await finishedVisit(tx, roomA, date(0), date(60));
  const visitA2 = await finishedVisit(tx, roomA, date(10), date(70));
  const visitB = await finishedVisit(tx, roomB, date(0), date(60));
  const saleA = `web:${await nativeSale(tx, locationA, date(40))}`;
  const saleA2 = `pos_evotor:${await importedSale(tx, await storeFor(tx, locationA), date(45))}`;
  const saleB = `web:${await nativeSale(tx, locationB, date(40))}`;
  const farSale = `web:${await nativeSale(tx, locationA, date(90))}`;
  const onlineSale = `web:${await nativeSale(tx, locationA, date(35), { source: "web" })}`;
  const deliverySale = `web:${await nativeSale(tx, locationA, date(40), { delivery: "delivery" })}`;
  const staffId = randomUUID();
  await tx`insert into public.staff_users(id,name,phone,password_hash,role) values (${staffId},'QA Manager',${`qa-${staffId}`},'fixture','manager')`;
  const staff = { id: staffId, role: "manager", legacy: false };
  const scope = managerScope(locationA);
  const { getHallReceiptChoices, mutateHallReceipt, getHallDashboard } = hallServices(tx);
  const edit = (visitId, saleId, attach = true) => mutateHallReceipt({ staff, scope, visitId, saleId, attach, search: "" });
  const [before] = await tx`select (select count(*) from public.orders)::int as orders, (select count(*) from public.inventory_movements)::int as stock, (select count(*) from public.payments)::int as payments`;
  const options = await getHallReceiptChoices(scope, visitA, "");
  assert.deepEqual(new Set(options.receipts.map(row => row.saleId)), new Set([saleA, saleA2]));
  assert.equal(options.receipts.every(row => row.number && row.paidAt && row.netRevenue === 100), true);
  assert.deepEqual(Object.keys(options.receipts[0]).sort(), ["linked", "netRevenue", "number", "paidAt", "saleId", "terminal"]);
  await assert.rejects(getHallReceiptChoices(scope, visitB, ""), /Нет доступа/);
  await assert.rejects(edit(visitB, saleB), /Нет доступа/);
  for (const wrongSale of [saleB, farSale, onlineSale, deliverySale]) await assert.rejects(edit(visitA, wrongSale), /не подходит/);
  await assert.rejects(tx.savepoint(t => t`insert into public.dining_visit_receipts(sale_id,reservation_id) values (${saleB},${visitA})`), { code: "23514" });
  const result = await edit(visitA, saleA);
  assert.equal(result.receipts.filter(row => row.linked).length, 1);
  await edit(visitA, saleA);
  await assert.rejects(edit(visitA2, saleA), /другому визиту/);
  await assert.rejects(tx.savepoint(t => t`insert into public.dining_visit_receipts(sale_id,reservation_id) values (${saleA},${visitA2})`), { code: "23505" });
  assert.equal((await edit(visitA, saleA2)).receipts.filter(row => row.linked).length, 2);
  await assert.rejects(hallServices(tx, true).mutateHallReceipt({ staff, scope, visitId: visitA, saleId: saleA, attach: false, search: "" }), /недоступно/);
  const filters = parseAnalyticsFilters({ period: "30d", location: point(locationA) });
  const range = getAnalyticsRange({ period: "30d" });
  const dashboard = await getHallDashboard({ filters, range, scope });
  assert.equal(dashboard.visits, 2);
  assert.equal(dashboard.linkedReceipts, 2);
  assert.equal(dashboard.linkedRevenue, 200);
  assert.equal(dashboard.revenuePerGuest, 100);
  assert.equal((await getHallDashboard({ filters, range, scope: managerScope(locationB) })).visits, 0);
  await tx`update public.evotor_receipts set receipt_type = 'return' where id = ${saleA2.split(":")[1]}`;
  const stale = await getHallReceiptChoices(scope, visitA, "");
  assert.equal(stale.receipts.find(row => row.saleId === saleA2).netRevenue, null);
  const corrected = await getHallDashboard({ filters, range, scope });
  assert.equal(corrected.staleLinks, 1);
  assert.equal(corrected.linkedRevenue, 100);
  await edit(visitA, saleA2, false);
  await edit(visitA, saleA2, false);
  assert.equal((await getHallReceiptChoices(scope, visitA, "")).receipts.filter(row => row.linked).length, 1);
  const [audit] = await tx`select count(*)::int as edits from public.audit_logs where entity_id=${visitA} and source_path='/admin/analytics/hall'`;
  assert.equal(audit.edits, 3);
  assert.deepEqual((await tx`select (select count(*) from public.orders)::int as orders, (select count(*) from public.inventory_movements)::int as stock, (select count(*) from public.payments)::int as payments`)[0], before);
}));

test("database: retention uses mature first/next order windows, exact confirmed receipt discounts and scoped facts", dbOptions, () => databaseTest(async tx => {
  const location = await locationFor(tx, "QA Retention");
  const other = await locationFor(tx, "QA Other");
  const buyers = await Promise.all(Array.from({ length: 6 }, async () => {
    const id = randomUUID();
    await tx`insert into public.customers(id,name,phone) values (${id},'Синтетический гость',${`qa-${id}`})`;
    return id;
  }));
  const cutoff = new Date("2026-12-20T00:00:00+03:00");
  const day = value => new Date(`${value}T12:00:00+03:00`);
  const schedule = [
    ["2026-09-10", "2026-09-15", "2026-10-10"], ["2026-10-15", "2026-11-24"], ["2026-11-15"],
    ["2026-12-15", "2026-12-16"], ["2026-12-05", "2026-12-13"], ["2026-09-15"]
  ];
  const firstOrders = [];
  for (const [index, dates] of schedule.entries()) {
    for (const [orderIndex, date] of dates.entries()) {
      const order = await nativeSale(tx, location, day(date), { customer: buyers[index] });
      if (!orderIndex) firstOrders[index] = order;
      await tx`insert into public.order_items(order_id,product_name,unit_price,quantity,line_total,item_type) values (${order},${`QA dish ${index}`},100,1,100,'food')`;
    }
  }
  await nativeSale(tx, other, day("2026-08-01"), { customer: buyers[2] });
  await nativeSale(tx, location, day("2026-12-21"), { customer: buyers[5] });
  const store = await storeFor(tx, location);
  for (const [index, discount] of [[0,10],[1,0]]) {
    const receipt = await importedSale(tx, store, day(schedule[index][0]), discount);
    await tx`insert into public.analytics_sale_reconciliations(web_order_id,evotor_receipt_id,status,match_method,confidence)
      values (${firstOrders[index]},${receipt},'confirmed','manual',1)`;
  }
  const filters = parseAnalyticsFilters({ period: "custom", from: "2026-11-01", to: "2026-12-19" });
  const range = getAnalyticsRange({ period: filters.period, dateFrom: filters.dateFrom, dateTo: filters.dateTo });
  const query = buildRetentionQuery({ filters, range, scope: managerScope(location), now: cutoff });
  const [{ data }] = await tx.unsafe(query.text, query.values);
  assert.deepEqual(data.rates, [
    { days: 7, eligible: 5, returned: 1 }, { days: 30, eligible: 4, returned: 1 },
    { days: 60, eligible: 3, returned: 2 }, { days: 90, eligible: 2, returned: 1 }
  ]);
  assert.equal(data.summary.knownGuests, 6);
  assert.equal(data.summary.activeGuests, 4);
  assert.equal(data.summary.firstTimeGuests, 3);
  assert.equal(data.summary.returningGuests, 1);
  assert.equal(data.summary.lifetimeValue, 1100 / 6);
  assert.equal(data.summary.repeatGuests, 4);
  assert.deepEqual(data.steps.slice(0,2), [
    { order: 1, reached: 6, eligible: 4, returned: 1 }, { order: 2, reached: 4, eligible: 1, returned: 1 }
  ]);
  assert.equal(data.risk.guests, 1);
  assert.equal(data.discounts.knownFirstPurchases, 2);
  assert.equal(data.discounts.matureFirstPurchases, 4);
  assert.deepEqual(data.discounts.groups.find(group => group.group === "discount"), { group: "discount", eligible: 1, returned: 1 });
  assert.deepEqual(data.discounts.groups.find(group => group.group === "full"), { group: "full", eligible: 1, returned: 0 });
  const serialized = JSON.stringify(data);
  assert.equal(buyers.some(id => serialized.includes(id)), false);
  assert.equal(data.preferences.new.length, 3);
}));
