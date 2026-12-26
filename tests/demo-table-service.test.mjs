import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import postgres from "postgres";
import { z } from "zod";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const url = process.env.RESERVATIONS_TEST_DATABASE_URL;
const rollback = new Error("ROLLBACK_TABLE_BILL");

test("a table bill excludes cancelled and paid rounds, preserving kopecks", () => {
  const { checkAmount } = loadTypeScript("src/lib/order-flow/demo-bill.ts");
  assert.deepEqual(
    checkAmount({
      rounds: [
        { id: "one", paid: false, status: "handed_out", total: 115.2 },
        { id: "two", paid: true, status: "ready", total: 405.2 },
        { id: "three", paid: false, status: "cancelled", total: 150 },
        { id: "four", paid: false, status: "cooking", total: 6.1 }
      ]
    }),
    { ids: ["one", "four"], due: 121.3 }
  );
});

test(
  "demo table: one atomic settlement after two rounds, stale totals and repeat payments roll back",
  {
    skip: !url && "Requires a disposable local RESERVATIONS_TEST_DATABASE_URL with demo products"
  },
  async () => {
    const target = new URL(url);
    assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(target.hostname));
    assert.match(target.pathname, /(?:test|qa|fixture)/i);
    const sql = postgres(url, { max: 1, prepare: false });
    const previous = process.env.ACORE_DEMO;
    process.env.ACORE_DEMO = "1";
    try {
      await sql.begin(async (tx) => {
        const [point] =
          await tx`select id,name,timezone from public.order_locations where is_active order by name limit 1`;
        const [product] =
          await tx`select id,price from public.products where is_active and price>0 order by sort_order,name limit 1`;
        assert.ok(point && product);
        const deps = {
          "server-only": {},
          zod: { z },
          "@/lib/postgres/server": {
            getPostgresSql: () => ({ begin: (...args) => tx.savepoint(args.at(-1)) })
          },
          "@/lib/order-flow/access": { getAccessibleOrderLocations: async () => [point] },
          "@/lib/staging-ui-mode": { isStagingFixtureMode: () => false, isStagingUiMode: () => false },
          "@/lib/maintenance": { isMaintenanceMode: () => false },
          "@/lib/demo-roles": loadTypeScript("src/lib/demo-roles.ts")
        };
        const model = loadTypeScript("src/lib/reservations/model.ts");
        const queries = loadTypeScript("src/lib/reservations/queries.ts", deps);
        const { saveDiningChange } = loadTypeScript("src/lib/reservations/service.ts", deps);
        const { checkout, readFloor } = loadTypeScript("src/lib/order-flow/demo-dining.ts", {
          ...deps,
          "@/lib/reservations/model": model,
          "@/lib/reservations/queries": queries,
          "@/lib/reservations/validation": loadTypeScript("src/lib/reservations/validation.ts", deps)
        });
        const owner = { id: null, legacy: true, role: "owner", demoRole: "owner" };
        const waiter = { ...owner, legacy: false, role: "cashier", demoRole: "waiter" };
        const { roomId } = await saveDiningChange(owner, point.id, {
          kind: "layout",
          room: model.newRoom("QA " + randomUUID())
        });
        const room = (await queries.activeRooms(tx, point.id)).find((r) => r.id === roomId);
        const { id: visitId } = await saveDiningChange(waiter, point.id, {
          kind: "reserve",
          booking: {
            roomId,
            status: "seated",
            source: "walk_in",
            guestName: "Гости",
            phone: "",
            note: "",
            guests: 2,
            children: 0,
            arrived: 2,
            tableIds: [room.tables[0].id],
            duration: 90,
            day: model.dayKey(Date.now(), point.timezone),
            time: "12:00",
            preorder: []
          }
        });
        const send = (input) => checkout(waiter, point, input);
        const load = async () => (await readFloor(point)).visits.find((v) => v.id === visitId).rounds;
        const order = {
          kind: "checkout",
          visitId,
          version: 1,
          name: "Гости",
          comment: "",
          customerId: null,
          method: "later",
          idempotencyKey: randomUUID(),
          items: [{ product_id: product.id, quantity: 1 }],
          amountKopecks: Math.round(Number(product.price) * 100),
          dueIds: []
        };
        await assert.rejects(send({ ...order, amountKopecks: order.amountKopecks + 1 }), /Сумма изменилась/);
        assert.equal((await load()).length, 0);
        await send(order);
        await assert.rejects(send(order), /уже отправлен/);
        const [first] = await load();
        assert.equal(first.paid, false);
        const pay = {
          ...order,
          items: [],
          method: "bank_card",
          dueIds: [first.id],
          idempotencyKey: randomUUID()
        };
        await send({ ...order, idempotencyKey: randomUUID() });
        await assert.rejects(send(pay), /изменился/);
        const rounds = await load();
        assert.equal(rounds.length, 2);
        assert.ok(rounds.every((r) => !r.paid));
        const finish = () =>
          saveDiningChange(waiter, point.id, { kind: "transition", id: visitId, version: 1, to: "finished" });
        await assert.rejects(finish(), /незакрытый заказ/);
        const finalBill = { ...pay, dueIds: rounds.map((r) => r.id), amountKopecks: pay.amountKopecks * 2 };
        await send(finalBill);
        await assert.rejects(send(finalBill), /изменился/);
        assert.ok((await load()).every((r) => r.paid));
        await assert.rejects(finish(), /незакрытый заказ/);
        const [unlinked] = await tx`select count(*)::int as n from dining_visit_receipts where reservation_id=${visitId}`;
        assert.equal(unlinked.n,0);
        for(const { id } of rounds) {
          for (const status of ["accepted","cooking","ready","handed_out"]) {
            await tx`select public.set_order_kitchen_status_atomic(${id}::uuid, ${status}::text, null::uuid, 'admin', 'test')`;
          }
        }
        await finish();
        const [result] = await tx`select count(*)::int as payments,sum(p.amount) as amount
        from payments p join dining_visit_receipts r on r.sale_id='web:'||p.order_id where r.reservation_id=${visitId}`;
        assert.equal(result.payments, 2);
        assert.equal(Math.round(Number(result.amount) * 100), finalBill.amountKopecks);
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    } finally {
      if (previous === undefined) delete process.env.ACORE_DEMO;
      else process.env.ACORE_DEMO = previous;
      await sql.end({ timeout: 5 });
    }
  }
);
