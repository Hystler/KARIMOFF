import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import postgres from "postgres";
import { z } from "zod";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const url = process.env.RESERVATIONS_TEST_DATABASE_URL;
const local = { skip: !url && "Requires a disposable local RESERVATIONS_TEST_DATABASE_URL with two order locations" };
const rollback = new Error("ROLLBACK_DINING_FIXTURES");

function services(tx, locations) {
  const deps = {
    "server-only": {}, zod: { z },
    "@/lib/postgres/server": { getPostgresSql: () => ({ begin: callback => tx.savepoint(callback) }) },
    "@/lib/order-flow/access": { getAccessibleOrderLocations: async staff => staff.legacy ? locations : locations.slice(0, 1) },
    "@/lib/staging-ui-mode": { isStagingFixtureMode: () => false, isStagingUiMode: () => false },
    "@/lib/maintenance": { isMaintenanceMode: () => false }
  };
  return {
    ...loadTypeScript("src/lib/reservations/service.ts", deps),
    ...loadTypeScript("src/lib/reservations/queries.ts", deps),
    ...loadTypeScript("src/lib/reservations/model.ts")
  };
}

test("reservations persist atomically within a staff location, without changing orders or stock", local, async () => {
  const target = new URL(url);
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(target.hostname));
  assert.match(target.pathname, /(?:test|qa|fixture)/i);
  const sql = postgres(url, { max: 1, prepare: false });
  try {
    await sql.begin(async tx => {
      const locations = await tx`select id, name, timezone from public.order_locations where is_active order by name limit 2`;
      assert.equal(locations.length, 2, "Two test locations required");
      const [point, other] = locations;
      const { saveDiningChange, bookingsFor, activeRooms, newRoom, dayKey } = services(tx, locations);
      const admin = { id: null, legacy: true, role: "admin" };
      const cashier = { id: randomUUID(), role: "cashier" };
      const apply = command => saveDiningChange(admin, point.id, command);
      const checkUnchanged = () => tx`select (select count(*) from orders)::int as sales,
        (select count(*) from inventory_movements)::int as movements,
        (select count(*) from payments)::int as payments`;
      const [before] = await checkUnchanged();
      const createRoom = { kind: "layout", room: newRoom("QA " + randomUUID()) };
      await assert.rejects(saveDiningChange(null, point.id, createRoom), /недоступна/);
      await assert.rejects(saveDiningChange({ ...cashier, role: "cook" }, point.id, createRoom), /доступа/);
      await assert.rejects(saveDiningChange(cashier, other.id, createRoom), /доступа/);
      await assert.rejects(saveDiningChange(cashier, point.id, createRoom), /только владелец/);
      const { roomId } = await apply(createRoom);
      const room = (await activeRooms(tx, point.id)).find(r => r.id === roomId);
      const tables = room.tables.slice(0, 3).map(t => t.id);
      const day = dayKey(Date.now() + 60 * 86400000, point.timezone);
      const next = dayKey(Date.now() + 61 * 86400000, point.timezone);
      const draft = { roomId, status: "confirmed", source: "visit", guestName: "Тестовый визит", guests: 7,
        children: 1, note: "Не сохранять вне теста", phone: "", day, time: "23:30", duration: 60,
        tableIds: tables.slice(0, 2), arrived: null, preorder: [] };
      const reserve = changes => apply({ kind: "reserve", booking: { ...draft, ...changes } });
      const lookup = async id => (await bookingsFor(tx, point.id, { id }))[0];
      await assert.rejects(reserve({ tableIds: [tables[0]] }), /Добавьте стол/);
      await assert.rejects(saveDiningChange(admin, other.id, { kind: "reserve", booking: draft }), /Выберите доступный зал/);
      const { id } = await reserve({});
      const first = await lookup(id);
      assert.equal(first.occupiedUntil - first.start, 70 * 60000);
      assert.deepEqual(first.tableIds, draft.tableIds);
      await assert.rejects(reserve({ day: next, time: "00:39", guests: 3, tableIds: [tables[1]] }), /занят/);
      const second = await reserve({ day: next, time: "00:40", guests: 3, tableIds: [tables[1]] });
      await assert.rejects(apply({ kind: "archive", id: roomId, version: room.version }), /действующие брони/);
      await assert.rejects(apply({ kind: "layout", room: { ...room, tables: room.tables.slice(1) } }), /есть бронь/);
      await assert.rejects(reserve({ id, version: 1, duration: 100 }), /занят/);
      assert.equal((await lookup(id)).version, 1);
      await reserve({ id, version: 1, tableIds: [tables[0], tables[2]] });
      await assert.rejects(apply({ kind: "transition", id, version: 1, to: "cancelled" }), /изменил/);
      await assert.rejects(apply({ kind: "transition", id, version: 2, to: "no_show" }), /ожидают/);
      await assert.rejects(apply({ kind: "transition", id, version: 2, to: "seated", arrived: 4 }), /перенесите/);
      await apply({ kind: "transition", id, version: 2, to: "cancelled" });
      assert.equal((await lookup(id)).occupiedUntil, null);
      const wait = await reserve({ status: "waiting", tableIds: [] });
      assert.deepEqual((await lookup(wait.id)).tableIds, []);
      await reserve({ id: wait.id, version: 1 });
      // Go below the service to verify the DB constraint independently of the friendly conflict check.
      await assert.rejects(tx.savepoint(t => t`update dining_assignments set occupied =
        tstzrange(${new Date(first.start)}, ${new Date(first.end)}, '[)') where reservation_id = ${second.id}`), { code: "23P01" });
      const walk = await reserve({ status: "seated", source: "walk_in", guests: 2, arrived: 2, tableIds: [tables[0]] });
      await assert.rejects(apply({ kind: "transition", id: walk.id, version: 1, to: "cancelled" }), /Завершите/);
      await apply({ kind: "transition", id: walk.id, version: 1, to: "finished" });
      const done = await lookup(walk.id);
      assert.equal(done.occupiedUntil - done.finishedAt, 600000);
      assert.deepEqual((await checkUnchanged())[0], before);
      throw rollback;
    });
  } catch (err) {
    if (err !== rollback) throw err;
  } finally {
    await sql.end();
  }
});
